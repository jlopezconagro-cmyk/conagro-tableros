"""
fx_diario.py - corrida diaria del modulo "Tipo de cambio" (solo Direccion)

1. Baja DOF (SF60653) y FIX (SF43718) de Banxico.
2. Calcula el pronostico (motor de fx_backtest.py).
3. Seguimiento: conserva cada pronostico emitido y, al llegar su fecha, llena DOF real y variacion.
4. Alerta de tendencia: dolar fuera del rango dado 30 dias antes, N dias seguidos (por arriba o por abajo).
5. Frescura de datos y aviso de falla.
6. Guarda TODO en Supabase (tabla fx_tablero, solo la ve Direccion). En GitHub no se guarda ningun dato.

Secretos por variable de entorno (nunca en el codigo):
  BANXICO_TOKEN, SUPABASE_SERVICE_KEY, SMTP_USER, SMTP_PASS, ALERTA_DESTINO (correos separados por coma)
Uso:
  python fx_diario.py                 # corrida real (Supabase + correo)
  python fx_diario.py --local         # prueba: usa CSV locales y estado_local.json, no toca Supabase
  python fx_diario.py --sin-correo    # no manda correo (lo imprime)
  python fx_diario.py --sin-bajar     # no baja de Banxico (usa los CSV locales)
"""
import os, sys, json, smtplib, traceback, urllib.request, urllib.error
from email.message import EmailMessage
from datetime import date
import numpy as np
import pandas as pd
import fx_backtest as fx

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://vbpcdoplhulnwhbiaisa.supabase.co")
DIAS_ALERTA = 3
H_SEGUIMIENTO = [30, 91, 182, 365]
MAX_EDAD_DIAS = 4
LOCAL = "estado_local.json"


# ---------- almacenamiento (Supabase o archivo local) ----------
def _rest(metodo, ruta, cuerpo=None, extra=None):
    key = os.environ["SUPABASE_SERVICE_KEY"]
    h = {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}
    h.update(extra or {})
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{ruta}", method=metodo, headers=h,
                                 data=None if cuerpo is None else json.dumps(cuerpo).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Supabase HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")


def leer_estado(local):
    if local:
        return json.load(open(LOCAL, encoding="utf-8")) if os.path.exists(LOCAL) else {}
    r = _rest("GET", "fx_tablero?id=eq.1&select=datos")
    return r[0]["datos"] if r else {}


def guardar_estado(datos, local):
    if local:
        json.dump(datos, open(LOCAL, "w", encoding="utf-8"), ensure_ascii=False, default=str)
        return
    _rest("POST", "fx_tablero?on_conflict=id", [{"id": 1, "datos": datos, "actualizado": pd.Timestamp.now("UTC").isoformat()}],
          {"Prefer": "resolution=merge-duplicates,return=minimal"})


def enviar(asunto, cuerpo, sin_correo):
    destinos = [x.strip() for x in os.environ.get("ALERTA_DESTINO", "").split(",") if x.strip()]
    print(f"\n--- CORREO: {asunto}\n{cuerpo}\n---")
    user, pw = os.environ.get("SMTP_USER"), os.environ.get("SMTP_PASS")
    if sin_correo or not (user and pw and destinos):
        print("(correo NO enviado: falta SMTP_USER / SMTP_PASS / ALERTA_DESTINO, o se uso --sin-correo)")
        return
    m = EmailMessage()
    m["Subject"], m["From"], m["To"] = asunto, user, ", ".join(destinos)
    m.set_content(cuerpo)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
        s.login(user, pw)
        s.send_message(m)


# ---------- seguimiento ----------
def actualizar_seguimiento(seg, fecha_emision, tabla, s):
    for r in tabla.to_dict("records"):
        if r["dias"] in H_SEGUIMIENTO and not any(x["fecha_emision"] == fecha_emision and x["horizonte"] == r["horizonte"] for x in seg):
            seg.append({"fecha_emision": fecha_emision, "horizonte": r["horizonte"], "fecha_objetivo": r["fecha_objetivo"],
                        "minimo": r["minimo"], "pronostico": r["pronostico"], "maximo": r["maximo"],
                        "dof_real": None, "variacion": None, "dentro_rango": None})
    for x in seg:
        d = pd.Timestamp(x["fecha_objetivo"])
        if x["dof_real"] is None and d <= s.index[-1]:
            real = float(s[d])
            x["dof_real"], x["variacion"] = real, round(x["pronostico"] - real, 4)
            x["dentro_rango"] = bool(x["minimo"] <= real <= x["maximo"])
    return seg


# ---------- backtest a 30 dias del ultimo anio (para el grafico "datos pasados") ----------
def pasado_30(s, H=30, dias=365):
    ls = np.log(s.values)
    e5 = fx.errores(ls, H, 0.5)
    n = len(s)
    out = []
    for T in range(n - dias, n):
        o = T - H
        q = fx.rango_en(o, e5, H)
        deriva = (ls[o] - ls[o - fx.VENTANA_DERIVA]) / fx.VENTANA_DERIVA
        c = ls[o] + 0.5 * H * deriva
        out.append([s.index[T].date().isoformat(), round(float(s.iloc[T]), 4),
                    round(float(np.exp(c + q[0])), 4), round(float(np.exp(c)), 4), round(float(np.exp(c + q[1])), 4)])
    return out


def racha_fuera(pas):
    racha, lado = 0, None
    for f, real, mn, pr, mx in reversed(pas):
        l = "arriba" if real > mx else ("abajo" if real < mn else None)
        if l is None or (lado is not None and l != lado):
            break
        lado, racha = l, racha + 1
    return racha, lado


def correr(sin_correo, sin_bajar, local):
    args = [] if (sin_bajar or local) else ["--actualizar"]
    dof_df, fix_df = fx.cargar(args)
    s = fx.serie_diaria(dof_df)
    fix_s = fix_df.set_index("fecha")["dato"]
    tasa, _ = fx.verificar_regla(s, fix_s)
    conocidos = fx.dias_conocidos(s.index[-1], fix_s) if tasa >= fx.MIN_COINCIDENCIA else {}
    fecha, ultimo, resumen, tabla = fx.procesar(s, conocidos)

    prev = leer_estado(local)
    seg = actualizar_seguimiento(prev.get("seguimiento", []), fecha, tabla, s)
    estado_alerta = prev.get("alerta_activa")
    avisos = []

    edad = (pd.Timestamp(date.today()) - s.index[-1]).days
    if edad > MAX_EDAD_DIAS:
        avisos.append(("Dato desactualizado", f"El ultimo DOF disponible es del {fecha} (hace {edad} dias). Revisar la corrida diaria o Banxico."))

    pas = pasado_30(s)
    racha, lado = racha_fuera(pas)
    if racha >= DIAS_ALERTA and estado_alerta != lado:
        if lado == "arriba":
            avisos.append(("ALERTA: el dolar subio fuera del rango",
                           f"El DOF lleva {racha} dias seguidos POR ENCIMA del rango dado hace 30 dias (ultimo: ${ultimo:.4f}).\n"
                           "El regimen cambio y nos perjudica. Revisar si conviene adelantar pagos de deuda en dolares o cubrirse."))
        else:
            avisos.append(("Ventana a favor: el dolar bajo fuera del rango",
                           f"El DOF lleva {racha} dias seguidos POR DEBAJO del rango dado hace 30 dias (ultimo: ${ultimo:.4f}).\n"
                           "Puede ser buen momento para comprar dolares o pagar deuda en USD."))
        estado_alerta = lado
    elif racha == 0:
        estado_alerta = None

    ult = s.iloc[-366:]
    datos = {"fecha_emision": fecha, "ultimo_dof": round(float(ultimo), 4), "edad_dias": int(edad),
             "racha_fuera": int(racha), "lado": lado, "regla_coincidencia": round(float(tasa), 4),
             "hist": [[d.date().isoformat(), round(float(v), 4)] for d, v in ult.items()],
             "filas": tabla.to_dict("records"), "pasado30": pas, "seguimiento": seg,
             "resumen": resumen[resumen["dias"].isin(fx.RESUMEN)].to_dict("records"),
             "alerta_activa": prev.get("alerta_activa")}
    guardar_estado(datos, local)            # 1) primero el tablero: el correo nunca debe impedir que se actualice
    fallos = 0
    for asunto, cuerpo in avisos:           # 2) despues los avisos; si uno falla, se reintenta en la siguiente corrida
        try:
            enviar("[Conagro TC] " + asunto, cuerpo, sin_correo)
        except Exception as e:
            fallos += 1
            print(f"AVISO: no se pudo enviar el correo ({type(e).__name__}: {e}). El tablero SI se actualizo.")
    if not sin_correo and not fallos and datos["alerta_activa"] != estado_alerta:
        datos["alerta_activa"] = estado_alerta   # 3) solo si el correo salio, se marca la alerta como avisada
        guardar_estado(datos, local)
    print(f"Listo | ultimo DOF {ultimo:.4f} ({fecha}) | racha fuera: {racha} {lado or ''} | avisos: {len(avisos)}")


if __name__ == "__main__":
    a = sys.argv[1:]
    try:
        correr("--sin-correo" in a, "--sin-bajar" in a, "--local" in a)
    except BaseException:
        err = traceback.format_exc()
        print(err)
        try:
            enviar("[Conagro TC] FALLO la corrida diaria", err[-1500:], "--sin-correo" in a)
        finally:
            sys.exit(1)
