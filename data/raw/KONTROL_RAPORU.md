# Veri notları

Serilerin kaynakları ve eksikleri. Hesap yöntemi sitenin [Veri ve yöntem](https://cemkarakutuk.github.io/historical-carry-trade/#yontem) bölümündedir. Veriler 31 Aralık 2026 itibarıyladır.

## Faizler

Aylık gecelik faizler, ay ortalaması (`monthly_rates.csv`). TRY 2010’dan itibaren ay sonu değeridir.

| Para birimi | Başlangıç | Kaynak |
| --- | --- | --- |
| TRY | 1986-04 | OECD/IMF, 2002’den TCMB gecelik borçlanma faizi |
| ARS | 1979-03 | IMF, son aylar BCRA |
| BRL | 1964-01 | IMF (Selic) |
| CLP | 1996-01 | Şili Merkez Bankası (`rates_archive.csv`), Aralık 1999’dan IMF, Haziran 2025’ten OECD |
| COP | 1995-03 | IMF (TIB) |
| HUF | 1992-01 | OECD |
| IDR | 1983-01 | IMF, Mart 2017’den Bank Indonesia INDONIA |
| ILS | 1992-12 | OECD |
| INR | 1957-01 | IMF, Nisan 1990’dan RBI (`inr_call_rbi.csv`) |
| MXN | 1981-04 | IMF 28 günlük faiz, 1995’ten Banxico gecelik fonlama faizi (`rates_archive.csv`, `mxn_fondeo.csv`) |
| PLN | 1990-12 | IMF, Mayıs 2026’dan OECD |
| RUB | 1995-01 | IMF, Temmuz 2024’ten RUONIA |
| UYU | 1991-12 | IMF |
| ZAR | 1960-01 | IMF, Kasım 2026 OECD |
| USD | 1957-01 | OECD, efektif Fed funds |
| EUR | 1960-01 | OECD, Almanya gecelik faizi, EONIA, €STR |
| GBP | 1978-01 | OECD |
| JPY, CHF | 1957-01, 1975-09 | OECD |
| FRF, NLG | 1964-01, 1960-01 | Euroya geçişe kadar para piyasası faizi |

**Günlük faizler.** Bulunduğu dönemde aylık serinin yerine kullanılır.

| Para birimi | Başlangıç | Seri | Dosya |
| --- | --- | --- | --- |
| TRY | 1990-01-02 | Bankalararası gecelik faiz (EVDS) | `tr_interbank_daily.csv` |
| TRY | 2002-02-20 | TCMB gecelik borçlanma faizi | `tr_on_rates.csv` |
| TRY | 2011-01-07 | BIST gecelik repo, yalnızca TLREF seçeneğinde | `tr_bist_repo_daily.csv` |
| TRY | 2019-01-02 | TLREF, 24 boş iş günü Borsa İstanbul’dan | `tr_tlref.csv` |
| BRL | 1986-06-04 | Selic (BCB) | `br_selic_daily.csv` |
| ARS | 1991-04-01 | Bankalararası, 15 güne kadar (BCRA) | `ars_call_daily.csv` |

**Alternatif seriler.** Gecelik faizin bulunmadığı dönemlerde kullanılır.

| Para birimi | Dönem | Seri |
| --- | --- | --- |
| CLP | 1977-01 – 1995-12 | IMF mevduat faizi |
| UYU | 1976-07 – 1991-11, 1992-01 – 1993-11 | IMF mevduat faizi |
| GBP | 1972-01 – 1977-12 | IMF hazine bonosu faizi |
| ILS | 1984-06 – 1992-11 | IMF hazine bonosu faizi |
| MXN | 1975-08 – 1981-03 | OECD kısa vadeli faiz |
| ARS | 1978-01 – 1979-02, 2001-12 | IMF mevduat faizi |
| PLN | 1989-12 – 1990-11 | IMF refinansman faizi |
| IDR | 1984-04 – 1984-12 | IMF mevduat faizi |
| CHF, FRF | 1985–1987’de üçer ay | OECD gecelik faiz |

- Selic, TIB, Mart 1991’e kadar ARS, ILS hazine bonosu ve UYU mevduat faizi yıllık efektif orandır. Diğerleri basit yıllık orandır.
- USD, EUR, CHF, FRF, NLG, MXN ve HUF’ta ACT/360, diğerlerinde ACT/365 kullanılır. IDR Mart 2017’den itibaren ACT/360’tır. HUF’ta 1992–2010 için ACT/360 varsayımdır.
- TCMB gecelik borçlanma faizi TLREF’in ortalama 2 puan altındadır ve TRY getirisini düşük gösterir.
- IMF’nin UYU mevduat faizi 2002 öncesinde sabit bir çarpanla ölçeklenmiştir. Dünya Bankası arşivindeki özgün düzeye dönmek için 1,6087’ye bölündü.
- Arjantin’de 3 Aralık 2001 – 10 Ocak 2002 arasında bankalararası işlem yoktur, mevduat faizi kullanılır. Bu dönemde resmî kurla kapanan 25 işlem çıkarıldığında 1991 programının 365 günlük ortalama getirisi −%1,8 yerine −%2,1’dir.
- BIST repo serisinin 2011’deki beş uzun boşluğunda (9–28 gün) son değer 7 gün taşınır, sonrası için TCMB gecelik borçlanma faizi alternatif seri olarak kullanılır.
- Boş aylar: IDR Ocak–Nisan 1986, UYU Kasım 2026.
- INR’nin 1990 öncesi tanımı doğrulanamadı.

**Politika ve tahvil faizleri** (`yields.csv`). Getiri hesabında kullanılmaz.

| Seri | Para birimi | Kaynak |
| --- | --- | --- |
| Politika | UYU dışındakiler | BIS |
| Politika | UYU | 2008–2013 IMF, Eylül 2020’den CEPAL, Ağustos 2026’dan BCU |
| 10 yıl | ZAR, ILS, HUF, PLN, MXN, INR, IDR (2012–2024) | OECD |
| 10 yıl | TRY 2010’dan | Eurostat |
| 10 yıl | COP, CLP, RUB | Merkez bankaları, RUB 1999–2002 OECD |
| 10 yıl | BRL 2007’den | Tesouro Direto, vadesine en az 8 yıl kalan en uzun sabit faizli tahvil |
| 2 yıl | TRY 1991’den | Hazine ihaleleri (550–910 gün). İhale yoksa yakın vadelerden ara değer, 2003 öncesinde çoğunlukla OECD (6 ay – 2 yıl) |
| 2 yıl | BRL, CLP, RUB, ILS | Tesouro Direto ve merkez bankaları |
| 2 yıl | COP 2003’ten | 1, 5 ve 10 yıllık sıfır kupon faizlerinden Nelson-Siegel eğrisi |
| 2 yıl | MXN 1990’dan | Banxico, 364 günlük Cetes |
| 2 yıl | ZAR 1960 – 2021 | Güney Afrika Merkez Bankası, 0–3 yıl |
| 2 yıl | HUF 2006’dan | Macaristan Merkez Bankası, faiz takası |

- ARS ve UYU’da tahvil faizi, IDR, INR ve PLN’de 2 yıllık faiz yoktur.
- TRY politika faizi 20 Mayıs 2010’a kadar gecelik borçlanma, sonra bir haftalık repo faizidir.

## Döviz kurları

BIS günlük kurları, USD karşısında. Çapraz kur iki kurun da gözlendiği günlerde hesaplanır, eksik gün doldurulmaz.

- Günlük veri BRL’de Aralık 1984, CLP’de Ağustos 1982, IDR’de Ocak 1988, ARS’de Ocak 1992, UYU’da Mart 1993’te başlar. Öncesinde ay sonu kuru kullanılır. UYU’da 1957–1963 yalnızca aylık ortalamadır.
- UYU günlük kuru 1993’ten itibaren 81 ay haftalık gözlemlidir.
- ARS’de BIS’in kur vermediği 10 Ocak – 11 Şubat 2002 döneminde, 11 Ocak’tan itibaren Arjantin Merkez Bankası’nın serbest piyasa kuru kullanıldı.
- COP’nin iki eksik günü TRM ile dolduruldu.
- İlan edilen kur patikaları `data/fx_paths.json` dosyasındadır. Meksika bandının tavanı 19 Aralık 1994 değerinden geriye hesaplandı. Rusya’nın 1995 ve 1997 koridorları ile Meksika’nın 1988 sabit kuru doğrulanamadığı için yoktur.

## Enflasyon

IMF TÜFE, önceki yıllar IMF IFS.

- Polonya’da 1987’den itibaren GUS verisi kullanılır. IMF’nin 1989 endeksi yuvarlandığı için 1990–1991 enflasyonunu bozar.
- IMF’de henüz bulunmayan Eylül–Kasım 2026 değerleri ulusal istatistik kurumlarındandır (`supplement.csv`).
- ARS’de Ocak 2010 – Kasım 2017, USD’de Ekim 2025 ve Ekim 2026 boştur.

## Reel efektif döviz kuru

BIS geniş sepeti, 1994’ten. UYU için IMF. 1994 öncesi:

| Seri | Para birimi |
| --- | --- |
| OECD | TRY, IDR, INR 1970’ten |
| IMF | ILS, ZAR 1979 başından. BRL, CLP, COP, MXN, UYU Aralık 1979’dan. HUF, PLN Ekim 1990’dan. RUB Kasım 1993’ten |
| TÜFE bazlı reel kur, SDR ağırlıklarıyla | IMF öncesi: UYU, ZAR 1957’den, CLP 1963’ten, MXN 1969’dan, COP, ILS 1970’ten, HUF 1985’ten, PLN 1989’dan. ARS 1968–1993 |

- SDR ağırlıkları: USD 42, DEM 19, JPY 15, FRF 12, GBP 12.
- ARS, CLP ve UYU’da 1960’ların ve 1970’lerin paralel kurları yansıtılmaz.
- ARS’nin 1968–1981 TÜFE’si, Mendoza endeksinin aylık seyri ulusal yıllık düzeye oranlanarak elde edildi.
- Polonya ve Rusya programlarından önceki veri, trend hesabı için yetersizdir.
- Türkiye için TCMB’nin Yİ-ÜFE bazlı endeksi de gösterilir (`tr_reer_tcmb.csv`).

## Rezervler ve dış borç

| Seri | Kaynak | Kapsam |
| --- | --- | --- |
| Altın hariç rezerv | IMF | aylık |
| Altın dâhil rezerv, geniş para oranı | WDI | yıllık |
| Kısa vadeli dış borç, orijinal vade | WDI, QEDS. CLP, UYU, PLN ve HUF için WDI arşivi | yıllık 1970’ten, çeyreklik 1998–2006’dan |
| 12 ayda ödenecek anapara | QEDS | ARS ve ZAR 2014’ten, CLP 2022’den, RUB 2014–2020 |
| Yabancı bankalara bir yıl içinde ödenecek borç | BIS | 1983 Q4’ten |
| TCMB brüt ve net rezervleri | EVDS | haftalık, 1987 ve 2000’den |
| Swap hariç net rezerv | EVDS verisiyle tahmin | günlük, Mart 2021’den |
| Türkiye kısa vadeli dış borcu | EVDS | orijinal vade 1989 sonundan çeyreklik, 2005’ten aylık. Kalan vade Temmuz 2011’den |

- WDI arşivi ile QEDS’in tanımları farklıdır, seriler birleştirilmedi.
- İsrail için 1985–1997’de yalnızca BIS ölçüsü vardır.
- TCMB net rezervi bilanço günündeki alış kuruyla çevrildi. 2000–2001 değerleri Stand-By program tablolarındandır (`tr_archive.csv`).
- IMF’nin henüz yayımlamadığı aylarda TRY, RUB ve COP rezervleri merkez bankalarındandır.
- Türkiye dışında net veya swap hariç rezerv yoktur, oranlar brüt rezerve dayanır.

## Dış ticaret

IMF, aylık. İhracat FOB, ithalat CIF. Aylık verisi olmayan yıllarda DTÖ toplamı kullanılır.

- Türkiye’nin Eylül–Kasım 2026 verileri TÜİK’in geçici verileridir.
- Boş bırakılan değerler: HUF 1960–1961, BRL ithalatı Aralık 1964 ve Haziran 1965, BRL ihracatı Mart 1965, COP ihracatı Ocak–Mart 1967.
- IMF ithalatı DTÖ toplamının %85’inin altındaysa karşılama süresi † ile işaretlenir. Bu yıllarda süre olduğundan uzun çıkar: Meksika 1989’da 3,03 ay, DTÖ verisiyle 2,09 ay.

## Ödemeler dengesi ve büyüme

Çeyreklik veriler IMF BOP ve QNEA’dan, yıllık veriler WDI’dandır.

- Dört çeyreğinin tümü yayımlanmamış kalem boş bırakılır.
- Reel büyüme, serideki kırılma nedeniyle RUB’da 2014 çeyreklerinde, HUF’ta 1965’te boştur.
- 2026 Q3 büyümesi ARS, HUF, PLN ve TRY’de OECD, RUB’da Rosstat, UYU’da BCU kaynaklıdır.
- Finansal türevler yıllık veride diğer yatırımlara dâhildir.
- TRY’de 1984–1985 portföy verisi yoktur.

**Çeyreklik GSYH tahmini.** Çeyreklik nominal GSYH’nin yayımlanmadığı dönemlerde yıllık USD GSYH, TÜFE/kur oranına göre çeyreklere dağıtıldı. Yayımlanan veriye geçiş:

| Dönem | Para birimi |
| --- | --- |
| 1993 Q4 | MXN, ZAR |
| 1995 Q4 | TRY, HUF, ILS |
| 1996 Q4 | BRL, CLP |
| 2004 Q4 – 2005 Q4 | ARS, INR, COP |
| 2008 Q4 | IDR |
| 2016 Q4 | UYU |

Verinin yayımlandığı yıllarda tahminin medyan sapması 12 para biriminde %0,3–0,8, INR ve ZAR’da yaklaşık %4’tür.

**Büyümeye katkılar.** Önceki yılın cari fiyatlı GSYH payı ile reel büyümenin çarpımıdır. Kalan, stok değişimini ve istatistiki farkı içerir. 752 gözlemin 47’sinde 3 puanı aşar.

- IDR ve TRY’de sabit sermaye yatırımı ile stok değişimi ayrılamaz.
- UYU’da 2016, ARS’de 1993 yılına kadar yalnızca toplam tüketim vardır.

## Kamu maliyesi, kredi ve yabancı yatırımcılar

- Faiz dışı denge ve faiz gideri IMF Fiscal Monitor’dan, önceki yıllar WDI merkezi yönetim verisindendir. Kaynak geçişinde kapsam değişebilir.
- BRL 1994–2000 konsolide kamu kesimine aittir (Giambiagi, 2002, IPEA).
- Kamu borcunda sırasıyla Fiscal Monitor, Historical Public Debt ve WDI kullanılır.
- Özel kredi BIS verisidir, TÜFE ile reelleştirildi. UYU’da WDI kullanılır.
- Sınır ötesi banka alacakları BIS’ten, 1977’den.
- Mevduat dolarizasyonu (`dollarization.csv`) yabancı para mevduatın toplam mevduata oranıdır, ay sonu. TRY 1986-01 (EVDS), ARS 1980-08 (BCRA), MXN 1985-12 (Banxico), CLP 1986-01 (Şili Merkez Bankası), ILS 1992-01 (İsrail Merkez Bankası), RUB 2000-12’den (Rusya Merkez Bankası). Ülkelerin mevduat tanımları tam aynı değildir. UYU, PLN ve HUF için veriye erişilemedi.
- Türkiye’nin gerçek ve tüzel kişi kırılımı Mart 2003’ten, 2012 sonuna kadar yalnızca mevduat bankalarıdır.
- Yabancı payı IMF yatırımcı tabanı veri setinden, 2004 Q1 – 2026 Q2. İsrail yoktur.

## Türkiye, çeyreklik

| Seri | Kaynak | Başlangıç |
| --- | --- | --- |
| Büyüme, katkılar, ihracat ve ithalat hacmi | OECD (TÜİK). Eski yıllar 1987 fiyatlı seriden (büyüme ve hacim 1996, katkılar 1997 öncesi) | 1988 |
| Faiz dışı denge, faiz gideri | Merkezi yönetim bütçesi, 2006 öncesi konsolide bütçe | 1987 Q4 |
| Borç stoku | Merkezi yönetim, 2003 öncesi iç ve dış borcun toplamı | 1989 Q4 |
| İşgücü | TÜİK, arındırılmış. 2005 öncesi eski seri, arındırılmamış | 1988 Q4, 2000’e kadar yılda iki anket |

- Dosyalar: `tr_qna.csv`, `tr_budget.csv`, `tr_debt.csv`, eski seriler `tr_archive.csv`.
- Eski ve yeni işgücü serileri birleştirilmedi. 2005 Q1’de işsizlik eski seride %11,7, yeni seride %9,2’dir.
- Merkezi yönetim, yıllık serideki genel yönetimden dardır.

## İşgücü piyasası

ILOSTAT (15 yaş ve üstü) ve TÜİK. Türkiye’nin aylık ve çeyreklik verileri mevsim etkisinden arındırılmıştır, diğer ülkelerinki arındırılmamıştır.

- Yıllık oranlar 1991’den itibaren ILO tahminidir ve ulusal anketlerden ayrılabilir.
- 1991 öncesi kişi sayıları BRL, CLP, IDR, ILS ve PLN’de ulusal anketlerdendir.
- Türkiye’nin istihdam serisinde nüfus tabanı 2004’te değişir.
- Çeyreklik anketin kapsamı UYU’da 2006, ZAR’da 2008, ILS’de 2012 başında değişir. ARS anketi yalnızca büyük kentleri kapsar.
- COP 1980 işsizlik oranı ve ILS 2017 çeyreklik kişi sayıları tutarsız olduğu için boştur.
- Atıl işgücü oranı ILS, INR, MXN ve RUB’da yoktur, ARS’de 2024’te başlar.

## Kur baskısı endeksi (EMP)

Standart sapmalar cari ay hariç önceki 36 aydan, en az 24 gözlemle hesaplanır. Alt sınır kurda aylık %0,144, rezervde %0,5’tir. Rezervlerin dolar değerindeki kur etkisi ayrıştırılmaz.

## Yayımlanma gecikmeleri

Program tablolarında varsayılan gecikmeler, gün:

| Seri | Gecikme |
| --- | --- |
| TCMB haftalık rezervleri | 7 |
| TÜFE | 20 |
| Rezerv, REER | 30 |
| Rezerv / ithalat | 45 |
| Çeyreklik GSYH, ödemeler dengesi, QEDS | 90 |
| BIS | 120 |
| Yıllık veriler, yatırımcı tabanı | 180 |

Değerler revize edilmiş son sürümlerdir.

## Olay tarihleri

Olaylar ve kaynakları `data/programs.json` dosyasındadır. Günü doğrulanamayan olaylarda yalnızca ay yazılır, kaynakları çelişen olaylar eklenmedi.
