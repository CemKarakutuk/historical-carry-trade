"""Türkiye, çeyreklik büyüme ve kamu maliyesi -> data/raw/

  tr_qna.csv     quarter, item, l, v   OECD QNA (TÜİK): zincirlenmiş hacim (l) ve cari fiyatlar (v), arındırılmamış, milyon TL, 1995'ten
                 item: gdp, hh (hanehalkı ve KAKÖ tüketimi), gov, inv (sabit sermaye), exp, imp; exp_sa, imp_sa mevsim etkisinden arındırılmış;
                 gdp_la arındırılmış cari GSYH, yıllık düzeyde, 1987'den (1995 öncesinin paydası); exp_la, imp_la aynı esasla hacim
  tr_budget.csv  month, interest, primary, balance   merkezi yönetim bütçesi, milyon TL, 2006'dan (Hazine ve Maliye Bakanlığı, Muhasebat GM)
  tr_debt.csv    month, debt           merkezi yönetim borç stoku, milyon TL, 2003'ten (Hazine ve Maliye Bakanlığı)

tr_archive.csv elle indirilen kapanmış EVDS serileridir, bu betik yazmaz. EVDS kodları (Arşiv › Büyüme, İstihdam, Kamu Maliyesi):
  interest_cum, primary_cum, balance_cum   konsolide bütçe, yıl içinde kümülatif, bin TL: TP.KB.K14, K19, K20 (1985–2003), TP.KB.Y16, Y42, Y43 (2004–2005)
  debt_domestic   iç borç stoku, bin TL, TP.KB.A09;  debt_external   merkezi yönetim dış borcu, milyon USD, TP.BRUTDBORCLU.G4
  nir_program     net uluslararası rezerv, Stand-By tanımı, bin TL: TP.AB.D06 (sabit parite, 2000-01 – 2001-03), TP.AB.R06 (cari, 2001-03 – 2001-12)
  debt_short      kısa vadeli dış borç stoku, milyon USD, çeyreklik, TP.BRUTDBORCLU.G19
  k87_*           harcama yöntemiyle GSYH, 1987 fiyatlarıyla, 1987–1996: TP.UR.G01, G08, G11, G20, G21, G22, G25
  pop15, lf, emp, une   hanehalkı işgücü anketi, bin kişi: TP.RS.A02–A05 (1988–1999, nisan ve ekim → Q2, Q4), TP.RS.A02.Y, A03.Y, A04.Y, A08.Y (2000–2004)
Kullanım: python scripts/fetch_tr_quarterly.py [önbellek klasörü]   (pandas, certifi, xlrd)
Bakanlığın cari yıl dosyalarının adı her ay değişir: muhasebat.hmb.gov.tr/merkezi-yonetim-butce-istatistikleri ve hmb.gov.tr Kamu Finansmanı İstatistikleri.
"""
import csv, os, re, ssl, sys, tempfile, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

import certifi
import xlrd
import xlrd.biffh, xlrd.book, xlrd.formatting, xlrd.sheet

for _m in (xlrd.biffh, xlrd.book, xlrd.formatting, xlrd.sheet):      # dosyaların bazı metin kayıtları bozuk kodlu
    if hasattr(_m, "unicode"):
        _m.unicode = lambda b, enc: b.decode(enc, "replace")

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "raw")
CACHE = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
CTX = ssl.create_default_context(cafile=certifi.where())
MS = "https://ms.hmb.gov.tr/uploads/"
M = "sites/3/2019/03/Merkezi-Yönetim-Konsolide-Bütçe-"
N = "sites/3/%s/Merkezi-Yonetim-Konsolide-Butce-Denge-Tablosu%s.xls"
BUDGET = ["sites/3/2019/03/Merkezi-Yönetim-Bütçesi-Ay-İçi-Dengesi-Tablosu.xls", M + "Dengesi-Tablosu-7.xls",              # 2006, 2007
          *[M + f"Dengesi-Tablosu-{k}.xls" for k in range(6, 0, -1)], M + "Dengesi-Tablosu.xls",                            # 2008–2014
          *[M + f"Denge-Tablosu-{k}.xls" for k in (5, 6, 4)],                                                             # 2015–2017
          "sites/3/2019/12/Merkezi-Yönetim-Konsolide-Bütçe-Denge-Tablosu-1.xls", "sites/3/2020/07/Merkezi-Yönetim-Konsolide-Bütçe-Denge-Tablosu-1.xls",
          N % ("2022/01", ""), N % ("2023/01", "_1"), N % ("2024/01", ""), N % ("2024/07", "-1"),                          # 2020–2023
          N % ("2025/07", "-0fd7689cd6df51ba"), N % ("2026/07", "-fc42d75877dbffcb"), N % ("2026/12", "-c999e78fa1cae302")]  # 2024–2026; yıl tablo başlığından okunur
DEBT = "2026/12/Merkezi_Yonetim_Borc_Stoku_Doviz-Faiz_Yapisi-ea2f8acc7a5b529e.xls"
QNA = "https://sdmx.oecd.org/public/rest/data/OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA,1.1/Q..TUR..........?format=csvfile&startPeriod=1987-Q1"


def get(name, url):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        req = urllib.request.Request(urllib.parse.quote(url, safe=":/?&=,@%"), headers={"User-Agent": "dezenflasyon-carry-data/1.0"})
        for k in range(4):                                          # sunucu arada bağlantıyı düşürür
            try:
                with urllib.request.urlopen(req, timeout=25, context=CTX) as r:
                    data = r.read()
                break
            except OSError:
                if k == 3:
                    raise
        with open(p, "wb") as f:
            f.write(data)
    return p


def num(v):
    return v if isinstance(v, float) else None


def qna():
    item = {("S1", "B1GQ"): "gdp", ("S1M", "P3"): "hh", ("S13", "P3"): "gov", ("S1", "P51G"): "inv", ("S1", "P6"): "exp", ("S1", "P7"): "imp"}
    d = {}
    for x in csv.DictReader(open(get("qna.csv", QNA), encoding="utf-8")):
        k = item.get((x["SECTOR"], x["TRANSACTION"]))
        if k == "gdp" and x["ADJUSTMENT"] == "Y" and x["UNIT_MEASURE"] == "XDC" and x["PRICE_BASE"] == "V" and x["TRANSFORMATION"] == "LA" and x["OBS_VALUE"]:
            d.setdefault((x["TIME_PERIOD"], "gdp_la"), {})["V"] = float(x["OBS_VALUE"])
        if k in ("exp", "imp") and x["ADJUSTMENT"] == "Y" and x["UNIT_MEASURE"] == "XDC" and x["PRICE_BASE"] == "LR" and x["TRANSFORMATION"] == "LA" and x["OBS_VALUE"]:
            d.setdefault((x["TIME_PERIOD"], k + "_la"), {})["L"] = float(x["OBS_VALUE"])
        if not k or x["ACTIVITY"] != ("_T" if k == "inv" else "_Z") or x["TABLE_IDENTIFIER"] != "T0102" or x["UNIT_MEASURE"] != "XDC" or x["TRANSFORMATION"] != "N" or not x["OBS_VALUE"]:
            continue
        if k == "inv" and x["INSTR_ASSET"] != "_Z":
            continue
        if x["ADJUSTMENT"] == "Y":
            k = k + "_sa" if k in ("exp", "imp") else None
        if k and x["PRICE_BASE"] in "LV":
            d.setdefault((x["TIME_PERIOD"], k), {})[x["PRICE_BASE"]] = float(x["OBS_VALUE"])
    write("tr_qna.csv", ["quarter", "item", "l", "v"], [(q, k, v.get("L", ""), v.get("V", "")) for (q, k), v in sorted(d.items(), key=lambda z: (z[0][1], z[0][0]))])


def budget():
    with ThreadPoolExecutor(2) as ex:
        files = list(ex.map(lambda z: get(f"butce{z[0]:02d}.xls", MS + z[1]), enumerate(BUDGET)))
    out = {}
    for p in files:
        s = xlrd.open_workbook(p).sheet_by_index(0)
        R = [s.row_values(i) for i in range(s.nrows)]
        year = re.search(r"20\d\d", " ".join(str(c) for r in R[:3] for c in r)).group()
        row = lambda pat: next(r for r in R if re.match(pat, str(r[1]).strip()))
        bal, pri, intr = row(r"Bütçe Dengesi"), row(r"Faiz Dışı"), row(r"2-Faiz Harcamaları")
        for m in range(12):
            b, q, i = num(bal[2 + m]), num(pri[2 + m]), num(intr[2 + m])
            if i:                                                   # henüz gerçekleşmeyen aylar boş
                assert abs(q - i - b) < 2, (year, m, b, q, i)
                out[f"{year}-{m + 1:02d}"] = (round(i / 1e3, 3), round(q / 1e3, 3), round(b / 1e3, 3))
    write("tr_budget.csv", ["month", "interest", "primary", "balance"], [(k, *out[k]) for k in sorted(out)])


def debt():
    w, out = xlrd.open_workbook(get("borc.xls", MS + DEBT)), {}
    mon = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]
    for s in w.sheets():
        if not re.fullmatch(r"\d{4}", s.name):
            continue
        for i in range(s.nrows):
            r = s.row_values(i)
            m = next((k for k, a in enumerate(mon) if str(r[1]).strip()[:3].upper() == a.upper().replace("I", "I")), None)
            if m is not None and f"{s.name}-{m + 1:02d}" not in out and num(r[s.ncols - 1]):
                out[f"{s.name}-{m + 1:02d}"] = round(r[s.ncols - 1], 1)
    write("tr_debt.csv", ["month", "debt"], [(k, out[k]) for k in sorted(out)])


def write(name, head, rows):
    with open(os.path.join(RAW, name), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(head)
        w.writerows(rows)
    print(name, len(rows), rows[0][0], rows[-1][0])


if __name__ == "__main__":
    qna()
    budget()
    debt()
