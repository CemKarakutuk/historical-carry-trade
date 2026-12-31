"""OECD, TÜFE bazlı reel efektif döviz kuru (aylık, 2015 = 100) → data/raw/reer_oecd.csv (month, TRY, IDR, INR)

IMF endeksi olmayan üç ülkede BIS serisinden (1994) önceki yıllar için kullanılır. Kapsam 1970-01'den.
Kaynak: OECD Data Explorer, DSD_STES@DF_FINMARK, ölçü CCRE.

Çalıştırma:  python scripts/fetch_reer_oecd.py    sonra  python scripts/build_data.py
"""
import io

import pandas as pd

from fetch_macro import RAW, UA, get

AREA = {"TUR": "TRY", "IDN": "IDR", "IND": "INR"}
URL = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/"
       + "+".join(AREA) + ".M.CCRE......?startPeriod=1957")

x = pd.read_csv(io.BytesIO(get(URL, UA | {"Accept": "application/vnd.sdmx.data+csv"})))
t = x.pivot_table(index="TIME_PERIOD", columns="REF_AREA", values="OBS_VALUE").rename(columns=AREA)[list(AREA.values())]
t.rename_axis("month").rename_axis(None, axis=1).to_csv(RAW / "reer_oecd.csv")
print("reer_oecd.csv", {c: (t[c].first_valid_index(), t[c].last_valid_index()) for c in t})
