"""TCMB reel efektif döviz kuru (2026-12-27) → data/raw/tr_reer_tcmb.csv (month, cpi, ppi; 2025 = 100, 1994-01'den).

TCMB'nin REER sayfasından "Data - <ay>" alt sayfasına, oradan CPI.xlsx ve Domestic-PPI.xlsx dosyalarına gider.
Site yalnız ÜFE bazlı seriyi gösterir; TÜFE bazlı seri BIS ile karşılaştırma içindir.

Çalıştırma:  python scripts/fetch_tr_reer.py    sonra  python scripts/build_data.py
"""
from __future__ import annotations

import datetime as dt
import html
import io
import re

import openpyxl
import pandas as pd

from fetch_macro import RAW, UA, get

HOST = "https://www.tcmb.gov.tr"
PAGE = HOST + "/wps/wcm/connect/EN/TCMB+EN/Main+Menu/Statistics/Exchange+Rates/Real+Effective+Exchange+Rates"


def links(url: str, pat: str) -> list[str]:
    t = get(url, UA).decode("utf-8", "ignore")
    return [HOST + html.unescape(x) for x in re.findall(r'href="(/wps/wcm/connect/[^"]*' + pat + r'[^"]*)"', t)]


def series(url: str, title: str) -> pd.Series:
    rows = list(openpyxl.load_workbook(io.BytesIO(get(url, UA)), data_only=True).worksheets[0].iter_rows(values_only=True))
    if not str(rows[0][1]).strip().startswith(title):
        raise SystemExit(f"beklenmeyen başlık: {rows[0][1]!r}")
    return pd.Series({r[0].strftime("%Y-%m"): float(r[1]) for r in rows if isinstance(r[0], dt.datetime) and isinstance(r[1], (int, float))})


if __name__ == "__main__":
    data = links(PAGE, r"/Real\+Effective\+Exchange\+Rates/Data")[0]
    d = pd.DataFrame({"cpi": series(links(data, r"/CPI\.xlsx")[0], "CPI Based REER"),
                      "ppi": series(links(data, r"/Domestic-PPI\.xlsx")[0], "Domestic-PPI Based REER")}).sort_index()
    d.rename_axis("month").to_csv(RAW / "tr_reer_tcmb.csv")
    print(len(d), d.index[0], d.index[-1], d.iloc[-1].to_dict())
