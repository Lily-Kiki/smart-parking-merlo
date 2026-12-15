"""API del prototipo Smart Parking Merlo (FastAPI + SQLite).

Iniciar:  uvicorn app.main:app --port 8765
Documentación automática (Swagger): http://localhost:8765/docs
"""
import asyncio
import hashlib
import math
import os
import random
import secrets
import time

# Todas las horas en hora argentina, aunque la computadora o el servidor estén en otra zona horaria (WSL viene en UTC).
# SQLite usa esta zona en datetime('now','localtime').
os.environ["TZ"] = "America/Argentina/Buenos_Aires"
time.tzset()
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import db
from .validaciones import (buscar_marca, buscar_modelo, formato_patente, limpiar_celular, limpiar_patente,
                           formatear_nombre, limpiar_texto, RE_EMAIL, validar_login, validar_password_nueva, validar_registro,
                           validar_vehiculo)

# Ubicación por defecto si el navegador no da la real o el conductor está lejos: Av. del Libertador y Riobamba
CENTRO = (-34.6677, -58.7264)
MINUTOS_ENTRE_REPORTES = 5
MINUTOS_CODIGO = 10        # validez del código de "Olvidé mi contraseña"
INTENTOS_CODIGO = 5        # intentos antes de tener que pedir otro código
MAX_VEHICULOS = 5
MINUTOS_PARA_PUNTOS = 1    # liberar el lugar suma puntos solo si estuviste estacionado al menos este tiempo
SEGUNDOS_VALIDACION = 15   # con la simulación activa, a los cuántos segundos se valida solo un reporte
SIMULAR = os.environ.get("SP_SIMULAR", "1") == "1"


def revisar_reporte(con, r, aprobado: bool, inspector_id=None):
    """Aprueba o rechaza un reporte y suma o resta los puntos. Sin inspector_id es la validación automática."""
    con.execute("UPDATE reportes SET estado = ?, inspector_id = ? WHERE id = ?",
                ("aprobado" if aprobado else "rechazado", inspector_id, r["id"]))
    if aprobado:
        con.execute("UPDATE lugares SET libre = ? WHERE id = ?", (1 if r["tipo"] == "libre" else 0, r["lugar_id"]))
        db.sumar_puntos(con, r["usuario_id"], "Reporte validado por inspector" if inspector_id else "Reporte validado automáticamente")
    else:
        db.sumar_puntos(con, r["usuario_id"], "Reporte rechazado")


async def simular_otros_conductores():
    """Cada 8 segundos cambia algunos lugares, como si otros autos llegaran o se fueran.
    También valida los reportes pendientes comparándolos con lo que marca el sensor del lugar
    (en el sistema real lo haría el inspector; el panel del inspector sigue funcionando igual)."""
    while True:
        await asyncio.sleep(8)
        con = db.conectar()
        for r in con.execute(
            "SELECT r.*, l.libre FROM reportes r JOIN lugares l ON l.id = r.lugar_id "
            "WHERE r.estado = 'pendiente' AND r.creado <= datetime('now','localtime', ?)", (f"-{SEGUNDOS_VALIDACION} seconds",)
        ).fetchall():
            revisar_reporte(con, r, aprobado=(r["tipo"] == "libre") == bool(r["libre"]))
        ocupados_por_usuarios = {r[0] for r in con.execute("SELECT lugar_id FROM estacionamientos WHERE fin IS NULL")}
        ids = [r[0] for r in con.execute("SELECT id FROM lugares")]
        for lugar_id in random.sample(ids, 3):
            if lugar_id in ocupados_por_usuarios:
                continue
            con.execute("UPDATE lugares SET libre = ? WHERE id = ?", (1 if random.random() < 0.5 else 0, lugar_id))
        con.commit()
        con.close()


@asynccontextmanager
async def ciclo_de_vida(app):
    db.inicializar()
    tarea = asyncio.create_task(simular_otros_conductores()) if SIMULAR else None
    yield
    if tarea:
        tarea.cancel()


app = FastAPI(title="Smart Parking Merlo — prototipo", lifespan=ciclo_de_vida)


@app.middleware("http")
async def sin_cache(request, call_next):
    """Que el celular no use una versión vieja de la página guardada en caché: siempre pregunta si hay cambios."""
    res = await call_next(request)
    res.headers["Cache-Control"] = "no-cache"
    return res


# ---------- Modelos de entrada ----------
class Registro(BaseModel):
    nombre: str = ""
    apellido: str = ""
    email: str = ""
    celular: str = ""
    password: str = ""
    acepta: bool = False


class Login(BaseModel):
    email: str = ""
    password: str = ""


class Recuperar(BaseModel):
    email: str = ""


class NuevaPassword(BaseModel):
    email: str = ""
    codigo: str = ""
    password: str = ""
    password2: str = ""


class Vehiculo(BaseModel):
    patente: str = ""
    tipo: str = ""
    marca: str = ""
    modelo: str = ""
    color: str = ""
    discapacidad: bool = False
    credencial: str = ""


class NuevoReporte(BaseModel):
    lugar_id: int
    tipo: str


class Estacionar(BaseModel):
    lugar_id: int


class Decision(BaseModel):
    aprobado: bool


def error_validacion(errores: dict):
    raise HTTPException(status_code=422, detail={"errores": errores})


# ---------- Sesión ----------
def usuario_actual(authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    con = db.conectar()
    u = con.execute(
        "SELECT u.* FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ?", (token,)
    ).fetchone()
    con.close()
    if not u:
        raise HTTPException(status_code=401, detail="Tenés que iniciar sesión.")
    return dict(u)


def crear_sesion(con, usuario_id: int) -> str:
    token = secrets.token_urlsafe(24)
    con.execute("INSERT INTO sesiones (token, usuario_id) VALUES (?, ?)", (token, usuario_id))
    return token


def estacionamiento_abierto(con, u):
    """El estacionamiento en curso del conductor (con cualquiera de sus vehículos), o None."""
    return con.execute(
        "SELECT e.id, e.lugar_id, e.inicio, l.calle FROM estacionamientos e "
        "JOIN vehiculos v ON v.id = e.vehiculo_id JOIN v_lugares l ON l.id = e.lugar_id "
        "WHERE v.usuario_id = ? AND e.fin IS NULL", (u["id"],)
    ).fetchone()


def datos_usuario(con, u: dict) -> dict:
    vehiculos = [dict(v) for v in con.execute("SELECT * FROM v_vehiculos WHERE usuario_id = ? ORDER BY id", (u["id"],))]
    activo = next((v for v in vehiculos if v["activo"]), None)
    est = estacionamiento_abierto(con, u)
    hist = con.execute(
        "SELECT m.descripcion AS motivo, m.cantidad, p.creado FROM puntos p JOIN motivos_puntos m ON m.id = p.motivo_id "
        "WHERE p.usuario_id = ? ORDER BY p.id DESC LIMIT 20", (u["id"],)
    ).fetchall()
    total = con.execute("SELECT COALESCE(SUM(m.cantidad),0) FROM puntos p JOIN motivos_puntos m ON m.id = p.motivo_id "
                        "WHERE p.usuario_id = ?", (u["id"],)).fetchone()[0]
    return {
        "id": u["id"], "nombre": u["nombre"], "apellido": u["apellido"], "email": u["email"], "rol": u["rol"],
        "vehiculo": activo,
        "vehiculos": vehiculos,
        "estacionado": {"lugar_id": est["lugar_id"], "inicio": est["inicio"], "calle": est["calle"]} if est else None,
        "puntos": total,
        "historial": [dict(h) for h in hist],
    }


# ---------- Cuenta ----------
@app.post("/api/registro")
def registro(d: Registro):
    errores = validar_registro(d.nombre, d.apellido, d.email, d.celular, d.password, d.acepta)
    if errores:
        error_validacion(errores)
    con = db.conectar()
    email = d.email.strip().lower()
    if con.execute("SELECT 1 FROM usuarios WHERE email = ?", (email,)).fetchone():
        con.close()
        error_validacion({"email": "Ya existe una cuenta con ese email."})
    cur = con.execute(
        "INSERT INTO usuarios (nombre, apellido, email, celular, pass_hash, acepta_terminos) VALUES (?,?,?,?,?,1)",
        (formatear_nombre(d.nombre), formatear_nombre(d.apellido), email, limpiar_celular(d.celular), db.hash_password(d.password)),
    )
    uid = cur.lastrowid
    db.sumar_puntos(con, uid, "Bono de bienvenida")
    token = crear_sesion(con, uid)
    con.commit()
    u = dict(con.execute("SELECT * FROM usuarios WHERE id = ?", (uid,)).fetchone())
    res = {"token": token, "usuario": datos_usuario(con, u)}
    con.close()
    return res


@app.post("/api/login")
def login(d: Login):
    errores = validar_login(d.email, d.password)
    if errores:
        error_validacion(errores)
    con = db.conectar()
    u = con.execute("SELECT * FROM usuarios WHERE email = ?", (d.email.strip().lower(),)).fetchone()
    if not u or not db.verificar_password(d.password, u["pass_hash"]):
        con.close()
        error_validacion({"general": "Email o contraseña incorrectos."})
    token = crear_sesion(con, u["id"])
    con.commit()
    res = {"token": token, "usuario": datos_usuario(con, dict(u))}
    con.close()
    return res


# ---------- Olvidé mi contraseña ----------
def hash_codigo(codigo: str) -> str:
    return hashlib.sha256(codigo.encode()).hexdigest()


@app.post("/api/recuperar")
def recuperar(d: Recuperar):
    """Genera un código de 6 números. En la app real se manda por email; acá se devuelve para mostrarlo en pantalla."""
    email = d.email.strip().lower()
    if not email:
        error_validacion({"email": "Ingresá tu email."})
    if not RE_EMAIL.match(email):
        error_validacion({"email": "El email no es válido. Ej.: tu@email.com"})
    con = db.conectar()
    try:
        u = con.execute("SELECT id FROM usuarios WHERE email = ?", (email,)).fetchone()
        if not u:
            error_validacion({"email": "No encontramos una cuenta con ese email."})
        codigo = f"{secrets.randbelow(1_000_000):06d}"
        con.execute("UPDATE codigos_recuperacion SET usado = 1 WHERE usuario_id = ?", (u["id"],))  # anula los anteriores
        con.execute(
            "INSERT INTO codigos_recuperacion (usuario_id, codigo_hash, vence) VALUES (?, ?, datetime('now','localtime', ?))",
            (u["id"], hash_codigo(codigo), f"+{MINUTOS_CODIGO} minutes"),
        )
        con.commit()
        return {"mensaje": f"Te enviamos un código a {email}. Vence en {MINUTOS_CODIGO} minutos.",
                "codigo_simulado": codigo}
    finally:
        con.close()


@app.post("/api/recuperar/confirmar")
def confirmar_recuperacion(d: NuevaPassword):
    errores = validar_password_nueva(d.codigo, d.password, d.password2)
    if errores:
        error_validacion(errores)
    con = db.conectar()
    try:
        u = con.execute("SELECT * FROM usuarios WHERE email = ?", (d.email.strip().lower(),)).fetchone()
        c = u and con.execute(
            "SELECT * FROM codigos_recuperacion WHERE usuario_id = ? AND usado = 0 AND vence > datetime('now','localtime') "
            "ORDER BY id DESC LIMIT 1", (u["id"],)
        ).fetchone()
        if not c:
            error_validacion({"codigo": "El código venció o no es válido. Pedí uno nuevo."})
        if not secrets.compare_digest(c["codigo_hash"], hash_codigo(d.codigo.strip())):
            intentos = c["intentos"] + 1
            con.execute("UPDATE codigos_recuperacion SET intentos = ?, usado = ? WHERE id = ?",
                        (intentos, int(intentos >= INTENTOS_CODIGO), c["id"]))
            con.commit()
            quedan = INTENTOS_CODIGO - intentos
            error_validacion({"codigo": f"Código incorrecto. Te quedan {quedan} intentos." if quedan
                              else "Código incorrecto. Pedí uno nuevo."})
        con.execute("UPDATE codigos_recuperacion SET usado = 1 WHERE id = ?", (c["id"],))
        con.execute("UPDATE usuarios SET pass_hash = ? WHERE id = ?", (db.hash_password(d.password), u["id"]))
        con.execute("DELETE FROM sesiones WHERE usuario_id = ?", (u["id"],))  # cierra la sesión en otros dispositivos
        token = crear_sesion(con, u["id"])
        con.commit()
        return {"token": token, "usuario": datos_usuario(con, dict(u))}
    finally:
        con.close()


@app.post("/api/logout")
def logout(authorization: str = Header(default="")):
    con = db.conectar()
    con.execute("DELETE FROM sesiones WHERE token = ?", (authorization.removeprefix("Bearer ").strip(),))
    con.commit()
    con.close()
    return {"ok": True}


@app.get("/api/me")
def me(u=Depends(usuario_actual)):
    con = db.conectar()
    res = datos_usuario(con, u)
    con.close()
    return res


@app.post("/api/vehiculo")
def guardar_vehiculo(d: Vehiculo, u=Depends(usuario_actual)):
    errores = validar_vehiculo(d.patente, d.tipo, d.marca, d.modelo, d.color, d.discapacidad, d.credencial)
    if errores:
        error_validacion(errores)
    patente = limpiar_patente(d.patente)
    # Se guardan con el nombre oficial del catálogo: "volkswagen gol trend" -> "Volkswagen" / "Gol Trend"
    marca = buscar_marca(d.tipo, d.marca)
    modelo = buscar_modelo(d.tipo, marca, d.modelo)
    color = limpiar_texto(d.color).capitalize()
    con = db.conectar()
    otro = con.execute("SELECT usuario_id FROM v_vehiculos WHERE patente = ?", (patente,)).fetchone()
    if otro:
        con.close()
        error_validacion({"patente": "Ya tenés ese vehículo cargado." if otro[0] == u["id"]
                          else "Esa patente ya está registrada por otro usuario."})
    cantidad = con.execute("SELECT COUNT(*) FROM v_vehiculos WHERE usuario_id = ?", (u["id"],)).fetchone()[0]
    if cantidad >= MAX_VEHICULOS:
        con.close()
        error_validacion({"general": f"Podés tener hasta {MAX_VEHICULOS} vehículos. Eliminá uno para agregar otro."})
    # El primero queda como activo; los siguientes se activan desde "Mis vehículos"
    con.execute(
        "INSERT INTO vehiculos (usuario_id, patente, modelo_id, color_id, credencial, activo) VALUES (?,?,?,?,?,?)",
        (u["id"], patente, db.id_modelo(con, d.tipo, marca, modelo), db.id_de(con, "colores", color),
         d.credencial.strip() if d.discapacidad else None, int(cantidad == 0)),
    )
    con.commit()
    res = datos_usuario(con, u)
    con.close()
    return {"usuario": res, "formato": formato_patente(patente, d.tipo)}


def vehiculo_propio(con, u, vehiculo_id: int):
    v = con.execute("SELECT * FROM v_vehiculos WHERE id = ? AND usuario_id = ?", (vehiculo_id, u["id"])).fetchone()
    if not v:
        raise HTTPException(status_code=404, detail="Ese vehículo no existe.")
    return v


def esta_estacionado(con, u) -> bool:
    return estacionamiento_abierto(con, u) is not None


@app.post("/api/vehiculos/{vehiculo_id}/activar")
def activar_vehiculo(vehiculo_id: int, u=Depends(usuario_actual)):
    """Elige con qué vehículo está manejando el conductor."""
    con = db.conectar()
    try:
        vehiculo_propio(con, u, vehiculo_id)
        if esta_estacionado(con, u):
            raise HTTPException(status_code=409, detail="Liberá tu lugar antes de cambiar de vehículo.")
        # En dos pasos: el índice único no permite que haya dos activos ni por un instante
        con.execute("UPDATE vehiculos SET activo = 0 WHERE usuario_id = ?", (u["id"],))
        con.execute("UPDATE vehiculos SET activo = 1 WHERE id = ?", (vehiculo_id,))
        con.commit()
        return datos_usuario(con, u)
    finally:
        con.close()


@app.delete("/api/vehiculos/{vehiculo_id}")
def eliminar_vehiculo(vehiculo_id: int, u=Depends(usuario_actual)):
    con = db.conectar()
    try:
        v = vehiculo_propio(con, u, vehiculo_id)
        if con.execute("SELECT COUNT(*) FROM v_vehiculos WHERE usuario_id = ?", (u["id"],)).fetchone()[0] == 1:
            raise HTTPException(status_code=409, detail="Tenés que tener al menos un vehículo. Agregá otro antes de eliminar este.")
        if v["activo"] and esta_estacionado(con, u):
            raise HTTPException(status_code=409, detail="Estás estacionado con este vehículo. Liberá tu lugar primero.")
        # Borrado lógico: se marca como eliminado para no perder los estacionamientos que tuvo
        con.execute("UPDATE vehiculos SET eliminado = 1, activo = 0 WHERE id = ?", (vehiculo_id,))
        if v["activo"]:  # si era el que usaba, pasa a usar el más antiguo que le queda
            con.execute("UPDATE vehiculos SET activo = 1 WHERE id = (SELECT MIN(id) FROM v_vehiculos WHERE usuario_id = ?)", (u["id"],))
        con.commit()
        return datos_usuario(con, u)
    finally:
        con.close()


@app.get("/api/catalogo")
def catalogo():
    """Marcas y modelos por tipo de vehículo, para las listas de la pantalla del vehículo."""
    return db.catalogo()


# ---------- Mapa ----------
def distancia_m(lat1, lon1, lat2, lon2) -> int:
    """Distancia en metros entre dos puntos (fórmula de haversine)."""
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)))


@app.get("/api/lugares")
def lugares(lat: float = CENTRO[0], lon: float = CENTRO[1]):
    """Lugares con su distancia a la ubicación del conductor (la manda el navegador)."""
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(status_code=422, detail="Ubicación inválida.")
    con = db.conectar()
    filas = con.execute("SELECT id, calle, lat, lon, libre FROM v_lugares").fetchall()
    con.close()
    return [dict(f, distancia_m=distancia_m(lat, lon, f["lat"], f["lon"])) for f in filas]


# ---------- Estacionar ----------
def requiere_vehiculo(con, u):
    if u["rol"] != "conductor":
        raise HTTPException(status_code=403, detail="Solo los conductores pueden estacionar o reportar.")
    if not con.execute("SELECT 1 FROM v_vehiculos WHERE usuario_id = ?", (u["id"],)).fetchone():
        raise HTTPException(status_code=400, detail="Primero registrá tu vehículo.")


@app.post("/api/estacionar")
def estacionar(d: Estacionar, u=Depends(usuario_actual)):
    con = db.conectar()
    try:
        requiere_vehiculo(con, u)
        if esta_estacionado(con, u):
            raise HTTPException(status_code=409, detail="Ya figurás estacionado. Liberá ese lugar primero.")
        lugar = con.execute("SELECT * FROM lugares WHERE id = ?", (d.lugar_id,)).fetchone()
        if not lugar:
            raise HTTPException(status_code=404, detail="Ese lugar no existe.")
        if con.execute("SELECT 1 FROM estacionamientos WHERE lugar_id = ? AND fin IS NULL", (d.lugar_id,)).fetchone():
            raise HTTPException(status_code=409, detail="Otro conductor ya ocupó ese lugar.")
        con.execute("UPDATE lugares SET libre = 0 WHERE id = ?", (d.lugar_id,))
        vehiculo = con.execute("SELECT id FROM v_vehiculos WHERE usuario_id = ? AND activo = 1", (u["id"],)).fetchone()
        con.execute("INSERT INTO estacionamientos (vehiculo_id, lugar_id) VALUES (?, ?)", (vehiculo["id"], d.lugar_id))
        con.commit()
        return datos_usuario(con, u)
    finally:
        con.close()


@app.post("/api/liberar")
def liberar(u=Depends(usuario_actual)):
    con = db.conectar()
    try:
        est = estacionamiento_abierto(con, u)
        if not est:
            raise HTTPException(status_code=400, detail="No tenés ningún lugar ocupado.")
        con.execute("UPDATE estacionamientos SET fin = datetime('now','localtime') WHERE id = ?", (est["id"],))
        con.execute("UPDATE lugares SET libre = 1 WHERE id = ?", (est["lugar_id"],))
        # Evita sumar puntos estacionando y liberando enseguida
        if con.execute("SELECT ? <= datetime('now','localtime', ?)", (est["inicio"], f"-{MINUTOS_PARA_PUNTOS} minutes")).fetchone()[0]:
            db.sumar_puntos(con, u["id"], "Liberaste tu lugar")
        con.commit()
        return datos_usuario(con, u)
    finally:
        con.close()


# ---------- Reportes ----------
@app.post("/api/reportes")
def reportar(d: NuevoReporte, u=Depends(usuario_actual)):
    con = db.conectar()
    try:
        requiere_vehiculo(con, u)
        if d.tipo not in ("libre", "ocupado"):
            error_validacion({"tipo": "El reporte tiene que ser 'libre' u 'ocupado'."})
        if not con.execute("SELECT 1 FROM lugares WHERE id = ?", (d.lugar_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Ese lugar no existe.")
        reciente = con.execute(
            "SELECT 1 FROM reportes WHERE usuario_id = ? AND lugar_id = ? AND creado > datetime('now','localtime', ?)",
            (u["id"], d.lugar_id, f"-{MINUTOS_ENTRE_REPORTES} minutes"),
        ).fetchone()
        if reciente:
            raise HTTPException(status_code=429, detail=f"Ya reportaste este lugar. Esperá {MINUTOS_ENTRE_REPORTES} minutos.")
        con.execute("INSERT INTO reportes (usuario_id, lugar_id, tipo) VALUES (?,?,?)", (u["id"], d.lugar_id, d.tipo))
        con.commit()
        return {"ok": True, "mensaje": f"Se valida en unos {SEGUNDOS_VALIDACION} segundos." if SIMULAR
                else "Reporte enviado. Lo revisa un inspector."}
    finally:
        con.close()


# ---------- Inspector ----------
def solo_inspector(u=Depends(usuario_actual)):
    if u["rol"] != "inspector":
        raise HTTPException(status_code=403, detail="Solo un inspector puede validar reportes.")
    return u


@app.get("/api/inspector/reportes")
def reportes_pendientes(u=Depends(solo_inspector)):
    con = db.conectar()
    filas = con.execute(
        "SELECT r.id, r.tipo, r.creado, l.calle, l.id AS lugar_id, us.nombre AS conductor "
        "FROM reportes r JOIN v_lugares l ON l.id = r.lugar_id JOIN usuarios us ON us.id = r.usuario_id "
        "WHERE r.estado = 'pendiente' ORDER BY r.id"
    ).fetchall()
    con.close()
    return [dict(f) for f in filas]


@app.post("/api/inspector/reportes/{reporte_id}")
def decidir(reporte_id: int, d: Decision, u=Depends(solo_inspector)):
    con = db.conectar()
    try:
        r = con.execute("SELECT * FROM reportes WHERE id = ? AND estado = 'pendiente'", (reporte_id,)).fetchone()
        if not r:
            raise HTTPException(status_code=404, detail="Ese reporte no existe o ya fue revisado.")
        revisar_reporte(con, r, d.aprobado, u["id"])
        con.commit()
        return {"ok": True}
    finally:
        con.close()


# ---------- Página ----------
ESTATICOS = Path(__file__).resolve().parent.parent / "static"
app.mount("/static", StaticFiles(directory=ESTATICOS), name="static")


@app.get("/")
def inicio():
    return FileResponse(ESTATICOS / "index.html")
