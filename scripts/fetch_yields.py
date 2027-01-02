"""Politika faizi, 2 ve 10 yıllık devlet tahvili getirileri -> data/raw/yields.csv (date, cur, key, value, src)

key: pol (politika faizi, ay sonu), y2 (2 yıl, aylık ortalama), y10 (10 yıl, aylık ortalama). Yüzde, kaynağın yayımladığı bileşik esasta.

  pol  BIS WS_CBPOL; UYU: IMF MFS_IR (2008-01 – 2013-06) ve CEPALSTAT 1206 (Eylül 2020'den); son aylar merkez bankası duyuruları (POL_ADD)
  y10  OECD IRLT (MXN, ZAR, HUF, IDR, INR, PLN, ILS; RUB 1999–2002), Eurostat irt_lt_gby10_m (TRY, ilk 10 yıllık ihalenin yapıldığı Ocak 2010'dan), merkez bankaları (COP, CLP, RUB 2003+),
       Tesouro Direto (BRL: vadesi 8 yılı aşan sabit faizli tahvil)
  y2   Hazine ihaleleri (TRY, vadesi 550–910 gün, satışla ağırlıklı; yoksa 330–1.900 gün arasındaki en yakın iki vadeden 730 güne ara değer); OECD 6 ay – 2 yıl (TRY 1991–2010); Banxico 364 günlük Cetes (MXN); Tesouro Direto (BRL);
       Banco de la República (COP, 1, 5 ve 10 yıldan Nelson-Siegel, tau 3,7); BCCh (CLP); CBR (RUB); BOI (ILS); SARB 0–3 yıl (ZAR);
       MNB faiz takası (HUF)
Kullanım: python scripts/fetch_yields.py [önbellek klasörü]   (pandas, certifi, xlrd)
Hazine dosya adları her ay değişir; güncel bağlantılar hmb.gov.tr Kamu Finansmanı İstatistikleri sayfasındadır.
"""
import csv, io, json, math, os, re, ssl, sys, tempfile, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import xml.etree.ElementTree as ET

import certifi
import pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
CTX = ssl.create_default_context(cafile=certifi.where())
HMB = "https://ms.hmb.gov.tr/uploads/2026/12/"
SUA = "https://suameca.banrep.gov.co/estadisticas-economicas-back/rest/estadisticaEconomicaRestService/consultaInformacionSerie?idSerie="
BOI = "https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/ZCM/1.0/ZC_TSB_ZND_02Y_MA?format=csv"
MEI = "https://api.db.nomics.world/v22/series/OECD/MEI/%s.IRLTST01.ST.M?observations=1"
URLS = {
    "cbpol.zip": "https://data.bis.org/static/bulk/WS_CBPOL_csv_flat.zip",
    "oecd_lt.csv": "https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/.M.IRLT.PA.....?format=csvfile",
    "es_all.json": "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/irt_lt_gby10_m?format=JSON",
    "imf_flow.json": "https://api.imf.org/external/sdmx/2.1/data/IMF.STA,MFS_IR/URY.MFS166_RT_PT_A_PT.M?startPeriod=1957-01",
    "cepal_tpm.json": "https://api-cepalstat.cepal.org/cepalstat/api/v1/indicator/1206/data?lang=es&format=json",
    "cepal_dim.json": "https://api-cepalstat.cepal.org/cepalstat/api/v1/indicator/1206/dimensions?lang=es&format=json",
    "hmb_zc.xls": HMB + "TL-Cinsi-Kuponsuz-Senetler-2be11a92bee22426.xls",
    "hmb_fx.xls": HMB + "TL-Cinsi-Sabit-Faizli-Kuponlu-Senetler-f58a0a8a01297a3e.xls",
    "tr_mei.json": MEI % "TUR",
    # Banxico CF114, SF3367: 364 günlük Cetes, birincil ihale, aylık ortalama (form gönderimi, anahtar gerektirmez)
    "mx_cetes.csv": ("https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?accion=consultarSeries",
                     "idCuadro=CF114&sector=18&version=3&locale=en&series=SF3367&anoInicial=1990&anoFinal=2026&tipoInformacion=4%2C1&formatoHorizontal=false&formatoCSV.x=1&formatoCSV.y=1"),
    "td_full.csv": "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv",
    "banrepcat.json": SUA + "15272", "br_15273.json": SUA + "15273", "br_15274.json": SUA + "15274",
    "clm.html": "https://si3.bcentral.cl/Siete/ES/Siete/Cuadro/CAP_TASA_INTERES/MN_TASA_INTERES_09/TMS_15/T311?cbFechaInicio=2002&cbFechaTermino=2026&cbFrecuencia=MONTHLY&cbCalculo=NONE&cbFechaBase=",
    "boi2.csv": BOI, "sarb03.json": "https://api.db.nomics.world/v22/series/SARB/QB/KBP2000M?observations=1",
    "birs.xls": "https://www.mnb.hu/letoltes/birs.xls",
    **{f"cbrm/{y}.html": f"https://www.cbr.ru/eng/hd_base/zcyc_params/?UniDbQuery.Posted=True&UniDbQuery.From=01.01.{y}&UniDbQuery.To=31.12.{y}" for y in range(2003, 2027)},
}
CUR = {"TUR": "TRY", "BRA": "BRL", "MEX": "MXN", "ZAF": "ZAR", "COL": "COP", "HUN": "HUF", "IDN": "IDR", "IND": "INR", "POL": "PLN", "ISR": "ILS", "CHL": "CLP", "RUS": "RUB", "ARG": "ARS"}
ISO2 = {"TR": "TRY", "BR": "BRL", "MX": "MXN", "ZA": "ZAR", "CO": "COP", "HU": "HUF", "ID": "IDR", "IN": "INR", "PL": "PLN", "IL": "ILS", "CL": "CLP", "RU": "RUB", "AR": "ARS"}
# Kaynak tabloların henüz vermediği aylar (ay sonu). INR: RBI 7 Ekim 2026, 5,25 → 5,50. UYU: BCU 8 Ekim 2026, 5,75 → 6,00; 16 Kasım 2026 değişiklik yok
POL_ADD = {"INR": ({"2026-10": 5.50, "2026-11": 5.50}, "RBI"), "UYU": ({"2026-08": 5.75, "2026-09": 5.75, "2026-10": 6.0, "2026-11": 6.0}, "BCU")}
OUT = {}                                                            # (cur, key) -> {ay: (değer, kaynak)}


def get(name):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        url, data = URLS[name] if isinstance(URLS[name], tuple) else (URLS[name], None)
        req = urllib.request.Request(url, data=data and data.encode(), headers={"User-Agent": "dezenflasyon-carry-data/1.0"})
        with urllib.request.urlopen(req, timeout=300, context=CTX) as r:
            data = r.read()
        with open(p, "wb") as f:
            f.write(data)
    return p


def text(name):
    return open(get(name), encoding="utf-8", errors="replace").read()


def put(cur, key, series, src, over=True):
    d = OUT.setdefault((cur, key), {})
    for m, v in series.items():
        if v is not None and math.isfinite(v) and (over or m not in d):
            d[m] = (round(float(v), 4), src)


def monthly(pairs):
    """(tarih, değer) -> aylık ortalama"""
    g = {}
    for d, v in pairs:
        g.setdefault(str(d)[:7], []).append(v)
    return {m: sum(v) / len(v) for m, v in g.items()}


def nomics(name):
    d = json.loads(text(name))["series"]["docs"][0]
    return {p: v for p, v in zip(d["period"], d["value"]) if v != "NA"}


def policy():
    with zipfile.ZipFile(get("cbpol.zip")) as z, z.open(z.namelist()[0]) as f:
        r = csv.reader(io.TextIOWrapper(f, encoding="utf-8"))
        h = [c.split(":")[0] for c in next(r)]
        i = {k: h.index(k) for k in ("FREQ", "REF_AREA", "TIME_PERIOD", "OBS_VALUE")}
        for x in r:
            if x[i["FREQ"]][:1] == "M" and x[i["REF_AREA"]][:2] in ISO2 and x[i["OBS_VALUE"]] not in ("", "NaN"):
                put(ISO2[x[i["REF_AREA"]][:2]], "pol", {x[i["TIME_PERIOD"]]: float(x[i["OBS_VALUE"]])}, "BIS")
    for s in ET.parse(get("imf_flow.json")).getroot().iter("Series"):
        if s.attrib.get("COUNTRY") == "URY" and s.attrib.get("INDICATOR") == "MFS166_RT_PT_A_PT":
            put("UYU", "pol", {o.attrib["TIME_PERIOD"].replace("M", ""): float(o.attrib["OBS_VALUE"]) for o in s if o.attrib.get("OBS_VALUE") not in (None, "", "NaN")}, "IMF")
    M = {m["id"]: m["name"] for x in json.loads(text("cepal_dim.json"))["body"]["dimensions"] for m in x["members"]}
    mon = {m: i + 1 for i, m in enumerate("Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre".split())}
    uy = {}
    for r in json.loads(text("cepal_tpm.json"))["body"]["data"]:
        v = [M.get(r[k]) or "" for k in r if k.startswith("dim")]
        m = [mon[x] for x in v if x in mon]
        if "Uruguay" in v and m and r["value"] is not None:
            uy[f"{next(x for x in v if x.isdigit())}-{m[0]:02d}"] = float(r["value"])
    put("UYU", "pol", uy, "CEPAL", over=False)
    for c, (add, src) in POL_ADD.items():
        put(c, "pol", add, src, over=False)


def long_rates():
    for x in csv.DictReader(open(get("oecd_lt.csv"), encoding="utf-8")):
        c = CUR.get(x["REF_AREA"])
        if c in ("MXN", "ZAR", "HUF", "IDR", "INR", "PLN", "ILS", "RUB") and x["OBS_VALUE"]:
            put(c, "y10", {x["TIME_PERIOD"]: float(x["OBS_VALUE"])}, "OECD")
    d = json.loads(text("es_all.json"))
    g, t = list(d["dimension"]["geo"]["category"]["index"]), list(d["dimension"]["time"]["category"]["index"])
    b = g.index("TR") * len(t)
    put("TRY", "y10", {m: d["value"][str(b + j)] for j, m in enumerate(t) if str(b + j) in d["value"] and m >= "2010-01"}, "Eurostat")     # öncesinde 10 yıllık sabit faizli TL tahvil ihracı yoktu


def turkey():
    """İhalede kabul edilen ortalama yıllık bileşik faiz; aynı aydaki ihaleler net satışla ağırlıklı"""
    put("TRY", "y2", nomics("tr_mei.json"), "OECD")
    g = {}
    for f in ("hmb_zc.xls", "hmb_fx.xls"):
        for sh, x in pd.read_excel(get(f), sheet_name=None, header=None).items():
            head = [[str(v).upper().replace("İ", "I") for v in x.iloc[r]] for r in range(3, 6)]
            yc = [j for j in range(x.shape[1]) if any("YILLIK" in h[j] for h in head)][0]
            nc = [j for j in range(x.shape[1]) if any("KABUL EDILEN TUTAR" in h[j] for h in head)][0] + 1
            day = lambda v: v if hasattr(v, "year") else pd.to_datetime(str(v), format="%d.%m.%Y", errors="coerce")      # bazı satırlarda tarih metindir
            for _, r in x.iterrows():
                a, b = (day(r[2]), day(r[3])) if re.match(r"TR[BT]", str(r[1])) else (pd.NaT, pd.NaT)
                if pd.isna(a) or pd.isna(b):
                    continue
                y, w, n = pd.to_numeric(r[yc], errors="coerce"), pd.to_numeric(r[nc], errors="coerce"), (b - a).days
                if 330 <= n <= 1900 and y > 0 and w > 0:
                    g.setdefault(f"{a:%Y-%m}", []).append((n, y, w))
    avg = lambda v: sum(y * w for _, y, w in v) / sum(w for _, _, w in v)
    two = {}
    for m, v in g.items():
        near = [x for x in v if 550 <= x[0] <= 910]
        lo, hi = [x[0] for x in v if x[0] < 730], [x[0] for x in v if x[0] > 730]
        if near:
            two[m] = avg(near)
        elif lo and hi:
            a, b = max(lo), min(hi)
            ya, yb = avg([x for x in v if x[0] == a]), avg([x for x in v if x[0] == b])
            two[m] = ya + (yb - ya) * (730 - a) / (b - a)
    put("TRY", "y2", two, "HMB")


def brazil():
    d = pd.read_csv(get("td_full.csv"), sep=";", decimal=",", encoding="latin1")
    d = d[d["Tipo Titulo"].str.contains("Prefixado")]
    b, v = pd.to_datetime(d["Data Base"], dayfirst=True), pd.to_datetime(d["Data Vencimento"], dayfirst=True)
    d = pd.DataFrame({"b": b, "t": (v - b).dt.days / 365.25, "y": (d["Taxa Compra Manha"] + d["Taxa Venda Manha"]) / 2, "c": d["Taxa Compra Manha"]})
    d = d[(d.c > 0) & (d.t > 0.1)]                                  # alış faizi 0 olan günlerde fiyat yok
    two, ten = [], []
    for day, g in d.groupby("b"):
        g = g.groupby("t").y.mean()
        lo, hi = g[g.index <= 2], g[g.index >= 2]
        if len(lo) and len(hi):
            a, c = lo.index[-1], hi.index[0]
            two.append((day, lo.iloc[-1] if a == c else lo.iloc[-1] + (hi.iloc[0] - lo.iloc[-1]) * (2 - a) / (c - a)))
        if g.index[-1] >= 8:
            ten.append((day, g.iloc[-1]))
    put("BRL", "y2", monthly(two), "STN")
    put("BRL", "y10", monthly(ten), "STN")


def colombia():
    s = [{datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d"): v for t, v in json.loads(text(f))[0]["data"]} for f in ("banrepcat.json", "br_15273.json", "br_15274.json")]
    tau = 3.7
    f = lambda t: ((1 - math.exp(-t / tau)) / (t / tau), (1 - math.exp(-t / tau)) / (t / tau) - math.exp(-t / tau))
    (a1, b1), (a5, b5), (a10, b10), (a2, b2) = f(1), f(5), f(10), f(2)
    two = []
    for d in s[0]:
        if d in s[1] and d in s[2]:
            y1, y5, y10 = s[0][d], s[1][d], s[2][d]                 # y = B0 + a·B1 + b·B2
            p, q, r, u, e, h = a5 - a1, b5 - b1, a10 - a1, b10 - b1, y5 - y1, y10 - y1
            B1, B2 = (e * u - q * h) / (p * u - q * r), (p * h - r * e) / (p * u - q * r)
            two.append((d, y1 + (a2 - a1) * B1 + (b2 - b1) * B2))
    put("COP", "y2", monthly(two), "BanRep")
    put("COP", "y10", monthly(s[2].items()), "BanRep")


def chile():
    rows = re.findall(r"<tr.*?</tr>", text("clm.html"), re.S)
    cell = lambda r, tag: [re.sub(r"<[^>]+>|\s+", "", x) for x in re.findall(rf"<{tag}[^>]*>(.*?)</{tag}>", r, re.S)]
    mon = {m: i + 1 for i, m in enumerate("Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic".split())}
    hd = [f"{h[4:]}-{mon[h[:3]]:02d}" for h in cell(rows[0], "th") if re.fullmatch(r"[A-Z][a-z]{2}\.\d{4}", h)]
    for r in rows[1:]:
        k = "y2" if "a2años" in re.sub(r"\s", "", r) else "y10" if "a10años" in re.sub(r"\s", "", r) else None
        if k:
            v = cell(r, "td")[-len(hd):]
            put("CLP", k, {m: float(x.replace(",", ".")) for m, x in zip(hd, v) if re.fullmatch(r"-?\d+,\d+", x)}, "BCCh")


def russia():
    for y in range(2003, 2027):
        t, p2, p10 = text(f"cbrm/{y}.html"), [], []
        for r in re.findall(r"<tr.*?</tr>", t, re.S):
            c = [re.sub(r"<[^>]+>|\s+", "", x) for x in re.findall(r"<td[^>]*>(.*?)</td>", r, re.S)]
            if len(c) == 13 and re.fullmatch(r"\d\d\.\d\d\.\d{4}", c[0]):
                d = f"{c[0][6:]}-{c[0][3:5]}"
                for q, j in ((p2, 5), (p10, 9)):
                    if re.fullmatch(r"-?[\d.]+", c[j]):
                        q.append((d, float(c[j])))
        put("RUB", "y2", monthly(p2), "CBR")
        put("RUB", "y10", monthly(p10), "CBR")


def others():
    R = list(csv.reader(open(get("mx_cetes.csv"), encoding="latin1")))
    h = next(i for i, x in enumerate(R) if x and x[0] == "Date")
    j = R[h].index("SF3367")
    put("MXN", "y2", {f"{x[0][6:]}-{x[0][:2]}": float(x[j]) for x in R[h + 1:] if len(x) > j and x[j] not in ("", "N/E")}, "Banxico")
    put("ZAR", "y2", nomics("sarb03.json"), "SARB")
    put("ILS", "y2", {x["TIME_PERIOD"]: float(x["OBS_VALUE"]) for x in csv.DictReader(open(get("boi2.csv"), encoding="utf-8-sig")) if x["OBS_VALUE"]}, "BOI")
    p = []
    for k, x in pd.read_excel(get("birs.xls"), sheet_name=None, header=None).items():
        if re.fullmatch(r"\d{4}", str(k).strip()):
            for _, r in x.iterrows():
                d, v = pd.to_datetime(r[0], errors="coerce"), pd.to_numeric(r[1], errors="coerce")
                if pd.notna(d) and pd.notna(v) and str(d.year) == str(k).strip():
                    p.append((d, v))
    put("HUF", "y2", monthly(p), "MNB")


def main():
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(get, URLS))
    for f in (policy, long_rates, turkey, brazil, colombia, chile, russia, others):
        f()
    last = max(r["date"][:7] for r in csv.DictReader(open(os.path.join(ROOT, "data/raw/monthly_rates.csv"))))
    n = 0
    with open(os.path.join(ROOT, "data/raw/yields.csv"), "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["date", "cur", "key", "value", "src"])
        for (c, k) in sorted(OUT):
            for m in sorted(OUT[c, k]):
                if "1957-01" <= m <= last:
                    w.writerow([m, c, k, *OUT[c, k][m]]); n += 1
    print(n, "satır")


if __name__ == "__main__":
    main()
