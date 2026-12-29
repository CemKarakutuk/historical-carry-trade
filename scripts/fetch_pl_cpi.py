"""Polonya aylık TÜFE'si (2026-12-29) → data/raw/cpi_pl_gus.csv (month, index, yoy; 1987-01'den).

Kaynak: GUS (Polonya istatistik kurumu), "Miesięczne wskaźniki cen towarów i usług konsumpcyjnych od 1982 roku".
IMF'nin 1989 endeksi iki anlamlı basamağa yuvarlı olduğu için 1990 enflasyonu yanlış çıkıyordu.
index: önceki yılın aralık ayına göre kümülatif endekslerin zinciri, Aralık 1986 = 1. yoy: GUS'un yayımladığı 12 aylık değişim, %.

Çalıştırma:  python scripts/fetch_pl_cpi.py    sonra  python scripts/build_data.py
"""
from __future__ import annotations

import io
import re

import pandas as pd

from fetch_macro import RAW, get

UA = {"User-Agent": "dezenflasyon-carry-data/1.0"}
HOST = "https://stat.gov.pl"
PAGE = HOST + ("/obszary-tematyczne/ceny-handel/wskazniki-cen/wskazniki-cen-towarow-i-uslug-konsumpcyjnych-pot-inflacja-/"
               "miesieczne-wskazniki-cen-towarow-i-uslug-konsumpcyjnych-od-1982-roku/")

if __name__ == "__main__":
    link = re.search(r'href="(/download/[^"]*od_1982_roku[^"]*\.csv)"', get(PAGE, UA).decode("utf-8", "ignore")).group(1)
    d = pd.read_csv(io.BytesIO(get(HOST + link, UA)), sep=";", encoding="cp1250", decimal=",").iloc[:, 2:6]
    d.columns = ["kind", "year", "m", "value"]
    d = d.dropna(subset=["value"])
    d["month"] = d.year.astype(int).astype(str) + "-" + d.m.astype(int).astype(str).str.zfill(2)
    p = d.pivot(index="month", columns="kind", values="value").sort_index()
    dec, yoy, mom = (p[k] for k in ("Grudzień poprzedniego roku = 100", "Analogiczny miesiąc poprzedniego roku = 100", "Poprzedni miesiąc = 100"))
    level, out = 1.0, {}
    for y, g in dec.groupby(dec.index.str[:4]):
        g = g.dropna()
        out.update((level * g / 100).to_dict())
        if y + "-12" in g:
            level *= g[y + "-12"] / 100
    x = pd.DataFrame({"index": pd.Series(out), "yoy": yoy - 100}).loc["1987-01":]          # aralık bazlı endeks 1987'de başlıyor
    # tutarlılık: zincirin aylık değişimi ve aralık aylarındaki yıllık değişimi GUS'un ayrı yayımladığı oranlarla aynı olmalı.
    # Diğer aylarda yayımlanan yıllık oran zincirden ayrılabilir (Ocak 1991 %12), çünkü sepet ağırlıkları her yıl değişir.
    yoy, mom = yoy.reindex(x.index), mom.reindex(x.index)
    dc = x.index.str[5:] == "12"
    a = ((x["index"] / x["index"].shift(12) * 100) / yoy - 1)[dc].abs().max() * 100
    b = ((x["index"] / x["index"].shift(1) * 100) / mom - 1).abs().max() * 100
    if a > 0.2 or b > 0.6 or x["index"].isna().any():
        raise SystemExit(f"tutarsız: aralık yıllık {a:.2f}, aylık {b:.2f}")
    x["yoy"] = x.yoy.round(1)
    x.rename_axis("month").to_csv(RAW / "cpi_pl_gus.csv", float_format="%.8g")
    print(len(x), x.index[0], x.index[-1], f"en büyük fark: aralık yıllık %{a:.2f}, aylık %{b:.2f}")
