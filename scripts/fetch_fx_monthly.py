"""Günlük kur verisi başlamadan önceki aylar için BIS kurları ve GBP gecelik faizi.

  data/raw/fx_bis_month_end.csv   BIS WS_XRU, ay sonu (COLLECTION E), USD başına yerel para, 1957-01 – 1995-12
  data/raw/fx_bis_monthly.csv     aynı yıllar, aylık ortalama (COLLECTION A)
  data/raw/monthly_rates.csv      GBP sütunu, 1978-01'den: OECD gecelik faiz (IRSTCI), aylık ortalama

Çalıştırma: python scripts/fetch_fx_monthly.py
"""
import io
import zipfile

import pandas as pd

from fetch_macro import RAW, UA, get

AREA = {"BR": "BRL", "ZA": "ZAR", "CO": "COP", "ID": "IDR", "IN": "INR", "PL": "PLN", "IL": "ILS", "CL": "CLP", "UY": "UYU",
        "RU": "RUB", "AR": "ARS", "JP": "JPY"}


def bis() -> None:
    z = zipfile.ZipFile(io.BytesIO(get("https://data.bis.org/static/bulk/WS_XRU_csv_flat.zip", UA)))
    b = pd.read_csv(z.open(z.namelist()[0]), dtype=str, low_memory=False)
    b.columns = [c.split(":")[0].strip() for c in b.columns]
    code = lambda c: b[c].str.split(":").str[0].str.strip()
    b = b.assign(cur=code("REF_AREA").map(AREA), col=code("COLLECTION"))[code("FREQ") == "M"]
    b = b[b.cur.notna() & pd.to_numeric(b.OBS_VALUE, errors="coerce").notna()]
    for col, name, idx in (("E", "fx_bis_month_end.csv", "month"), ("A", "fx_bis_monthly.csv", "ay")):
        x = b[b["col"] == col].pivot(index="TIME_PERIOD", columns="cur", values="OBS_VALUE")["1957-01":"1995-12"]
        x.rename_axis(idx).to_csv(RAW / name)


def gbp() -> None:
    o = pd.read_csv(io.BytesIO(get("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/"
                                   "GBR.M.IRSTCI.PA._Z._Z._Z._Z.N?format=csvfile&startPeriod=1978-01", UA)), dtype=str)
    o = o.set_index("TIME_PERIOD").OBS_VALUE
    r = pd.read_csv(RAW / "monthly_rates.csv", dtype=str, keep_default_na=False)
    r["GBP"] = [o.get(d[:7], v) for d, v in zip(r.date, r.GBP)]
    r.to_csv(RAW / "monthly_rates.csv", index=False)


if __name__ == "__main__":
    bis()
    gbp()
