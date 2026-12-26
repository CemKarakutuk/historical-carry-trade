"""Rezerv yeterliliği verileri (13 program için boşluk doldurma, 2026-12-26). Yazdığı dosyalar (data/raw/):

  wdi_archive_stdebt.csv  Kısa vadeli dış borç (DT.DOD.DSTC.CD, USD), Dünya Bankası "WDI Database Archives" (kaynak 57).
                          Bugünkü WDI yüksek gelirli olan ülkeleri yayımlamıyor; değerler ülkenin yer aldığı son sürümden alınır.
  wdi_reserves.csv        FI.RES.TOTL.CD (altın dahil rezerv), FM.LBL.BMNY.IR.ZS (geniş para / rezerv);
                          Rusya'nın 2001 öncesi oranı arşivden (FM.LBL.MQMY.IR.ZS, M2 / rezerv);
                          TM.VAL.MRCH.CD.WT (yıllık mal ithalatı, DTÖ; aylık IMF ithalatı hiç olmayan yıllar için);
                          DT.DOD.DIMF.CD (IMF kredisi ve SDR tahsisatı; CLP, UYU, PLN, HUF arşivden);
                          Polonya'nın 1990 öncesi GSYH'si arşivden (NY.GDP.MKTP.CD, resmi kurla).
  bis_cbs_short.csv       BIS konsolide bankacılık: raporlayan bütün ülkelerin bankalarının, kalan vadesi 1 yıla kadar olan
                          uluslararası alacakları (Q.S.5A.4O.F.I.A.U.TO1.A.<ülke>), milyon USD, 1983-Q4'ten.

Çalıştırma:  python scripts/fetch_reserves.py                     (BIS API)
             python scripts/fetch_reserves.py --bis-zip <WS_CBS_PUB_csv_flat.zip>   (API kapalıysa data.bis.org toplu dosyası)
             python scripts/fetch_reserves.py --wb-only           (yalnız Dünya Bankası)
Sonra:       python scripts/build_data.py
"""
from __future__ import annotations

import csv
import io
import json
import sys
import zipfile

import pandas as pd

from fetch_macro import CODES, ISO2, ISO3, RAW, UA, get

WB = "https://api.worldbank.org/v2"
# para birimi -> (ülke, kullanılan arşiv sürümü): ülkenin serisinin yayımlandığı son sürüm
ARCHIVE = {"CLP": ("CHL", "201304"), "UYU": ("URY", "201304"), "PLN": ("POL", "201004"), "HUF": ("HUN", "201404")}


def archive(iso: str, series: str, version: str) -> dict[int, float]:
    d = json.loads(get(f"{WB}/sources/57/country/{iso.lower()}/series/{series}/version/{version}/time/all?format=json&per_page=2000", UA))
    src = d["source"] if isinstance(d["source"], dict) else d["source"][0]
    out = {}
    for x in src["data"]:
        v = {k["concept"]: k["id"] for k in x["variable"]}
        if x["value"] is not None:
            out[int(v["Time"][2:])] = float(x["value"])
    if not out:
        raise SystemExit(f"arşivde veri yok: {iso} {series} {version}")
    return out


def world_bank() -> None:
    rows = [(c, y, v, ver) for c, (iso, ver) in ARCHIVE.items() for y, v in sorted(archive(iso, "DT.DOD.DSTC.CD", ver).items())]
    pd.DataFrame(rows, columns=["cur", "year", "value", "version"]).to_csv(RAW / "wdi_archive_stdebt.csv", index=False)
    iso3 = ";".join(v[1] for v in CODES.values())
    rows = []
    for code in ("FI.RES.TOTL.CD", "FM.LBL.BMNY.IR.ZS", "TM.VAL.MRCH.CD.WT", "DT.DOD.DIMF.CD"):
        d = json.loads(get(f"{WB}/country/{iso3}/indicator/{code}?format=json&per_page=20000&date=1960:2030", UA))
        rows += [(ISO3[x["countryiso3code"]], int(x["date"]), code, x["value"]) for x in d[1] if x["value"] is not None]
    have = {y for c, y, code, _ in rows if c == "RUB" and code == "FM.LBL.BMNY.IR.ZS"}
    rows += [("RUB", y, "FM.LBL.MQMY.IR.ZS", v) for y, v in archive("RUS", "FM.LBL.MQMY.IR.ZS", "201104").items() if y < min(have)]
    for c, (iso, ver) in ARCHIVE.items():
        rows += [(c, y, "DT.DOD.DIMF.CD", v) for y, v in archive(iso, "DT.DOD.DIMF.CD", ver).items()]
    rows += [("PLN", y, "NY.GDP.MKTP.CD", v) for y, v in archive("POL", "NY.GDP.MKTP.CD", "201004").items() if y < 1990]
    pd.DataFrame(rows, columns=["cur", "year", "code", "value"]).sort_values(["cur", "code", "year"]).to_csv(RAW / "wdi_reserves.csv", index=False)


def bis(zip_path: str | None) -> None:
    out = []
    if zip_path:
        with zipfile.ZipFile(zip_path) as z, z.open(z.namelist()[0]) as f:
            lines = (b.decode("utf-8") for b in f if b"5A: " in b and b"U: Up to and including 1 year" in b and b"I: International claims" in b)
            for r in csv.reader(lines):
                code = [x.split(":")[0] for x in r[3:14]]
                if code[:10] == ["Q", "S", "5A", "4O", "F", "I", "A", "U", "TO1", "A"] and code[10] in ISO2 and r[14] and r[15] not in ("", "NaN"):
                    out.append((ISO2[code[10]], r[14], float(r[15])))
    else:
        cc = "+".join(v[0] for v in CODES.values())
        b = pd.read_csv(io.BytesIO(get(f"https://stats.bis.org/api/v1/data/WS_CBS_PUB/Q.S.5A.4O.F.I.A.U.TO1.A.{cc}?format=csv", UA))).dropna(subset=["OBS_VALUE"])
        out = [(ISO2[r.L_CP_COUNTRY], r.TIME_PERIOD, r.OBS_VALUE) for r in b.itertuples()]
    d = pd.DataFrame(out, columns=["cur", "quarter", "usd_mn"]).drop_duplicates(["cur", "quarter"]).sort_values(["cur", "quarter"])
    missing = set(CODES) - set(d.cur)
    if missing:
        raise SystemExit(f"BIS: eksik ülkeler {sorted(missing)}")
    d.to_csv(RAW / "bis_cbs_short.csv", index=False)


if __name__ == "__main__":
    z = sys.argv[sys.argv.index("--bis-zip") + 1] if "--bis-zip" in sys.argv else None
    world_bank()
    if "--wb-only" not in sys.argv:
        bis(z)
    for f in ("wdi_archive_stdebt", "wdi_reserves", "bis_cbs_short"):
        d = pd.read_csv(RAW / f"{f}.csv")
        print(f, len(d), d.groupby("cur").size().to_dict())
