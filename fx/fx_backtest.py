"""
Pronostico del tipo de cambio DOF (Banxico SF60653) a 1..30 dias, 3, 6 y 12 meses. v4

Uso:
    python fx_backtest.py              # usa los CSV si existen; si no, los baja
    python fx_backtest.py --actualizar # vuelve a bajar DOF y FIX

El token se lee de BANXICO_TOKEN o se pide al correr. Nunca se guarda.
Metodo (Econometria Aplicada I): centro = ultimo dato conocido + media deriva;
rango = percentiles 10 y 90 de los errores historicos reales, ensanchados con un
factor k calibrado por horizonte (cobertura >= 80 %).
Novedad v4: (1) el backtest toma origenes cada 6 dias, para recorrer todos los dias de la
semana; (2) se baja el FIX (SF43718): el DOF de un dia es el FIX de 2 dias habiles antes,
asi que los primeros dias ya estan publicados y no se pronostican.
"""
import os, sys, json, urllib.request, urllib.error
from datetime import date
import numpy as np
import pandas as pd

SERIE_DOF, SERIE_FIX = "SF60653", "SF43718"
CSV_DOF, CSV_FIX = "dof_historico.csv", "fix_historico.csv"
HORIZONTES = {f"{d} dia{'s' if d > 1 else ''}": d for d in range(1, 31)}
HORIZONTES.update({"3 meses": 91, "6 meses": 182, "12 meses": 365})
RESUMEN = [1, 2, 3, 7, 14, 30, 91, 182, 365]
VENTANA_DERIVA = 3650
LOOKBACK_ERRORES = 5475
PASO = 6                      # coprimo con 7: los origenes recorren todos los dias de la semana
P_BAJO, P_ALTO = 10, 90
INICIO_EVAL = "2012-01-01"
K_GRID = np.arange(1.0, 3.001, 0.05)
DIAS_ES = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]
MIN_COINCIDENCIA = 0.98       # si la regla del DOF no se cumple al menos asi, no se usan dias "conocidos"


def bajar_historico(token, desde="2002-01-01"):
    url = (f"https://www.banxico.org.mx/SieAPIRest/service/v1/series/{SERIE_DOF},{SERIE_FIX}"
           f"/datos/{desde}/{date.today().isoformat()}")
    req = urllib.request.Request(url, headers={"Bmx-Token": token, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")
    out = {}
    for s in data["bmx"]["series"]:
        df = pd.DataFrame(s["datos"])
        df["fecha"] = pd.to_datetime(df["fecha"], format="%d/%m/%Y")
        df["dato"] = pd.to_numeric(df["dato"], errors="coerce")
        out[s["idSerie"]] = df.dropna().sort_values("fecha")[["fecha", "dato"]]
    out[SERIE_DOF].to_csv(CSV_DOF, index=False)
    out[SERIE_FIX].to_csv(CSV_FIX, index=False)
    return out[SERIE_DOF], out[SERIE_FIX]


def cargar(args):
    if os.path.exists(CSV_DOF) and os.path.exists(CSV_FIX) and "--actualizar" not in args:
        return (pd.read_csv(CSV_DOF, parse_dates=["fecha"]), pd.read_csv(CSV_FIX, parse_dates=["fecha"]))
    token = (os.environ.get("BANXICO_TOKEN") or input("Token de Banxico: ")).strip()
    return bajar_historico(token)


def serie_diaria(df):
    s = df.set_index("fecha")["dato"]
    s = s[~s.index.duplicated(keep="last")]
    return s.reindex(pd.date_range(s.index.min(), s.index.max(), freq="D")).ffill()


# ---------- regla DOF = FIX de 2 dias habiles antes ----------
def valor_regla(d, calendario, fix):
    """DOF(d): p = ultimo dia habil < d ; q = dia habil anterior a p ; valor = FIX(q). None si FIX(q) no existe."""
    idx = calendario.searchsorted(d, side="left") - 1
    if idx < 1:
        return None
    q = calendario[idx - 1]
    return fix.get(q)


def verificar_regla(dof_d, fix_s):
    fix = fix_s.to_dict()
    cal = pd.DatetimeIndex(sorted(fix))
    ok = tot = 0
    for d, v in dof_d.items():
        if d < cal[2]:
            continue
        r = valor_regla(d, cal, fix)
        if r is None:
            continue
        tot += 1
        ok += abs(r - v) < 1e-4
    return ok / max(tot, 1), tot


def dias_conocidos(ultimo_dof, fix_s, maxdias=30):
    """Dias futuros (> ultimo DOF) cuyo valor DOF ya se conoce por la regla."""
    fix = fix_s.to_dict()
    ult_fix = max(fix)
    cal = pd.DatetimeIndex(sorted(set(fix) | set(pd.bdate_range(ult_fix + pd.Timedelta(days=1),
                                                                ult_fix + pd.Timedelta(days=60)))))
    conocidos = {}
    for k in range(1, maxdias + 1):
        d = ultimo_dof + pd.Timedelta(days=k)
        v = valor_regla(d, cal, fix)
        if v is None:
            break
        conocidos[k] = v
    return conocidos


# ---------- modelo ----------
def errores(ls, h, w):
    n = len(ls)
    e = np.full(n, np.nan)
    i = np.arange(VENTANA_DERIVA, n - h)
    deriva = (ls[i] - ls[i - VENTANA_DERIVA]) / VENTANA_DERIVA
    e[i] = ls[i + h] - (ls[i] + w * h * deriva)
    return e


def rango_en(i, e, h):
    hasta = i - h
    m = e[max(0, hasta - LOOKBACK_ERRORES):hasta + 1:PASO]
    m = m[~np.isnan(m)]
    if len(m) < 60:
        return None
    return np.percentile(m, [P_BAJO, P_ALTO])


def k_auto(e, h, origenes):
    datos = []
    for i in origenes:
        q = rango_en(i, e, h)
        if q is not None and not np.isnan(e[i]):
            datos.append((e[i], q[0], q[1]))
    a = np.array(datos)
    cob = 0
    for k in K_GRID:
        cob = 100 * np.mean((k * a[:, 1] <= a[:, 0]) & (a[:, 0] <= k * a[:, 2]))
        if cob >= 80:
            return float(k), cob, len(a)
    return float(K_GRID[-1]), cob, len(a)


def procesar(s, conocidos):
    ls = np.log(s.values)
    n = len(ls)
    i0 = max(int(np.searchsorted(s.index, pd.Timestamp(INICIO_EVAL))), VENTANA_DERIVA)
    ultimo = s.index[-1]
    deriva = (ls[-1] - ls[-1 - VENTANA_DERIVA]) / VENTANA_DERIVA
    ancla = conocidos[max(conocidos)] if conocidos else float(s.iloc[-1])
    k_ancla = max(conocidos) if conocidos else 0
    resumen, filas = [], []
    for nombre, h in HORIZONTES.items():
        e0, e5, e1 = errores(ls, h, 0.0), errores(ls, h, 0.5), errores(ls, h, 1.0)
        origenes = list(range(i0, n - h, PASO))
        k, cob, nok = k_auto(e5, h, origenes)
        sel = [i for i in origenes if not np.isnan(e5[i])]
        mae = lambda e: 100 * np.mean(np.abs(np.exp(e[sel]) - 1))
        resumen.append({"horizonte": nombre, "dias": h, "origenes": nok, "k": round(k, 2),
                        "cobertura %": round(cob, 1), "MAE % ingenuo": round(mae(e0), 2),
                        "MAE % combinacion": round(mae(e5), 2), "MAE % deriva completa": round(mae(e1), 2)})
        f = ultimo + pd.Timedelta(days=h)
        base = {"horizonte": nombre, "dias": h, "fecha_objetivo": f.date().isoformat(), "dia": DIAS_ES[f.weekday()]}
        if h in conocidos:
            v = round(float(conocidos[h]), 4)
            filas.append({**base, "minimo": v, "pronostico": v, "maximo": v, "conocido": True})
        else:
            q = rango_en(n - 1, e5, h) * k
            centro = np.log(ancla) + 0.5 * max(h - k_ancla, 0) * deriva
            filas.append({**base, "minimo": round(float(np.exp(centro + q[0])), 4),
                          "pronostico": round(float(np.exp(centro)), 4),
                          "maximo": round(float(np.exp(centro + q[1])), 4), "conocido": False})
    return ultimo.date().isoformat(), float(s.iloc[-1]), pd.DataFrame(resumen), pd.DataFrame(filas)


if __name__ == "__main__":
    dof_df, fix_df = cargar(sys.argv[1:])
    s = serie_diaria(dof_df)
    fix_s = fix_df.set_index("fecha")["dato"]
    print(f"Historial DOF: {s.index.min().date()} a {s.index.max().date()} ({len(s)} dias); "
          f"FIX hasta {fix_s.index.max().date()}")
    tasa, tot = verificar_regla(s, fix_s)
    print(f"Regla 'DOF = FIX de 2 dias habiles antes': coincide en {100 * tasa:.1f} % de {tot} fechas")
    conocidos = dias_conocidos(s.index[-1], fix_s) if tasa >= MIN_COINCIDENCIA else {}
    if not conocidos:
        print("AVISO: la regla no se cumple lo suficiente; no se marcan dias como conocidos.")
    fecha, ultimo, resumen, tabla = procesar(s, conocidos)
    pd.set_option("display.width", 220)
    print(f"\n== Backtest desde {INICIO_EVAL} (k = factor de ensanche; errores en % del TC) ==")
    print(resumen[resumen["dias"].isin(RESUMEN)].to_string(index=False))
    print(f"\n== Pronostico con datos al {fecha} (ultimo DOF = {ultimo:.4f}) ==")
    print(tabla.drop(columns="dias").to_string(index=False))
    with open("pronostico_hoy.json", "w", encoding="utf-8") as f:
        json.dump({"fecha_emision": fecha, "ultimo_dof": ultimo, "regla_coincidencia": round(tasa, 4),
                   "filas": tabla.to_dict("records"), "resumen": resumen.to_dict("records")},
                  f, ensure_ascii=False, indent=1)
    resumen.to_csv("backtest_resumen.csv", index=False)
    print("\nGuardado: pronostico_hoy.json y backtest_resumen.csv")
