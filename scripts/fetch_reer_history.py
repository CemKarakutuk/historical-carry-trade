"""REER geçmişi için eski aylık TÜFE (2026-12-26) → data/raw/cpi_history.csv (month, ARS, UYU; düzeyler keyfi ölçekte).

IFS satırları (cpi_ifs_econstats.csv) bu iki ülkede 1980 öncesinde beş ondalığa yuvarlı, ARS 1978 öncesinde sıfır.
  UYU  INE, IPC genel endeksi, 1937-07'den (Base Octubre 2022 = 100).
  ARS  1968-01 – 1981-12. Aylık seyir: Mendoza DEIE genel TÜFE'si (datos.gob.ar, 195.1_NIVEL_GENERAL_0_0_13).
       Yıllık düzey: ulusal TÜFE'nin yıllık ortalaması (Dünya Bankası WDI arşivi 2005-04, FP.CPI.TOTL); yıllık
       ulusal / Mendoza oranı yıl ortaları arasında doğrusal (log) dağıtılır. 1982'den sonrası IFS satırından.

Çalıştırma:  python scripts/fetch_reer_history.py    sonra  python scripts/build_data.py
"""
from __future__ import annotations

import datetime as dt
import io

import numpy as np
import openpyxl
import pandas as pd

from fetch_macro import RAW, UA, get
from fetch_reserves import archive

INE = ("https://www5.ine.gub.uy/documents/Estad%C3%ADsticasecon%C3%B3micas/SERIES%20Y%20OTROS/IPC/"
       "Base%20Octubre%202022=100/IPC%20gral%20y%20variaciones_base%202022.xlsx")
MZA = "https://apis.datos.gob.ar/series/api/series/?ids=195.1_NIVEL_GENERAL_0_0_13&limit=1000&format=csv"


def uyu() -> pd.Series:
    ws = openpyxl.load_workbook(io.BytesIO(get(INE, UA)), data_only=True).worksheets[0]
    s = {r[0].strftime("%Y-%m"): float(r[1]) for r in ws.iter_rows(values_only=True)
         if isinstance(r[0], dt.datetime) and isinstance(r[1], (int, float))}
    return pd.Series(s)


def ars() -> pd.Series:
    m = pd.read_csv(io.BytesIO(get(MZA, UA)), index_col=0).iloc[:, 0].dropna()
    m.index = m.index.str[:7]
    m = m.loc["1968-01":"1983-12"]
    nat = pd.Series(archive("ARG", "FP.CPI.TOTL", "200504"))
    yr = m.groupby(m.index.str[:4].astype(int)).mean()
    k = np.log(nat.reindex(yr.index) / yr)                           # yıl ortasındaki düzeltme
    x = np.array([int(i[:4]) + (int(i[5:7]) - 0.5) / 12 for i in m.index])
    s = m * np.exp(np.interp(x, k.index.values + 0.5, k.values))
    return s.loc[:"1982-12"]


if __name__ == "__main__":
    d = pd.DataFrame({"ARS": ars(), "UYU": uyu()}).sort_index().loc["1957-01":]
    d.rename_axis("month").to_csv(RAW / "cpi_history.csv", float_format="%.9g")
    for c in d:
        s = d[c].dropna()
        print(c, len(s), s.index[0], s.index[-1])
