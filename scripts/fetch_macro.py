"""Downloads the macro series used to compare CDI with real appreciation, reserves and the current account.

Writes wide CSVs to data/raw/ (one column per currency code):
  reer_bis_broad.csv   BIS WS_EER, monthly real effective exchange rate, broad basket (1994+), rise = appreciation
  reer_imf.csv         IMF EER, REER_IX_RY2010_ACW_RCPI, monthly (1979+), rise = appreciation
  cpi_imf.csv          IMF CPI, all items index, monthly, every target and funding currency (EUR = Germany, FRF = France,
                       NLG = Netherlands); used for inflation and for the bilateral real-rate proxy
  cpi_ifs_econstats.csv  IMF IFS CPI (line 64) from the EconStats mirror, 1957-2009; fills inflation before the IMF
                       series starts (ARS_old is IFS line 64.B, base 1995=100000)
  reserves_imf.csv     IMF IL, reserves excluding gold, USD, end of month
  imports_imf.csv      IMF IMTS, goods imports from the world, USD, monthly (CIF; FOB where CIF is missing)
  exports_imf.csv      IMF IMTS, goods exports to the world, USD, monthly (FOB)
  exports_wto.csv      WDI TX.VAL.MRCH.CD.WT (WTO), goods exports, USD, annual; used for years without monthly data
  ca_wdi.csv           World Bank WDI BN.CAB.XOKA.GD.ZS, current account balance, % of GDP, annual (actual; no projections)
  wdi_macro.csv        World Bank WDI, annual, long (cur, year, code, value): short-term external debt and reserves, balance-of-
                       payments financing (FDI, portfolio, financial account, reserves), GDP and real expenditure components,
                       central government net lending and interest, private credit / GDP (WDI_CODES below)
  bis_credit.csv       BIS total credit (WS_TC), credit to the private non-financial sector from all sectors, quarterly:
                       % of GDP and the level in domestic currency (adjusted for breaks), long (cur, quarter, measure, value)
  bis_lbs_banks.csv    BIS locational banking statistics (WS_LBS_D_PUB): cross-border claims of all reporting banks on banks in
                       the country, all instruments and currencies, USD million, quarterly (= the country's banks' debt to
                       foreign banks)
  fm_fiscal.csv        IMF Fiscal Monitor (IMF.FAD FM), general government, annual, % of GDP: primary balance (GPB), net
                       lending (GNLB), gross debt (G63G); years after the last completed year (projections) are dropped
  hpd_debt.csv         IMF Historical Public Debt (IMF.FAD HPD), gross government debt, % of GDP, annual (to 2015)
  qeds.csv             World Bank QEDS (source 22), quarterly, USD: short-term external debt by original maturity
                       (DT.DOD.DSTC.CD.US) and principal falling due within 12 months (DT.AMT.DECT.CD.{IQ,03,36,69,0912}.US),
                       long (cur, quarter, code, value)
  bop_q.csv            IMF BOP (BPM6), quarterly, USD: current account (CAB), capital account (KAB), financial account
                       balance (FAB), direct investment (D_F), portfolio (P_F), derivatives (F_F7), other investment (O_F),
                       net errors and omissions (EO); long (cur, quarter, code, value)
  investor_base.csv    IMF Sovereign Debt Investor Base (Arslanalp-Tsuda): not downloaded here (imf.org refuses scripts);
                       written by scripts/parse_investor_base.py from the hand-downloaded workbook
  qnea_gdp.csv         IMF QNEA, quarterly real GDP (B1GQ, chain-linked volume, not seasonally adjusted), domestic
                       currency, long (cur, quarter, value)
  qnea_gdp_nominal.csv IMF QNEA, quarterly nominal GDP (B1GQ, current prices, NSA), domestic currency; the denominator of the
                       12-month current account and financing ratios (same four quarters)
  tr_kvdb.csv          CBRT short-term external debt, USD bn, monthly, from the daily site's data/kvdb.csv (EVDS bie_kvdbs
                       TP.KVDB19 original maturity; bie_kalanvade TP.KALANVADE.K20 remaining maturity and its sectors)
  tr_reserves_weekly.csv, tr_reserves_exswap_daily.csv  the same CBRT reserves at their own frequency (weekly; daily
                       estimate), up to the last observation
  tr_reserves.csv      CBRT reserves from the daily site (github.com/CemKarakutuk/try-unhedged-carry, data/reserves*.csv),
                       month-end: gross, net international reserves (Stand-By definition) and the estimated net reserves
                       excluding swaps (daily site's estimate, 2021+), USD billion

Run:  python scripts/fetch_macro.py   (then python scripts/build_data.py)
"""
from __future__ import annotations

import io
import json
import ssl
import urllib.request
from pathlib import Path

import pandas as pd

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
CODES = {"TRY": ("TR", "TUR"), "ARS": ("AR", "ARG"), "BRL": ("BR", "BRA"), "CLP": ("CL", "CHL"), "COP": ("CO", "COL"),
         "HUF": ("HU", "HUN"), "IDR": ("ID", "IDN"), "ILS": ("IL", "ISR"), "INR": ("IN", "IND"), "MXN": ("MX", "MEX"),
         "PLN": ("PL", "POL"), "RUB": ("RU", "RUS"), "UYU": ("UY", "URY"), "ZAR": ("ZA", "ZAF")}
ISO3 = {v[1]: k for k, v in CODES.items()}
ISO2 = {v[0]: k for k, v in CODES.items()}
IMF = "https://api.imf.org/external/sdmx/2.1/data/IMF.STA,{flow}/{key}"
CSV_HDR = {"Accept": "application/vnd.sdmx.data+csv;version=1.0.0", "User-Agent": "Mozilla/5.0"}


def _ctx():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def get(url: str, headers: dict | None = None) -> bytes:
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=600, context=_ctx()) as r:
        return r.read()


def imf(flow: str, key: str) -> pd.DataFrame:
    x = pd.read_csv(io.BytesIO(get(IMF.format(flow=flow, key=key), CSV_HDR)), low_memory=False)
    x = x.dropna(subset=["OBS_VALUE"])
    x["month"] = pd.to_datetime(x.TIME_PERIOD.str.replace("-M", "-"), format="%Y-%m").dt.strftime("%Y-%m")
    return x


def wide(x: pd.DataFrame, col: str, mapping: dict) -> pd.DataFrame:
    x = x[x[col].isin(mapping)].copy()
    x["cur"] = x[col].map(mapping)
    return x.pivot_table(index="month", columns="cur", values="OBS_VALUE", aggfunc="last").sort_index()


def econstats_cpi(page: str) -> dict:
    """Consumer-price index rows of an EconStats IFS page: {row name: monthly Series indexed 'YYYY-MM'}"""
    import html as H
    import re
    cells = lambda r: [H.unescape(re.sub(r"<[^>]+>", "", c)).replace("\xa0", " ").strip() for c in re.split(r"<td[^>]*>", r, flags=re.I)[1:]]
    hdr, out = None, {}
    for r in re.split(r"<tr[^>]*>", page, flags=re.I):
        c = cells(r)
        if hdr is None and "1957.Jan" in c:
            hdr, off = c, c.index("1957.Jan")
            continue
        if hdr and len(c) > 8 and re.search(r"Consumer Prices", c[0]) and "Index" in c[1]:
            vals = {}
            for i in range(off, min(len(hdr), len(c))):
                try:
                    vals[pd.Period(hdr[i].replace(".", "-"), "M").strftime("%Y-%m")] = float(c[i].replace(",", ""))
                except ValueError:
                    pass
            out[c[0]] = pd.Series(vals)
    return out


WDI_CODES = ["DT.DOD.DSTC.CD", "FI.RES.XGLD.CD", "BN.CAB.XOKA.CD", "BN.KLT.DINV.CD", "BN.KLT.PTXL.CD", "BN.FIN.TOTL.CD",
             "BN.RES.INCL.CD", "NY.GDP.MKTP.CD", "NY.GDP.MKTP.CN", "NY.GDP.MKTP.KN", "NY.GDP.MKTP.KD.ZG", "NE.CON.PRVT.KN",
             "NE.CON.GOVT.KN", "NE.CON.TOTL.KN", "NE.GDI.TOTL.KN", "NE.GDI.FTOT.KN", "NE.EXP.GNFS.KN", "NE.IMP.GNFS.KN", "GC.NLD.TOTL.GD.ZS",
             "GC.XPN.INTP.CN", "GC.DOD.TOTL.GD.ZS", "FS.AST.PRVT.GD.ZS",
             # büyümeye katkı ağırlıkları (cari fiyatlarla GSYH payı); sermaye hesabı ve net hata
             "NE.CON.PRVT.ZS", "NE.CON.GOVT.ZS", "NE.CON.TOTL.ZS", "NE.GDI.TOTL.ZS", "NE.GDI.FTOT.ZS", "NE.EXP.GNFS.ZS", "NE.IMP.GNFS.ZS",
             "BN.TRF.KOGT.CD", "BN.KAC.EOMS.CD"]
UA = {"User-Agent": "dezenflasyon-carry-data/1.0"}


def imf_fad(flow: str, key: str) -> pd.DataFrame:
    x = pd.read_csv(io.BytesIO(get(f"https://api.imf.org/external/sdmx/2.1/data/IMF.FAD,{flow}/{key}", CSV_HDR | UA)), low_memory=False)
    return x.dropna(subset=["OBS_VALUE"])


def fetch_exports():
    """Aylık mal ihracatı (IMF IMTS, FOB) ve DTÖ yıllık toplamları. Tek başına da çalıştırılabilir."""
    iso3 = "+".join(ISO3)
    wide(imf("IMTS", f"{iso3}.XG_FOB_USD.G001.M"), "COUNTRY", ISO3).to_csv(RAW / "exports_imf.csv")
    wd = json.loads(get(f"https://api.worldbank.org/v2/country/{';'.join(ISO3)}/indicator/TX.VAL.MRCH.CD.WT?format=json&per_page=20000&date=1957:2030"))
    rows = [(ISO3[x["countryiso3code"]], int(x["date"]), x["value"]) for x in wd[1] if x["value"] is not None]
    pd.DataFrame(rows, columns=["cur", "year", "value"]).sort_values(["cur", "year"]).to_csv(RAW / "exports_wto.csv", index=False)


def fetch_group_b():
    """B grubu: QEDS ve çeyreklik ödemeler dengesi. IRFCL (kullanılabilir rezerv) IMF'in yeni API'sinde yok;
    Arslanalp–Tsuda yatırımcı tabanı veri seti imf.org'dan otomatik indirilemiyor (403) — aşılmaz."""
    iso3 = ";".join(v[1] for v in CODES.values())
    rows = []
    for code in ["DT.DOD.DSTC.CD.US"] + [f"DT.AMT.DECT.CD.{b}.US" for b in ("IQ", "03", "36", "69", "0912")]:
        wd = json.loads(get(f"https://api.worldbank.org/v2/country/{iso3}/indicator/{code}?source=22&format=json&per_page=20000", UA))
        rows += [(ISO3[x["countryiso3code"] or x["country"]["id"]], x["date"][:4] + "-" + x["date"][4:], code, x["value"]) for x in (wd[1] or []) if x["value"] is not None]
    pd.DataFrame(rows, columns=["cur", "quarter", "code", "value"]).to_csv(RAW / "qeds.csv", index=False)
    iso = "+".join(v[1] for v in CODES.values())
    b = pd.read_csv(io.BytesIO(get(f"https://api.imf.org/external/sdmx/2.1/data/IMF.STA,BOP/{iso}.NETCD_T+NNAFANIL_T.CAB+FAB+D_F+P_F+O_F+F_F7+EO+KAB.USD.Q", CSV_HDR | UA)), low_memory=False)
    b = b.dropna(subset=["OBS_VALUE"])
    # rezerv varlıkları (R_F): varlık artışı pozitif
    f = pd.read_csv(io.BytesIO(get(f"https://api.imf.org/external/sdmx/2.1/data/IMF.STA,BOP/{iso}.A_T.R_F.USD.Q", CSV_HDR | UA)), low_memory=False)
    b = pd.concat([b, f.dropna(subset=["OBS_VALUE"])])
    pd.DataFrame({"cur": b.COUNTRY.map(ISO3), "quarter": b.TIME_PERIOD, "code": b.INDICATOR, "value": b.OBS_VALUE}).to_csv(RAW / "bop_q.csv", index=False)
    g = pd.read_csv(io.BytesIO(get(f"https://api.imf.org/external/sdmx/2.1/data/IMF.STA,QNEA/{iso}.B1GQ.Q.NSA.XDC.Q", CSV_HDR | UA)), low_memory=False)
    g = g.dropna(subset=["OBS_VALUE"])
    pd.DataFrame({"cur": g.COUNTRY.map(ISO3), "quarter": g.TIME_PERIOD, "value": g.OBS_VALUE}).to_csv(RAW / "qnea_gdp.csv", index=False)
    g = pd.read_csv(io.BytesIO(get(f"https://api.imf.org/external/sdmx/2.1/data/IMF.STA,QNEA/{iso}.B1GQ.V.NSA.XDC.Q", CSV_HDR | UA)), low_memory=False)
    g = g.dropna(subset=["OBS_VALUE"])
    pd.DataFrame({"cur": g.COUNTRY.map(ISO3), "quarter": g.TIME_PERIOD, "value": g.OBS_VALUE, "scale": g.SCALE}).to_csv(RAW / "qnea_gdp_nominal.csv", index=False)


def fetch_group_a():
    """Kriz/normalleşme makro verileri, A grubu"""
    iso3 = ";".join(v[1] for v in CODES.values())
    rows = []
    for code in WDI_CODES:
        wd = json.loads(get(f"https://api.worldbank.org/v2/country/{iso3}/indicator/{code}?format=json&per_page=20000&date=1960:2030", UA))
        rows += [(ISO3[x["countryiso3code"]], int(x["date"]), code, x["value"]) for x in (wd[1] or []) if x["value"] is not None]
    pd.DataFrame(rows, columns=["cur", "year", "code", "value"]).sort_values(["cur", "code", "year"]).to_csv(RAW / "wdi_macro.csv", index=False)
    cc = "+".join(v[0] for v in CODES.values())
    out = []
    for measure, key in (("pct_gdp", "770"), ("xdc", "XDC")):
        b = pd.read_csv(io.BytesIO(get(f"https://stats.bis.org/api/v1/data/WS_TC/Q.{cc}.P.A.M.{key}.A?format=csv", UA))).dropna(subset=["OBS_VALUE"])
        out += [(ISO2[r.BORROWERS_CTY], r.TIME_PERIOD, measure, r.OBS_VALUE) for r in b.itertuples()]
    pd.DataFrame(out, columns=["cur", "quarter", "measure", "value"]).to_csv(RAW / "bis_credit.csv", index=False)
    l = pd.read_csv(io.BytesIO(get(f"https://stats.bis.org/api/v1/data/WS_LBS_D_PUB/Q.S.C.A.TO1.A.5J.A.5A.B.{cc}.N?format=csv", UA))).dropna(subset=["OBS_VALUE"])
    pd.DataFrame([(ISO2[r.L_CP_COUNTRY], r.TIME_PERIOD, r.OBS_VALUE) for r in l.itertuples()], columns=["cur", "quarter", "usd_mn"]).to_csv(RAW / "bis_lbs_banks.csv", index=False)
    iso = "+".join(v[1] for v in CODES.values())
    fm = imf_fad("FM", f"{iso}.GPB_S13_POGDP_PT+GNLB_S13_POGDP_PT+G63G_S13_POGDP_PT.A")
    last = pd.Timestamp.today().year - 1                      # tahmin yıllarını alma
    fm = fm[fm.TIME_PERIOD.astype(int) <= last]
    pd.DataFrame({"cur": fm.COUNTRY.map(ISO3), "year": fm.TIME_PERIOD.astype(int), "code": fm.INDICATOR, "value": fm.OBS_VALUE}).to_csv(RAW / "fm_fiscal.csv", index=False)
    hp = imf_fad("HPD", iso)
    pd.DataFrame({"cur": hp.COUNTRY.map(ISO3), "year": hp.TIME_PERIOD.astype(int), "value": hp.OBS_VALUE}).to_csv(RAW / "hpd_debt.csv", index=False)
    fetch_group_b()
    base = "https://raw.githubusercontent.com/CemKarakutuk/try-unhedged-carry/main/data/"
    w = pd.read_csv(io.BytesIO(get(base + "reserves.csv", UA)), parse_dates=["date"])
    d = pd.read_csv(io.BytesIO(get(base + "reserves_daily.csv", UA)), parse_dates=["date"])
    m = lambda df, col: df.dropna(subset=[col]).set_index("date")[col].resample("ME").last()
    tr = pd.DataFrame({"gross_busd": m(w, "gross_busd"), "nir_busd": m(w, "net_busd"), "net_ex_swap_est_busd": m(d, "net_ex_swap_est_busd")})
    tr.index = tr.index.strftime("%Y-%m")
    tr.rename_axis("month").to_csv(RAW / "tr_reserves.csv")
    # kendi sıklığında, son gözleme kadar (grafik aylık eksende kesilmesin)
    w[["date", "gross_busd", "net_busd"]].rename(columns={"net_busd": "nir_busd"}).to_csv(RAW / "tr_reserves_weekly.csv", index=False)
    d.dropna(subset=["net_ex_swap_est_busd"])[["date", "net_ex_swap_est_busd"]].to_csv(RAW / "tr_reserves_exswap_daily.csv", index=False)
    # TCMB kısa vadeli dış borç: orijinal ve kalan vadeye göre (günlük site EVDS'ten çekip data/kvdb.csv'ye yazar)
    try:
        kv = pd.read_csv(io.BytesIO(get(base + "kvdb.csv", UA)), index_col=0)
        kv.to_csv(RAW / "tr_kvdb.csv")
    except Exception as e:                                    # günlük sitede henüz yayımlanmadıysa eski dosya kalır
        print("tr_kvdb: not available yet on the daily site:", str(e)[:80])


def main():
    iso3 = "+".join(v[1] for v in CODES.values())
    # BIS broad REER
    b = pd.read_csv(io.BytesIO(get("https://stats.bis.org/api/v1/data/WS_EER/M.R.B." + "+".join(v[0] for v in CODES.values()) + "?format=csv")))
    b = b.dropna(subset=["OBS_VALUE"]).rename(columns={"TIME_PERIOD": "month"})
    wide(b, "REF_AREA", ISO2).to_csv(RAW / "reer_bis_broad.csv")
    # IMF REER
    wide(imf("EER", f"{iso3}.REER_IX_RY2010_ACW_RCPI.M"), "COUNTRY", ISO3).to_csv(RAW / "reer_imf.csv")
    # IMF CPI (bilateral real-rate proxy before 1994 where neither BIS nor IMF REER exists)
    fund = {"USA": "USD", "DEU": "EUR", "JPN": "JPY", "CHE": "CHF", "GBR": "GBP", "FRA": "FRF", "NLD": "NLG"}
    c = imf("CPI", "+".join(list(ISO3) + list(fund)) + ".CPI._T.IX.M")
    wide(c, "COUNTRY", ISO3 | fund).to_csv(RAW / "cpi_imf.csv")
    # IMF IFS CPI from the EconStats mirror (history before the IMF CPI series starts)
    pages = {"TRY": "Tur1", "ARS": "Arg1", "BRL": "Bra1", "CLP": "Chi1", "COP": "Col1", "IDR": "Ind2", "ILS": "Isr1",
             "INR": "Ind1", "MXN": "Mex1", "PLN": "Pol1", "UYU": "Ura1", "ZAR": "Sou1", "USD": "USA1", "EUR": "Ger1",
             "JPY": "Jap1", "CHF": "Swi1", "GBP": "UK1", "FRF": "Fra1", "NLG": "Net1"}
    cols = {}
    for cur, pg in pages.items():
        for name, s in econstats_cpi(get(f"https://econstats.com/ifs/NorGSc_{pg}_M.htm", {"Accept": "text/html", "User-Agent": "dezenflasyon-carry-data/1.0"}).decode("latin-1")).items():
            cols[cur + ("_old" if "1995=100000" in name else "")] = s
    pd.DataFrame(cols).sort_index().rename_axis("month").to_csv(RAW / "cpi_ifs_econstats.csv")
    # IMF reserves excluding gold, USD, monthly
    r = imf("IL", f"{iso3}.RXF11_REVS.USD.M")
    wide(r, "COUNTRY", ISO3).to_csv(RAW / "reserves_imf.csv")
    # IMF goods imports from the world, USD, monthly
    m = imf("IMTS", f"{iso3}.MG_CIF_USD+MG_FOB_USD.G001.M")
    cif = wide(m[m.INDICATOR == "MG_CIF_USD"], "COUNTRY", ISO3)
    fob = wide(m[m.INDICATOR == "MG_FOB_USD"], "COUNTRY", ISO3)
    cif.combine_first(fob).to_csv(RAW / "imports_imf.csv")
    fetch_exports()
    # current account, % of GDP
    wd = json.loads(get("https://api.worldbank.org/v2/country/" + ";".join(v[1] for v in CODES.values()) +
                        "/indicator/BN.CAB.XOKA.GD.ZS?format=json&per_page=20000&date=1960:2030"))
    rows = [(ISO3[x["countryiso3code"]], int(x["date"]), x["value"]) for x in wd[1] if x["value"] is not None]
    pd.DataFrame(rows, columns=["cur", "year", "v"]).pivot(index="year", columns="cur", values="v").sort_index().to_csv(RAW / "ca_wdi.csv")
    fetch_group_a()
    for f in ["reer_bis_broad", "reer_imf", "cpi_imf", "cpi_ifs_econstats", "reserves_imf", "imports_imf", "exports_imf", "ca_wdi", "wdi_macro", "bis_credit", "bis_lbs_banks", "tr_reserves"]:
        x = pd.read_csv(RAW / f"{f}.csv", index_col=0)
        print(f, x.shape, x.index.min(), "->", x.index.max())


if __name__ == "__main__":
    main()
