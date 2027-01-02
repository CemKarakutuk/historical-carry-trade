"""TRY gecelik faizleri, günlük: data/raw/tr_on_rates.csv ve data/raw/tr_tlref.csv.

  tr_on_rates.csv  date, borrow, lend   TCMB gecelik borç alma ve verme faizleri, yürürlük tarihiyle (2002-02-20'den).
                   Kaynak: TCMB "Merkez Bankası Faiz Oranları", Gecelik (O/N) tablosu.
  tr_tlref.csv     date, tlref, source  TLREF, yıllık % (2019-01-02'den). Kaynak: EVDS TP.BISTTLREF.ORAN (try-unhedged-carry deposu);
                   EVDS'nin boş bıraktığı 24 iş günü Borsa İstanbul'dan.

Elle indirilen kapanmış EVDS serileri (bu betik yazmaz), iş günleri, yıllık %, basit:
  tr_interbank_daily.csv   bankalararası para piyasası, gecelik, ağırlıklı ortalama, 1990-01-02 – 2002-02-19 (TP.PY.P06.ON)
  tr_bist_repo_daily.csv   BIST bankalararası gecelik repo, ağırlıklı ortalama, 2011-01-07 – 2018-12-31 (TP.AOFO, arşiv)

Çalıştırma:  python scripts/fetch_try_rates.py    sonra  python scripts/build_data.py   (certifi gerekir)
"""
from __future__ import annotations

import csv
import html
import io
import re
import ssl
import urllib.request
from datetime import datetime
from pathlib import Path

import certifi

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
CTX = ssl.create_default_context(cafile=certifi.where())
UA = {"User-Agent": "dezenflasyon-carry-data/1.0"}
ON_URL = ("https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Temel+Faaliyetler/Para+Politikasi/"
          "Merkez+Bankasi+Faiz+Oranlari/faiz-oranlari")
TLREF_URL = "https://raw.githubusercontent.com/CemKarakutuk/try-unhedged-carry/main/data/store/evds_tlref.csv"
BIST = {
    "2022-05-05": 13.7583, "2022-09-30": 12.8932, "2022-10-11": 11.9903, "2022-11-02": 10.9148, "2022-11-15": 10.9633,
    "2022-11-25": 9.4345, "2023-01-12": 9.0334, "2023-01-16": 9.4933, "2023-01-19": 9.0949, "2023-03-16": 8.6585,
    "2023-03-23": 9.1882, "2024-03-19": 46.4931, "2024-04-29": 52.9902, "2024-06-25": 50.3044, "2024-07-11": 48.8839,
    "2024-08-14": 49.2517, "2024-08-22": 50.5604, "2024-09-04": 52.9909, "2024-11-05": 49.9327, "2025-01-22": 46.4401,
    "2025-01-24": 44.2728, "2025-03-27": 45.8994, "2025-05-05": 48.9945, "2025-08-25": 42.7591,
}


def get(url: str) -> str:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60, context=CTX) as r:
        return r.read().decode("utf-8", "replace")


def main() -> None:
    table = re.findall(r"<table.*?</table>", get(ON_URL), re.S)[0]
    num = lambda s: float(s.replace(",", "."))
    rows = []
    for tr in re.findall(r"<tr.*?</tr>", table, re.S):
        c = [html.unescape(re.sub("<[^>]+>", "", x)).strip() for x in re.findall(r"<t[dh].*?</t[dh]>", tr, re.S)]
        if re.fullmatch(r"\d\d\.\d\d\.\d\d", c[0]):
            rows.append((datetime.strptime(c[0], "%d.%m.%y").date().isoformat(), num(c[1]), num(c[2])))
    if len(rows) < 100 or rows != sorted(rows):
        raise SystemExit("TCMB tablosu beklenen biçimde değil")
    with open(RAW / "tr_on_rates.csv", "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows([("date", "borrow", "lend"), *rows])

    evds = {r["date"]: float(r["TP_BISTTLREF_ORAN"]) for r in csv.DictReader(io.StringIO(get(TLREF_URL))) if r["TP_BISTTLREF_ORAN"]}
    out = {d: (v, "EVDS") for d, v in evds.items()} | {d: (v, "BIST") for d, v in BIST.items() if d not in evds}
    with open(RAW / "tr_tlref.csv", "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows([("date", "tlref", "source"), *((d, *out[d]) for d in sorted(out))])
    print("TCMB", rows[0][0], rows[-1][0], len(rows), "| TLREF", min(out), max(out), len(out))


if __name__ == "__main__":
    main()
