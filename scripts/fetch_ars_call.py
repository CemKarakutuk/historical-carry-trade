"""Arjantin Merkez Bankası (BCRA), peso bankalararası faizi, günlük → data/raw/ars_call_daily.csv (date, rate, volume)

Kaynak: https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/diar_cal.xls, "Serie_diaria_total": 15 güne kadar vadeli
işlemlerin tutarla ağırlıklı ortalaması (cal12, yıllık %, basit) ve tutarı (cal22). Aylık seriyle aynı vade tanımıdır.
Nisan 1991'den. İşlem olmayan iş günlerinde tutar ve faiz sıfırdır.

Çalıştırma:  python scripts/fetch_ars_call.py    sonra  python scripts/build_data.py   (xlrd gerekir)
"""
import re

import pandas as pd
import xlrd

from fetch_macro import RAW, UA, get

URL = "https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/diar_cal.xls"

s = xlrd.open_workbook(file_contents=get(URL, UA)).sheet_by_name("Serie_diaria_total")
h = next(r for r in range(60) if "cal01" in s.row_values(r))
c = {n: s.row_values(h).index(n) for n in ("fecha", "cal12", "cal22")}
rows = []
for r in range(h + 1, s.nrows):
    v = s.row_values(r)
    z = re.match(r"(\d\d)/(\d\d)/(\d{4})", str(v[c["fecha"]]))
    if z and isinstance(v[c["cal12"]], float):
        vol = v[c["cal22"]]
        rows.append((f"{z[3]}-{z[2]}-{z[1]}", round(v[c["cal12"]], 4), vol if isinstance(vol, float) else None))
t = pd.DataFrame(rows, columns=["date", "rate", "volume"]).query("date >= '1991-04-01'").sort_values("date")
t.to_csv(RAW / "ars_call_daily.csv", index=False)
print("ars_call_daily.csv", len(t), t.date.iloc[0], t.date.iloc[-1], "işlemsiz gün", int((t.rate == 0).sum()))
