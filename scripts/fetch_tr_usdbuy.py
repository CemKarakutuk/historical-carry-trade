#!/usr/bin/env python3
"""TCMB gösterge niteliğindeki USD alış kuru, net rezervin bilanço tarihlerinde -> data/raw/tr_usd_buy.csv

    python scripts/fetch_tr_usdbuy.py     sonra  python scripts/parse_evds_reserves.py <xlsx>   (certifi gerekir)

Kaynak: https://www.tcmb.gov.tr/kurlar/YYYYAA/GGAAYYYY.xml, dosyanın tarihi kurun belirlendiği gündür (15:30).
2019 sonrası aynı kur günlük sitenin rezerv dosyasındadır (usd_buy).
Tatil günlerinde önceki son kur alınır. 2005 öncesi değerler yeni TL'ye çevrilir (1.000.000 TL = 1 YTL).
"""
import io
import re
import ssl
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import certifi
import pandas as pd

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
CTX = ssl.create_default_context(cafile=certifi.where())
DAILY = "https://raw.githubusercontent.com/CemKarakutuk/try-unhedged-carry/main/data/reserves.csv"
UA = {"User-Agent": "dezenflasyon-carry-data/1.0"}


def buy(day):
    url = f"https://www.tcmb.gov.tr/kurlar/{day:%Y%m}/{day:%d%m%Y}.xml"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60, context=CTX) as r:
            t = r.read().decode("latin-1")
    except urllib.error.HTTPError as e:
        if e.code == 404:                      # o gün kur belirlenmemiş
            return None
        raise
    m = re.search(r'Kod="USD".*?<ForexBuying>([\d.]+)</ForexBuying>', t, re.S)
    if not m:
        return None
    v = float(m.group(1))
    return v / 1e6 if day.year < 2005 else v


def at(day):
    for back in range(12):
        v = buy(day - pd.Timedelta(days=back))
        if v:
            return v
    return None


def main():
    d = pd.read_csv(RAW / "tr_reserves_evds.csv", parse_dates=["date"])
    out = RAW / "tr_usd_buy.csv"
    have = dict(pd.read_csv(out).values) if out.exists() else {}
    w = pd.read_csv(io.BytesIO(urllib.request.urlopen(DAILY, timeout=60, context=CTX).read())).dropna(subset=["usd_buy"])
    have.update(zip(w.date, w.usd_buy.round(6)))
    todo = [x for x in d[d.nir_ktl.notna()].date if f"{x:%Y-%m-%d}" not in have and x.year < 2019]
    for a in range(0, len(todo), 100):
        part = todo[a:a + 100]
        with ThreadPoolExecutor(4) as ex:
            have.update({f"{x:%Y-%m-%d}": v for x, v in zip(part, ex.map(at, part)) if v})
        pd.DataFrame(sorted(have.items()), columns=["date", "usd_buy"]).to_csv(out, index=False)
        print(a + len(part), "/", len(todo), flush=True)


if __name__ == "__main__":
    main()
