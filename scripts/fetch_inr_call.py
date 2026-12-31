"""RBI, gecelik çağrı piyasası faizi, aylık ağırlıklı ortalama → data/raw/inr_call_rbi.csv (month, average, high)

Kaynak: RBI Handbook of Statistics on Indian Economy, "Weighted Average Call Money Rates" (2006, 2009 ve 2011 baskıları).
Kapsam 1990-04 – 2011-03. IMF serisinin 1998-06 – 2006-04 arası boştur, 2006-05 – 2009-10 değerleri ayın en yüksek faizidir.

Çalıştırma:  python scripts/fetch_inr_call.py    sonra  python scripts/build_data.py
"""
import html
import re

import pandas as pd

from fetch_macro import RAW, UA, get

IDS = (8742, 11771, 13771)                       # yeni baskı öncekinin yerine geçer
out = {"average": {}, "high": {}}
for i in IDS:
    t = get(f"https://rbi.org.in/Scripts/PublicationsView.aspx?id={i}", UA).decode("utf-8", "ignore")
    t = re.sub(r"[|\s]+", " ", html.unescape(re.sub(r"<[^>]+>", "|", t)))
    t = re.sub(r"((?:19|20)\d\d)-(?:19|20)(\d\d)", r"\1-\2", t[t.lower().index("call money"):])
    for m in re.finditer(r"((?:19|20)\d\d)-\d\d\b(.*?)(?=(?:19|20)\d\d-\d\d\b|$)", t):
        y = int(m.group(1))                      # mali yıl: nisan–mart
        for lab, d in (("Average", out["average"]), ("High", out["high"])):
            z = re.search(lab + r"((?: [\d.]+)+)", m.group(2))
            for q, v in enumerate(z.group(1).split()[:12] if z else []):
                d[f"{y if q < 9 else y + 1}-{(q + 3) % 12 + 1:02d}"] = float(v)
t = pd.DataFrame(out).sort_index().loc[:"2011-03"].rename_axis("month")
t.to_csv(RAW / "inr_call_rbi.csv")
print("inr_call_rbi.csv", len(t), t.index[0], t.index[-1], "boş", int(t.average.isna().sum()))
