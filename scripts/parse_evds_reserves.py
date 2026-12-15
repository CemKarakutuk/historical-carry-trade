"""Reads a CBRT EVDS workbook of weekly reserve series downloaded by hand and writes
data/raw/tr_reserves_evds.csv, which build_data.py uses for the years before the daily site's
reserve files begin (the daily site, try-unhedged-carry, fetches EVDS only from 2019).

Series in the workbook (EVDS, weekly, Friday balance-sheet dates):
  TP.AB.TOPLAM     gross reserves (gold + foreign currency), million USD      from 1987-12
  TP.AB.C1         gold, million USD
  TP.AB.C2         foreign currency, million USD
  TP.AB.N06        2A net international reserves (Stand-By definition), thousand TRY   from 2002-01
  TP.DK.USD.A.YTL  CBRT USD buying rate (weekly in the workbook; kept for reference only)

Net reserves are converted to USD with the daily USD/TRY series this site already uses
(data/raw/fx_usd_daily.csv, column TRY) on the balance-sheet date, last available rate if none
that day. Against the daily site's own conversion (CBRT buying rate set on the balance-sheet
date) over 2019-2026 the median gap is 0.27% and the 95th percentile 0.77%; the weekly EVDS rate
gives 2.3% at the 95th percentile, so it is not used. Gross reserves and TP.AB.N06 match the
daily site exactly on the 414 overlapping weeks (checked 2026-12-15).

Run:  python scripts/parse_evds_reserves.py ~/Downloads/EVDS_15-12-2026.xlsx
      (then python scripts/build_data.py)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
COLS = {"TP_AB_TOPLAM": "gross_musd", "TP_AB_C1": "gold_musd", "TP_AB_C2": "fx_musd", "TP_AB_N06": "nir_ktl",
        "TP_DK_USD_A_YTL": "usd_buy_evds_weekly"}


def main(path: str) -> None:
    rows = list(openpyxl.load_workbook(path, data_only=True).worksheets[0].iter_rows(values_only=True))
    hdr = [str(h).replace(".", "_") if h else h for h in rows[0]]
    missing = [c for c in ("TP_AB_TOPLAM", "TP_AB_N06") if c not in hdr]
    if missing:
        sys.exit(f"series not in the workbook: {missing}")
    # veri satırları "GG-AA-YYYY" tarihli; altındaki açıklama satırları atlanır
    data = [r for r in rows[1:] if r and r[0] and len(str(r[0])) == 10 and str(r[0])[2] == "-"]
    df = pd.DataFrame(data, columns=hdr)
    df["date"] = pd.to_datetime(df.pop(hdr[0]), format="%d-%m-%Y")
    df = df.set_index("date").replace("", np.nan).astype(float).rename(columns=COLS)
    df = df.dropna(subset=["gross_musd", "nir_ktl"], how="all").sort_index()
    fx = pd.read_csv(RAW / "fx_usd_daily.csv", parse_dates=["date"]).set_index("date")["TRY"].dropna()
    rate = fx.reindex(fx.index.union(df.index)).ffill().reindex(df.index)
    out = pd.DataFrame({
        "gross_busd": df.gross_musd / 1e3,
        "gold_busd": df.get("gold_musd") / 1e3 if "gold_musd" in df else np.nan,
        "fx_busd": df.get("fx_musd") / 1e3 if "fx_musd" in df else np.nan,
        "nir_ktl": df.nir_ktl,
        "usd_try": rate,
        "nir_busd": df.nir_ktl / rate / 1e6,
    })
    out.rename_axis("date").to_csv(RAW / "tr_reserves_evds.csv", float_format="%.6g")
    g, n = out.gross_busd.dropna(), out.nir_busd.dropna()
    print(f"tr_reserves_evds.csv: {len(out)} weeks; gross {g.index[0]:%Y-%m-%d}…{g.index[-1]:%Y-%m-%d}, "
          f"net {n.index[0]:%Y-%m-%d}…{n.index[-1]:%Y-%m-%d}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
