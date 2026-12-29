"""Lee las épicas de Jira, cifra los datos y arma la página en la carpeta "sitio".

Los datos nunca se guardan sin cifrar y nunca se imprimen en el registro,
porque en un repositorio público cualquiera puede leer ese registro.
"""
import base64
import json
import os
import re
import shutil
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

BASE = os.environ.get("JIRA_BASE", "https://tecdemonterrey.atlassian.net").rstrip("/")
END_DATE = "customfield_10200"
ITERACIONES = 600_000
LARGO_MINIMO = 14

# Letras de la clave del espacio -> línea de producto (nombres de Jira Goals)
LINEAS = {
    "UGSU": "Gestión de la universidad",
    "UATR": "Atracción",
    "UGAB": "Gestión de Aprendizaje y EdTech",
    "UGST": "Gestión del estudiante",
    "UIN": "Innovación y Acompañamiento",
    "UAI": "Inteligencia Artificial",
    "USKC": "Skilling Center y Empresas",
}
# Clave del espacio -> producto. Para agregar un producto, agrega aquí su renglón.
PRODUCTOS = {
    "UGSU01": "Campus del Futuro",
    "UATR01": "Captación Adultos y Jovenes",
    "UATR02": "Marketing",
    "UGAB01": "Servicios al Docente",
    "UGAB02": "Gestión del Aprendizaje",
    "UGAB03": "Fabrica de contenidos",
    "UGST01": "Gestión Académica",
    "UGST02": "Servicios al Estudiante",
    "UGST03": "Gestión de la Cuenta",
    "UIN01": "Acompañamiento",
    "UIN02": "Propósito de Vida",
    "UIN03": "Planner +",
    "UAI01": "Servicios de IA",
    "USKC01": "Skilling Center",
    "USKC02": "Empresas",
}
# Dato del tablero -> nombre del campo en Jira. Se busca por nombre, no hace falta su ID.
CAMPOS = {
    "trim": "Trimestre comprometido",
    "tipo": "Tipo de inversión",
    "plan": "Inversión planeada MXN",
    "eje": "Inversión ejercida MXN",
    "proy": "Valor proyectado MXN",
    "lib": "Valor liberado MXN",
    "hrs": "Horas ahorradas",
    "flex": "Flex Capacity MXN",
    "fin": "Validado por Finanzas",
}
NUMERICOS = {"plan", "eje", "proy", "lib", "hrs", "flex"}


def salir(mensaje):
    sys.exit(f"ERROR: {mensaje}")


def secreto(nombre):
    valor = os.environ.get(nombre, "").strip()
    if not valor:
        salir(f"falta el secreto {nombre} en Settings > Secrets and variables > Actions.")
    return valor


def pedir(sesion, metodo, ruta, **kw):
    """Llama a Jira. Reintenta si está saturado; nunca imprime la respuesta."""
    for intento in range(5):
        try:
            r = sesion.request(metodo, BASE + ruta, timeout=60, **kw)
        except requests.RequestException as e:
            if intento == 4:
                salir(f"no hubo conexión con Jira ({type(e).__name__}).")
            time.sleep(2 ** intento)
            continue
        if r.status_code in (429, 500, 502, 503, 504) and intento < 4:
            espera = r.headers.get("Retry-After", "")
            time.sleep(min(int(espera), 60) if espera.isdigit() else 2 ** intento)
            continue
        if r.status_code in (401, 403):
            salir(f"Jira rechazó el acceso ({r.status_code}). Revisa JIRAM y JAT, o si el token venció.")
        if not r.ok:
            salir(f"Jira respondió {r.status_code} en {ruta.split('?')[0]}.")
        return r.json()
    salir("Jira no respondió después de varios intentos.")


def normal(texto):
    return re.sub(r"\s+", " ", str(texto or "")).strip().casefold()


def buscar_campos(sesion):
    """Regresa {dato: [ids]}. Puede haber varios campos con el mismo nombre."""
    por_nombre = {}
    for c in pedir(sesion, "GET", "/rest/api/3/field"):
        por_nombre.setdefault(normal(c.get("name")), []).append(c["id"])
    return {k: por_nombre.get(normal(n), []) for k, n in CAMPOS.items()}


def buscar_epicas(sesion, ids_campos):
    tipos = [t["id"] for t in pedir(sesion, "GET", "/rest/api/3/issuetype") if t.get("hierarchyLevel") == 1]
    if not tipos:
        salir("esta cuenta no ve ningún tipo de issue Épica.")
    visibles, inicio = [], 0
    while True:
        p = pedir(sesion, "GET", f"/rest/api/3/project/search?startAt={inicio}&maxResults=50&"
                  + "&".join(f"keys={k}" for k in PRODUCTOS))
        visibles += [x["key"] for x in p.get("values", []) if x["key"] in PRODUCTOS]
        if p.get("isLast", True) or not p.get("values"):
            break
        inicio += len(p["values"])
    faltan = sorted(set(PRODUCTOS) - set(visibles))
    if faltan:
        print(f"AVISO: esta cuenta no ve estos espacios: {', '.join(faltan)}")
    if not visibles:
        salir("esta cuenta no ve ninguno de los espacios.")

    cuerpo = {
        "jql": f"project in ({', '.join(visibles)}) AND issuetype in ({', '.join(tipos)}) ORDER BY key",
        "maxResults": 100,
        "fields": ["summary", "status", "project", "duedate", END_DATE] + sorted({i for l in ids_campos.values() for i in l}),
    }
    epicas = []
    while True:
        r = pedir(sesion, "POST", "/rest/api/3/search/jql", json=cuerpo)
        epicas += r.get("issues", [])
        if not r.get("nextPageToken"):
            return epicas, faltan
        cuerpo["nextPageToken"] = r["nextPageToken"]


def texto(v):
    if isinstance(v, dict):
        v = v.get("value") or v.get("name")
    elif isinstance(v, list):
        return texto(v[0]) if v else None
    return str(v).strip() if v not in (None, "") else None


def numero(v):
    if isinstance(v, bool) or v in (None, ""):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def trimestre_de_fecha(iso):
    """El año operativo va de agosto a julio: ago a oct es Q1."""
    if not iso:
        return None, None
    a, m = int(iso[:4]), int(iso[5:7])
    return f"Q{((m - 8) % 12) // 3 + 1}", (a + 1 if m >= 8 else a) % 100


def convertir(issue, ids_campos):
    f = issue["fields"]
    clave = f["project"]["key"]

    def valor(dato):
        leer = numero if dato in NUMERICOS else texto
        for i in ids_campos[dato]:
            v = leer(f.get(i))
            if v is not None:
                return v
        return None

    fin = (texto(f.get(END_DATE)) or f.get("duedate") or "")[:10] or None
    if fin and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", fin):
        fin = None
    q, fy = trimestre_de_fecha(fin)
    m = re.search(r"Q([1-4]).*?FY\s*(?:20)?(\d{2})", valor("trim") or "", re.I)
    if m:
        q, fy = f"Q{m[1]}", int(m[2])
    st = f.get("status") or {}
    nombre = st.get("name", "")
    cat = (st.get("statusCategory") or {}).get("key", "new")
    if "cancel" in nombre.casefold():
        cat = "cancel"
    e = {"k": issue["key"], "n": f.get("summary") or issue["key"], "p": PRODUCTOS[clave],
         "l": LINEAS[clave.rstrip("0123456789")], "q": q, "fy": fy, "st": nombre, "cat": cat, "end": fin}
    for dato in ("tipo", "plan", "eje", "proy", "lib", "hrs", "flex"):
        e[dato] = valor(dato)
    fin_ok = valor("fin")
    e["fin"] = None if fin_ok is None else normal(fin_ok) in ("sí", "si", "yes")
    e["trim"] = valor("trim")
    return e


def leer_metas():
    """Datos que no están en Jira. Es opcional: sin él, el tablero dice Pendiente."""
    crudo = os.environ.get("METAS", "").strip()
    if not crudo:
        return {}
    try:
        d = json.loads(crudo)
    except ValueError:
        salir("el secreto METAS no tiene el formato correcto. Copia el ejemplo del LEEME.")
    if not isinstance(d, dict):
        salir("el secreto METAS no tiene el formato correcto. Copia el ejemplo del LEEME.")
    return {k: numero(d.get(k)) for k in ("cumplimiento", "admitidos", "tipo_cambio")}


def cifrar(datos, clave):
    sal, iv = os.urandom(16), os.urandom(12)
    llave = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=ITERACIONES).derive(clave.encode())
    b64 = lambda b: base64.b64encode(b).decode()
    plano = json.dumps(datos, ensure_ascii=False, separators=(",", ":")).encode()
    return {"v": 1, "it": ITERACIONES, "sal": b64(sal), "iv": b64(iv), "datos": b64(AESGCM(llave).encrypt(iv, plano, None))}


def main():
    clave = secreto("CLAVE_TABLERO")
    if len(clave) < LARGO_MINIMO:
        salir(f"CLAVE_TABLERO debe tener al menos {LARGO_MINIMO} caracteres.")
    sesion = requests.Session()
    sesion.auth = (secreto("JIRAM"), secreto("JAT"))
    sesion.headers["Accept"] = "application/json"

    metas = leer_metas()
    ids = buscar_campos(sesion)
    sin_crear = [CAMPOS[k] for k, v in ids.items() if not v]
    if sin_crear:
        print(f"AVISO: Jira todavía no tiene estos campos: {', '.join(sin_crear)}")
    issues, faltan = buscar_epicas(sesion, ids)
    if not issues:
        salir("no se encontró ninguna épica, así que no se publica una página vacía.")

    datos = {
        "act": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "jira": BASE,
        "productos": [{"p": n, "l": LINEAS[k.rstrip("0123456789")]} for k, n in PRODUCTOS.items()],
        "campos": [{"k": k, "n": n, "creado": bool(ids[k])} for k, n in CAMPOS.items()],
        "sinAcceso": [PRODUCTOS[k] for k in faltan],
        "metas": metas,
        "epicas": [convertir(i, ids) for i in issues],
    }
    sitio = Path(os.environ.get("SITIO", "sitio"))
    shutil.rmtree(sitio, ignore_errors=True)
    shutil.copytree(Path(__file__).parent / "web", sitio)
    (sitio / "datos.json").write_text(json.dumps(cifrar(datos, clave)))
    print(f"Listo: {len(issues)} épicas cifradas ({date.today()}).")


if __name__ == "__main__":
    main()
