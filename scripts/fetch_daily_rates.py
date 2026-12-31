"""Brezilya'nın günlük faizi ve Meksika'nın 1981 öncesi faizi.

  data/raw/br_selic_daily.csv  Brezilya Merkez Bankası, gecelik Selic, iş günü başına % (SGS 11, 1986-06'dan)
  data/raw/mxn_oecd.csv        OECD kısa vadeli faiz, Meksika (aylık, 1975-08'den)

Çalıştırma:  python scripts/fetch_daily_rates.py    sonra  python scripts/build_data.py
"""
import datetime as dt
import io
import json

import pandas as pd

from fetch_macro import RAW, UA, get

# SGS günlük seride en çok 10 yıllık pencere verir
rows, y = [], 1986
while y <= dt.date.today().year:
    rows += json.loads(get("https://api.bcb.gov.br/dados/serie/bcdata.sgs.11/dados?formato=json"
                           f"&dataInicial=01/01/{y}&dataFinal=31/12/{y + 8}", UA))
    y += 9
s = pd.DataFrame(rows)
s["date"] = pd.to_datetime(s.data, format="%d/%m/%Y").dt.strftime("%Y-%m-%d")
s.drop_duplicates("date").sort_values("date")[["date", "valor"]].rename(columns={"valor": "i"}).to_csv(RAW / "br_selic_daily.csv", index=False)

m = pd.read_csv(io.BytesIO(get("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/"
                               "MEX.M.IRSTCI......?startPeriod=1957", UA | {"Accept": "application/vnd.sdmx.data+csv"})))
m.sort_values("TIME_PERIOD").set_index("TIME_PERIOD").OBS_VALUE.rename_axis("month").rename("MXN_oecd").to_csv(RAW / "mxn_oecd.csv")
print("selic", len(s), "| MXN", len(m))
