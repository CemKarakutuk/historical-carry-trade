"""Meksika gecelik bankalararası fonlama faizi (Banxico, SF43773, ağırlıklı ortalama) -> data/raw/mxn_fondeo.csv (month, average, days)

3 Kasım 1998'den günlük, yıllık %, basit, ACT/360. Aylık değer iş günlerinin ortalamasıdır.
Kaynak: SIE, CF101 tablosunun CSV çıktısı (anahtar gerektirmez).   Kullanım: python scripts/fetch_mxn_fondeo.py [yerel csv]
"""
import io, os, ssl, sys, urllib.parse, urllib.request
from datetime import date

import certifi
import pandas as pd

URL = "https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?accion=consultarSeries"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data/raw/mxn_fondeo.csv")
FORM = {"idCuadro": "CF101", "sector": "18", "version": "3", "locale": "en", "series": "SF43773", "anoInicial": "1998", "anoFinal": str(date.today().year),
        "tipoInformacion": "4,1", "formatoHorizontal": "false", "formatoCSV.x": "1", "formatoCSV.y": "1"}


def main():
    if len(sys.argv) > 1:
        t = open(sys.argv[1], encoding="latin1").read()
    else:
        req = urllib.request.Request(URL, data=urllib.parse.urlencode(FORM).encode(), headers={"User-Agent": "dezenflasyon-carry-data/1.0"})
        t = urllib.request.urlopen(req, timeout=120, context=ssl.create_default_context(cafile=certifi.where())).read().decode("latin1")
    if "Bank funding rate" not in t:
        raise SystemExit("Beklenen seri başlığı yok: Bank funding rate")
    d = pd.read_csv(io.StringIO(t[t.index('"Date","SF43773"'):]), na_values="N/E")[["Date", "SF43773"]].dropna()
    g = d.groupby(pd.to_datetime(d.Date, format="%m/%d/%Y").dt.strftime("%Y-%m")).SF43773
    pd.DataFrame({"average": g.mean().round(4), "days": g.size()}).rename_axis("month").to_csv(OUT, lineterminator="\n")
    print(len(g), "ay", g.mean().index[0], g.mean().index[-1])


if __name__ == "__main__":
    main()
