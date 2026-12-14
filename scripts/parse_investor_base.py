"""Reads the IMF Sovereign Debt Investor Base for Emerging Markets (Arslanalp and Tsuda) and writes
data/raw/investor_base.csv (long: cur, quarter, measure, value).

imf.org refuses scripted downloads, so the workbook is downloaded by hand from
https://www.imf.org/en/publications/wp/issues/2016/12/31/tracking-global-demand-for-emerging-market-sovereign-debt-41399
(file Database_For_Posting_EM_Frozen.xlsx; zip at .../imported-datasets/external/pubs/ft/wp/2014/data/wp1439.zip).

Measures, all from sheet "Table 2. Foreign", quarterly from 2004-Q1:
  fgn_usd       general government debt held by foreign investors, USD billion
  fgn_share     same, share of total general government debt (0-1)
  fgnLC_usd     central government debt securities in local currency held by foreign investors, USD billion
  fgnLC_share   same, share of all central government local-currency debt securities (0-1)

Run:  python scripts/parse_investor_base.py ~/Downloads/Database_For_Posting_EM_Frozen.xlsx
      (then python scripts/build_data.py)
"""
from __future__ import annotations

import sys
from pathlib import Path

import openpyxl
import pandas as pd

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
NAMES = {"Argentina": "ARS", "Brazil": "BRL", "Chile": "CLP", "Colombia": "COP", "Hungary": "HUF", "India": "INR",
         "Indonesia": "IDR", "Israel": "ILS", "Mexico": "MXN", "Poland": "PLN", "Russia": "RUB", "South Africa": "ZAR",
         "Turkey": "TRY", "Türkiye": "TRY", "Uruguay": "UYU"}
# (bloğun başlığı, bloğun içindeki ölçü satırı) → ölçü adı
BLOCKS = [("", "Billion USD", "fgn_usd"), ("", "Percent of Total Debt", "fgn_share"),
          ("o/w central government debt securities denominated in local currency", "Billion USD", "fgnLC_usd"),
          ("o/w central government debt securities denominated in local currency", "Percent of Total CG Debt Securities", "fgnLC_share")]


def main(path: str):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True)["Table 2. Foreign"]
    rows = list(ws.iter_rows(values_only=True))
    quarters = [str(q) for q in rows[0][1:]]
    out, section, measure = [], "", None
    for r in rows:
        lab = str(r[0]).strip() if r[0] is not None else ""
        nums = [c for c in r[1:] if isinstance(c, (int, float))]
        if not nums:
            if lab.startswith("o/w"):
                section, measure = lab, None
            for sec, head, m in BLOCKS:
                if lab.startswith(head) and (section.startswith(sec) if sec else section == ""):
                    measure = m
            if lab.startswith("Percent of Total CG Debt Securities Denom") and "local" in section:
                measure = "fgnLC_share"
            if lab.startswith(("Percent of Total Debt Securities", "Billion USD")) and section == "o/w general government securities":
                measure = None
            continue
        if measure and lab in NAMES:
            for q, v in zip(quarters, r[1:]):
                if isinstance(v, (int, float)) and q[:4].isdigit():
                    out.append((NAMES[lab], f"{q[:4]}-{q[4:]}", measure, float(v)))
    df = pd.DataFrame(out, columns=["cur", "quarter", "measure", "value"]).drop_duplicates(["cur", "quarter", "measure"])
    df.to_csv(RAW / "investor_base.csv", index=False)
    print(df.groupby(["measure"]).cur.unique().to_dict())
    print(df.groupby("cur").quarter.agg(["min", "max"]).to_string())


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path.home() / "Downloads" / "Database_For_Posting_EM_Frozen.xlsx"))
