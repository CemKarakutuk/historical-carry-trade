"""Mevduat dolarizasyonu: yabancı para mevduat / toplam mevduat, %, ay sonu -> data/raw/dollarization.csv

TRY  1986-01'den. EVDS (1996-06'ya kadar TP.PBD.H15 ve TP.KM.F01–F16, 2001-12'ye kadar TP.KM.I002 ve I049), sonra TL mevduat sitesinin haftalık veri seti
     (github.com/CemKarakutuk/try-deposit-analytics). TRY_kkm: kur korumalı mevduat yabancı para sayılır.
     TRY_ind, TRY_corp: gerçek ve tüzel kişiler, 2012 sonuna kadar mevduat bankaları.
ARS  1980-08'den. BCRA panhis.xls, M3: yabancı para mevduat; yerel para mevduat = M3 - dolaşımdaki para - kabuller.
MXN  1985-12'den. Banxico CF76, 2000-12'den CF807. Yurt içi yerleşiklerin bankalardaki mevduatı.
CLP  1986-01'den. BCCh EM_BMAM2_ACT: yabancı para mevduat; yerel para = cari, vadesiz, vadeli ve tasarruf hesapları.
ILS  1992-01'den. Bank of Israel MAG, geniş paraya dâhil mevduat.
RUB  2000-12'den. CBR, Depository Corporations Survey.

Çalıştırma:  python scripts/fetch_dollarization.py    sonra  python scripts/build_data.py   (certifi, xlrd, openpyxl gerekir)
"""
import csv
import datetime as dt
import html
import io
import json
import os
import re
import ssl
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import certifi
import openpyxl
import xlrd

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data/raw/dollarization.csv")
CTX = ssl.create_default_context(cafile=certifi.where())


def read(url, body=None, kind="application/x-www-form-urlencoded"):
    h = {"User-Agent": "dezenflasyon-carry-data/1.0"}
    if body is not None:
        h["Content-Type"] = kind
    with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=h), timeout=120, context=CTX) as r:
        return r.read()


def share(fx, tl):
    return round(100 * fx / (fx + tl), 2) if fx is not None and tl else None


def turkey():
    out = {"TRY": {}, "TRY_kkm": {}, "TRY_ind": {}, "TRY_corp": {}}
    for codes, freq, a, b in ((["TP.PBD.H15", "TP.KM.F01", "TP.KM.F04", "TP.KM.F07", "TP.KM.F13", "TP.KM.F16"], "5", "01-01-1986", "30-06-1996"),
                              (["TP.KM.I049", "TP.KM.I002"], "3", "01-07-1996", "31-12-2001")):      # yabancı para, sonra TL kalemleri
        q = dict(type="json", series="-".join(codes), aggregationTypes="-".join(["avg"] * len(codes)), formulas="-".join(["0"] * len(codes)),
                 startDate=a, endDate=b, frequency=freq, decimalSeperator=".", decimal="4", dateFormat="0",
                 lang="tr", ozelFormuller=[], groupSeperator=False, isRaporSayfasi=False)
        for x in json.loads(read("https://evds3.tcmb.gov.tr/igmevdsms-dis/fe", json.dumps(q).encode(), "application/json"))["items"]:
            v, t = [float(x[c.replace(".", "_")]) for c in codes], x["Tarih"]
            out["TRY"][t if freq == "5" else f"{t[6:]}-{t[3:5]}"] = share(v[0], sum(v[1:]))      # haftalıkta ayın son gözlemi
    d = json.loads(read("https://raw.githubusercontent.com/CemKarakutuk/try-deposit-analytics/main/data/dataset.json"))
    z = d["dollarization"]
    for i, w in enumerate(d["weeks"]):            # ayın son gözlemi kalır, taşınan haftalar alınmaz
        if w in z["carried"]:
            continue
        for k, c in (("dol", "TRY"), ("dolkkm", "TRY_kkm"), ("ind", "TRY_ind"), ("corp", "TRY_corp")):
            if z[k][i] is not None:
                out[c][w[:7]] = z[k][i]
    return out


def argentina():
    w = xlrd.open_workbook(file_contents=read("https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/panhis.xls"))
    def sheet(n):
        s = w.sheet_by_name(n)
        key = lambda v: f"{v:.2f}" if isinstance(v, float) else str(v)            # ekim: 2001.10 sayı olarak 2001.1 okunur
        return {key(s.cell_value(r, 0)).replace(".", "-"): s.row_values(r) for r in range(s.nrows) if re.fullmatch(r"\d{4}\.(0[1-9]|1[0-2])", key(s.cell_value(r, 0)))}
    m1, m3, f = sheet("M1"), sheet("M3"), lambda x: x if isinstance(x, float) else 0.0
    return {"ARS": {m: share(v[16], v[7] - f(m1[m][8]) - f(v[15])) for m, v in m3.items()
                    if isinstance(v[16], float) and v[16] > 0 and isinstance(v[7], float)}}


def mexico():
    out = {}
    for table, a, b, fx, lc in (("CF76", 1985, 2000, ("SF12720", "SF60817", "SF12727"), ("SF12719", "SF60816", "SF12726")),
                                ("CF807", 2000, dt.date.today().year, ("SF311413", "SF311416", "SF311423"), ("SF311412", "SF311415", "SF311422"))):
        page = read(f"https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?sector=3&accion=consultarCuadro&idCuadro={table}&locale=en").decode("latin1")
        g = lambda n: re.search(rf'name="{n}"[^>]*?value="([^"]+)"', page, re.S).group(1)
        q = [("idCuadro", table), ("sector", "3"), ("version", g("version")), ("locale", "en")] + [("series", s) for s in fx + lc] + [
            ("anoInicial", a), ("anoFinal", b), ("tipoInformacion", re.search(r'name="tipoInformacion".*?<option[^>]*value="([^"]+)"', page, re.S).group(1)), ("formatoHorizontal", "false"), ("formatoCSV.x", 1), ("formatoCSV.y", 1)]
        t = read("https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?accion=consultarSeries", urllib.parse.urlencode(q).encode()).decode("latin1")
        R = list(csv.reader(io.StringIO(t)))
        h = next(i for i, x in enumerate(R) if x and x[0] == "Date")
        for x in R[h + 1:]:
            v = {k: float(y) for k, y in zip(R[h][1:], x[1:]) if y not in ("", "N/E")}
            if fx[2] in v and lc[2] in v:
                out[f"{x[0][6:]}-{x[0][:2]}"] = share(sum(v.get(k, 0) for k in fx), sum(v.get(k, 0) for k in lc))
    return {"MXN": out}


def chile():
    rows, mon = {}, {m: i + 1 for i, m in enumerate("Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic".split())}
    text = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub("<[^>]+>", " ", s))).strip()
    for a, b in ((1985, 2001), (2002, dt.date.today().year)):
        t = read("https://si3.bcentral.cl/Siete/ES/Siete/Cuadro/CAP_DYB/MN_ESTAD_MON55/EM_BMAM2_ACT"
                 f"?cbFechaInicio={a}&cbFechaTermino={b}&cbFrecuencia=MONTHLY&cbCalculo=NONE&cbFechaBase=").decode("utf-8")
        R = re.findall(r"<tr.*?</tr>", t, re.S)
        H = [text(x) for x in re.findall(r"<th[^>]*>(.*?)</th>", R[0], re.S)]
        H = [f"{x[4:]}-{mon[x[:3]]:02d}" for x in H if re.fullmatch(r"[A-Z][a-z]{2}\.\d{4}", x)]
        for r in R[1:]:
            c = [text(x) for x in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, re.S)]
            name = next((x for x in c if re.match("[A-Za-z]", x)), "")
            for m, x in zip(H, c[-len(H):]):
                if re.fullmatch(r"[\d.]+(,\d+)?", x):
                    rows.setdefault(name, {})[m] = float(x.replace(".", "").replace(",", "."))
    pick = lambda p: next(v for k, v in rows.items() if k.startswith(p))
    fx = pick("Depósitos en moneda extranjera")
    lc = [pick(p) for p in ("Depósitos en cuenta corriente", "Depósitos y ahorro a la vista", "Depósitos y captaciones a plazo", "Depósitos de ahorro a plazo")]
    return {"CLP": {m: share(fx[m], sum(v[m] for v in lc)) for m in fx if all(m in v for v in lc)}}


def israel():
    t = read("https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/MAG/1.0?startperiod=1992-01&format=csv").decode("utf-8-sig")
    s = {}
    for x in csv.DictReader(io.StringIO(t)):
        s.setdefault(x["SERIES_CODE"], {})[x["TIME_PERIOD"]] = x["OBS_VALUE"]
    fx = s["MAG_TRANS_OTH_DEP_FC_INCLUDED_2SR_M_E"]
    a, b = s["MAG_TRANS_DEP_NC_INCLUDED_2SR_M_E"], s["MAG_OTH_DEP_NC_INCLUDED_2SR_M_E"]
    return {"ILS": {m: share(float(fx[m]), float(a[m]) + float(b[m])) for m in fx if a.get(m) and b.get(m) and fx[m]}}


def russia():
    w = openpyxl.load_workbook(io.BytesIO(read("https://www.cbr.ru/vfs/eng/statistics/credit_statistics/survey/survey_dc_new_e.xlsx")), read_only=True, data_only=True)
    R = list(w.worksheets[0].iter_rows(values_only=True))
    h = next(r for r in R if sum(isinstance(c, dt.datetime) for c in r) > 50)
    g = lambda p: [r for r in R[:20] if r[0] and re.match(p, str(r[0]))]
    fx, lc = g(r"Deposits of .* in foreign currency"), g(r"(Transferable|Other) deposits of")
    assert len(fx) == 3 and len(lc) == 6
    return {"RUB": {(d - dt.timedelta(days=1)).strftime("%Y-%m"): share(sum(r[i] or 0 for r in fx), sum(r[i] or 0 for r in lc))      # tarih ayın ilk günü: önceki ay sonu
                    for i, d in enumerate(h) if isinstance(d, dt.datetime) and fx[0][i]}}


if __name__ == "__main__":
    S = {}
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(lambda f: f(), (turkey, argentina, mexico, chile, israel, russia)):
            S.update(r)
    cols, months = list(S), sorted({m for v in S.values() for m in v})
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["month"] + cols)
        w.writerows([[m] + ["" if S[c].get(m) is None else S[c][m] for c in cols] for m in months])
    for c in cols:
        k = sorted(m for m in S[c] if S[c][m] is not None)
        print(c, k[0], S[c][k[0]], k[-1], S[c][k[-1]], len(k))
