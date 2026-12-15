"""Validaciones del lado del servidor.

Son las mismas reglas que valida la página en el navegador (static/validaciones.js),
pero el servidor las vuelve a revisar porque los datos del navegador se pueden falsear.
Cada función devuelve un diccionario {campo: mensaje}. Si está vacío, no hay errores.
"""
import re
import unicodedata

from .db import catalogo  # marcas y modelos por tipo de vehículo, guardados en la base

TIPOS = ["Auto", "Camioneta", "Moto"]

LETRAS = "A-Za-zÁÉÍÓÚÜÑáéíóúüñ"
RE_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$")
# Solo letras, con un espacio entre palabras: "María José", "de la Fuente"
RE_NOMBRE = re.compile(rf"^[{LETRAS}]+( [{LETRAS}]+)*$")
# Palabras que van en minúscula dentro de un nombre o apellido
PARTICULAS = {"de", "del", "la", "las", "los", "y", "da", "di", "van", "von"}
RE_COLOR = re.compile(rf"^[{LETRAS}]+( [{LETRAS}]+)*$")


def clave(texto: str) -> str:
    """Normaliza para comparar: sin tildes, sin mayúsculas, sin espacios ni guiones. 'Citroën C-Elysée' -> 'citroencelysee'."""
    t = unicodedata.normalize("NFD", texto or "")
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]", "", t.lower())


def buscar_marca(tipo: str, marca: str):
    """Devuelve el nombre oficial de la marca dentro del tipo, o None."""
    k = clave(marca)
    return next((m for m in catalogo().get(tipo, {}) if clave(m) == k), None)


def buscar_modelo(tipo: str, marca: str, modelo: str):
    """Devuelve el nombre oficial del modelo si pertenece a esa marca, o None."""
    k = clave(modelo)
    return next((m for m in catalogo().get(tipo, {}).get(marca, []) if clave(m) == k), None)


def limpiar_patente(texto: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (texto or "").upper())


def formato_patente(patente: str, tipo: str):
    """Devuelve 'mercosur', 'anterior' o None si la patente no es válida."""
    p = limpiar_patente(patente)
    if tipo == "Moto":
        if re.fullmatch(r"[A-Z][0-9]{3}[A-Z]{3}", p):
            return "mercosur"  # A 123 BCD
        if re.fullmatch(r"[0-9]{3}[A-Z]{3}", p):
            return "anterior"  # 123 ABC
    else:
        if re.fullmatch(r"[A-Z]{2}[0-9]{3}[A-Z]{2}", p):
            return "mercosur"  # AA 123 BB
        if re.fullmatch(r"[A-Z]{3}[0-9]{3}", p):
            return "anterior"  # ABC 123
    return None


def limpiar_celular(texto: str) -> str:
    """Deja solo los dígitos y saca el prefijo internacional 54 9 si lo tiene."""
    d = re.sub(r"\D", "", texto or "")
    if d.startswith("549") and len(d) == 13:
        d = d[3:]
    return d


def limpiar_texto(texto: str) -> str:
    """Saca espacios de más: '  maría   josé ' -> 'maría josé'."""
    return " ".join((texto or "").split())


def formatear_nombre(texto: str) -> str:
    """Primera letra de cada palabra en mayúscula, salvo partículas: 'maría JOSÉ de la fuente' -> 'María José de la Fuente'."""
    palabras = limpiar_texto(texto).lower().split(" ")
    return " ".join(p if i > 0 and p in PARTICULAS else p[:1].upper() + p[1:] for i, p in enumerate(palabras))


def faltantes_password(p: str) -> list:
    """Lista lo que le falta a la contraseña. Vacía si cumple todo."""
    f = []
    if len(p) < 8:
        f.append("al menos 8 caracteres")
    if not re.search(r"[a-záéíóúüñ]", p):
        f.append("una minúscula")
    if not re.search(r"[A-ZÁÉÍÓÚÜÑ]", p):
        f.append("una mayúscula")
    if not re.search(r"[0-9]", p):
        f.append("un número")
    if not re.search(rf"[^{LETRAS}0-9\s]", p):
        f.append("un símbolo (por ej. ! @ # $ % & * ?)")
    return f


def validar_nombre(texto: str, campo: str) -> str:
    """Valida nombre o apellido. Devuelve el mensaje de error o '' si está bien."""
    n = limpiar_texto(texto)
    if not n:
        return f"Ingresá tu {campo}."
    if len(n) < 3 or len(n) > 30:
        return f"El {campo} tiene que tener entre 3 y 30 letras."
    if not RE_NOMBRE.match(n):
        return f"El {campo} solo puede tener letras (sin números ni símbolos)."
    return ""


def validar_registro(nombre, apellido, email, celular, password, acepta) -> dict:
    e = {}
    for campo, valor in (("nombre", nombre), ("apellido", apellido)):
        msg = validar_nombre(valor, campo)
        if msg:
            e[campo] = msg

    m = (email or "").strip()
    if not m:
        e["email"] = "Ingresá tu email."
    elif len(m) > 100 or not RE_EMAIL.match(m):
        e["email"] = "El email no es válido. Ej.: tu@email.com"

    c = limpiar_celular(celular)
    if not c:
        e["celular"] = "Ingresá tu celular."
    elif len(c) != 10:
        e["celular"] = "Debe tener 10 números con el código de área. Ej.: 11 1234-5678"
    elif c.startswith("0") or c.startswith("15"):
        e["celular"] = "Escribilo sin el 0 ni el 15. Ej.: 11 1234-5678"

    p = password or ""
    falta = faltantes_password(p)
    if len(p) > 64:
        e["password"] = "Máximo 64 caracteres."
    elif falta:
        e["password"] = "A la contraseña le falta: " + ", ".join(falta) + "."

    if acepta is not True:
        e["acepta"] = "Tenés que aceptar los términos para crear la cuenta."
    return e


def validar_password_nueva(codigo, password, password2) -> dict:
    """Para "Olvidé mi contraseña": código de 6 números y contraseña nueva con las mismas reglas del registro."""
    e = {}
    if not re.fullmatch(r"[0-9]{6}", (codigo or "").strip()):
        e["codigo"] = "El código tiene 6 números."
    p = password or ""
    falta = faltantes_password(p)
    if len(p) > 64:
        e["password"] = "Máximo 64 caracteres."
    elif falta:
        e["password"] = "A la contraseña le falta: " + ", ".join(falta) + "."
    if not password2:
        e["password2"] = "Repetí la contraseña."
    elif password2 != p:
        e["password2"] = "Las contraseñas no coinciden."
    return e


def validar_vehiculo(patente, tipo, marca, modelo, color, discapacidad, credencial) -> dict:
    e = {}
    if tipo not in TIPOS:
        e["tipo"] = "Elegí el tipo de vehículo."
    if not limpiar_patente(patente):
        e["patente"] = "Ingresá la patente."
    elif tipo in TIPOS and not formato_patente(patente, tipo):
        ej = "A 123 BCD o 123 ABC" if tipo == "Moto" else "AA 123 BB o ABC 123"
        e["patente"] = f"Patente inválida. Formato: {ej}"

    marca_ok = None
    if not clave(marca):
        e["marca"] = "Ingresá la marca."
    elif tipo in TIPOS:
        marca_ok = buscar_marca(tipo, marca)
        if not marca_ok:
            otro = next((t for t in TIPOS if buscar_marca(t, marca)), None)
            e["marca"] = (f"Esa marca no figura para {tipo.lower()}. Revisá el tipo de vehículo." if otro
                          else "No encontramos esa marca. Elegila de la lista.")

    if not clave(modelo):
        e["modelo"] = "Ingresá el modelo."
    elif marca_ok and not buscar_modelo(tipo, marca_ok, modelo):
        e["modelo"] = f"Ese modelo no corresponde a {marca_ok}. Elegilo de la lista."

    co = limpiar_texto(color)
    if not co:
        e["color"] = "Ingresá el color."
    elif len(co) < 3 or len(co) > 20 or not RE_COLOR.match(co):
        e["color"] = "Escribí el color con letras (entre 3 y 20). Ej.: Gris plata"

    if discapacidad is True:
        cr = (credencial or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9-]{5,15}", cr) or not re.search(r"[0-9]", cr):
            e["credencial"] = "Si marcás la credencial de discapacidad, ingresá su número (5 a 15 letras o números)."
    return e


def validar_login(email, password) -> dict:
    e = {}
    if not (email or "").strip():
        e["email"] = "Ingresá tu email."
    if not password:
        e["password"] = "Ingresá tu contraseña."
    return e
