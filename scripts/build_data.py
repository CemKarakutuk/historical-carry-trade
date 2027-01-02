"""Builds the site's compact JSON data from the raw monthly rates and daily FX.

Inputs (data/raw/):
  monthly_rates.csv       monthly money-market rates, % p.a. (1957-01 -> 2026-11; see KONTROL_RAPORU)
  mxn_fondeo.csv          Banxico overnight bank funding rate, monthly averages from 1998-11; replaces the 28-day TIIE in monthly_rates.csv
  rates_archive.csv       overnight interbank rates from central bank archives: MXN 1995-01 - 1998-10, CLP 1996-01 - 1999-11
  dollarization.csv       foreign currency share of bank deposits, %, end of month (TRY, ARS, MXN, CLP, ILS, RUB)
  isr_tbill_ifs.csv       IMF IFS Treasury bill rate for Israel (line 43660C) from EconStats, 1984-06 onwards; proxy
                          for ILS before the OECD overnight rate starts (1992-12)
  ifs_econstats_proxies.csv  IMF IFS deposit rates (CLP, ARS, IDR), Poland's refinancing rate (EconStats mirror) and OECD call money rates
                          (CHF, FRF) used as marked proxies in short gaps (see PROXY)
  imf_deposit_rates.csv   IMF MFS_IR deposit rates (MFS135), used only as a marked proxy where the
                          money-market rate is missing (UYU 1976-1991, CLP 1985-1999)
  fx_usd_daily.csv        BIS WS_XRU daily (period average) rates, units of currency per USD, weekdays
  fx_bis_month_end.csv    BIS month-end rates (WS_XRU, collection E) for the years before daily data start
  fx_bis_monthly.csv      BIS monthly averages for the same years (REER proxy and quarterly GDP; month-end FX only UYU 1957-1963)

Outputs (data/):
  days.json               daily valuation days as day numbers since 1957-01-01
  fx_d/<CUR>.json         daily FX per USD aligned with days.json (null = no observation)
  fx_m.json               month-end FX per USD: last daily observation of the month, before daily data the BIS
                          month-end rate ("eop"), UYU 1957-1963 the monthly average ("avg"); dated on the month's last calendar day
  rates.json              monthly rates per currency: market rate, proxy and its label
  try_rates.json          CBRT overnight borrowing rate by effective date and daily TLREF (TRY)
  daily_rates.json        daily overnight Selic rate (BRL) and interbank rate (ARS)
  programs.json           copied unchanged (edited by hand)
  macro.json              12-month CPI inflation (IMF CPI, earlier years IMF IFS via EconStats) for every currency,
                          REER (BIS broad, extended back with IMF REER or a CPI-based proxy), reserves in months of
                          imports, monthly goods imports and exports (USD bn) and current account % of GDP (see build_macro; raw files from fetch_macro.py)

Run:  python scripts/build_data.py   (from the repository root)
No value is interpolated or carried forward. The only edit to the rates: zeros that stand in for
missing months (see ZERO_AS_MISSING) become null.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / "data" / "raw", ROOT / "data"
EPOCH = pd.Timestamp("1957-01-01")
EUR_DEM = 1.95583  # irrevocable DEM per EUR

TARGETS = ["TRY", "BRL", "MXN", "ZAR", "COP", "HUF", "IDR", "INR", "PLN", "ILS", "CLP", "UYU", "RUB", "ARS"]
FUNDING = ["USD", "EUR", "JPY", "CHF", "GBP", "FRF", "NLG"]

# rate column for each currency. EUR is the German overnight rate: DEM call money until 1998, then EONIA / €STR.
RATE_COL = {c: c for c in TARGETS} | {"USD": "USD", "EUR": "DE_money_market", "JPY": "JPY", "CHF": "CHF",
                                       "GBP": "GBP", "FRF": "FR_money_market", "NLG": "NLG"}
# proxies: [(column, label, effective annual?, first month, last month)], tried in order and used only where the market
# rate is missing (and the proxy is non-zero); drawn dashed on the site. Notes: data/raw/KONTROL_RAPORU.md.
PROXY = {
    # bankaların fon maliyetine yakın, piyasa faizi değil; 1981-04'te piyasa faizinden 1,8 puan düşük (scripts/fetch_daily_rates.py)
    "MXN": [("MXN_oecd", "OECD short-term rate", False, "1975-08", "1981-03")],
    "UYU": [("UYU_deposit", "IMF deposit rate", False, None, None)],
    # IMF'nin 1972–77 para piyasası serisi %0,1'e kadar iniyor (iskonto oranı %5–15); yerine hazine bonosu faizi (1978–2009'da gecelik faizden medyan farkı 0,34 puan)
    "GBP": [("GBP_tbill_ifs", "IMF IFS Treasury bill rate", False, "1972-01", "1977-12")],
    # IMF MFS135 from 1985; IMF IFS deposit rate (identical to MFS135 in all 297 overlapping months) carries it back to 1977
    "CLP": [("CLP_deposit", "IMF deposit rate", False, None, None), ("CLP_dep_ifs", "IMF deposit rate", False, "1977-01", "1984-12")],
    # IMF IFS line 43660C (Treasury bill rate), 1984-06 onwards. In the 1984-85 hyperinflation the values are compounded
    # annualisations of monthly yields, so the site treats them as effective annual rates.
    "ILS": [("ILS_tbill", "IMF IFS Treasury bill rate", True, None, None)],
    # program windows that start before the money-market rate does
    # 2001-12: BCRA'nın günlük dosyasında 3 Aralık 2001 – 10 Ocak 2002 arasında bankalararası işlem yok (mevduat kısıtlaması)
    "ARS": [("ARS_dep_ifs", "IMF IFS deposit rate", False, "1978-01", "1979-02"), ("ARS_dep_ifs", "IMF IFS deposit rate", False, "2001-12", "2001-12")],
    # NBP refinancing rate: closer to the money-market rate than the deposit rate (median gap 4.7 vs 10.6 pp, 1990-12→1993-11)
    "PLN": [("PLN_refi_ifs", "IMF IFS refinancing rate", False, "1989-12", "1990-11")],
    # zeros-as-missing inside the money-market series
    "IDR": [("IDR_dep_ifs", "IMF IFS deposit rate", False, "1984-04", "1986-04")],
    "CHF": [("CHF_call_oecd", "OECD call money rate", False, "1985-01", "1987-12")],
    "FRF": [("FRF_call_oecd", "OECD call money rate", False, "1986-01", "1986-12")],
}

# IMF, UYU mevduat faizinin Ocak 2002 öncesini yeni seriye sabit çarpanla bağlıyor. Ölçeklenmemiş düzey: Dünya Bankası arşivinin 2004-04, 2019-03
# ve 2020-07 sürümleri (1976–2001'in her yılında oran 1,6087). IFS'in 2009 sürümü de 1,508 kat yüksektir.
UYU_DEP_LINK = ("2001-12", 1.6087)

# zeros in the source file that are missing months, not zero rates (see KONTROL_RAPORU)
ZERO_AS_MISSING = {
    "INR": ("1998-06", "2006-04"), "UYU": ("1992-01", "1993-11"), "IDR": ("1984-04", "1986-04"),
    "FR_money_market": ("1986-03", "1986-05"), "FRF": ("1986-03", "1986-05"), "ARS": ("2001-12", "2001-12"),
    "CHF": ("1985-08", "1987-10"),          # 2009-01/02 zeros are genuine (SNB near zero) and kept
}


def sig(x: float, n: int = 7):
    if x is None or not math.isfinite(x):
        return None
    return float(f"{x:.{n}g}")


def dump(obj, path: Path):
    path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


# IMF aylık ithalatında ölçeği bozuk gözlemler (DTÖ yıllık toplamlarıyla karşılaştırıldı)
IMP_BAD = {"HUF": [("1960-01", "1961-12")], "BRL": [("1964-12", "1964-12"), ("1965-06", "1965-06")]}
EXP_BAD = {"HUF": [("1960-01", "1961-12")], "BRL": [("1965-03", "1965-03")], "COP": [("1967-01", "1967-03")]}


def supplement(frame, kind):
    # Only fill gaps. Native source always wins on subsequent updates.
    src = pd.read_csv(RAW / "supplement.csv")
    rows = src.loc[src.kind == kind]
    if rows.duplicated(["currency", "period"]).any() or not frame.index.is_unique:
        raise ValueError("Duplicate periods in " + kind)
    added = set()
    for row in rows.itertuples():
        date = row.period if kind in ("cpi", "imports", "exports", "reserves") else pd.Timestamp(row.period)
        if date not in frame.index or row.currency not in frame.columns:
            raise ValueError("Check supplementary data: " + row.period + " " + row.currency)
        if pd.isna(frame.at[date, row.currency]):
            frame.at[date, row.currency] = row.value
            added.add((row.currency, row.period))
    return added


# reel GSYH serisinde düzey kırılması olan yıllar: o yılın yıllık değişimi yazılmaz. RUB: IMF QNEA 2014 (dört çeyrek %43–45, WDI yıllık %0,7).
# HUF: WDI 1965 (%42,4; Macaristan istatistik kurumu yaklaşık %0,8)
GDP_BREAK_Q = {"RUB": ("2014",)}
GDP_BREAK_A = {"HUF": (1965,)}


def sup_months(kind, cur=None):
    src = pd.read_csv(RAW / "supplement.csv")
    return pd.Index(src[(src.kind == kind) & ((src.currency == cur) | (cur is None))].period.unique())


def reserves_raw():
    """Altın hariç rezerv (IMF). IMF'nin yayımlamadığı aylar: TCMB, Banco de la República ve Rusya Merkez Bankası (supplement.csv, reserves)"""
    res = pd.read_csv(RAW / "reserves_imf.csv", index_col=0)
    res = res.reindex(res.index.union(sup_months("reserves")))
    supplement(res, "reserves")
    return res


def build_rates():
    r = pd.read_csv(RAW / "monthly_rates.csv", parse_dates=["date"]).set_index("date")
    # INR 1990-04 – 2009-10: RBI ağırlıklı ortalaması (scripts/fetch_inr_call.py); kaynaktaki seri 1998–2006'da boş, 2006–2009'da ayın en yükseği
    rb = pd.read_csv(RAW / "inr_call_rbi.csv").set_index("month").average.loc["1990-04":"2009-10"]
    r.loc[pd.to_datetime(rb.index), "INR"] = rb.values
    # MXN 1998-11'den: Banxico gecelik fonlama faizi (scripts/fetch_mxn_fondeo.py); monthly_rates.csv'deki IMF serisi 28 günlük TIIE'dir
    mf = pd.read_csv(RAW / "mxn_fondeo.csv").set_index("month").average
    mf = mf[[m for m in mf.index if pd.Timestamp(m) <= r.index.max()]]
    r.loc[pd.to_datetime(mf.index), "MXN"] = mf.values
    # merkez bankası arşivleri, gecelik bankalararası faiz: MXN 1995-01 – 1998-10 (Banxico SF17863), CLP 1996-01 – 1999-11 (BCCh TSF_23_N; öncesi IMF mevduat faizi)
    for x in pd.read_csv(RAW / "rates_archive.csv").itertuples():
        r.loc[pd.Timestamp(x.month), x.currency] = x.value
    supplement(r, "rate")
    for col, (a, b) in ZERO_AS_MISSING.items():
        m = (r.index >= a) & (r.index <= pd.Timestamp(b) + pd.offsets.MonthEnd(0)) & (r[col] == 0)
        r.loc[m, col] = None
    px = pd.read_csv(RAW / "imf_deposit_rates.csv")
    px.index = pd.to_datetime(px.pop("month"))
    px.loc[:UYU_DEP_LINK[0], "UYU_deposit"] /= UYU_DEP_LINK[1]
    tb = pd.read_csv(RAW / "isr_tbill_ifs.csv", index_col=0)
    tb.index = pd.to_datetime(tb.index)
    px = px.join(tb.rename(columns={"tbill": "ILS_tbill"}), how="outer")
    ie = pd.read_csv(RAW / "ifs_econstats_proxies.csv", index_col=0)
    ie.index = pd.to_datetime(ie.index)
    px = px.join(ie, how="outer")
    mx = pd.read_csv(RAW / "mxn_oecd.csv", index_col=0)
    mx.index = pd.to_datetime(mx.index)
    px = px.join(mx, how="outer")
    months = pd.date_range(r.index.min(), r.index.max(), freq="MS")
    r = r.reindex(months)
    out = {"start": months[0].strftime("%Y-%m"), "n": len(months), "cur": {}}
    for cur, col in RATE_COL.items():
        s = r[col]
        entry = {"col": col, "rate": [sig(v, 6) for v in s.tolist()]}
        if cur in PROXY:
            p = pd.Series(float("nan"), index=months)
            labels = []
            for pcol, label, eff, a0, a1 in PROXY[cur]:
                q = px[pcol].reindex(months)
                ok = s.isna() & p.isna() & q.notna() & (q != 0)
                if a0:
                    ok &= months >= pd.Timestamp(a0)
                if a1:
                    ok &= months <= pd.Timestamp(a1)
                if ok.any():
                    p[ok] = q[ok]
                    if label not in labels:
                        labels.append(label)
                    if eff:
                        entry["proxyEff"] = True
            if p.notna().any():
                entry["proxy"] = [sig(v, 6) for v in p.tolist()]
                entry["proxyLabel"] = "; ".join(labels)
        out["cur"][cur] = entry
    dump(out, OUT / "rates.json")
    return out


def build_fx():
    d = pd.read_csv(RAW / "fx_usd_daily.csv", parse_dates=["date"]).set_index("date").sort_index()
    supplement(d, "fx")
    def monthly(f):
        m = pd.read_csv(RAW / f, index_col=0)
        m.index = pd.to_datetime(m.index)
        return m
    eop, avg = monthly("fx_bis_month_end.csv"), monthly("fx_bis_monthly.csv")
    # EUR funding series reaches back with DEM at the fixed conversion rate
    d["EUR"] = d["EUR"].combine_first(d["DEM"] / EUR_DEM)
    d = d[d[TARGETS + [c for c in FUNDING if c != "USD"]].notna().any(axis=1)]
    days = [(t - EPOCH).days for t in d.index]
    dump(days, OUT / "days.json")
    for c in TARGETS + [c for c in FUNDING if c != "USD"]:
        dump([sig(v) for v in d[c].tolist()], OUT / "fx_d" / f"{c}.json")
    # month-end series
    months = pd.date_range("1957-01-01", d.index.max(), freq="MS")
    ends = months + pd.offsets.MonthEnd(0)
    me = {"days": [(t - EPOCH).days for t in ends], "fx": {}, "eop": {}, "avg": {}}
    for c in TARGETS + [c for c in FUNDING if c != "USD"]:
        last = d[c].dropna().groupby(d[c].dropna().index.to_period("M")).last()
        last.index = last.index.to_timestamp()
        s = last.reindex(months)
        # günlük veri başlamadan önce: BIS ay sonu kuru, o da yoksa (yalnız UYU 1957–1963) aylık ortalama
        before = months < d[c].first_valid_index().to_period("M").to_timestamp()
        for name, src in (("eop", eop), ("avg", avg)):
            if c not in src:
                continue
            fill = src[c].reindex(months)
            use = s.isna() & fill.notna() & before
            s = s.where(~use, fill)
            if use.any():
                me[name][c] = [i for i, f in enumerate(use.tolist()) if f]
        me["fx"][c] = [sig(v) for v in s.tolist()]
    dump(me, OUT / "fx_m.json")
    return d, me


def build_macro(rates):
    """macro.json: REER (zincirlenmiş), rezervler (ithalat ayı olarak) ve cari denge, rates.json'un aylarıyla hizalı.

    REER: BIS geniş sepet (1994+) esas. Öncesi IMF REER ile, yoksa (TRY, IDR, INR) OECD REER ile (1970'ten)
    uzatılır; bağlantı BIS'in ilk 12 ayındaki oranların
    ortalamasıyla yapılır (seviye değil, değişimler kullanılır). Kaynak kodu: 1 BIS, 2 IMF, 3 OECD, 4 TÜFE bazlı (SDR sepetine karşı).
    Rezerv yeterliliği: altın hariç rezervler / son 12 ayın ortalama aylık ithalatı (en az 10 ay).
    Cari denge: Dünya Bankası, GSYH'ye oran, yıllık (yalnızca gerçekleşen).
    """
    months = pd.date_range(rates["start"] + "-01", periods=rates["n"], freq="MS")
    mk = months.strftime("%Y-%m")
    rd = lambda f: pd.read_csv(RAW / f, index_col=0)
    bis, imf, cpi = rd("reer_bis_broad.csv"), rd("reer_imf.csv"), rd("cpi_imf.csv")
    cpi_added = supplement(cpi, "cpi")
    # Polonya: GUS serisi (scripts/fetch_pl_cpi.py), IMF'nin 1996 düzeyinde. IMF endeksi 1989'da iki anlamlı basamağa yuvarlı, sonraki yıllarda
    # resmî 12 aylık enflasyondan 0,9 puana kadar sapıyor
    gus = rd("cpi_pl_gus.csv")
    gl, y96 = gus["index"].reindex(cpi.index), cpi.index.str[:4] == "1996"
    gm = (cpi.index >= "1989-01") & gl.notna().values
    cpi.loc[gm, "PLN"] = gl[gm] * float((cpi.loc[y96, "PLN"] / gl[y96]).mean())
    ifs0 = rd("cpi_ifs_econstats.csv")
    hist = rd("cpi_history.csv")                                  # scripts/fetch_reer_history.py
    EXT_REER = ("ARS", "CLP", "UYU", "MXN", "ILS", "HUF", "COP", "ZAR", "PLN")   # TRY, IDR, INR'de dolara karşı TÜFE bazlı reel kur (kod 3) zaten 1957'den; BRL TÜFE'si REER'den önce başlamıyor
    # IMF dış ticaret dosyalarında hiçbir ülkenin verisi olmayan aylar (1963 ve 1964'ün ilk üç ayı) satır olarak yok; 12 aylık pencere takvimde kalsın
    cal = lambda f: f.reindex(pd.period_range(f.index[0], f.index[-1], freq="M").strftime("%Y-%m"))
    res, imp, ca = reserves_raw(), cal(rd("imports_imf.csv")), rd("ca_wdi.csv")
    # TRY: ondan sonraki aylar TCMB haftalık döviz rezerviyle (altın hariç, TP.AB.C2) tamamlanır, ayın son haftası
    evf = RAW / "tr_reserves_evds.csv"
    if evf.exists():
        fxr = pd.read_csv(evf, parse_dates=["date"]).set_index("date").fx_busd.resample("ME").last()
        fxr.index = fxr.index.strftime("%Y-%m")
        for m in [m for m in mk if m > res["TRY"].last_valid_index() and pd.notna(fxr.get(m))]:
            res.loc[m, "TRY"] = fxr[m] * 1e9
    d = pd.read_csv(RAW / "fx_usd_daily.csv", parse_dates=["date"]).set_index("date")
    supplement(d, "fx")
    mavg = d.groupby(d.index.to_period("M")).mean()
    mavg.index = mavg.index.strftime("%Y-%m")
    bm = pd.read_csv(RAW / "fx_bis_monthly.csv", index_col=0)
    def usdx(c):                                                    # USD başına aylık ortalama kur
        f = mavg[c].reindex(mk) if c in mavg else pd.Series(index=mk, dtype=float)
        return f.combine_first(bm[c].reindex(mk)) if c in bm else f
    # log SDR sepeti: ağırlıklar USD 42, DEM 19, JPY 15, FRF 12, GBP 12 (IMF, 1986–90); ülke TÜFE'si / USD kuru
    sdr = sum(w * np.log(cpi[k].reindex(mk) / (1.0 if k == "USD" else usdx({"EUR": "DEM"}.get(k, k)))) for k, w in
              {"USD": .42, "EUR": .19, "JPY": .15, "FRF": .12, "GBP": .12}.items())
    out = {"start": rates["start"], "n": rates["n"], "cur": {}, "links": {}}
    tm = pd.read_csv(RAW / "wdi_reserves.csv").query("code == 'TM.VAL.MRCH.CD.WT'")
    exp, tx = cal(rd("exports_imf.csv")), pd.read_csv(RAW / "exports_wto.csv")
    for c in TARGETS:
        b = bis[c].reindex(mk) if c in bis else pd.Series(index=mk, dtype=float)
        s = b.copy()
        src = pd.Series(0, index=mk)
        src[b.notna()] = 1
        older, code = None, 0
        if c in imf and imf[c].notna().any():
            older, code = imf[c].reindex(mk), 2
        elif c in ("TRY", "IDR", "INR"):
            older, code = rd("reer_oecd.csv")[c].reindex(mk), 3       # scripts/fetch_reer_oecd.py, 1970-01'den
        if older is not None:
            if b.notna().any():
                b0 = b.first_valid_index()
                common = [m for m in mk[list(mk).index(b0):][:12] if pd.notna(b[m]) and pd.notna(older[m])]
                if common:
                    ratio = float((b[common] / older[common]).mean())
                    before = (pd.Index(mk) < b0) & older.notna().values
                    s[before] = older[before] * ratio
                    src[before] = code
                    # bağlantı kalitesi: BIS dönemindeki 12 aylık değişimlerin korelasyonu
                    ch = pd.concat([b.pct_change(12, fill_method=None), older.pct_change(12, fill_method=None)], axis=1).dropna()
                    out["links"][c] = {"src": code, "ratio": ratio, "corr12m": round(float(ch.corr().iloc[0, 1]), 3) if len(ch) > 24 else None}
            else:
                s, src = older.copy(), pd.Series(0, index=mk)
                src[s.notna()] = code
        # REER başlamadan önce: TÜFE'ye dayalı reel kur, SDR'nin 1986–90 ağırlıklarıyla beş ülkeye karşı (kod 4);
        # REER'in ilk 12 ayındaki ortalama orana bağlanır.
        if s.notna().any() and c in EXT_REER:
            if c in hist:
                px = hist[c].reindex(mk)                              # ARS 1968–82, UYU 1957'den
                if c == "ARS":
                    o = ifs0["ARS_old"].reindex(mk)
                    k82 = [m for m in mk if m[:4] == "1982"]
                    px = px.where(pd.Index(mk) < "1982-01").combine_first(o.where(pd.Index(mk) >= "1982-01") * float((px[k82] / o[k82]).mean()))
            else:
                px = cpi[c].reindex(mk)
                o = ifs0[c].reindex(mk).where(lambda v: v >= 2e-4) if c in ifs0 else pd.Series(index=mk, dtype=float)   # yuvarlama hatası en çok %2,5
                cm = [m for m in mk if pd.notna(px[m]) and pd.notna(o[m])][:12]
                if cm and c == "CLP":
                    px = px.combine_first(o * float((px[cm] / o[cm]).mean()))
            rer = np.exp(np.log(px / usdx(c)) - sdr)
            b0 = s.first_valid_index()
            common = [m for m in mk[list(mk).index(b0):][:12] if pd.notna(s[m]) and pd.notna(rer[m])]
            before = (pd.Index(mk) < b0) & rer.notna().values
            if c == "HUF":                                            # daha eskisi IMF nominal efektif kuruyla sınandığında %13–40 sapıyor
                before &= pd.Index(mk) >= "1985-01"
            if common and before.any():
                ov = pd.concat([s.pct_change(12, fill_method=None), rer.pct_change(12, fill_method=None)], axis=1).loc[b0:].dropna().iloc[:120]
                s[before] = rer[before] * float((s[common] / rer[common]).mean())
                src[before] = 4
                out["links"].setdefault(c, {})["ext"] = {"to": b0, "from": s.first_valid_index(), "corr12m": round(float(ov.corr().iloc[0, 1]), 3) if len(ov) > 24 else None}
        r = res[c].reindex(mk) if c in res else pd.Series(index=mk, dtype=float)
        im = imp[c].copy() if c in imp else pd.Series(dtype=float)
        if c == "TRY":
            # The native IMTS extract can stop before the local releases.
            local = im.reindex(im.index.union(sup_months("imports", c))).to_frame(name=c)
            supplement(local, "imports")
            im = local[c]
        # ölçeği bozuk kaynak değerleri bütün hesaplardan önce boşaltılır; serinin ilk yılı ve boşaltılan yıllar DTÖ tamamlaması için tutulur
        im0 = im.first_valid_index() or "9999"
        bad_y = lambda y, B: any(a[:4] <= str(y) <= b[:4] and a[5:] == "01" and b[5:] == "12" for a, b in B.get(c, []))
        for a, b in IMP_BAD.get(c, []):
            im[(im.index >= a) & (im.index <= b)] = None
        # Makro grafiği: yalnızca gerçek aylık gözlemler (impBn). DTÖ yılları ayrı (impWto).
        imm = im.copy()
        wto = {}
        # aylık ithalatı hiç olmayan yıl (CLP 1960'lar–1977, UYU 1978–79): DTÖ yıllık mal ithalatı / 12
        for y, v in tm[tm.cur == c].set_index("year").value.items():
            mm = [f"{y}-{i:02d}" for i in range(1, 13)]
            if len(im) and set(mm) <= set(im.index) and im[mm].isna().all() and im0[:4] <= str(y) and not bad_y(y, IMP_BAD):
                im[mm] = v / 12
                wto[str(y)] = sig(v / 1e9, 5)
        # IMF aylık ithalatının toplamı DTÖ yıllık toplamının %85'inin altındaysa karşılama süresi olduğundan uzun görünür: yıl → IMF / DTÖ
        ys = imm.groupby(imm.index.str[:4]).agg(["sum", "count"])
        wy = tm[tm.cur == c].set_index("year").value
        low = {y: sig(t["sum"] / wy[int(y)], 4) for y, t in ys.iterrows() if t["count"] == 12 and int(y) in wy.index and t["sum"] / wy[int(y)] < 0.85}
        # mal ihracatı (yalnızca Makro grafiği): aylık gözlemler ve aylık verisi hiç olmayan yıllarda DTÖ toplamı
        ex = exp[c].copy()
        if c == "TRY":
            local = ex.reindex(ex.index.union(sup_months("exports", c))).to_frame(name=c)
            supplement(local, "exports")
            ex = local[c]
        ex0 = ex.first_valid_index() or "9999"
        for a, b in EXP_BAD.get(c, []):
            ex[(ex.index >= a) & (ex.index <= b)] = None
        ewto = {}
        for y, v in tx[tx.cur == c].set_index("year").value.items():
            mm = [f"{y}-{i:02d}" for i in range(1, 13)]
            if set(mm) <= set(ex.index) and ex[mm].isna().all() and ex0[:4] <= str(y) and not bad_y(y, EXP_BAD):
                ewto[str(y)] = sig(v / 1e9, 5)
        im_avg = im.rolling(12, min_periods=10).mean().reindex(mk)
        cov = (r / im_avg)
        cadict = {str(y): round(float(v), 3) for y, v in ca[c].dropna().items()} if c in ca else {}
        out["cur"][c] = {"reer": [sig(v, 6) for v in s.tolist()], "reerSrc": [int(v) for v in src.tolist()],
                         "resBn": [sig(v / 1e9, 5) for v in r.tolist()], "resM": [sig(v, 4) for v in cov.tolist()], "ca": cadict,
                         "impBn": [sig(v / 1e9, 5) for v in imm.reindex(mk).tolist()], "impWto": wto, "impLow": low,
                         "expBn": [sig(v / 1e9, 5) for v in ex.reindex(mk).tolist()], "expWto": ewto}
    # Türkiye, yurt içi ÜFE bazlı REER (TCMB, 1994-01'den; scripts/fetch_tr_reer.py): BIS serisiyle aynı baza (2020 = 100) çevrilir
    trp = RAW / "tr_reer_tcmb.csv"
    if trp.exists():
        q = pd.read_csv(trp, index_col=0)["ppi"]
        q = q / q[[f"2020-{i:02d}" for i in range(1, 13)]].mean() * 100
        out["trReerPpi"] = [sig(v, 6) for v in q.reindex(mk).tolist()]
    # 12-month CPI inflation (%), every target and funding currency. IMF CPI first; before it starts, IMF IFS CPI
    # (EconStats mirror; for ARS the 2005-base line, then the 1995=100000 line). Source code: 1 IMF, 2 IFS, 4 GUS (PLN).
    ifs = rd("cpi_ifs_econstats.csv")
    yoy = lambda s: (s / s.shift(12) - 1) * 100
    out["inf"], out["infSrc"] = {}, {}
    for c in TARGETS + FUNDING:
        a = yoy(cpi[c].reindex(mk)) if c in cpi else pd.Series(index=mk, dtype=float)
        b = pd.Series(index=mk, dtype=float)
        for col in (c, c + "_old"):
            if col in ifs:
                b = b.combine_first(yoy(ifs[col].reindex(mk)))
        s = a.combine_first(b)
        src = pd.Series(0, index=mk)
        src[a.notna()] = 1
        src[a.isna() & b.notna()] = 2
        # 3 = supplementary observation in either end of the 12-month comparison.
        m = pd.Series([(c, date) in cpi_added for date in mk], index=mk)
        src[a.notna() & (m | m.shift(12, fill_value=False))] = 3
        if c == "PLN":                                                # GUS'un yayımladığı 12 aylık değişim
            g = gus["yoy"].reindex(mk)
            s, src = g.combine_first(s), src.where(g.isna().values, 4)
        out["inf"][c] = [sig(v, 5) for v in s.tolist()]
        out["infSrc"][c] = [int(v) for v in src.tolist()]
    out.update(build_group_a(mk, cpi, ifs, out["inf"]))
    for c, d in out["cur"].items():                            # oranı yayımlanmamış yıllar (Polonya 1985–1989): cari denge / GSYH
        for y, v in out["ann"].get(c, {}).pop("caP", {}).items():
            d["ca"].setdefault(y, round(v, 3))
        d["ca"] = dict(sorted(d["ca"].items()))
    out["yld"], out["yldSrc"] = build_yields(out["n"])
    dump(out, OUT / "macro.json")
    return out


def tr_quarterly():
    """Türkiye, çeyreklik (scripts/fetch_tr_quarterly.py). Büyüme ve hacim bir önceki yılın aynı çeyreğine göre, arındırılmamış.
      cConsQ, cGovQ, cInvQ, cNxQ, cResQ  katkı, puan = bir önceki yılın aynı çeyreğindeki cari fiyatlı GSYH payı × reel değişim; cResQ kalan (stok ve istatistiki fark)
      xVolQ, mVolQ    ihracat ve ithalat hacmi, yıllık değişim %;  xVolIQ, mVolIQ  düzey, mevsim etkisinden arındırılmış, 2015 ortalaması = 100
      pbC, intrC      merkezi yönetim faiz dışı dengesi ve faiz gideri, son dört çeyrek toplamı / aynı dönemin GSYH'si, %; 2006 öncesi konsolide bütçe (EVDS arşivi)
      debtC           merkezi yönetim borç stoku, çeyrek sonu / son dört çeyreğin GSYH'si, %; 2003 öncesi iç borç + dış borç × ay sonu kuru
      unRO, lfprO, eprO, empNO, uneNO  işgücü, 2005 öncesi eski seri (arındırılmamış): 1988–1999 nisan ve ekim, 2000'den çeyreklik"""
    d = pd.read_csv(RAW / "tr_qna.csv")
    lin = {k: d[d["item"] == k + "_la"].set_index("quarter")[c].sort_index() for k, c in (("gdp", "v"), ("exp", "l"), ("imp", "l"))}      # 1987'den bağlanmış seriler
    la = lin["gdp"]
    d = d[~d["item"].str.endswith("_la")]
    L, V = (d.pivot(index="quarter", columns="item", values=k) for k in ("l", "v"))      # çeyrekler kesintisiz
    g = L.pct_change(4, fill_method=None) * 100
    con = (g * V.div(V["gdp"], axis=0).shift(4))[lambda z: z["hh"].notna()]             # hanehalkı tüketimi 1997'den; öncesinde eksik kırılım gösterilmez
    nx = con["exp"] - con["imp"]
    out = {"cConsQ": con["hh"], "cGovQ": con["gov"], "cInvQ": con["inv"], "cNxQ": nx, "cResQ": g["gdp"] - con["hh"] - con["gov"] - con["inv"] - nx,
           "xVolQ": g["exp"], "mVolQ": g["imp"]}
    for k, i in (("xVolIQ", "exp"), ("mVolIQ", "imp")):
        out[k] = lin[i] / lin[i].loc["2015-Q1":"2015-Q4"].mean() * 100
    # 1988–1996: 1987 sabit fiyatlı eski seri (EVDS arşivi). Sabit fiyatlar toplanabildiği için katkı = fark / bir önceki yılın aynı çeyreğinin GSYH'si
    a87 = pd.read_csv(RAW / "tr_archive.csv")
    a87 = a87[a87.series.str.startswith("k87_")].pivot(index="period", columns="series", values="value").rename(columns=lambda x: x[4:])
    c87 = a87.diff(4).div(a87["gdp"].shift(4), axis=0) * 100
    eski = {"rgdpQ": c87["gdp"], "cConsQ": c87["hh"], "cGovQ": c87["gov"], "cInvQ": c87["inv"], "cNxQ": c87["exp"] - c87["imp"],
            "xVolQ": a87["exp"].pct_change(4) * 100, "mVolQ": a87["imp"].pct_change(4) * 100}
    eski["cResQ"] = eski["rgdpQ"] - eski["cConsQ"] - eski["cGovQ"] - eski["cInvQ"] - eski["cNxQ"]
    out["rgdpQ"] = pd.Series(dtype=float)
    for k, s in eski.items():
        out[k] = out[k].dropna().combine_first(s.dropna())
    y4 = V["gdp"].rolling(4).sum().combine_first(la.rolling(4).mean())                # 1995 öncesi: yıllık düzeyde arındırılmış cari GSYH
    qq = lambda m: f"{m[:4]}-Q{(int(m[5:7]) + 2) // 3}"
    ar = {k: g.set_index("period").value for k, g in pd.read_csv(RAW / "tr_archive.csv").groupby("series")}
    cum = pd.DataFrame({k: ar[k + "_cum"] for k in ("interest", "primary")}) / 1e3
    old = cum.groupby(cum.index.str[:4]).diff().fillna(cum)                          # yıl içi kümülatiften aylığa
    b = pd.concat([old.rename_axis("month").reset_index(), pd.read_csv(RAW / "tr_budget.csv")])
    b = b.groupby(b.month.map(qq))[["interest", "primary"]].agg(lambda s: s.sum() if len(s) == 3 else float("nan")).rolling(4).sum()
    de = pd.read_csv(RAW / "tr_debt.csv").set_index("month").debt
    de = de[[int(m[5:]) % 3 == 0 for m in de.index]]
    de = de.rename(index=qq)
    fm = json.loads((OUT / "fx_m.json").read_text(encoding="utf-8"))
    usd = {(pd.Timestamp("1957-01-01") + pd.Timedelta(days=t)).strftime("%Y-%m"): v for t, v in zip(fm["days"], fm["fx"]["TRY"]) if v}
    dom = ar["debt_domestic"]
    pre = {t: dom[m] / 1e3 + v * usd[m] for t, v in ar["debt_external"].items() for m in [f"{t[:4]}-{int(t[-1]) * 3:02d}"] if m in dom.index}
    de = de.combine_first(pd.Series(pre))
    out["pbC"], out["intrC"], out["debtC"] = b.primary / y4 * 100, b.interest / y4 * 100, de / y4 * 100
    pop, lf, emp, une = (ar[k] for k in ("pop15", "lf", "emp", "une"))
    out.update({"unRO": une / lf * 100, "lfprO": lf / pop * 100, "eprO": emp / pop * 100, "empNO": emp / 1e3, "uneNO": une / 1e3})
    return {k: {t: sig(v, 5) for t, v in s.items() if pd.notna(v)} for k, s in out.items()}


def build_yields(n):
    """Politika faizi, 2 ve 10 yıllık tahvil getirisi (yields.csv, scripts/fetch_yields.py): {para: {seri: [ilk ay sırası, değerler]}}"""
    d = pd.read_csv(RAW / "yields.csv")
    d["i"] = (d.date.str[:4].astype(int) - 1957) * 12 + d.date.str[5:7].astype(int) - 1
    d = d[(d.i >= 0) & (d.i < n)]
    val, src = {}, {}
    for (c, k), g in d.groupby(["cur", "key"]):
        s = g.set_index("i").value
        val.setdefault(c, {})[k] = [int(s.index.min()), [sig(v, 5) for v in s.reindex(range(s.index.min(), s.index.max() + 1)).tolist()]]
        src.setdefault(c, {})[k] = list(dict.fromkeys(g.sort_values("i").src))
    return val, src


def build_group_a(mk, cpi, ifs, inf):
    """Makro veriler. Yıllık (ann: {cur: {anahtar: {yıl: değer}}}),
    çeyreklik (q: {cur: {anahtar: {"YYYY-Qn": değer}}}) ve TCMB aylık rezervleri (trres, macro aylarıyla hizalı).

    Yıllık (Dünya Bankası WDI):
      resStd   altın hariç rezerv / kısa vadeli dış borç (orijinal vade), kat; 1'in altı = kısa vadeli borç rezervi aşar
               CLP, UYU 1970–2011, HUF 1982–, PLN 1986–2008: WDI arşiv sürümü (wdi_archive_stdebt.csv)
      resTot, goldSh   altın dahil rezerv (milyar USD), altının payı (%); resGdp altın hariç rezerv, % GSYH;
      resM2    altın dahil rezerv / geniş para, % (Rusya 2001 öncesi M2, WDI arşivi)
      fdi, pf, oi, resUse, eo   cari açığın finansmanı, % GSYH (net girişler pozitif); ka ve rest ile toplamları = −cari denge
      rest     kalemleri ayrı yayımlanmamış finansman (o yıl oi yerine)
      caU      cari denge, milyar USD; % GSYH serisi cur.*.ca
               (FDI, portföy, diğer yatırım, rezerv kullanımı, net hata ve noksan); ka = sermaye hesabı
      gdpG     reel GSYH büyümesi, %
      cCons, cGov, cInv, cNx   büyümeye katkılar, puan (önceki yılın cari fiyatlı GSYH payı × reel büyüme);
               yatırım: sabit sermaye yatırımı; cStk = stok değişimi ve değerli eşya, yaklaşık (TRY ve IDR dışında). cRes = büyüme − katkılar (istatistiki fark)
      xVol, mVol  sabit fiyatlı mal ve hizmet ihracatı / ithalatı yıllık değişimi, % (hacim); xVolI, mVolI  aynı serinin düzeyi, 2015 = 100
      pb, intr, nl   faiz dışı denge, (net) faiz gideri, net borç verme, % GSYH: IMF Fiscal Monitor genel yönetim, FM'den
               önceki yıllar Dünya Bankası merkezi yönetim (fiscSrc 1 / 2; kapsam farkı yüzünden geçişte kırılma olabilir); Brezilya 1994–2000 BCB konsolide kamu kesimi (Giambiagi 2002, fiscSrc 3)
      gdebt    kamu brüt borcu, % GSYH: FM genel yönetim, yoksa IMF HPD, yoksa WDI merkezi yönetim (gdebtSrc 1 / 2 / 3)
      pcW      özel sektöre yurtiçi kredi, % GSYH
    Çeyreklik (BIS):
      cr       özel finansal olmayan kesime toplam kredi, % GSYH (WS_TC)
      crReal   aynı kredinin yerel para düzeyinin yıllık reel değişimi, % (çeyrek sonu ayın TÜFE'siyle)
      bankExt  ülkedeki bankaların yurt dışı bankalara borcu (BIS LBS, raporlayan bankaların alacakları), milyar USD
      resBis   altın hariç rezerv / yabancı bankaların kalan vadesi 1 yıla kadar alacakları (BIS konsolide), kat
    Çeyreklik, B grubu:
      resStdQ  altın hariç rezerv / kısa vadeli dış borç (Dünya Bankası QEDS, orijinal vade)
      resDue   altın hariç rezerv / önümüzdeki 12 ayda vadesi gelen dış borç anaparası (QEDS ödeme takvimi; kalan vadeye
               göre kısa vadeli borcun karşılığı; kapsam parçalı)
      trres / trresW (TRY)  TCMB brüt ve net uluslararası rezervleri: 2019'dan itibaren günlük siteden, öncesi elle indirilen EVDS
               dosyasından (tr_reserves_evds.csv; brüt 1987-12'den, net 2002-01'den)
      ca12U … eo12U, fdiU … eoU   aynı kalemler milyar USD (son 4 çeyrek toplamı / yıllık)
      ca12, fdi12, pf12, oi12, res12, eo12   son 4 çeyrek toplamı bölü aynı 4 çeyreğin nominal GSYH'si (IMF QNEA, çeyrek
               ortalaması kurla USD), %: cari denge ve net girişler (diğer
               yatırım türevleri içerir; eo12 = net hata ve noksan, ka12 = sermaye hesabı, rest12 = ayrıştırılmamış); toplamları = −ca12
      ca1, fdi1, pf1, oix1, res1   tek çeyrek, aynı çeyreğin GSYH'sine oran; oix: diğer yatırım + türevler
      fgnLC, fgnLCusd  yabancıların elindeki merkezi yönetim yerel para cinsi borç senetleri: payı (%) ve milyar USD
      fgnLCflow        aynı stokun kur etkisinden arındırılmış çeyreklik değişimi, milyar USD (≈ net alım; tahvil fiyatı etkisi içinde)
      fgnShare         yabancıların genel yönetim borcundaki payı, %  (IMF yatırımcı tabanı, Arslanalp–Tsuda; 2004-Q1+)
    """
    w = pd.read_csv(RAW / "wdi_macro.csv")
    fm, hpd = pd.read_csv(RAW / "fm_fiscal.csv"), pd.read_csv(RAW / "hpd_debt.csv")
    arc, wres = pd.read_csv(RAW / "wdi_archive_stdebt.csv"), pd.read_csv(RAW / "wdi_reserves.csv")
    ann = {}
    for c, g in w.groupby("cur"):
        s = {code: x.set_index("year").value for code, x in g.groupby("code")}
        S = lambda k: s.get(k, pd.Series(dtype=float))
        gdp, out = S("NY.GDP.MKTP.CD"), {}
        pc = lambda x: x / gdp * 100
        # kısa vadeli dış borç: bugünkü WDI; ülke artık yayımlanmıyorsa (CLP, UYU, PLN, HUF) WDI arşivindeki son sürüm
        std = S("DT.DOD.DSTC.CD").combine_first(arc[arc.cur == c].set_index("year").value)
        out["resStd"] = S("FI.RES.XGLD.CD") / std
        # rezerv yeterliliği (scripts/fetch_reserves.py): altın dahil rezerv, altın payı, GSYH ve geniş para oranları
        rw = {code: x.set_index("year").value for code, x in wres[wres.cur == c].groupby("code")}
        tot = rw.get("FI.RES.TOTL.CD", pd.Series(dtype=float))
        out["resTot"] = tot / 1e9
        out["goldSh"] = ((1 - S("FI.RES.XGLD.CD") / tot) * 100).clip(lower=0)
        gdpx = gdp.combine_first(rw.get("NY.GDP.MKTP.CD", pd.Series(dtype=float)))   # PLN 1990 öncesi arşiv
        out["resGdp"] = S("FI.RES.XGLD.CD") / gdpx * 100
        pcx = lambda x: x / gdpx * 100
        if "DT.DOD.DIMF.CD" in rw:                                 # rezerv − IMF kredisi (SDR tahsisatı dahil), milyar USD
            out["resExImf"] = (S("FI.RES.XGLD.CD") - rw["DT.DOD.DIMF.CD"]) / 1e9
        m2r = rw.get("FM.LBL.BMNY.IR.ZS", pd.Series(dtype=float)).combine_first(rw.get("FM.LBL.MQMY.IR.ZS", pd.Series(dtype=float)))
        out["resM2"] = 100 / m2r[m2r > 0]
        fin, fdi, pf, res, ca = S("BN.FIN.TOTL.CD"), S("BN.KLT.DINV.CD"), S("BN.KLT.PTXL.CD"), S("BN.RES.INCL.CD"), S("BN.CAB.XOKA.CD")
        out["fdi"], out["pf"], out["resUse"] = pcx(-fdi), pcx(-pf), pcx(-res)
        out["oi"] = pcx(-(fin - fdi.fillna(0) - pf.fillna(0) - res.fillna(0)))
        # net hata ve noksan ile sermaye hesabı ayrı; fin = cari denge + sermaye hesabı + net hata
        eo, ka = S("BN.KAC.EOMS.CD"), S("BN.TRF.KOGT.CD")
        out["eo"], out["ka"] = pcx(eo), pcx(ka)
        # portföy, diğer ya da doğrudan yatırım ayrı yayımlanmamış yıllar: finansmanın kalanı tek kalemde (rest)
        parts = pd.concat([fdi, pf, res], axis=1).reindex(fin.index)
        rest = -(fin - parts.fillna(0).sum(axis=1))[parts.isna().any(axis=1)] if len(fin) else fin
        # sermaye hesabı yayımlanmadan kalan fark da buraya yazılır (GSYH'nin %0,005'inden büyükse)
        gapk = (fin - ca - eo.reindex(fin.index).fillna(0) - ka.reindex(fin.index).fillna(0)).dropna()
        rest = rest.add(gapk[(gapk / gdpx * 100).abs() > 0.005], fill_value=0)
        out["rest"], out["restU"], out["caU"] = pcx(rest), rest / 1e9, ca / 1e9
        out["caP"] = pcx(ca)
        bn = lambda x: x / 1e9                                   # aynı kalemler milyar USD (Makro grafiğinde "Değer" seçimi)
        out["fdiU"], out["pfU"], out["resUseU"] = bn(-fdi), bn(-pf), bn(-res)
        out["oiU"] = bn(-(fin - fdi.fillna(0) - pf.fillna(0) - res.fillna(0)))
        out["eoU"], out["kaU"] = bn(eo), bn(ka)
        out["gdpG"] = S("NY.GDP.MKTP.KD.ZG")
        for y in GDP_BREAK_A.get(c, ()):
            out["gdpG"][y] = float("nan")
        # katkı = önceki yılın cari fiyatlı GSYH payı × reel büyüme. Sabit fiyatlı düzeyler farklı baz yıllarına zincirlendiği için toplanamaz
        def con(k, lev=None, sh=None):
            lev, sh = S(f"NE.{k}.KN") if lev is None else lev, S(f"NE.{k}.ZS") if sh is None else sh
            if not len(lev) or not len(sh):
                return pd.Series(dtype=float)
            yy = range(int(lev.index.min()), int(lev.index.max()) + 1)
            return lev.reindex(yy).pct_change(fill_method=None) * sh.reindex(yy).shift(1)
        # hanehalkı tüketimi: WDI'de yoksa toplam − kamu (Uruguay 2016'dan)
        hh, hs = S("NE.CON.PRVT.KN"), S("NE.CON.PRVT.ZS")
        if "NE.CON.TOTL.KN" in s and "NE.CON.GOVT.KN" in s:
            hh = hh.combine_first(S("NE.CON.TOTL.KN") - S("NE.CON.GOVT.KN"))
        hs = hs.combine_first(S("NE.CON.TOTL.ZS") - S("NE.CON.GOVT.ZS"))
        out["cCons"], out["cGov"] = con("", hh, hs), con("CON.GOVT")
        # hanehalkı tüketimi katkısı hesaplanamayan yıllarda (Uruguay 2016 öncesi, Arjantin 1993 öncesi) toplam tüketim (hanehalkı + kamu) tek çubuk;
        # o yıl kamu çubuğu çizilmez (çift sayım olmasın)
        tot = con("CON.TOTL")
        if len(tot):
            have = out["cCons"].dropna().index
            out["cTot"] = tot[~tot.index.isin(have)].dropna()
            out["cGov"] = out["cGov"][~out["cGov"].index.isin(out["cTot"].index)]
        # yatırım: bütün ülkelerde sabit sermaye yatırımı (stok değişimi kalanda)
        out["cInv"] = con("GDI.FTOT")
        out["cNx"] = con("EXP.GNFS").sub(con("IMP.GNFS"))
        # kalan: istatistiki fark (stok ayrılamıyorsa o da burada).
        hhgov = out["cCons"].add(out["cGov"]).combine_first(out.get("cTot", pd.Series(dtype=float)))
        out["cRes"] = out["gdpG"] - hhgov - out["cInv"] - out["cNx"]
        # stok değişimi ve değerli eşya ≈ toplam sermaye oluşumunun katkısı − sabit yatırımın katkısı. Ayrım büyüme farkına bakılmadan,
        # iki yatırım serisinin tutarlılığına göre yapılır: toplam/sabit oranının sabit ve cari fiyatlı değerleri arasındaki oran
        # 0,5–2 aralığında olmalı ve bir yılda %25'ten fazla değişmemeli. Yılların %20'sinden fazlası uymuyorsa ülkede ayrılmaz (IDR); TRY'de veri yok
        q = (S("NE.GDI.TOTL.KN") / S("NE.GDI.FTOT.KN")) / (S("NE.GDI.TOTL.ZS") / S("NE.GDI.FTOT.ZS"))
        stk = (con("GDI.TOTL") - out["cInv"]).reindex(out["cRes"].dropna().index)
        if stk.notna().any():
            q = q.reindex(range(int(q.index.min()), int(q.index.max()) + 1))
            good = (q.between(0.5, 2) & q.shift(1).between(0.5, 2) & (q / q.shift(1)).between(1 / 1.25, 1.25)).reindex(stk.index)
            if (~good[stk.notna()]).mean() <= 0.2:
                out["cStk"] = stk.where(good)
                out["cRes"] = out["cRes"] - out["cStk"].fillna(0).reindex(out["cRes"].index).fillna(0)
        if c == "MXN":                                       # 1965: WDI bileşenleri tutarsız; INEGI, 1980 fiyatlarıyla (Estadísticas históricas de México 2009, tablo 7.12)
            q = pd.read_csv(RAW / "mx_inegi_1965.csv", index_col=0)
            z = (q["1965"] - q["1964"]) / q.loc["gdp", "1964"] * 100
            for k, v in (("cCons", z.private_consumption), ("cGov", z.government_consumption), ("cInv", z.fixed_investment),
                         ("cStk", z.inventories), ("cNx", z.exports - z.imports), ("cRes", out["gdpG"][1965] - z.gdp)):
                out[k].loc[1965] = v
        out["xVol"], out["mVol"] = S("NE.EXP.GNFS.KN").pct_change(fill_method=None) * 100, S("NE.IMP.GNFS.KN").pct_change(fill_method=None) * 100
        for k, code in (("xVolI", "NE.EXP.GNFS.KN"), ("mVolI", "NE.IMP.GNFS.KN")):
            out[k] = S(code) / S(code).get(2015, float("nan")) * 100
        # maliye: IMF Fiscal Monitor genel yönetim; FM başlamadan önceki yıllar Dünya Bankası merkezi yönetim (kaynak 1 FM, 2 WDI)
        fmc = fm[fm.cur == c]
        F = lambda k: fmc[fmc.code == k].set_index("year").value
        wInt, wNl = S("GC.XPN.INTP.CN") / S("NY.GDP.MKTP.CN") * 100, S("GC.NLD.TOTL.GD.ZS")
        fPb, fNl = F("GPB_S13_POGDP_PT"), F("GNLB_S13_POGDP_PT")
        f0 = min(fPb.index.min() if len(fPb) else 9999, fNl.index.min() if len(fNl) else 9999)
        wPb = (wNl + wInt)[lambda x: x.index < f0]
        out["pb"] = fPb.combine_first(wPb)
        out["nl"] = fNl.combine_first(wNl[wNl.index < f0])
        out["intr"] = (fPb - fNl).combine_first(wInt[wInt.index < f0])
        out["fiscSrc"] = pd.Series({y: 1 if y in fPb.index or y in fNl.index else 2 for y in out["pb"].dropna().index.union(out["nl"].dropna().index)}, dtype=float)
        if c == "BRL":                                       # Brezilya 1994–2000: BCB konsolide kamu kesimi (Giambiagi 2002, IPEA, Tablo 1); kaynak 3
            br = pd.read_csv(RAW / "br_fiscal_1994_2001.csv").set_index("year")
            gap = [y for y in br.index if pd.isna(out["pb"].get(y))]
            out["pb"] = out["pb"].combine_first(br.pb.loc[gap])
            out["intr"] = out["intr"].combine_first(br.intr_nominal.loc[gap])
            out["nl"] = out["nl"].combine_first((br.pb - br.intr_nominal).loc[gap])
            out["fiscSrc"] = out["fiscSrc"].combine_first(pd.Series(3.0, index=gap))
        # kamu borcu: FM genel yönetim, yoksa IMF tarihsel kamu borcu (HPD), yoksa WDI merkezi yönetim (kaynak 1, 2, 3)
        hd = hpd[hpd.cur == c].set_index("year").value
        fd = F("G63G_S13_POGDP_PT")
        out["gdebt"] = fd.combine_first(hd).combine_first(S("GC.DOD.TOTL.GD.ZS"))
        out["gdebtSrc"] = pd.Series({y: 1 if y in fd.index else 2 if y in hd.index else 3 for y in out["gdebt"].index}, dtype=float)
        out["pcW"] = S("FS.AST.PRVT.GD.ZS")
        ann[c] = {k: {str(int(y)): sig(v, 5) for y, v in x.items() if pd.notna(v) and math.isfinite(v)} for k, x in out.items()}
        ann[c] = {k: v for k, v in ann[c].items() if v}
    # BIS çeyreklik
    q = {}
    # rezerv / yabancı bankaların kalan vadesi 1 yıla kadar alacakları (BIS konsolide, 1983-Q4'ten; bütün ülkelerde aynı tanım)
    rq = reserves_raw()
    for c, g in pd.read_csv(RAW / "bis_cbs_short.csv").groupby("cur"):
        v = {}
        for x in g.itertuples():
            r = rq[c].get(f"{x.quarter[:4]}-{int(x.quarter[-1]) * 3:02d}") if c in rq else None
            if r is not None and pd.notna(r) and x.usd_mn > 0:
                v[x.quarter] = sig(r / 1e6 / x.usd_mn, 5)
        q.setdefault(c, {})["resBis"] = v
    b = pd.read_csv(RAW / "bis_credit.csv")
    yoy = lambda s: (s / s.shift(4) - 1) * 100
    for c, g in b.groupby("cur"):
        pct = g[g.measure == "pct_gdp"].set_index("quarter").value.sort_index()
        lvl = g[g.measure == "xdc"].set_index("quarter").value.sort_index()
        # çeyrek sonu ayın 12 aylık enflasyonu: enflasyon grafiğindeki seri (Polonya'da GUS)
        pi = dict(zip(mk, inf[c]))
        qi = pd.Series({qq: pi.get(f"{qq[:4]}-{int(qq[-1]) * 3:02d}") for qq in lvl.index}, dtype=float)
        real = ((lvl / lvl.shift(4)) / (1 + qi / 100) - 1) * 100
        q.setdefault(c, {})["cr"] = {k: sig(v, 5) for k, v in pct.items() if pd.notna(v)}
        q[c]["crReal"] = {k: sig(v, 5) for k, v in real.items() if pd.notna(v) and math.isfinite(v)}
    l = pd.read_csv(RAW / "bis_lbs_banks.csv")
    for c, g in l.groupby("cur"):
        s = g.set_index("quarter").usd_mn.sort_index() / 1000
        q.setdefault(c, {})["bankExt"] = {k: sig(v, 5) for k, v in s.items() if pd.notna(v)}
    # QEDS (rezerv / kısa vadeli dış borç, rezerv / 12 ayda vadesi gelen anapara) ve çeyreklik ödemeler dengesi
    res = reserves_raw()
    qe = pd.read_csv(RAW / "qeds.csv")
    qe = qe[qe.value.abs() >= 1]                              # QEDS boş çeyrekleri sıfır ya da yuvarlama artığı yazıyor (UYU 2007 Q3: 1,6e-7 USD)
    gdp_usd = w[w.code == "NY.GDP.MKTP.CD"]
    for c, g in qe.groupby("cur"):
        S2 = lambda k: g[g.code == k].set_index("quarter").value.sort_index()
        r = pd.Series({qq: res[c].get(f"{qq[:4]}-{int(qq[-1]) * 3:02d}") if c in res else None for qq in g.quarter.unique()}, dtype=float).sort_index()
        std = S2("DT.DOD.DSTC.CD.US")
        due = sum(S2(f"DT.AMT.DECT.CD.{x}.US").reindex(r.index) for x in ("03", "36", "69", "0912")) + S2("DT.AMT.DECT.CD.IQ.US").reindex(r.index).fillna(0)
        q.setdefault(c, {})["resStdQ"] = {k: sig(v, 5) for k, v in (r / std).items() if pd.notna(v) and math.isfinite(v)}
        q[c]["resDue"] = {k: sig(v, 5) for k, v in (r / due).items() if pd.notna(v) and math.isfinite(v)}
    # çeyreklik nominal GSYH, USD: yerel para GSYH / çeyreğin ortalama kuru (IMF QNEA, cari fiyatlar)
    gn = pd.read_csv(RAW / "qnea_gdp_nominal.csv")
    # IMF'nin henüz yayımlamadığı çeyrek (supplement.csv, gdpq): IMF değeri gelince o kullanılır
    sp = pd.read_csv(RAW / "supplement.csv").query("kind == 'gdpq'").rename(columns={"currency": "cur", "period": "quarter"})[["cur", "quarter", "value"]]
    gn = pd.concat([gn, sp]).drop_duplicates(["cur", "quarter"])
    fxd = pd.read_csv(RAW / "fx_usd_daily.csv", parse_dates=["date"]).set_index("date")
    supplement(fxd, "fx")
    gdpq = {}
    for c, g in gn.groupby("cur"):
        if c not in fxd:
            continue
        f = fxd[c].dropna()
        avgq = f.groupby(f.index.to_period("Q").astype(str).str.replace("Q", "-Q")).mean()
        gdpq[c] = (g.set_index("quarter").value.sort_index() / avgq).dropna()
    # Çeyreklik GSYH yayımlanmadan önceki dönem: yıllık USD GSYH (Dünya Bankası), çeyreklere TÜFE / kur payıyla dağıtılır; dört çeyreğin toplamı
    # yıllık değere eşittir. TÜFE ya da kur eksikse dörtte bir. INR'de WDI yılı mali yıldır (Nisan–Mart). Gerçek çeyreklik veri varsa o kullanılır.
    bism = pd.read_csv(RAW / "fx_bis_monthly.csv", index_col=0)
    def gdp_est(c):
        a = gdp_usd[gdp_usd.cur == c].set_index("year").value.dropna()
        fd = fxd[c].dropna()
        fm_ = fd.groupby(fd.index.strftime("%Y-%m")).mean()
        if c in bism:
            fm_ = bism[c].dropna().combine_first(fm_)
        p = cpi[c].dropna() if c in cpi else pd.Series(dtype=float)
        if c in ifs:
            p = p.combine_first(ifs[c].dropna()) if len(p) else ifs[c].dropna()
        def qavg(s):                                          # üç ayın hepsi varsa çeyrek ortalaması
            g3 = s.groupby([f"{m[:4]}-Q{(int(m[5:7]) + 2) // 3}" for m in s.index])
            return g3.mean()[g3.count() == 3]
        wt = (qavg(p) / qavg(fm_)).dropna()
        out = {}
        for y, v in a.items():
            qs = [f"{y}-Q{i}" for i in (2, 3, 4)] + [f"{y + 1}-Q1"] if c == "INR" else [f"{y}-Q{i}" for i in (1, 2, 3, 4)]
            ws = wt.reindex(qs)
            ws = ws / ws.sum() if ws.notna().all() else pd.Series(0.25, index=qs)
            out.update((ws * v).to_dict())
        return pd.Series(out).sort_index()
    gdp_from = {}                                             # oranın bütünüyle yayımlanmış çeyreklik GSYH'ye dayandığı ilk çeyrek
    bq = pd.read_csv(RAW / "bop_q.csv")
    for c, g in bq.groupby("cur"):
        W = g.pivot_table(index="quarter", columns="code", values="value").sort_index()
        W = W[W.FAB.notna()]                                      # rezerv kalemi bazı ülkelerde bir çeyrek önce yayımlanır
        for col in ("CAB", "KAB", "FAB", "D_F", "P_F", "O_F", "F_F7", "R_F", "EO"):
            if col not in W:
                W[col] = float("nan")
        r4 = lambda s: s.rolling(4).sum()
        # oran dönemleri eşleşir: son 4 çeyreğin akımı / aynı 4 çeyreğin nominal GSYH'si (USD); GSYH eksikse oran eksik
        real = gdpq.get(c, pd.Series(dtype=float))
        first = real.first_valid_index()
        est = gdp_est(c)
        gq = real.combine_first(est[est.index < first] if first else est).reindex(W.index)
        den = gq.rolling(4).sum()                                  # 4 çeyreğin hepsi yoksa NaN
        full = real.reindex(W.index).rolling(4).sum().first_valid_index()
        if full and W.CAB.rolling(4).sum().first_valid_index() < full:
            gdp_from[c] = full
        pc = lambda s: r4(s) / den * 100
        items = {"ca12": W.CAB, "fdi12": -W.D_F, "pf12": -W.P_F, "oi12": -W.O_F, "der12": -W.F_F7,
                 "res12": -W.R_F, "eo12": W.EO, "ka12": W.KAB}
        # dört çeyreğinin tümü yayımlanmamış kalem boş kalır (sıfır sayılmaz); yayımlanmış çeyrekleri ayrıştırılmamış kısımdadır
        got = sum(r4(s).fillna(0) for k, s in items.items() if k != "ca12")
        rest4 = (-r4(W.CAB) - got).where(lambda v: v.abs() > 5e-5 * r4(W.CAB.abs()).clip(lower=1e8) * 20)
        for k, v in (("rest12", rest4 / den * 100), ("rest12U", rest4 / 1e9)):
            q.setdefault(c, {})[k] = {kk: sig(x, 5) for kk, x in v.items() if pd.notna(x) and math.isfinite(x)}
        # Karşılaştırma sekmesi: türevler dâhil diğer yatırım (yıllık WDI tanımıyla aynı) ve tek çeyreklik oranlar
        ox = W.O_F + W.F_F7.fillna(0)
        one = {"ca1": W.CAB, "fdi1": -W.D_F, "pf1": -W.P_F, "oix1": -ox, "res1": -W.R_F}
        for k, x in [("oix12", pc(-ox))] + [(k, x / gq * 100) for k, x in one.items()]:
            q.setdefault(c, {})[k] = {kk: sig(v, 4) for kk, v in x.items() if pd.notna(v) and math.isfinite(v)}
        for k, s in items.items():
            q.setdefault(c, {})[k] = {kk: sig(v, 5) for kk, v in pc(s).items() if pd.notna(v) and math.isfinite(v)}
            # aynı son 4 çeyrek toplamı, milyar USD (GSYH'ye bölünmeden; 4 çeyreğin hepsi gerekir)
            q[c][k + "U"] = {kk: sig(v, 5) for kk, v in (s.rolling(4).sum() / 1e9).items() if pd.notna(v) and math.isfinite(v)}
    # yabancıların elindeki kamu borcu (IMF yatırımcı tabanı, Arslanalp–Tsuda; scripts/parse_investor_base.py ile elle)
    ibp = RAW / "investor_base.csv"
    if ibp.exists():
        ib = pd.read_csv(ibp)
        fx = pd.read_csv(RAW / "fx_usd_daily.csv", parse_dates=["date"]).set_index("date")
        supplement(fx, "fx")
        for c, g in ib.groupby("cur"):
            P = g.pivot_table(index="quarter", columns="measure", values="value").sort_index()
            put = lambda k, s: q.setdefault(c, {}).__setitem__(k, {kk: sig(v, 5) for kk, v in s.items() if pd.notna(v) and math.isfinite(v)})
            if "fgnLC_share" in P: put("fgnLC", P.fgnLC_share * 100)
            if "fgnLC_usd" in P: put("fgnLCusd", P.fgnLC_usd)
            if "fgn_share" in P: put("fgnShare", P.fgn_share * 100)
            if "fgnLC_usd" in P and c in fx:
                # kur etkisinden arındırılmış çeyreklik değişim ≈ net alım: stok çeyrek sonu kurla yerel paraya, değişim ortalama kurla dolara
                f = fx[c].dropna()
                per = f.index.to_period("Q").astype(str).str.replace("Q", "-Q")
                end, avg = f.groupby(per).last(), f.groupby(per).mean()
                lc = P.fgnLC_usd * end.reindex(P.index)
                put("fgnLCflow", lc.diff() / avg.reindex(P.index))
    # çeyreklik reel GSYH, yıllık değişim % (IMF QNEA, zincirleme hacim, mevsimsellikten arındırılmamış)
    qn = pd.read_csv(RAW / "qnea_gdp.csv")
    for c, g in qn.groupby("cur"):
        s = g.set_index("quarter").value.sort_index()
        q.setdefault(c, {})["rgdpQ"] = {k: sig(v, 5) for k, v in ((s / s.shift(4) - 1) * 100).items() if pd.notna(v) and math.isfinite(v) and k[:4] not in GDP_BREAK_Q.get(c, ())}
    # IMF'nin henüz yayımlamadığı çeyrek (supplement.csv, rgdpq: yıllık değişim %); IMF değeri gelince o kullanılır
    for r in pd.read_csv(RAW / "supplement.csv").query("kind == 'rgdpq'").itertuples():
        q.setdefault(r.currency, {}).setdefault("rgdpQ", {}).setdefault(r.period, sig(r.value, 5))
    tr = pd.read_csv(RAW / "tr_reserves.csv", index_col=0)
    wk = pd.read_csv(RAW / "tr_reserves_weekly.csv") if (RAW / "tr_reserves_weekly.csv").exists() else None
    # 2019 öncesi TCMB rezervleri: elle indirilen EVDS dosyası (scripts/parse_evds_reserves.py), günlük sitenin ilk gününden önceki haftalar
    evp = RAW / "tr_reserves_evds.csv"
    if evp.exists() and wk is not None:
        ev = pd.read_csv(evp)
        pre = ev[ev.date < wk.date.min()][["date", "gross_busd", "nir_busd"]]
        wk = pd.concat([pre, wk], ignore_index=True)
        pm = pre.assign(date=pd.to_datetime(pre.date)).set_index("date").resample("ME").last()   # ay sonu: o ayın son haftası (günlük siteyle aynı kural)
        pm.index = pm.index.strftime("%Y-%m")
        tr = pd.concat([pm[~pm.index.isin(tr.index)], tr]).sort_index()
    tr = tr.reindex(mk)
    trres = {k: [sig(v, 5) if pd.notna(v) else None for v in tr[col].tolist()] for k, col in (("gross", "gross_busd"), ("nir", "nir_busd"), ("exSwap", "net_ex_swap_est_busd"))}
    if evp.exists():                                          # rezerv bileşimi: altın ve döviz, ay sonu (EVDS TP.AB.C1 / C2, 1987'den bugüne)
        gm = pd.read_csv(evp, parse_dates=["date"]).set_index("date")[["gold_busd", "fx_busd"]].resample("ME").last()
        gm.index = gm.index.strftime("%Y-%m")
        gm = gm.reindex(mk)
        trres["gold"] = [sig(v, 5) if pd.notna(v) else None for v in gm.gold_busd.tolist()]
        trres["fx"] = [sig(v, 5) if pd.notna(v) else None for v in gm.fx_busd.tolist()]
    kvp = RAW / "tr_kvdb.csv"                                 # TCMB kısa vadeli dış borç (günlük siteden), milyar USD
    if kvp.exists():
        kv = pd.read_csv(kvp, index_col=0).reindex(mk)
        for k, col in (("stOrig", "st_original_busd"), ("stRem", "st_remaining_busd")):
            if col in kv:
                trres[k] = [sig(v, 5) if pd.notna(v) else None for v in kv[col].tolist()]
    ar = pd.read_csv(RAW / "tr_archive.csv")
    ks = ar[ar.series == "debt_short"]                          # 2005 öncesi yalnız çeyrek sonları
    old = {f"{p[:4]}-{int(p[-1]) * 3:02d}": v / 1e3 for p, v in zip(ks.period, ks.value)}
    if "stOrig" in trres:
        trres["stOrig"] = [v if v is not None else sig(old[m], 5) if m in old else None for m, v in zip(mk, trres["stOrig"])]
    if wk is not None:                                          # net rezerv 2000–2001: o günkü USD kuruyla
        usd = pd.read_csv(RAW / "fx_usd_daily.csv", usecols=["date", "TRY"]).dropna().set_index("date").TRY
        nr = ar[ar.series == "nir_program"]
        nr = pd.Series({d: v / usd[:d].iloc[-1] / 1e6 for d, v in zip(nr.period, nr.value)})
        wk["nir_busd"] = wk.nir_busd.where(wk.nir_busd.notna(), wk.date.map(nr))
        pm = nr.rename(index=lambda d: d[:7]).groupby(level=0).last()
        trres["nir"] = [v if v is not None else sig(pm[m], 5) if m in pm.index else None for m, v in zip(mk, trres["nir"])]
    # TCMB rezervleri kendi sıklığında, son gözleme kadar (aylık eksen rates.json'un son ayında biter)
    trw = {}
    if wk is not None:
        trw = {"dates": wk.date.tolist(), "gross": [sig(v, 5) if pd.notna(v) else None for v in wk.gross_busd], "nir": [sig(v, 5) if pd.notna(v) else None for v in wk.nir_busd]}
        if (RAW / "tr_reserves_exswap_daily.csv").exists():
            dx = pd.read_csv(RAW / "tr_reserves_exswap_daily.csv")
            trw["exDates"], trw["exSwap"] = dx.date.tolist(), [sig(v, 5) for v in dx.net_ex_swap_est_busd]
    tq = tr_quarterly()
    tq["rgdpQ"] = {**tq["rgdpQ"], **q["TRY"]["rgdpQ"]}                                # 1996'dan itibaren IMF
    for t in tq["cResQ"]:                                                            # kalan, gösterilen büyümeye göre: katkıların toplamı büyümeye eşit
        if t in tq["rgdpQ"]:
            tq["cResQ"][t] = round(tq["rgdpQ"][t] - sum(tq[k][t] for k in ("cConsQ", "cGovQ", "cInvQ", "cNxQ")), 4)
    q["TRY"].update(tq)
    lab = build_labour(ann, q, mk)
    dz = pd.read_csv(RAW / "dollarization.csv", index_col="month").reindex(mk)          # mevduat dolarizasyonu, %, ay sonu
    dol = {c: [None if pd.isna(v) else v for v in dz[c]] for c in dz}
    return {"ann": ann, "q": q, "trres": trres, "trresW": trw, "gdpFrom": gdp_from, "trLab": lab, "labBrk": LAB_BRK, "dol": dol}


# İş gücü: serinin kapsamı ya da nüfus tabanı değiştiği ilk dönem; değişim bu sınırın iki yanı arasında hesaplanmaz (app.js ewSer)
LAB_BRK = {"TRY": {"empN": "2004", "uneN": "2004"}, "UYU": {"empNQ": "2006-Q1", "uneNQ": "2006-Q1"},
           "ILS": {"empNQ": "2012-Q1", "uneNQ": "2012-Q1"}, "ZAR": {"empNQ": "2008-Q1", "uneNQ": "2008-Q1"}}


def build_labour(ann, q, mk):
    """İş gücü piyasası (scripts/fetch_labour.py): işsizlik, katılım, istihdam ve atıl iş gücü oranı (%), istihdam ve işsiz (milyon kişi).
    Yıllık: 1991'den ILO'nun karşılaştırılabilir ülke tahmini (bütün ülke, 15+; anketi olan yılda işsizlik oranı anketle aynı), öncesi ulusal anket:
      unR     bütün ülkeler (COP 1980 hariç: yayımlanan oran kendi işsiz ve istihdam sayılarıyla çelişiyor)
      lfpr    yalnız tanımı ILO serisiyle uyuşanlar (LAB_PRE); epr = lfpr · (1 − işsizlik), ILO serisindeki özdeşlik
      empN, uneN  yalnız bütün ülkeyi kapsayan anketler, ortak yıldaki ILO / anket oranıyla zincirlenir
      TRY     sayılar TÜİK anketinden (1988+; 2004'te nüfus tabanı değişti); atıl iş gücü 2013'e kadar ILO, 2014'ten TÜİK aylıklarının ortalaması
    Çeyreklik: ulusal anket, mevsim etkisi arındırılmamış. TRY: TÜİK'in arındırılmış aylık serisinin üç aylık ortalaması.
    ILS 2017 çeyreklik sayıları boş (kaynakta dörtte birine düşüyor)."""
    d = pd.read_csv(RAW / "labour_ilo.csv", dtype={"period": str})
    t = pd.read_csv(RAW / "labour_tr_tuik.csv", index_col=0)
    G = {k: g.set_index("period").value.sort_index() for k, g in d.groupby(["set", "freq", "code", "cur"])}
    none = pd.Series(dtype=float)
    LAB_PRE = {"BRL": "1989", "CLP": "1980", "IDR": "1977", "TRY": "1988"}
    LINK = {"BRL": ("1989", "1992"), "CLP": ("1975", "1991"), "IDR": ("1977", "1991"), "ILS": ("1969", "1991"), "PLN": ("1990", "1991")}
    put = lambda o, k, s: o.__setitem__(k, {p: sig(v, 5) for p, v in s.sort_index().items() if pd.notna(v) and math.isfinite(v)}) if s.notna().any() else None
    for c in TARGETS:
        A = lambda st, k: G.get((st, "A", k, c), none)
        o = ann.setdefault(c, {})
        u0 = A("survey", "unR")
        u0 = u0[(u0.index < "1991") & ~((c == "COP") & (u0.index == "1980"))]
        u = A("model", "unR").combine_first(u0)
        lf = A("model", "lfpr")
        er = A("model", "epr")
        if c in LAB_PRE:
            l0 = A("survey", "lfpr")
            lf = lf.combine_first(l0[(l0.index >= LAB_PRE[c]) & (l0.index < "1990")])
        er = er.combine_first((lf * (1 - u / 100))[lambda x: x.index < "1991"]) if c in LAB_PRE else er
        put(o, "unR", u), put(o, "lfpr", lf), put(o, "epr", er)
        for k in ("empN", "uneN"):
            if c == "TRY":
                s = A("survey", k)[lambda x: x.index >= "1988"]
            else:
                s = A("model", k)
                if c in LINK:
                    a, y = LINK[c]
                    f = A("model", "empN")[y] / A("survey", "empN")[y]
                    s0 = A("survey", k)
                    s = s.combine_first(s0[(s0.index >= a) & (s0.index < "1991")] * f)
            put(o, k, s / 1000)
        lu = A("survey", "lu4")
        if c == "TRY":
            m = t.lu4.dropna()
            g = m.groupby(m.index.str[:4])
            lu = lu[lu.index < "2014"].combine_first(g.mean()[g.count() == 12])
        put(o, "lu4", lu)
        for k in ("unR", "lfpr", "epr", "empN", "uneN", "lu4"):
            if c == "TRY":
                m = t[k].dropna()
                g = m.groupby([f"{x[:4]}-Q{(int(x[5:7]) + 2) // 3}" for x in m.index])
                s = g.mean()[g.count() == 3]
            else:
                s = G.get(("survey", "Q", k, c), none)
                if c == "ILS" and k in ("empN", "uneN"):
                    s = s[~s.index.str.startswith("2017")]
            put(q.setdefault(c, {}), k + "Q", s / 1000 if k in ("empN", "uneN") else s)
        for e, n, x in (("empN", "uneN", o), ("empNQ", "uneNQ", q[c])):   # sayılar yalnız ikisi birlikte varsa (toplamları işgücüdür)
            both = x[e].keys() & x[n].keys()
            x[e], x[n] = {p: v for p, v in x[e].items() if p in both}, {p: v for p, v in x[n].items() if p in both}
    t = t.reindex(mk)
    return {k: [sig(v / 1000 if k in ("empN", "uneN") else v, 5) if pd.notna(v) else None for v in t[k].tolist()] for k in ("unR", "lfpr", "epr", "empN", "uneN", "lu4")}


def build_try_daily(rates):
    """TRY gecelik faizleri, günlük (scripts/fetch_try_rates.py): on = bankalararası gecelik faiz, 2002-02-20'den TCMB borç alma faizi; tlref = BIST gecelik repo, 2019'dan TLREF. Son veri ayında biter."""
    end = (pd.Period(rates["start"], "M") + rates["n"] - 1).strftime("%Y-%m-31")
    on = pd.read_csv(RAW / "tr_on_rates.csv")
    tl = pd.read_csv(RAW / "tr_tlref.csv")
    pick = lambda d, v: [[a, sig(b, 6)] for a, b in zip(d, v) if a <= end]
    ib, rp = pd.read_csv(RAW / "tr_interbank_daily.csv"), pd.read_csv(RAW / "tr_bist_repo_daily.csv")      # EVDS: bankalararası gecelik (1990 – Şubat 2002), BIST gecelik repo (2011–2018)
    # 2011'de repo serisinde 9–28 günlük boşluklar var: son değer en çok 7 gün taşınır, sonrası null (sitede TCMB borçlanma faizi, alternatif seri)
    rows = pick(rp.date, rp.rate)
    for a, b in zip(rows, rows[1:]):
        if (pd.Timestamp(b[0]) - pd.Timestamp(a[0])).days > 7:
            rows.append([(pd.Timestamp(a[0]) + pd.Timedelta(days=8)).strftime("%Y-%m-%d"), None])
    dump({"on": pick(ib.date, ib.rate) + pick(on.date, on.borrow), "tlref": sorted(rows, key=lambda x: x[0]) + pick(tl.date, tl.tlref)}, OUT / "try_rates.json")


def build_daily(rates):
    """daily_rates.json: gecelik Selic, [gün, iş günü başına %] (scripts/fetch_daily_rates.py); Arjantin bankalararası faizi. Son veri ayında biter."""
    end = (pd.Period(rates["start"], "M") + rates["n"] - 1).strftime("%Y-%m-31")
    s = pd.read_csv(RAW / "br_selic_daily.csv")
    n = int((s.date <= end).sum())
    # ARS: BCRA günlük bankalararası faizi, değiştiği günler (scripts/fetch_ars_call.py). Bankalararası işlem yapılmayan günlerde
    # o ayın mevduat faizi, üçüncü değer 1 (alternatif seri)
    a = pd.read_csv(RAW / "ars_call_daily.csv")
    dep = pd.read_csv(RAW / "ifs_econstats_proxies.csv", index_col=0).ARS_dep_ifs
    ars, last = [], None
    for d, r in zip(a.date, a.rate):
        x = (sig(r, 6), 0) if r > 0 else (sig(dep[d[:7]], 6), 1)
        if d <= end and x != last:
            ars.append([d, *x])
            last = x
    dump({"selic": [[a, sig(b, 6)] for a, b in zip(s.date[:n], s.i[:n])], "ars": ars}, OUT / "daily_rates.json")


def main():
    rates = build_rates()
    build_try_daily(rates)
    build_daily(rates)
    d, me = build_fx()
    mac = build_macro(rates)
    print("macro links:", mac["links"])
    (OUT / "programs.json").read_text(encoding="utf-8")       # must exist (edited by hand)
    print("rates months:", rates["n"], "daily days:", len(d), "month-ends:", len(me["days"]))
    for c in TARGETS + FUNDING:
        r = rates["cur"][c]["rate"]
        n = sum(v is not None for v in r)
        npx = sum(v is not None for v in rates["cur"][c].get("proxy", []))
        print(f"  {c}: rate months {n}" + (f", proxy months {npx}" if npx else ""))


if __name__ == "__main__":
    main()
