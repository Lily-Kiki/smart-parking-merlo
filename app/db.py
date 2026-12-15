"""Base de datos SQLite del prototipo, normalizada hasta la 3ª forma normal (3FN).

El archivo se crea solo en datos/smart_parking.db la primera vez que se inicia el servidor.
Para empezar de cero, borrá ese archivo y volvé a iniciar.

Cómo se cumple la 3FN (cada dato se guarda una sola vez y depende solo de la clave de su tabla):
- El catálogo de vehículos está en tablas propias: tipos_vehiculo, marcas y modelos.
  Un vehículo guarda solo modelo_id; la marca y el tipo se obtienen a partir del modelo.
- Los colores están en la tabla colores y el vehículo guarda color_id.
- Las calles están en la tabla calles y cada lugar guarda calle_id.
- Un estacionamiento guarda vehiculo_id; el conductor se obtiene a partir del vehículo.
- Los puntos guardan motivo_id; cuántos puntos vale cada motivo está en motivos_puntos.
- "Tiene credencial de discapacidad" no se guarda aparte: es credencial IS NOT NULL.
Las vistas v_vehiculos y v_lugares vuelven a juntar los datos para leerlos cómodos.
"""
import functools
import hashlib
import json
import os
import secrets
import sqlite3
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
RUTA_DB = Path(os.environ.get("SP_DB", RAIZ / "datos" / "smart_parking.db"))
SEMILLAS = Path(__file__).resolve().parent

MOTIVOS = {  # descripción -> puntos que suma (o resta)
    "Bono de bienvenida": 20,
    "Liberaste tu lugar": 10,
    "Reporte validado por inspector": 5,
    "Reporte validado automáticamente": 5,
    "Reporte rechazado": -2,
}

ESQUEMA = """
CREATE TABLE IF NOT EXISTS usuarios (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre      TEXT NOT NULL,
    apellido    TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL UNIQUE,
    celular     TEXT NOT NULL,
    pass_hash   TEXT NOT NULL,
    rol         TEXT NOT NULL DEFAULT 'conductor' CHECK (rol IN ('conductor','inspector','administrador')),
    acepta_terminos INTEGER NOT NULL CHECK (acepta_terminos = 1),
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Catálogo de vehículos
CREATE TABLE IF NOT EXISTS tipos_vehiculo (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS marcas (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT NOT NULL UNIQUE
);
-- Un mismo nombre puede estar en dos tipos (la Renault Kangoo es auto y camioneta): por eso el tipo va en el modelo
CREATE TABLE IF NOT EXISTS modelos (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    marca_id INTEGER NOT NULL REFERENCES marcas(id),
    tipo_id  INTEGER NOT NULL REFERENCES tipos_vehiculo(id),
    nombre   TEXT NOT NULL,
    UNIQUE (marca_id, tipo_id, nombre)
);
CREATE TABLE IF NOT EXISTS colores (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE
);

-- Un usuario puede tener varios vehículos; el "activo" es con el que está manejando.
-- Al eliminar uno se marca como eliminado, para no perder el historial de estacionamientos.
CREATE TABLE IF NOT EXISTS vehiculos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
    patente     TEXT NOT NULL,
    modelo_id   INTEGER NOT NULL REFERENCES modelos(id),
    color_id    INTEGER NOT NULL REFERENCES colores(id),
    credencial  TEXT,    -- credencial de discapacidad; NULL si no tiene
    activo      INTEGER NOT NULL DEFAULT 0 CHECK (activo IN (0,1)),
    eliminado   INTEGER NOT NULL DEFAULT 0 CHECK (eliminado IN (0,1)),
    CHECK (NOT (activo = 1 AND eliminado = 1))
);
-- Una patente no puede estar dos veces entre los vehículos vigentes
CREATE UNIQUE INDEX IF NOT EXISTS ux_vehiculos_patente ON vehiculos(patente) WHERE eliminado = 0;
-- Cada usuario tiene a lo sumo un vehículo activo
CREATE UNIQUE INDEX IF NOT EXISTS ux_vehiculos_activo ON vehiculos(usuario_id) WHERE activo = 1;

-- Lugares sobre las calles reales del centro de Merlo (coordenadas de OpenStreetMap)
CREATE TABLE IF NOT EXISTS calles (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS lugares (
    id       INTEGER PRIMARY KEY,
    calle_id INTEGER NOT NULL REFERENCES calles(id),
    lat      REAL NOT NULL,
    lon      REAL NOT NULL,
    libre    INTEGER NOT NULL DEFAULT 1 CHECK (libre IN (0,1))  -- lo que informa el sensor del lugar
);
CREATE TABLE IF NOT EXISTS estacionamientos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    vehiculo_id INTEGER NOT NULL REFERENCES vehiculos(id),
    lugar_id    INTEGER NOT NULL REFERENCES lugares(id),
    inicio      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    fin         TEXT
);
CREATE TABLE IF NOT EXISTS reportes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
    lugar_id    INTEGER NOT NULL REFERENCES lugares(id),
    tipo        TEXT NOT NULL CHECK (tipo IN ('libre','ocupado')),
    estado      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobado','rechazado')),
    inspector_id INTEGER REFERENCES usuarios(id),
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS motivos_puntos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    descripcion TEXT NOT NULL UNIQUE,
    cantidad    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS puntos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
    motivo_id   INTEGER NOT NULL REFERENCES motivos_puntos(id),
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
-- Códigos de "Olvidé mi contraseña" (en el prototipo el email se simula en pantalla)
CREATE TABLE IF NOT EXISTS codigos_recuperacion (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
    codigo_hash TEXT NOT NULL,
    vence       TEXT NOT NULL,
    intentos    INTEGER NOT NULL DEFAULT 0,
    usado       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sesiones (
    token       TEXT PRIMARY KEY,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Vistas para leer los datos juntos (no guardan nada: se calculan al consultarlas)
CREATE VIEW IF NOT EXISTS v_vehiculos AS
    SELECT v.id, v.usuario_id, v.patente, t.nombre AS tipo, ma.nombre AS marca, mo.nombre AS modelo,
           c.nombre AS color, (v.credencial IS NOT NULL) AS discapacidad, v.credencial, v.activo
    FROM vehiculos v
    JOIN modelos mo ON mo.id = v.modelo_id
    JOIN marcas ma ON ma.id = mo.marca_id
    JOIN tipos_vehiculo t ON t.id = mo.tipo_id
    JOIN colores c ON c.id = v.color_id
    WHERE v.eliminado = 0;
CREATE VIEW IF NOT EXISTS v_lugares AS
    SELECT l.id, c.nombre AS calle, l.lat, l.lon, l.libre
    FROM lugares l JOIN calles c ON c.id = l.calle_id;
"""


def conectar():
    RUTA_DB.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(RUTA_DB)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def hash_password(password: str, sal: str = None) -> str:
    sal = sal or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), sal.encode(), 120_000).hex()
    return f"{sal}${h}"


def verificar_password(password: str, guardado: str) -> bool:
    sal, _ = guardado.split("$", 1)
    return secrets.compare_digest(hash_password(password, sal), guardado)


# ---------- Catálogo ----------
def leer_semilla(nombre: str):
    return json.loads((SEMILLAS / nombre).read_text(encoding="utf-8"))


def id_de(con, tabla: str, nombre: str) -> int:
    """Devuelve el id de un nombre en una tabla de catálogo (tipos_vehiculo, marcas, colores, calles); si no está, lo agrega."""
    con.execute(f"INSERT OR IGNORE INTO {tabla} (nombre) VALUES (?)", (nombre,))
    return con.execute(f"SELECT id FROM {tabla} WHERE nombre = ?", (nombre,)).fetchone()[0]


def id_modelo(con, tipo: str, marca: str, modelo: str) -> int:
    tipo_id, marca_id = id_de(con, "tipos_vehiculo", tipo), id_de(con, "marcas", marca)
    con.execute("INSERT OR IGNORE INTO modelos (marca_id, tipo_id, nombre) VALUES (?,?,?)", (marca_id, tipo_id, modelo))
    return con.execute("SELECT id FROM modelos WHERE marca_id = ? AND tipo_id = ? AND nombre = ?",
                       (marca_id, tipo_id, modelo)).fetchone()[0]


def sembrar_catalogo(con):
    for tipo, marcas in leer_semilla("catalogo_semilla.json").items():
        for marca, modelos in marcas.items():
            for modelo in modelos:
                id_modelo(con, tipo, marca, modelo)
    for descripcion, cantidad in MOTIVOS.items():
        con.execute("INSERT OR IGNORE INTO motivos_puntos (descripcion, cantidad) VALUES (?,?)", (descripcion, cantidad))


@functools.lru_cache(maxsize=1)
def catalogo() -> dict:
    """{tipo: {marca: [modelos]}}, leído de la base. Lo usan las validaciones y la pantalla del vehículo."""
    con = conectar()
    res = {t: {} for (t,) in con.execute("SELECT nombre FROM tipos_vehiculo ORDER BY id")}
    for tipo, marca, modelo in con.execute(
        "SELECT t.nombre, ma.nombre, mo.nombre FROM modelos mo JOIN marcas ma ON ma.id = mo.marca_id "
        "JOIN tipos_vehiculo t ON t.id = mo.tipo_id ORDER BY ma.nombre, mo.nombre"
    ):
        res[tipo].setdefault(marca, []).append(modelo)
    con.close()
    return res


def sumar_puntos(con, usuario_id: int, motivo: str):
    con.execute("INSERT INTO puntos (usuario_id, motivo_id) SELECT ?, id FROM motivos_puntos WHERE descripcion = ?",
                (usuario_id, motivo))


# ---------- Migración ----------
def migrar(con):
    """Pasa una base de la versión anterior (marca, modelo, color y calle como texto) al esquema normalizado,
    sin perder usuarios, vehículos ni historial. Devuelve True si migró."""
    if "marca" not in {r[1] for r in con.execute("PRAGMA table_info(vehiculos)")}:
        return False
    viejas = ("vehiculos", "lugares", "estacionamientos", "puntos")
    con.commit()
    con.execute("PRAGMA foreign_keys = OFF")
    # Con legacy_alter_table las otras tablas (reportes, etc.) siguen apuntando a "lugares", no a "lugares_viejo"
    con.execute("PRAGMA legacy_alter_table = ON")
    for t in viejas:
        con.execute(f"ALTER TABLE {t} RENAME TO {t}_viejo")
    con.execute("PRAGMA legacy_alter_table = OFF")
    con.executescript(ESQUEMA)
    sembrar_catalogo(con)

    for l in con.execute("SELECT id, calle, lat, lon, libre FROM lugares_viejo").fetchall():
        con.execute("INSERT INTO lugares (id, calle_id, lat, lon, libre) VALUES (?,?,?,?,?)",
                    (l["id"], id_de(con, "calles", l["calle"]), l["lat"], l["lon"], l["libre"]))

    for v in con.execute("SELECT * FROM vehiculos_viejo").fetchall():
        con.execute(
            "INSERT INTO vehiculos (id, usuario_id, patente, modelo_id, color_id, credencial, activo) VALUES (?,?,?,?,?,?,?)",
            (v["id"], v["usuario_id"], v["patente"], id_modelo(con, v["tipo"], v["marca"], v["modelo"]),
             id_de(con, "colores", v["color"]), (v["credencial"] or "").strip() or None if v["discapacidad"] else None,
             v["activo"]))

    for e in con.execute("SELECT * FROM estacionamientos_viejo").fetchall():
        # Se busca el vehículo por la patente; si no quedó registrada, el que el conductor tenía activo
        veh = con.execute(
            "SELECT id FROM vehiculos WHERE usuario_id = ? ORDER BY (patente = ?) DESC, activo DESC, id LIMIT 1",
            (e["usuario_id"], e["patente"] or ""),
        ).fetchone()
        if veh:
            con.execute("INSERT INTO estacionamientos (id, vehiculo_id, lugar_id, inicio, fin) VALUES (?,?,?,?,?)",
                        (e["id"], veh[0], e["lugar_id"], e["inicio"], e["fin"]))

    for p in con.execute("SELECT * FROM puntos_viejo").fetchall():
        con.execute("INSERT OR IGNORE INTO motivos_puntos (descripcion, cantidad) VALUES (?,?)", (p["motivo"], p["cantidad"]))
        con.execute("INSERT INTO puntos (id, usuario_id, motivo_id, creado) "
                    "SELECT ?, ?, id, ? FROM motivos_puntos WHERE descripcion = ?",
                    (p["id"], p["usuario_id"], p["creado"], p["motivo"]))

    for t in viejas:
        con.execute(f"DROP TABLE {t}_viejo")
    problemas = con.execute("PRAGMA foreign_key_check").fetchall()
    if problemas:
        con.rollback()
        raise RuntimeError(f"La migración dejó referencias rotas: {[tuple(p) for p in problemas]}")
    con.commit()
    con.execute("PRAGMA foreign_keys = ON")
    return True


def inicializar():
    con = conectar()
    migrar(con)
    con.executescript(ESQUEMA)
    sembrar_catalogo(con)
    if con.execute("SELECT COUNT(*) FROM lugares").fetchone()[0] == 0:
        for i, (calle, lat, lon, libre) in enumerate(leer_semilla("lugares_semilla.json")):
            con.execute("INSERT INTO lugares (id, calle_id, lat, lon, libre) VALUES (?,?,?,?,?)",
                        (i + 1, id_de(con, "calles", calle), lat, lon, libre))
    # Usuarios de prueba (ver README.md)
    if not con.execute("SELECT 1 FROM usuarios WHERE email='inspector@merlo.gob.ar'").fetchone():
        con.execute(
            "INSERT INTO usuarios (nombre,apellido,email,celular,pass_hash,rol,acepta_terminos) VALUES (?,?,?,?,?,?,1)",
            ("Inspector", "Municipal", "inspector@merlo.gob.ar", "1100000000", hash_password("Inspector2026"), "inspector"),
        )
    # Conductor de demostración, con dos vehículos, para probar la app sin registrarse (ver README.md)
    if not con.execute("SELECT 1 FROM usuarios WHERE email='demo@smartparking.com'").fetchone():
        uid = con.execute(
            "INSERT INTO usuarios (nombre,apellido,email,celular,pass_hash,rol,acepta_terminos) VALUES (?,?,?,?,?,?,1)",
            ("Demo", "Conductor", "demo@smartparking.com", "1122334455", hash_password("Demo#2026"), "conductor"),
        ).lastrowid
        for patente, tipo, marca, modelo, color, activo in [("AE123BC", "Auto", "Volkswagen", "Gol Trend", "Gris plata", 1),
                                                            ("A123BCD", "Moto", "Honda", "Wave", "Rojo", 0)]:
            con.execute("INSERT INTO vehiculos (usuario_id, patente, modelo_id, color_id, activo) VALUES (?,?,?,?,?)",
                        (uid, patente, id_modelo(con, tipo, marca, modelo), id_de(con, "colores", color), activo))
        sumar_puntos(con, uid, "Bono de bienvenida")
    con.commit()
    con.close()
    catalogo.cache_clear()
