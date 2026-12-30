# historical_em_and_funding: dolum ve tutarlılık raporu (2026-12-13)

Girdi: `~/Downloads/historical_em_and_funding(1).csv` (aylık, %, 1957-01 → 2009-12, 24 sütun). Dosya değiştirilmedi.
Çıktı: `historical_em_and_funding_filled.csv` (1957-01 → 2026-11, aynı sütunlar, aynı sırada).

- Orijinal dolu hücrelerin hepsi aynen korundu (8.678 hücre; betik bunu doğruluyor).
- 4.486 yeni hücre eklendi: her sütunun son değerinden sonraki aylar ve tamamen boş olan HUF ile ILS sütunları.
- Değerlere düzeltme ya da seviye ayarı uygulanmadı. Bir kaynak bitince sonraki kaynağa geçmenin kuralı şu: iki kaynağın son 36 ortak ayında medyan mutlak fark 0,25 puanın altında olmalı.

## Kaynak eşleştirme ve dolum

Her sütun için önce 2009 sonunda CSV'nin hangi seriyle birebir örtüştüğünü buldum, sonra aynı seriyle devam ettim.

| Sütun | CSV'nin 2009 sonu kaynağı (örtüşme) | Dolum |
| --- | --- | --- |
| TRY | OECD/IMF TUR, %95–100 aynı | OECD TUR 2010-01 → 2026-10; boş 2023 ayları ve 2026-11 TCMB'nin faiz tablosundan (ay sonu gecelik borçlanma faizi) (**bkz. bulgu 1**) |
| BRL | IMF MMRT (Selic), aynı | IMF → 2026-10, OECD 2026-11 |
| MXN | IMF MMRT (1995-03'ten beri) | IMF → 2026-10 |
| ZAR | IMF MMRT (2001-09'dan beri) | IMF → 2026-10, OECD 2026-11 |
| COP | IMF MMRT, %100 | IMF → 2026-11 |
| HUF | boştu | OECD HUN gecelik 1992-01 → 2026-11 (HUFONIA ile fark ~0) |
| IDR | IMF MMRT, %100 | IMF → 2017-02; Bank Indonesia INDONIA 2017-03 → 2026-11 (ortak 2 ayda fark 0,003) |
| INR | doğrulanamadı | RBI günlük "Money Market Operations" bültenleri 2009-11 → 2010-06; RBI el kitabı 2010-07 → 2026-06; günlük modelin WACR'ı 2026-07 → 11 |
| PLN | IMF MMRT, %100 | IMF → 2026-04, OECD 2026-05 → 11 (son 36 ayda fark 0) |
| ILS | boştu | OECD ISR gecelik 1992-12 → 2026-11 |
| CLP | IMF MMRT, %100 | IMF → 2025-05, OECD → 2026-10 (fark 0) |
| UYU | IMF MMRT, %100 | IMF → 2026-10 |
| RUB | IMF MMRT (= RUONIA), %100 | IMF → 2024-06; RUONIA (Rusya Merkez Bankası) 2024-07 → 2026-11. IMF serisiyle son 36 ayda fark 0,02; OECD serisi politika faizi olduğu için kullanılmadı |
| ARS | doğrulanamadı | IMF MMRT 2010-01 → 2026-09 (CSV kaynağıyla örtüşme yok) |
| EUR_3M | Euribor 3A (OECD/IMF) | OECD EA20 3A → 2026-11 |
| DE_money_market | OECD DEU gecelik, %94 | OECD DEU (= EONIA/€STR) → 2026-11 |
| JPY | OECD/IMF, %99 | OECD → 2026-11 |
| CHF | OECD (1989-11'den beri) | OECD → 2026-11 |
| GBP | tam eşleşme yok; en yakını SONIA (medyan fark 0,10) | BoE SONIA aylık ort. → 2026-11 |
| USD | OECD (efektif Fed funds), %100 | OECD → 2026-11 |
| DEM, FRF, NLG, FR_money_market | eski para birimleri | uzatılmadı |

Ayrıntılı kaynak aralıkları `fill_sources.csv` dosyasında, geçiş testleri `splice_checks.csv` dosyasında.

### Ek sınama: günlük modelin verisiyle (2019+, aylık ortalama)

Doldurulan değerler, günlük sitedeki serilerle büyük ölçüde örtüşüyor (medyan mutlak fark, puan):

- **Fark sıfıra yakın:** BRL–Selic 0,000; JPY–TONA 0,000; GBP–SONIA 0,001; DE–€STR 0,001; HUF–HUFONIA 0,007; USD–SOFR 0,024.
- **Küçük fark:** ZAR–ZARONIA 0,049; INR–günlük WACR 0,065.
- **COP–IBR +0,52:** IMF'nin COP serisi bankalararası TIB, IBR değil. Tanım farkı.
- **TRY–TLREF −1,95:** Bkz. bulgu 1.

## Tutarlılık bulguları

1. **TRY bir piyasa faizi değil, TCMB'nin gecelik borçlanma faizi (koridorun alt bandı).**
   - 2019'da 22,50 (politika faizi 24 − 1,5), 2009-12'de 6,50. Yani serinin 2009 sonu kaynağı zaten bu.
   - TLREF'in ortalama ~2 puan, 2024-04'te 5,5 puan altında kalıyor. Bu, carry getirisini olduğundan düşük gösterir.
   - OECD/IMF kaynağında 2023-02 → 06, 2023-09 → 12 ve 2026-11 boştu. Bu 10 ay TCMB'nin kendi tablosundan, aynı tanımla dolduruldu.
   - O tablo 2010 sonrası TRY'nin %97'siyle birebir aynı, son 36 ayda fark 0. Serinin ay sonu değer olduğu da bu karşılaştırmadan çıktı.
   - Öneri: 2019 sonrası için TLREF'e geçmek, 2010–2018 için BIST repo/TCMB bankalararası gecelik ortalamasını kullanmak. Bu karar sizin.
2. **Mükerrer sütunlar:**
   - `DEM` ile `DE_money_market`, 1960–1998 arasındaki 468 ayın hepsinde aynı.
   - `FRF` ile `FR_money_market`, 420 ayın hepsinde aynı.
3. **Sıfırlar büyük olasılıkla eksik veri yerine yazılmış:**
   - INR 1998-06 → 2006-04 (95 ay), UYU 1992–93 (19 ay), IDR 1984–86 (13 ay), FR/FRF 1986-03 → 05.
   - CHF 1985–87'de 3 ay; 2009-01/02 sıfırları ise SNB'nin sıfıra yakın faizinde makul.
   - ARS 2001-12 (kriz ayı) şüpheli; JPY 2004-01 makul (gecelik ~0,001).
4. **Sütun içi kaynak/tanım kırılmaları:**
   - MXN 1995-03'te 45,3'ten 89,5'e çıkıyor (kaynak değişimi peso krizine denk geliyor).
   - ZAR 2001-09'da, CHF 1989-11'de kaynak değişiyor; CHF 1989 sonunda 7,375 ile 9,6875 arasında gidip geliyor.
5. **GBP 1972–77 seviyesi çok düşük.** 1975–77 ortalaması 4,58, Bank Rate ortalaması 10,33. 36 ayın 35'inde 3 puandan fazla aşağıda. Büyük olasılıkla "gecelik bankalararası en düşük" tanımı.
6. **INR 2010 öncesi tanımı farklı görünüyor:**
   - 2007-03'te 80 görünüyor. Bu, o ayın gün içi çağrı faizi zirvesine benziyor, aylık ortalamaya değil.
   - 2009-10'daki 4,40, o dönemin ~3,2'lik çağrı faizi ortalamasından yüksek.
   - Doldurulan kısım aylık ortalama, bu yüzden 2010'da tanım kırılması olabilir. Doğrulanamadı.
7. **EUR_3M 3 aylık bir faiz, diğer sütunlar gecelik.** Fonlama karşılaştırmasında tutarsız.
8. **Hiperenflasyon uçları (yıllıklandırılmış, gerçek):**
   - ARS 1990-03'te 69.653.500, BRL 1990-02'de 132.335, RUB 1995-01'de 822,7, TRY 2001-02'de 400.
   - Getiri hesabında aylık bileşiklemeye çevirmeden kullanılırsa sonucu bozar.
9. **Yapı temiz:** Ay atlaması yok, mükerrer tarih yok. Doldurulan kısımla orijinal arasındaki geçişlerde sıçrama yok. En büyükleri PLN +0,35 ve UYU −1,08 puan, ikisi de normal aylık oynaklık içinde.

## Hâlâ boş olanlar

- ARS 2026-10 sonrası (IMF henüz yayımlamadı).

İkinci turda (aynı gün) kapatılanlar:

- **TRY 2023 (9 ay) ve 2026-11:** TCMB'nin gecelik borçlanma faizi tablosundan, ay sonu değer olarak.

- **IDR 2017-03 → 2018-12:** Bank Indonesia'nın INDONIA sayfasından alındı. INDONIA en erken 2017-01'den var.
- **INR 2009-11 → 2010-03:** RBI'nin günlük bültenlerinin aylık ortalaması. Bültenler 2009-10-31'den başlıyor.
  - El kitabıyla ortak üç ayda (2010-04 → 06) fark 0,09 puan. Bülten basit gün ortalaması, el kitabı hacim ağırlıklı ve ihbarlı parayı da içeriyor.
- **RUB 2024-07 sonrası:** RUONIA.

INR notu (bulgu 6'ya ek): RBI'nin 2009-11 ortalaması 3,23. CSV'nin 2009-10 değeri ise 4,40. Bu, CSV'nin 2010 öncesi INR tanımının aylık ortalama olmadığı şüphesini güçlendiriyor. Bültenler 2009-10-31'den başladığı için daha erken ayları karşılaştırmak mümkün değil.

## Kaynaklar

IMF MFS_IR (api.imf.org), OECD MEI DF_FINMARK (sdmx.oecd.org), RBI Handbook of Statistics ("Weighted Average Call Money Rates" tabloları, 2016–2026 sayıları), Bank of England IUMSOIA/IUMABEDR, Bank Indonesia INDONIA (bi.go.id, 2017–18; sonrası günlük modelin `data/raw/idr.csv` dosyası), RBI Money Market Operations bültenleri (2009-10 → 2010-06), Rusya Merkez Bankası RUONIA (cbr.ru), TCMB Merkez Bankası Faiz Oranları tablosu (tcmb.gov.tr).
Betikler `scripts/` klasöründe; ara veriler scratchpad'de (kalıcı değil).

## Kur dosyasıyla uyum (gunluk_kurlar_1957_2009, BIS WS_XRU)

Ayrıntı: `kur_faiz_uyumu.csv`.

- **2010 öncesi tam uyumlu:** Faiz verisi olan her ayın kuru da var. Günlük kur yoksa `Aylik_BIS` sayfasında aylık değer var; bu durumdaki ay sayısı BRL'de 251, INR'de 192, JPY'de 155, ARS'de 154, ZAR'da 120, IDR'de 60, UYU'da 15.
- **Aylık BIS ile günlük ortalama aynı:** Ortak aylarda log farkın medyanı 0. En büyük fark COP 1967-03'te %1,7; bu, günlük serinin başladığı ay.
- **Büyük günlük sıçramalar gerçek devalüasyonlar:**
  - TRY: 1960-08, 1970-08, 1980-01.
  - MXN: 1976, 1982.
  - RUB: 1994-10, 1998-09.
  - Tek seferlik reformlar: PLN 1990-01-01, ILS 1977-10.
  - HUF'ta 1969-01-01 ve 1976-01-01 sıçramaları kur rejimi değişikliği; resmi ve ticari kur birleşmesi.
- **UYU 1993'ten itibaren 81 ay haftalık:** Ayda ~5 gözlem var.
- **2010-01 → 2026-11 eklendi (2026-12-13):** Aynı BIS WS_XRU günlük serisinden alındı.
  - Dosyalar: `gunluk_kurlar_1957_2026.xlsx` (eski dosyayla aynı sayfalar), `gunluk_kurlar_1957_2026_long.csv`, yalnız yeni kısım için `gunluk_kurlar_2010_2026_long.csv`.
  - 2009'un ortak günlerinde yeni çekim eski dosyayla birebir aynı (göreli fark < 1e-9); yani kaynak ve tanım aynı.
  - Eski dosyanın kuralları korundu: yalnızca hafta içi, doldurma yok, çapraz kur yalnızca iki seri aynı gün gözlenmişse.
  - vs_EUR çapraz kurları, günlük modeldeki ECB referans kurlarıyla aynı (2019+, göreli fark ≤ 1,2e-6).
  - 2010 sonrası büyük günlük hareketlerin hepsi bilinen olaylar: TRY 2021-12-21 (−%31, KKM), RUB 2014-12-16 ve 2022-02-28, ARS 2015-12, 2019-08, 2023-08 ve 2023-12-13.
  - RUB'da 6 ay 12–14 gözlemli; Rusya'nın ocak ve mayıs tatilleri.
  - Faiz dosyasında değeri olan 1957–2026 arasındaki her ayın kuru artık var.

## IMF IFS (EconStats) ile kontrol ve ek dolum (2026-12-14)

EconStats'ın IMF IFS aynasından 22 ülkenin aylık faiz satırları indirildi ve bizdeki sütunlarla karşılaştırıldı.

- **1957–2009 sütunları IFS ile aynı:** TRY, ARS, BRL, CLP, COP, IDR, INR, MXN, PLN, UYU, ZAR, USD, JPY, CHF, GBP, DEM, FRF ve NLG, IFS para piyasası satırıyla (ABD'de Fed funds) çakışan aylarda aynı. Yuvarlama dışında fark yok.
- **Sıfırlar IFS'te de sıfır:** INR 1998–2006, IDR 1984–86, UYU 1992–93, CHF 1985–87, FRF 1986 ve ARS 2001-12'deki sıfırlar kaynakta da var. Aynı satırla doldurulamaz.
- **Vekil olarak eklenenler (sitede kesikli):**
  - **Şili 1977-01 → 1984-12:** IMF IFS mevduat faizi. Bizdeki IMF mevduat vekiliyle 1985–2009'da 297 ayın hepsinde aynı. Şili 1978 programı artık hesaplanabiliyor.
  - **Arjantin 1978-01 → 1979-02:** IFS mevduat faizi. Şubat 1979'da %109,6; Mart 1979'da başlayan piyasa faizi %108,9.
  - **Polonya 1989-12 → 1990-11:** IFS refinansman faizi (NBP). Kasım 1990'da %48; Aralık 1990'da piyasa faizi %54,3. Piyasa faizinin ilk 36 ayında refinansman faizinin piyasa faizine medyan uzaklığı 4,7 puan, mevduatınki 10,6 puan.
  - **Aday satırların seçimi:** Her boşlukta EconStats'taki bütün satırlar piyasa faiziyle karşılaştırıldı. İsrail'de iskonto faizi 1993 sonrasında en yakın satır (0,21 puan; hazine bonosu 0,71), ama 1984–87'de piyasa faizlerinin çok üstünde (Temmuz 1985: iskonto %731, hazine bonosu %315). Bu yüzden İsrail'de hazine bonosu korundu.
  - **Endonezya 1984-04 → 1984-12:** IFS mevduat faizi, %18. Mart 1984'te piyasa faizi %16,5.
  - **İsrail 1984-06 → 1992-11:** IFS hazine bonosu (43660C). Aralık 1992'de %10,7; OECD gecelik faizi %10,2.
  - **CHF 1985-08, 1986-07, 1987-10 ve FRF 1986-03 → 05:** OECD gecelik faizi; komşu aylarla uyumlu.
- **Doldurulmadı:**
  - **INR 1998-06 → 2006-04:** IFS'te sıfır; RBI'nin eski tablolarının bulunduğu sunucuya erişilemedi.
  - **IDR 1986-01 → 04:** Mevduat faizi de sıfır.
  - **ARS 2001-12:** Mevduat faizi %7,4, piyasa faizi önceki ay %81. Vekil uygun değil.

## Faiz kotasyon esası: kaynağa göre (2026-12-14)

Eski "karma" kural, %1.000'i aşan ayları efektif, altını basit sayıyordu; bu, aynı serinin eşikte yapay sıçrama yapmasına yol açıyordu. Yeni kural her kaynağın kotasyon esasını kullanıyor. Esaslar aylık enflasyonla sınandı: yanlış yorum, yüksek faizli aylarda reel faizi anlamsız kılar.

| Seri | Dönem | Basit yorumla reel faiz | Bileşik yorumla | Karar |
| --- | --- | --- | --- | --- |
| ARS IMF IFS para piyasası | 1976 – 1991-03 | yıllık %101 (aylık %25, R %300–1.000) | yıllık %9 (aylık %2) | efektif |
| BRL Selic | tüm dönem | aylık %23 (R %300–1.000) | aylık %1 | efektif (Brezilya kotasyonu zaten efektif yıllık) |
| ILS hazine bonosu vekili | 1984–92 | aylık %23 | aylık %0,2 | efektif |
| UYU IMF mevduat vekili | 1976–2010 | yıllık %50 | yıllık %21 | efektif (BCU efektif yıllık yayımlar) |
| TRY | tüm dönem | yıllık %12 | yıllık −%1,3 | basit (TCMB gecelik basit kote edilir) |
| MXN | 1980–99 | yıllık %10,6 | yıllık −%5,9 | basit |
| RUB | 1994–2000 | yıllık %30 | yıllık %6 | basit (1995–98'in bilinen yüksek reel faizleriyle uyumlu) |
| ARS | 1991-04 sonrası | yıllık %13 / −%7 | yıllık %11 / −%10 | basit (fark küçük; günümüz kotasyonu basit yıllık) |

Yöntem: R > %40 olan aylarda (1)–(2) yorumlarıyla aylık nominal faiz bulunup aylık TÜFE değişimine (12 aylık ortalanmış eğilim) bölündü; medyanlar yukarıda. Kod: `assets/js/app.js` `EFF_SRC`.

## Kriz/normalleşme makro verileri, A grubu (2026-12-14)

Kaynaklar ve kapsam (`scripts/fetch_macro.py` `fetch_group_a`, `scripts/build_data.py` `build_group_a`):

| Seri | Kaynak | Kapsam ve boşluklar |
| --- | --- | --- |
| Rezerv / kısa vadeli dış borç | Dünya Bankası WDI (FI.RES.XGLD.CD / DT.DOD.DSTC.CD), yıllık | 1970+; CLP, HUF, ILS, PLN, UYU Dünya Bankası borç raporlamasında yok |
| Cari açığın finansmanı | WDI ödemeler dengesi (BPM6), yıllık | çoğu 1970'ler+; kalemlerin toplamı = −cari denge (TRY 2023: 4,5 + 6,5 + 24,4 + 2,0 + 4,4 = 41,8 mlr $) |
| Büyüme ve katkılar | WDI sabit fiyatlı bileşenler | TRY 1987+, ARS 1993+; katkılar toplamı büyümeyle medyanda 0,1 puan içinde |
| İhracat/ithalat hacmi | WDI sabit fiyatlı mal ve hizmet ticareti | hacim endeksleri yalnızca 2005+ olduğu için bunlar kullanıldı |
| Faiz dışı denge, faiz gideri | IMF Fiscal Monitor genel yönetim (tahmin yılları hariç); öncesi WDI merkezi yönetim | TRY 1999, BRL 1994–2000, COP 1998 öncesi boş; kaynak geçişinde kapsam kırılması olabilir |
| Kamu brüt borcu | FM → IMF Historical Public Debt → WDI | HPD 1880'lerden 2015'e |
| Özel kredi (reel büyüme, % GSYH) | BIS WS_TC, çeyreklik; reelleştirme TÜFE ile | UYU yok (WDI özel kredi/GSYH) |
| Bankaların yurt dışı banka borcu | BIS LBS (raporlayan bankaların ülkedeki bankalardan alacakları) | 1977+ |
| TCMB rezervleri | günlük site (try-unhedged-carry) | 2019+; swap hariç net rezerv tahmini 2021+ |

Olay tarihleri `data/programs.json` `events` (40 olay, her biri kaynaklı). Gün doğrulanamayanlarda yalnızca ay var. Kaynakların çeliştiği ya da doğrulanamayan tarihler eklenmedi: Arjantin Şubat 1981 devalüasyonu, Meksika 1991 bandının ayı, Brezilya 13 Ocak 1999 devalüasyonu, Polonya 1999 bant genişletmesinin ayı, Arjantin 11 Şubat 2002 serbest kuru.

## B grubu (2026-12-14)

| Seri | Kaynak | Kapsam |
| --- | --- | --- |
| Rezerv / kısa vadeli dış borç, çeyreklik | Dünya Bankası QEDS (kaynak 22) | 1998–2006'dan, bütün ülkeler; QEDS boş çeyrekleri sıfır yazıyor, sıfırlar eksik sayıldı |
| Rezerv / 12 ayda vadesi gelen anapara (kalan vadeye göre) | QEDS ödeme takvimi | yalnızca ARS 2014+, CLP 2022+, RUB 2014–20, ZAR 2014+; TRY yok |
| Son 12 ay cari denge ve finansmanı | IMF BOP (BPM6), çeyreklik | ARS 1976, BRL 1975, MXN 1979, TRY 1984, ISR 1972'den; POL ve URY 2000'den. Kalemlerin toplamı = −cari denge (TRY 2024-Q1: 2,026 = 2,026) |

Alınamayanlar:
- **Kullanılabilir rezerv ve kısa vadeli döviz yükümlülükleri (IRFCL):** IMF'in veri API'sinde (api.imf.org) bu veri seti yok. Türkiye için günlük sitenin swap hariç net rezerv tahmini kullanılıyor.
- **Yabancıların yerel para cinsi kamu tahvili stoku (Arslanalp–Tsuda):** veri seti imf.org'da; site otomatik isteklere 403 veriyor. Aşılmadı. Kullanıcı tarayıcıdan indirip verirse işlenebilir.

### Yabancıların elindeki kamu borcu (2026-12-14)

IMF gelişen piyasalar kamu borcu yatırımcı tabanı (Arslanalp ve Tsuda), 11 Aralık 2026 sürümü, `Database_For_Posting_EM_Frozen.xlsx`. Kullanıcı imf.org'dan elle indirdi (site otomatik isteklere 403 veriyor). `scripts/parse_investor_base.py` "Table 2. Foreign" sayfasından `investor_base.csv`'yi yazar: 13 para birimi (İsrail yok), 2004-Q1 – 2026-Q2.

Sağlama: TRY yerel para cinsi tahvilde yabancı payı 2013-Q2'de %24,5, 2023-Q2'de %0,6, 2026-Q2'de %6,5. Kur etkisinden arındırılmış giriş 2024-Q2'de 6,5 milyar $, Mart 2024 seçimleri sonrasındaki bilinen girişle uyumlu. Net alım yaklaşığında tahvil fiyatı etkisi içinde kalır. Yabancıların yerel para swap pozisyonları için açık bir kaynak bulunamadı.

## İkinci inceleme listesi (2026-12-14)

1. **Çıkış sonrası tablo** (Makro, bölüm 7): çıkıştan hemen önce, +6, +12, +24 ayda 12 aylık enflasyon; reel GSYH (IMF QNEA çeyreklik zincirleme hacim, `qnea_gdp.csv`; yoksa yıllık büyüme, "y" işaretli); IMF rezervlerinin çıkış öncesine göre değişimi. Sağlama: Meksika 6,9 → 37,7 → 52,0 → 27,7; Türkiye 2001 35,9 → 57,5 → 73,1 → 26,1; Rusya 1998 5,6 → 103 → 121 → 18,7.
2. **Türkiye kalan vadeye göre kısa vadeli dış borç:** TCMB'nin `kv.pdf`'i yalnızca son ayı veriyor (Eylül 2026: kalan vadeye göre 240.221, orijinal vadeye göre Tablo 1'de 173,1 milyar $). Geçmiş seri yalnızca EVDS'de; EVDS anahtarı yalnızca günlük sitenin GitHub secret'ında. Eklenmedi; kullanıcının kararı bekleniyor.
3. **Brezilya 1994–2000 faiz dışı denge:** `br_fiscal_1994_2001.csv`, Giambiagi (2002), IPEA PPE, Tablo 1 (kaynak Banco Central): konsolide kamu kesimi faiz dışı açık (− = fazla) 1994 −5,21 … 2000 −3,50; sitede işaret çevrildi (fazla pozitif). Nominal faiz aynı tablodan. Yorumun değerleriyle (1997 −1, 1998 0, 1999 +3,2) tutuyor. IMF eLibrary otomatik isteklere kapalı olduğu için açık erişimli birincil kaynak kullanıldı.
4. **Sayısal kur patikası** (`data/fx_paths.json`, Getiri sekmesi kur grafiği, yalnızca USD fonlamada): Meksika 1989–91 kayma (1 peso / 80 / 40 centavo günlük; 1989 başındaki kurdan) ve 1991–94 bant (taban 3,0512; tavan günde 0,0002, 20 Ekim 1992'den 0,0004; tavan 19 Aralık 1994'teki ≈3,47'den geriye hesaplandı → başlangıç 3,085; bant tanımlı 765 gözlemin hiçbiri bant dışında değil, yani yeniden kurulum tutarlı), Rusya 1996 kayan koridor ve 1998 6,2 ±%15, Şili 39 peso, Arjantin 1:1. Doğrulanamayanlar eklenmedi: Rusya 1995 ve 1997 koridorları, Meksika 1988 sabit kur düzeyi. Henüz derlenmeyenler: sepete bağlı rejimler (HUF, PLN, ILS, TRY 2000), BRL mini bantları, ARS/UYU tablitaları, UYU 1990–2002 bandı.

## Tarih hizalaması denetimi (2026-12-14)

**Bulunan kaydırmalar ve kesintiler:**

| Yer | Önceki davranış | Durum |
| --- | --- | --- |
| `build_data.py`, son 12 ay cari denge ve finansman / GSYH | 4 çeyreklik akım / o yılın yıllık GSYH'si; yoksa bir önceki yılın GSYH'si (t−1) | Düzeltildi: aynı 4 çeyreğin nominal GSYH'si (IMF QNEA, çeyrek ortalaması kurla USD); GSYH yoksa oran eksik. TRY 2024-Q1: −2,03 → −2,37; dördüncü çeyrekler yıllık WDI ile tutarlı (2000: −3,617 / −3,611) |
| `fetch_macro.py`, IMF Fiscal Monitor | cari yıl ve sonrası atılıyor | Bilinçli: o yıllar tahmin; korundu |
| Çıkış sonrası tablo, "önce" | çıkış ayından önceki ay ve onun çeyreği (TRY Şubat 2001 → 2001Ç1) | Düzeltildi: çıkış gününden önce yayımlanmış son değer |
| Giriş/çıkış tablosu, "önce" | başlangıçtan önceki takvim yılı (t−1), yayımlanmış olsun olmasın | Düzeltildi: başlangıç günü yayımlanmış son yıllık değer |
| CDI sekmesi, CDI düzeyine göre makro | o ayın REER, rezerv, cari denge değeri ve ayın kendi faiziyle CDI | Düzeltildi: o gün bilinen faizle CDI; ay sonunda yayımlanmış son makro değer |
| Getiri grafiği | açılış tarihine göre; vade kadar erken biter (365 günde bir yıl), etiketsiz | Bilinçli (12 aylık sonuç ancak vadede gözlenir); "henüz gözlenmedi" alanı ve kapanış tarihine göre eksen eklendi |
| TCMB rezerv grafiği | aylık eksen (Kasım 2026'da kesiliyor) | Düzeltildi: haftalık seri 04.12.2026'ya, swap hariç tahmin 10.12.2026'ya kadar |
| REER 12 ay, enflasyon, rezerv/ithalat | t−12 | Tanım gereği; değişmedi |

**Yayın gecikmesi varsayımları** (gözlem döneminin bitişinden sonra gün; tarihsel yayın tarihleri ve o gün bilinen sürümler yok, en son revize değerler kullanılır): TÜFE 20, rezerv 30, REER 30, rezerv/ithalat 45, çeyreklik GSYH, ödemeler dengesi ve QEDS 90, BIS 120, yıllık veriler 180, yatırımcı tabanı 180, TCMB haftalık rezerv 7. Makro sekmesinde "Yok / Varsayılan / İki katı" seçilebilir.

**Duyarlılık** (12 çıkış, 13 program):

| Değer | Yok → varsayılan | Varsayılan → iki katı |
| --- | --- | --- |
| Çıkış öncesi GSYH | 10/12 değişti, ort. 1,94 puan | 7/12, 1,55 puan |
| Çıkış öncesi enflasyon | 9/12, 0,56 puan | 6/12, 0,66 puan |
| Aynı program ayında enflasyon | 11/13, 2,18 puan | 13/13, 1,79 puan |
| Aynı program ayında cari denge | 9/13, 0,66 puan | 8/13, 0,95 puan |

Çıkış öncesi GSYH dönemleri (yok → varsayılan → iki katı): Türkiye 2001 2000Ç4 → 2000Ç3 → 2000Ç2; Meksika 1994 1994Ç3 → Ç2 → Ç1; Brezilya 1999 1998Ç4 → Ç3 → Ç2; Macaristan 2001 2001Ç3 → Ç2 → Ç1. Yıllık veriye düşen programlarda (1978 vakaları, Arjantin 2002, Uruguay 2002, Rusya 1998) bir yıl kayıyor.

**Üç örnek:**
1. Türkiye, Şubat 2001 çıkışı öncesi GSYH: önceden 2001Ç1 (çıkıştan sonra biten çeyrek, ileriye bakma). Şimdi 2000Ç3: 22.02.2001'de yayımlanmış son çeyrek (90 gün varsayımı). Yayın gecikmesi yok sayılırsa 2000Ç4.
2. Güncel Türkiye rezerv grafiği: önceden aylık eksende Kasım 2026'da bitiyordu. Şimdi brüt ve net rezerv 04.12.2026 (son haftalık), swap hariç tahmin 10.12.2026; grafiğin altında son gözlem dönemleri yazıyor.
3. Tamamlanmamış 12 aylık sonuç: önceden getiri grafiği vadesi dolan son açılışta sessizce bitiyordu. Şimdi açılış ekseninde son açılıştan veri sonuna kadar "henüz gözlenmedi: vade 30.11.2026 sonrasına düşüyor" gölgesi var; kapanış eksenine geçince başlık "12 ay önce başlatılan işlemin getirisi (son 12 ayda gerçekleşen)" olur ve grafik veri sonuna kadar uzanır. Çıkış tablosunda ve CDI ileri kur tablosunda veri sonunu aşan ufuklar "henüz gözlenmedi" yazar.

## TCMB rezervleri, 2019 öncesi (2026-12-15)

- Kaynak: kullanıcının EVDS'den elle indirdiği haftalık seriler (`TP.AB.TOPLAM`, `TP.AB.C1`, `TP.AB.C2`, `TP.AB.N06`, `TP.DK.USD.A.YTL`); `scripts/parse_evds_reserves.py` → `data/raw/tr_reserves_evds.csv`.
- Kapsam: brüt rezerv 1987-12-25'ten, net uluslararası rezerv (Stand-By tanımı) 2002-01-04'ten. 2019 ve sonrası günlük siteden gelmeye devam eder; EVDS yalnızca günlük sitenin ilk haftasından önceki haftaları doldurur.
- Çakışma kontrolü (2019-01-04 → 2026-12-04, 414 hafta): brüt rezerv ve `TP.AB.N06` günlük siteyle birebir aynı.
- Kur: net rezerv (bin TL) bu sitenin günlük USD/TRY serisiyle bilanço gününde dolara çevrilir. Günlük sitenin kendi çevrimine (TCMB alış kuru) göre çakışma döneminde medyan fark %0,27, %95'lik dilim %0,77. EVDS dosyasındaki haftalık kur %2,3 sapma verdiği için kullanılmadı.
- Swap hariç tahmin geriye uzatılmadı (2021-03'te başlar).

## Büyüme katkıları: toplam tüketim (2026-12-15)

- Dünya Bankası WDI'de Uruguay'ın hane tüketimi (`NE.CON.PRVT.KN`) hiç yok, kamu tüketimi 2016'dan başlıyor; Arjantin'de ikisi de 1993'ten başlıyor.
- Eklenen seri: toplam nihai tüketim, sabit fiyatlı yerel para (`NE.CON.TOTL.KN`), UYU ve ARS, 1960–2025 (elle `wdi_macro.csv`'ye eklendi; `fetch_macro.py` WDI listesine de eklendi).
- Kontrol: Arjantin 1993–2025'te hane + kamu, toplamı en fazla %0,18 farkla tutuyor.
- Uruguay 2017'den itibaren hane tüketimi = toplam − kamu. Hane katkısı hesaplanamayan yıllarda (UYU 1961–2016, ARS 1961–1993) `cTot` tek çubuk; o yıllarda kamu çubuğu çizilmez.
- Diğer ülkelerin değerleri değişmedi.

## Rezerv yeterliliği, 13 program (2026-12-26)

Boşluk: altın hariç rezerv 13 programın hepsinde tamdı; rezerv / kısa vadeli dış borç 6 programda (CLP 1978, UYU 1978 ve 1990, ILS 1985, PLN 1990, HUF 1995) hiç yoktu. Kaynaklar `scripts/fetch_reserves.py` ile çekilir.

| Seri | Kaynak | Kapsam |
|---|---|---|
| Kısa vadeli dış borç (CLP, UYU, PLN, HUF) | Dünya Bankası WDI Database Archives, `DT.DOD.DSTC.CD`; sürümler 2013-04 (CLP, UYU), 2010-04 (PLN), 2014-04 (HUF) | CLP, UYU 1970–2011; HUF 1982–2012; PLN 1986–2008 |
| Yabancı bankaların kalan vadesi 1 yıla kadar alacakları | BIS konsolide bankacılık, `Q.S.5A.4O.F.I.A.U.TO1.A.<ülke>` | 14 ülke, 1983-Q4'ten (RUB 1990'lardan) |
| Altın dahil rezerv, geniş para / rezerv | WDI `FI.RES.TOTL.CD`, `FM.LBL.BMNY.IR.ZS`; Rusya 2001 öncesi arşivden `FM.LBL.MQMY.IR.ZS` (M2) | yıllık |
| Yıllık mal ithalatı | WDI `TM.VAL.MRCH.CD.WT` (DTÖ) / 12 | yalnız aylık IMF ithalatı hiç olmayan yıllar (CLP 1965–77, UYU 1968 ve 1978–79; ayrıca BRL, MXN, COP, IDR, PLN'de 1981 öncesi bazı yıllar) |
| Polonya GSYH 1990 öncesi | WDI arşivi 2010-04, resmi kur | rezerv / GSYH 1989 |

Kontroller:
- Arşiv sürümleri birbirini tutuyor: 1978, 1981, 1990 ve 1995 değerleri 2008-04 ile 2013-04 arasında CLP, UYU ve TRY'de aynı; TRY'de 2016-04'e kadar aynı. UYU 2001 bir kez revize (2.929 → 2.699 milyon $), son sürüm kullanıldı.
- Arşiv / QEDS (yıl sonu): HUF 2002–2012 1,00–1,01; PLN 1999–2002 1,05–1,07, sonra 1,27–1,47; CLP 0,96–1,51; UYU 2,75–19,7. Tanımlar aynı değil, bu yüzden iki seri birleştirilmedi.
- DTÖ yıllık ithalatı / aylık IMF toplamı: TRY, ARS, UYU'da 0,99–1,03; CLP'de 1978 1,14, 1981 1,15, diğer bakılan yıllarda 1,00–1,05. Şili'nin 1977 değeri bu kadar oynayabilir.
- Eski değerler korundu: yıllık ve çeyreklik serilerin hiçbiri değişmedi. İthalat karşılamada, dolan yılların bitişiğindeki 22 ay (12 aylık ortalama artık tam) en fazla %6 oynadı.

Kapanmayanlar: İsrail için Dünya Bankası kısa vadeli dış borç hiç yayımlamamış (QEDS 1998'den); 1985–1997 için BIS ölçüsü var. 1978 programlarında BIS yok (seri 1983 sonunda başlıyor). 13 programın 12'si için net ya da swap hariç rezerv yok; bütün oranlar brüt rezervle.

## REER açığı ve başlangıç seviyesi (2026-12-26)

REER açığı = (REER / trend − 1) × 100. Trend: 60 ya da 120 ayın geometrik ortalaması (içinde bulunulan ay dahil, pencere tam değilse boş) veya tek taraflı HP (log REER, λ = 129.600, en az 60 ay; her ay yalnız o aya kadarki veri). Trendden sapma denge kurundan sapma değildir.

**REER'in geriye uzatılması** (`reerSrc` 4). Programların başlangıcını geçmişle karşılaştırmak için, REER'in başladığı aydan önce TÜFE'ye dayalı reel kur kullanılır; SDR'nin 1986–90 ağırlıklarıyla USD 42, DEM 19, JPY 15, FRF 12, GBP 12. REER'in ilk 12 ayındaki ortalama orana bağlanır. REER'in ilk 10 yılında 12 aylık değişimlerin korelasyonu (dolara karşı ikili kur → SDR sepeti): ILS 0,38 → 0,95; HUF 0,37 → 0,77; CLP 0,80 → 0,98; UYU 0,78 → 0,96; MXN 0,84 → 0,89; COP 0,81 → 0,99; ZAR 0,82 → 0,99; PLN 0,70 → 0,90. ARS 0,80.

- UYU TÜFE'si: INE, 1937'den; yıllık değişimleri Dünya Bankası'yla aynı (1961–83 arası bakılan yıllarda en çok 0,1 puan fark).
- ARS TÜFE'si 1968–82: aylık seyir Mendoza (DEIE), yıllık düzey ulusal seri (WDI arşivi 2005-04); 1982'den sonrası IFS. IFS'in 1978 öncesi değerleri sıfıra yuvarlı olduğu için kullanılamadı.
- CLP: 1970'ten IMF, 1963–69 IFS (yuvarlama hatası en çok %2,5).
- Mevcut REER değerlerinin hiçbiri değişmedi; yalnız boş aylar doldu. ARS 1991 ve 1978, CLP 1978, UYU 1978, PLN 1990 programlarında "reel değerlenme (program boyunca)" artık programın başından ölçülür.

Doğrulama: 13 programın başlangıç ve çıkış değerleri ayrı bir Python hesabıyla karşılaştırıldı; tek taraflı HP, HP matris çözümünün son noktasıyla aynı.

Sınırlar: Polonya (12 ay) ve Rusya (20 ay) için başlangıç öncesi geçmiş yetersiz. Resmi kurlar kullanılır; ARS, CLP ve UYU'da 1960–70'lerin çoklu ve paralel kurları yansımaz.

## Kur piyasası baskısı, EMP (2026-12-26)

EMP_t = Δln S_t / σ(Δln S) − Δln R_t / σ(Δln R). S: ay sonu USD kuru, R: altın hariç rezerv (IMF). σ içinde bulunulan ay hariç önceki 36 aydan (en az 24). Alt sınırlar: kurda aylık %0,144 (yıllık %0,5, CVR'nin sabit kur eşiği), rezervde aylık %0,5. Grafik ve eşikler 3 aylık ortalamayı kullanır. Ortalamadan arındırılmaz; bu yüzden ilan edilmiş kur patikalarında düzenli değer kaybı EMP'yi pozitif tutar.

Değerleme kontrolü: rezerv bileşimi varsayımı USD 65, EUR (öncesinde DEM) 25, JPY 5, GBP 5. 1995'ten sonra, stok değişimi eksi ödemeler dengesi rezerv işlemleri (gerçek değerleme ve diğer) ile varsayılan değerlemenin çeyreklik korelasyonu: HUF 0,95, PLN 0,93, INR 0,91, CLP 0,88, ILS 0,83, RUB 0,82, BRL 0,65, TRY 0,58, COP 0,49, ZAR 0,44, ARS 0,31, IDR 0,19, UYU 0,03, MXN 0,02. Son dört ülkede varsayım güvenilir değildir.

Borçlanma kontrolü: rezerv eksi IMF kredisi (`DT.DOD.DIMF.CD`, SDR tahsisatı dahil; CLP, UYU, PLN, HUF WDI arşivinden; ILS yok). Swap ve diğer resmi borç düşülmedi.

CVR ve EMP birlikte (14 para birimi, USD fonlama, 365 gün, ay sonunda açılan işlemler; sinyal açılış ayının CVR'si ve bir önceki ayın EMP'si; eşikler 1 ve 1):

| Açılışta | İşlem | Medyan | Zarar | En kötü %5 | %20'den fazla kayıp |
|---|---|---|---|---|---|
| Yüksek CVR, düşük EMP | 1.715 | %3,8 | %32 | −%19 | %4,3 |
| Yüksek CVR, yüksek EMP | 569 | %5,3 | %30 | −%27 | %9,0 |
| – baskı daha çok rezervde | 91 | %1,2 | %46 | −%21 | %6,6 |
| – baskı daha çok kurda | 478 | %5,8 | %26 | −%29 | %9,4 |
| Düşük CVR, yüksek EMP | 628 | %2,3 | %41 | −%24 | %7,5 |
| Düşük CVR, düşük EMP | 3.426 | %0,9 | %46 | −%18 | %3,6 |

Duyarlılık: yüksek CVR + yüksek EMP'nin kalın sol kuyruğu 91 ve 182 günde ve EMP eşiği 1,5'te sürüyor; ARS, BRL, ILS, PLN, RUB çıkarılınca kayboluyor (en kötü %5 −%19, yüksek CVR + düşük EMP ile aynı). Rezerv ağırlıklı grupta zarar payının yüksekliği (%35–50) bu denemelerin hepsinde var, yalnız program aylarında yok (28 işlem, %25). Vadeler üst üste bindiği için işlemler bağımsız değildir; anlamlılık testi yapılmadı.

Doğrulama: TRY 2000-11, TRY 2026-10 değerleri (ham ve değerlemesiz) ayrı bir Python hesabıyla aynı.

## CVR ayrıştırması (2026-12-26)

Δln CVR = Δln(faiz farkı) − Δln(kur oynaklığı), log değişim × 100. Faiz farkı ve oynaklık CVR'nin kendi bileşenleridir (sürekli bileşik ACT/365 fark, marj dahil; CVR ayarındaki pencere), bu yüzden toplam birebirdir. Yalnız faiz farkı pozitif ve CVR tanımlı aylar.

Doğrulama (ham faiz ve günlük kurdan ayrı hesap): TRY 2025-10 → 2026-10 toplam 11,8 = faiz −10,3 + oynaklık 21,9 (yuvarlama); BRL 1994-09 → 1998-12 95,3 = −58,6 + 153,6. Siteyle aynı.

CVR'nin 12 ay öncesine göre değişiminin kaynağı ve sonraki 365 günlük carry getirisi (14 para birimi, USD fonlama, ay sonunda açılan işlemler):

| Açılışta | İşlem | Medyan | Zarar | En kötü %5 | %20'den fazla kayıp |
|---|---|---|---|---|---|
| CVR arttı, yalnız faiz farkından | 631 | %5,8 | %34 | −%22 | %6,0 |
| CVR arttı, ikisinden | 1.036 | %2,7 | %40 | −%21 | %5,2 |
| CVR arttı, faiz farkı azalırken | 975 | %1,7 | %43 | −%20 | %4,8 |
| CVR düştü | 2.846 | %3,0 | %38 | −%17 | %3,5 |

Duyarlılık: sıralama 6 aylık karşılaştırmada, 182 günlük vadede, 1 yıllık oynaklık penceresinde ve ARS, BRL, ILS, PLN, RUB çıkarılınca da aynı. 3 aylık karşılaştırmada fark kayboluyor (medyan %2,5; CVR düştüğünde %2,8). Faiz farkı azalırken artan CVR'den sonra getiri daha düşük, ama büyük kayıp payı diğer artış gruplarından yüksek değil. Vadeler üst üste bindiği için işlemler bağımsız değildir; anlamlılık testi yapılmadı.

## Türkiye, yurt içi ÜFE bazlı REER (2026-12-27)

Kaynak: TCMB, "Domestic-PPI Based Real Effective Exchange Rate (2025 = 100)", aylık, 1994-01 – 2026-11, 395 ay, boş ay yok. `scripts/fetch_tr_reer.py` → `tr_reer_tcmb.csv` (TÜFE ve ÜFE bazlı iki seri). Sitede yalnız ÜFE serisi kullanılır ve BIS ile aynı baza (2020 ortalaması = 100) çevrilir; `macro.json` anahtarı `trReerPpi`.

- TCMB'nin TÜFE bazlı endeksi 2020 = 100 bazında BIS ile hemen hemen aynı: 2023-06 78,8 ve 77,2; 2024-06 95,2 ve 95,9; 2025-06 99,7 ve 99,7. 12 aylık değişimlerin korelasyonu 0,98 (ÜFE serisiyle 0,88). İki çizginin farkı bu yüzden sepet farkından değil, TÜFE–ÜFE farkından gelir.
- Temmuz 2023'ten bu yana reel değerlenme: TÜFE bazlı (BIS, Ekim 2026) %47,1; ÜFE bazlı (TCMB, Kasım 2026) %17,1.
- 2026-11 değerleri ayrı bir Python hesabıyla aynı: 126,31; 12 aylık değişim %1,05; 5 yıllık ortalamadan sapma %5,73; 10 yıllık %12,34; yüzdelik 54,6. ÜFE serisinin yüzdeliği 1994'ten sonraki aylara, TÜFE serisininki daha uzun geçmişe dayanır.
- TCMB seriyi Şubat 2025'te (2011'den itibaren) yeni ülke ağırlıklarıyla güncelledi. Mevcut makro serilerin hiçbiri değişmedi.

## Boş gözlemlerin tamamlanması (2026-12-27)

`data/raw/supplement.csv` yalnızca ana kaynağın boş bıraktığı hücreleri doldurur. Ana kaynak bir hücreyi sonradan verirse o değer kullanılır. Her satırın kaynağı ve bağlantısı dosyadadır.

| Seri | Dönem | Kaynak |
|---|---|---|
| ARS bankalararası faiz | Ekim, Kasım 2026 | BCRA aylık bülteni |
| CLP bankalararası faiz | Kasım 2026 | Şili Merkez Bankası |
| COP günlük kur | 2017-05-24, 2021-07-28 | TRM, geçerlilik günü |
| TÜFE (8 para birimi, 11 ay) | Eylül–Kasım 2026 | ulusal istatistik kurumları; Hindistan ve Hollanda Kasım geçici |
| Türkiye mal ithalatı | Eylül, Ekim 2026 | TÜİK genel ticaret sistemi, geçici |

- Ek TÜFE kullanan yıllık enflasyon `infSrc` içinde 3 koduyla işaretlidir.
- Türkiye haftalık rezervleri 18 Aralık 2026'ya, swap hariç günlük tahmin 24 Aralık 2026'ya uzatıldı. Kaynak günlük sitenin EVDS verisidir.
- `tr_kvdb.csv`: TCMB kısa vadeli dış borç stoku, milyar USD. 30 Aralık 2026’dan beri günlük sitenin EVDS verisinden gelir (`data/kvdb.csv`): orijinal vadeye göre Ocak 2005’ten, kalan vadeye göre Temmuz 2011’den, boş ay yok. Daha önce finansver.com’dan alınan 11 ay (Aralık 2025 – Ekim 2026) bu seriyle birebir aynı.
- Boş bırakılanlar: ARS faizi Aralık 2001, INR faizi Haziran 1998 – Nisan 2006, IDR faizi Ocak–Nisan 1986, MXN ve UYU faizi Kasım 2026, ARS enflasyonu Ocak 2010 – Kasım 2017, USD enflasyonu Ekim 2025 ve Ekim 2026. Eşdeğer bir kaynak bulunmadı.
- `pct_change(fill_method=None)`: boş aylar artık pandas sürümünden bağımsız olarak boş kalır.

## Polonya TÜFE'si (2026-12-29)

IMF'nin Polonya endeksi 1989'da iki anlamlı basamağa yuvarlı (Ocak–Mart 1989 aynı değer). Bu yüzden 1990 ve 1991 başındaki 12 aylık enflasyon yanlıştı. `scripts/fetch_pl_cpi.py` GUS'un aylık serisini indirir (`cpi_pl_gus.csv`).

| 12 aylık enflasyon, % | Önce | Sonra (GUS) |
|---|---|---|
| Ocak 1990 | 916,7 | 1.007,6 |
| Haziran 1990 | 1.037,5 | 1.051,2 |
| Aralık 1990 | 247,1 | 249,3 |
| Ocak 1991 | 118,0 | 94,9 |

- Enflasyon 1987–1996'da GUS'un yayımladığı orandır (`infSrc` 4). REER uzatması (Ocak 1989 – Eylül 1990) ve reel kredi GUS'un aylık zincirini kullanır. Zincir IMF'nin 1996 düzeyine bağlanır.
- REER'de 1990'dan sonrası neredeyse aynı. Program boyunca reel değerlenme %234 yerine %236. Artış yüksek, çünkü başlangıç ayı zlotinin Kasım 1989 – Ocak 1990 arasındaki devalüasyonlarından hemen sonradır. Çıkıştaki REER, Ocak–Ekim 1989 ortalamasının %98 üzerindedir.
- Aynı tarama diğer para birimlerinde yapıldı. Program dönemlerini etkileyen başka bir IMF yuvarlaması görülmedi.

## Mal ihracatı ve ithalatı grafiği (2026-12-29)

- `macro.json` `impBn`: IMF IMTS aylık mal ithalatı (CIF), milyar USD. Aynı gün IMF'den yeniden indirilen veriyle 14 para biriminin tamamında aynı. Aylık gözlemlerin hepsi CIF.
- Çeyreklik ve yıllık değerler ayların toplamıdır, eksik ayı olan dönem boş kalır. TRY, BRL, ZAR ve CLP son dönemleri ham CSV'den ayrıca hesaplandı, aynı çıktı.
- `impWto`: aylık verisi olmayan yıllarda DTÖ yıllık toplamı (ithalat karşılama süresindeki yıllarla aynı).
- Grafikte boş bırakılanlar: HUF 1960–1961 (DTÖ yıllık toplamı yaklaşık 1 milyar USD, aylık seri 1961'de 0,2 milyon USD), BRL Aralık 1964 ve Haziran 1965 (komşu ayların yaklaşık 7 ve 80 katı). İthalat karşılama süresi hesabı değiştirilmedi.
- Değiştirilmeyen ama sapan değerler: ZAR Temmuz 2007 (komşu ayların 2 katı), BRL Şubat 2006 (yarısı). Grafiğin altında yazılıdır.
- IMF toplamı DTÖ toplamının altında kalan dönemler: RUB çoğu yıl 0,65–0,90, IDR 1997–2007 0,72–0,85, INR 2000–2005 0,69–0,75, MXN 1980–1990 0,68–0,88, ZAR 2011 sonrası 0,87.
- `expBn`, `expWto`: aylık mal ihracatı (IMF IMTS, FOB; `exports_imf.csv`) ve aylık verisi olmayan yıllarda DTÖ toplamı (`exports_wto.csv`). İndirme: `fetch_macro.py` `fetch_exports()`.
- Türkiye ihracatı Eylül (25,967) ve Ekim 2026 (25,874 milyar USD) TÜİK genel ticaret sistemi, geçici. IMF Ocak–Ağustos toplamıyla birlikte 236,838, TÜİK'in Ocak–Ekim toplamı 236,837 milyar USD.
- Boş bırakılan ihracat değerleri: HUF 1960–1961, BRL Mart 1965 (komşu ayların yaklaşık 11 katı), COP Ocak–Mart 1967 (iki ay yaklaşık sıfır, üçüncü ay birikmiş).
- Değiştirilmeyen ama sapan ihracat değerleri: IDR Ocak ve Aralık 1992. Grafiğin altında yazılıdır.
- IMF ihracat toplamı DTÖ toplamının altında kalan dönemler: MXN 1980–1990 0,66–0,88, INR 1981–1985 0,82–0,90, ZAR 2000 0,72, RUB 1992 0,41 ve 2001 0,81.
- Denge ihracat (FOB) eksi ithalattır (CIF). TRY, BRL, ZAR, CLP ve MXN için aylık, çeyreklik ve yıllık son değerler ham CSV'den ayrıca hesaplandı, aynı çıktı.
