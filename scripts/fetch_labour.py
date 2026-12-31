"""Downloads the labour market series.

data/raw/labour_ilo.csv    ILOSTAT, age 15+, both sexes, long (cur, period, freq, code, set, value)
                           code: unR unemployment rate, lfpr participation rate, epr employment-to-population ratio (%),
                                 empN employment, uneN unemployment (thousand persons), lu4 composite labour underutilisation rate (%)
                           set:  survey = national labour force survey (annual and quarterly, not seasonally adjusted)
                                 model  = ILO modelled estimates (annual, national coverage, 1990/91+; projection years are not requested)
data/raw/labour_tr_tuik.csv  TurkStat, seasonally adjusted, monthly: main indicators 2005+, supplementary indicators 2014+
                           (the last one also adjusted for calendar effects)

Run:  python scripts/fetch_labour.py   (needs pandas, xlrd; then python scripts/build_data.py)
"""
from __future__ import annotations

import io
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

from fetch_macro import CODES, ISO3, UA, get

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
ILO = "https://rplumber.ilo.org/data/indicator/?id={id}&ref_area={c}&sex=SEX_T{cl}&timefrom=1950&timeto={to}&type=both&format=.csv"
SURVEY = {"unR": "UNE_DEAP_SEX_AGE_RT", "lfpr": "EAP_DWAP_SEX_AGE_RT", "epr": "EMP_DWAP_SEX_AGE_RT", "empN": "EMP_TEMP_SEX_AGE_NB",
          "uneN": "UNE_TUNE_SEX_AGE_NB", "lu4": "LUU_XLU4_SEX_RT"}
MODEL = {"unR": "UNE_2EAP_SEX_AGE_RT", "lfpr": "EAP_2WAP_SEX_AGE_RT", "epr": "EMP_2WAP_SEX_AGE_RT", "empN": "EMP_2EMP_SEX_AGE_NB",
         "uneN": "UNE_2UNE_SEX_AGE_NB"}
# TurkStat press release "Labour Force Statistics": tables of the seasonally adjusted series
TUIK = "https://veriportali.tuik.gov.tr/api/tr/data/table/{}/download"
TUIK_MAIN, TUIK_SUPP = "fd59194a-66b4-42e7-ae40-108f6b35b973", "405d89ed-1a4f-43f7-854b-93ad56a82b5d"


def ilo(job):
    code, ind, freq, kind = job
    now = pd.Timestamp.today().year
    url = ILO.format(id=f"{ind}_{freq}", c="+".join(ISO3), cl="" if code == "lu4" else "&classif1=AGE_YTHADULT_YGE15", to=now - 1 if freq == "A" else now)
    d = pd.read_csv(io.BytesIO(get(url, UA)), low_memory=False).dropna(subset=["obs_value"])
    p = d.time.astype(str).str.replace("Q", "-Q")
    return pd.DataFrame({"cur": d.ref_area.map(ISO3), "period": p, "freq": freq, "code": code, "set": kind, "value": d.obs_value, "source": d.source})


def tuik(table: str, cols: dict) -> pd.DataFrame:
    """Total (both sexes) block of a TurkStat table: year in column 0 (first month only), month name in column 1."""
    x = pd.read_excel(io.BytesIO(get(TUIK.format(table), UA)), header=None, engine="xlrd")
    head = x.index[x[0].astype(str).str.startswith("Toplam - Total")][0]
    months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]
    year, out = None, {}
    for _, r in x.loc[head + 1:].iterrows():
        name = str(r[1]).split("-")[0].split("(")[0].strip()
        if pd.notna(r[0]) and str(r[0])[:4].isdigit():
            year = int(str(r[0])[:4])
        if name not in months:
            if out and pd.isna(r[1]):
                break
            continue
        out[f"{year}-{months.index(name) + 1:02d}"] = {k: r[c] for k, c in cols.items()}
    return pd.DataFrame(out).T.astype(float)


def main():
    jobs = [(k, v, f, "survey") for k, v in SURVEY.items() for f in "AQ"] + [(k, v, "A", "model") for k, v in MODEL.items()]
    with ThreadPoolExecutor(4) as ex:
        d = pd.concat(ex.map(ilo, jobs))
    assert set(d.cur) == set(CODES) and not d.duplicated(["cur", "period", "freq", "code", "set"]).any()
    d.sort_values(["code", "set", "freq", "cur", "period"]).to_csv(RAW / "labour_ilo.csv", index=False)
    a = tuik(TUIK_MAIN, {"empN": 4, "uneN": 5, "lfpr": 7, "epr": 8, "unR": 9})
    b = tuik(TUIK_SUPP, {"lu4": 5})
    t = a.join(b, how="outer").rename_axis("month")
    assert len(t) == len(pd.period_range(t.index[0], t.index[-1], freq="M")) and (t.lu4.dropna() >= t.unR[t.lu4.notna()] - 0.5).all()
    t.to_csv(RAW / "labour_tr_tuik.csv")
    print(d.groupby(["set", "freq", "code"]).agg(n=("value", "size"), first=("period", "min"), last=("period", "max")))
    print(t.iloc[[0, -2, -1]].to_string(), len(t), t.lu4.first_valid_index())


if __name__ == "__main__":
    main()
