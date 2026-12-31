# Veri notları

Serilerin kaynağı, kapsamı, düzeltmeleri ve eksikleri. Getiri ve gösterge tanımları sitenin [Veri ve yöntem](https://cemkarakutuk.github.io/historical-carry-trade/#yontem) bölümündedir. Veriler 31 Aralık 2026 itibarıyladır.

## Faizler

`monthly_rates.csv` · aylık, yıllık yüzde. Faizler ay ortalamasıdır. TRY 2010’dan itibaren ay sonu değeridir. HUF, ILS ve RUB dışındaki serilerin 2010 öncesi değerleri IMF IFS ile yuvarlama dışında aynıdır.

| Para birimi | Başlangıç | Kaynak |
| --- | --- | --- |
| TRY | 1986-04 | OECD/IMF. 2002 sonrasında TCMB gecelik borçlanma faizi. OECD’de boş olan 10 ay TCMB tablosundan |
| ARS | 1979-03 | IMF. Ekim–Kasım 2026 BCRA |
| BRL | 1964-01 | IMF (Selic). Kasım 2026 OECD |
| CLP | 1999-12 | IMF. Haziran 2025’ten OECD, Kasım 2026 Şili Merkez Bankası |
| COP | 1995-03 | IMF (bankalararası TIB) |
| HUF | 1992-01 | OECD gecelik faiz |
| IDR | 1983-01 | IMF. Mart 2017’den Bank Indonesia INDONIA |
| ILS | 1992-12 | OECD gecelik faiz |
| INR | 1957-01 | IMF. Nisan 1990’dan RBI ağırlıklı ortalama çağrı faizi (`inr_call_rbi.csv`) |
| MXN | 1981-04 | IMF |
| PLN | 1990-12 | IMF. Mayıs 2026’dan OECD |
| RUB | 1995-01 | IMF. Temmuz 2024’ten Rusya Merkez Bankası RUONIA |
| UYU | 1991-12 | IMF |
| ZAR | 1960-01 | IMF. Kasım 2026 OECD |
| USD | 1957-01 | OECD, efektif Fed funds |
| EUR | 1960-01 | OECD, Almanya gecelik faizi (EONIA, €STR) |
| JPY, CHF | 1957-01, 1975-09 | OECD gecelik faiz |
| GBP | 1972-01 | IMF. 2010’dan SONIA (İngiltere Merkez Bankası) |
| FRF, NLG | 1964-01, 1960-01 | Euroya geçişe kadar para piyasası faizi |

Kaynak değişiminde iki serinin son 36 ortak ayındaki medyan mutlak farkın 0,25 puanı aşmaması arandı.

**Günlük faizler.** Getiri hesabında aylık serinin yerine kullanılır.

| Para birimi | Başlangıç | Seri | Dosya |
| --- | --- | --- | --- |
| TRY | 2002-02-20 | TCMB gecelik borçlanma faizi, yürürlük tarihiyle | `tr_on_rates.csv` |
| TRY | 2019-01-02 | TLREF (EVDS, 24 boş iş günü Borsa İstanbul) | `tr_tlref.csv` |
| BRL | 1986-06-04 | Selic (BCB, SGS 11), iş günü başına % | `br_selic_daily.csv` |
| ARS | 1991-04-01 | Bankalararası, 15 güne kadar (BCRA, `diar_cal.xls`, `cal12`) | `ars_call_daily.csv` |

- Selic yayımlandığı iş gününe yazılır. TRY ve ARS’de iş günü olmayan günlerde son faiz günlük bileşik işler. Üç günlük basit faizle farkı en çok 0,07 puandır.
- Diğer para birimlerinde ay içi faiz değişimi, 30 ve 91 günlük işlemlerin %99’unda getiriyi 0,05 puandan az etkiler.

**Alternatif seriler**

| Para birimi | Dönem | Seri |
| --- | --- | --- |
| CLP | 1977-01 – 1999-11 | IMF mevduat faizi |
| UYU | 1976-07 – 1991-11, 1992-01 – 1993-11 | IMF mevduat faizi |
| ILS | 1984-06 – 1992-11 | IMF IFS hazine bonosu faizi |
| MXN | 1975-08 – 1981-03 | OECD kısa vadeli faiz (Nisan 1981’de piyasa faizinden 1,8 puan düşük) |
| ARS | 1978-01 – 1979-02, 2001-12 | IMF IFS mevduat faizi |
| PLN | 1989-12 – 1990-11 | IMF IFS refinansman faizi |
| IDR | 1984-04 – 1984-12 | IMF IFS mevduat faizi |
| CHF, FRF | 1985–1987’de üçer ay | OECD gecelik faiz |

**Arjantin, Aralık 2001.** 3 Aralık 2001 – 10 Ocak 2002 arasında mevduat kısıtlaması nedeniyle bankalararası işlem yoktur, mevduat faizi kullanılır (%7,42). Bu faiz %0 veya %80,84 alındığında kârlılık değişmez, ortalama en çok 0,3 puan değişir. BIS kuru 10 Ocak – 11 Şubat 2002 arasında boştur.

Arjantin 1991 programı, 365 gün:

| Hesap | İşlem | Kârlı | Ortalama |
| --- | --- | --- | --- |
| Sitedeki hesap | 2.459 | %90,6 | −%1,6 |
| Kısıtlamada resmî kurla kapanan 25 işlem hariç | 2.434 | %90,5 | −%1,9 |
| Senaryo: eksik 17 işlem 12 Şubat 2002’de kapanır | 2.476 | %89,9 | −%1,8 |
| Senaryo: 25 işlem de 12 Şubat 2002’de kapanır | 2.476 | %88,9 | −%2,5 |

**Efektif oranlar.** Selic, Mart 1991’e kadar ARS, ILS hazine bonosu ve UYU mevduat faizi yıllık efektif oran sayıldı. Faizin %40’ı aştığı aylarda diğer yorum, anlamsız derecede yüksek reel faiz verir. Diğer seriler basit yıllık orandır.

**Boş aylar.** IDR Ocak–Nisan 1986, MXN ve UYU Kasım 2026. Kaynaktaki sıfırlar eksik veri sayıldı. CHF’nin 2009 başındaki sıfırları korundu.

**Sınırlamalar**

- TRY serisi piyasa faizi değildir. TLREF’in ortalama 2 puan altında kalır ve carry getirisini düşük gösterir.
- MXN Mart 1995’te, ZAR Eylül 2001’de, CHF Kasım 1989’da kaynak değiştirir.
- GBP faizi 1975–1977’de ortalama %4,6 ile Bank Rate’in (%10,3) çok altındadır.
- INR’nin 1990 öncesi tanımı doğrulanamadı.

## Döviz kurları

BIS WS_XRU, USD karşısında günlük kur. Çapraz kurlar yalnızca iki kurun da gözlendiği günlerde hesaplanır. Eksik gün doldurulmaz.

- Günlük verinin başlamadığı aylarda BIS aylık ortalaması kullanılır. Günlük seri BRL’de Aralık 1984, CLP’de Ağustos 1982, IDR’de Ocak 1988, ARS’de Ocak 1992, UYU’da Mart 1993’te başlar.
- UYU kuru 1993’ten itibaren 81 ay haftalık gözlemlidir.
- COP’nin iki eksik günü (24 Mayıs 2017, 28 Temmuz 2021) TRM ile dolduruldu.
- 2019 sonrası EUR kurları ECB referans kurlarıyla aynıdır.

İlan edilen kur patikaları ve kaynakları `data/fx_paths.json` dosyasındadır. Meksika bandının tavanı 19 Aralık 1994’teki yaklaşık 3,47’den geriye hesaplandı. Bant dönemindeki 765 gözlemin tamamı bandın içindedir. Rusya’nın 1995 ve 1997 koridorları ile Meksika’nın 1988 sabit kuru doğrulanamadığı için eklenmedi.

Aylık çapraz kur, iki para biriminin de gözlendiği son günden hesaplanır.

## Enflasyon

IMF TÜFE, önceki yıllar IMF IFS. Seçilen kaynak `macro.json` içinde `infSrc` ile işaretlidir.

- Polonya’da 1987–1996 için GUS verisi kullanıldı. IMF’nin 1989 endeksi iki basamağa yuvarlandığı için 1990–1991 enflasyonunu bozar. Ocak 1991’de GUS %94,9, IMF %118,0 verir.
- Eylül–Kasım 2026’nın eksik 11 gözlemi ulusal istatistik kurumlarından alındı (`supplement.csv`). Hindistan ve Hollanda’nın Kasım verileri geçicidir.
- ARS’de Ocak 2010 – Kasım 2017, USD’de Ekim 2025 ve Ekim 2026 boştur.

## Reel efektif döviz kuru

BIS geniş sepeti, 1994’ten. UYU’da BIS serisi yoktur, IMF kullanılır. 1994 öncesi:

| Seri | Para birimi |
| --- | --- |
| OECD (`reer_oecd.csv`) | TRY, IDR, INR 1970’ten. BIS ile 12 aylık değişim korelasyonu 0,99, 1,00 ve 0,86 |
| IMF | ILS, ZAR 1979 başından. BRL, CLP, COP, MXN, UYU Aralık 1979’dan. HUF, PLN Ekim 1990’dan. RUB Kasım 1993’ten |
| TÜFE bazlı reel kur, 1986–1990 SDR ağırlıklarıyla | IMF serisinden öncesi: UYU, ZAR 1957’den, CLP 1963’ten, MXN 1969’dan, COP, ILS 1970’ten, HUF 1985’ten, PLN 1989’dan. ARS 1968–1993 |

- SDR ağırlıkları: USD 42, DEM 19, JPY 15, FRF 12, GBP 12. İlk 10 ortak yılda 12 aylık değişim korelasyonu ARS’de 0,80, HUF’ta 0,77, diğerlerinde 0,89–0,99’dur.
- HUF 1985’te başlar. IMF nominal efektif kuruyla yapılan ikinci hesaptan 1985–1990’da %3–11, öncesinde %7–40 sapar.
- MXN’de IMF ve OECD, çoklu kur döneminde %36’ya kadar ayrışır (Haziran 1985). IMF kullanılır.
- UYU’nun eski TÜFE’si INE’dendir. ARS’de 1968–1981 için Mendoza’nın aylık seyri ulusal yıllık düzeye oranlandı.
- ARS, CLP ve UYU’da 1960’lar ve 1970’lerin paralel kurları yansıtılmaz.
- Polonya ve Rusya programlarından önceki geçmiş, trend hesabı için yetersizdir.
- Türkiye için TCMB’nin Yİ-ÜFE bazlı endeksi de gösterilir (`tr_reer_tcmb.csv`, 1994’ten). TCMB’nin TÜFE bazlı endeksiyle BIS’in korelasyonu 0,98’dir.

## Rezervler ve dış borç

| Seri | Kaynak | Kapsam |
| --- | --- | --- |
| Altın hariç rezerv | IMF | aylık |
| Altın dâhil rezerv, geniş para oranı | Dünya Bankası WDI | yıllık |
| Kısa vadeli dış borç, orijinal vade | WDI, QEDS. CLP, UYU, PLN ve HUF için WDI arşivi | yıllık 1970’ten, çeyreklik 1998–2006’dan |
| 12 ayda ödenecek anapara | QEDS | ARS ve ZAR 2014’ten, CLP 2022’den, RUB 2014–2020 |
| Yabancı bankalara bir yıl içinde ödenecek borç | BIS konsolide bankacılık | 1983 Q4’ten |
| TCMB brüt ve net rezervleri | EVDS | haftalık, 1987 ve 2002’den |
| Swap hariç net rezerv | EVDS verisiyle tahmin | günlük, Mart 2021’den |
| Türkiye kısa vadeli dış borcu | EVDS | orijinal vade 2005’ten, kalan vade Temmuz 2011’den |

- WDI arşivi ile QEDS farklı tanımlar kullandığı için birleştirilmedi. UYU’da iki kaynağın oranı 2,8 ile 19,7 arasında değişir.
- İsrail için Dünya Bankası verisi 1998’de başlar. 1985–1997’de yalnızca BIS ölçüsü vardır.
- Aylık ithalatı bulunmayan yıllarda karşılama süresi DTÖ yıllık ithalatıyla hesaplandı.
- TCMB net rezervi bilanço günündeki TCMB alış kuruyla çevrildi (`tr_usd_buy.csv`).
- IMF’nin henüz yayımlamadığı aylarda Türkiye rezervi TCMB’nin ayın son haftalık döviz rezervidir. Ay sonunun cumaya geldiği Ekim 2026’da iki kaynak aynıdır (56,1 milyar USD).
- Türkiye dışında net veya swap hariç rezerv bulunmaz. Oranlar brüt rezerve dayanır.

## Dış ticaret

IMF IMTS, aylık. İhracat FOB, ithalat CIF. Aylık verisi olmayan yıllarda DTÖ toplamı gösterilir.

- Türkiye’nin Eylül ve Ekim 2026 verileri TÜİK genel ticaret sistemine göre geçicidir.
- Boş bırakılanlar: HUF 1960–1961, BRL ithalatı Aralık 1964 ve Haziran 1965, BRL ihracatı Mart 1965, COP ihracatı Ocak–Mart 1967.
- Komşu aylardan sapan ancak korunanlar: ZAR ithalatı Temmuz 2007, BRL ithalatı Şubat 2006, IDR ihracatı Ocak ve Aralık 1992.
- IMF toplamı bazı dönemlerde DTÖ toplamının belirgin biçimde altındadır: RUB çoğu yıl, MXN 1980–1990, IDR 1997–2007, INR ithalatı 2000–2005 ve ihracatı 1981–1985.

## Ödemeler dengesi ve büyüme

Çeyreklik veriler IMF BOP ve QNEA’dan, yıllık veriler WDI’dan alındı. Finansman kalemlerinin toplamı cari dengenin ters işaretlisine eşittir.

- Dört çeyreğinin tümü yayımlanmamış kalem boştur, sıfır sayılmaz. Yayımlanan kısmı “ayrıştırılmamış finansman”dadır.
- Finansal türevler TRY’de 1998, MXN’de 1994, INR ve ZAR’da 1997, IDR’de 2010’da başlar. WDI ayırmadığı için yıllık veride diğer yatırımdadır.
- Rezerv kullanımı IMF’nin rezerv varlıkları kalemidir.
- TRY 2026 Q3 GSYH’si IMF’de henüz yoktur, TÜİK’in açıkladığı değer kullanılır (`supplement.csv`).
- Cari denge hareketlerinin %0,1’inden küçük kimlik farkları ayrıca gösterilmez. En büyüğü 12,4 milyon USD’dir (INR 2009 Q3).
- TRY’de 1984–1985 portföy verisi yoktur. Polonya’nın 1985–1989 oranında arşiv GSYH’si kullanıldı.

**Çeyreklik GSYH tahmini.** Nominal GSYH’nin yayımlanmadığı dönemlerde yıllık USD GSYH, çeyreklik TÜFE/kur oranına göre dağıtıldı. Tahminin bittiği ilk dört çeyreklik dönem:

| Dönem | Para birimi |
| --- | --- |
| 1993 Q4 | MXN, ZAR |
| 1995 Q4 | TRY, HUF, ILS |
| 1996 Q4 | BRL, CLP |
| 2004 Q4 – 2005 Q4 | ARS (2004 Q4), INR (2005 Q1), COP (2005 Q4) |
| 2008 Q4 | IDR |
| 2016 Q4 | UYU |

Verinin yayımlandığı yıllarda tahminin medyan sapması 12 para biriminde %0,3–0,8, INR ve ZAR’da yaklaşık %4’tür. IDR’de geçişteki düzey farkı %9’dur.

**Büyümeye katkılar.** Önceki yılın cari fiyatlı GSYH payı × reel büyüme. Sabit fiyatlı düzeyler farklı baz yıllarına zincirlendiği için toplanamaz.

- Yatırım, sabit sermaye yatırımıdır. Toplam sermaye oluşumuyla farkı yaklaşık stok değişimi ve değerli eşyadır.
- Bu ayrım, toplam/sabit yatırım oranının sabit ve cari fiyatlı değerleri uyumluysa yapılır (oranları 0,5–2 arasında, yıllık değişimi en çok %25). IDR uymaz, TRY’de veri yoktur.
- MXN 1965 INEGI’dendir (`mx_inegi_1965.csv`, Estadísticas históricas de México 2009, bölüm 7).
- UYU’da 2016, ARS’de 1993 yılına kadar yalnızca toplam tüketim vardır.

Kalan fark 752 gözlemin 47’sinde 3 puanı aşar. Sınıflar nedeni kanıtlamaz.

| Durum | Gözlem | En büyükleri |
| --- | --- | --- |
| Stok ayrılamıyor | 15 | RUB 2000, CLP 1974–1975, TRY 2020–2022 |
| Cari fiyatlı harcamalar GSYH’den en az %2 sapıyor | 23 | ZAR 1983, INR 1965, INR 2007 |
| Enflasyon %50’nin üzerinde | 4 | UYU 1983, BRL 1990 |
| Diğer | 5 | INR 2021, CLP 1966 |

## Kamu maliyesi, kredi ve yabancı yatırımcılar

- Faiz dışı denge ve faiz gideri IMF Fiscal Monitor’dan, önceki yıllar WDI merkezi yönetim verisinden alındı. Kaynak geçişinde kapsam değişebilir. Tahmin yılları kullanılmadı.
- BRL 1994–2000 verileri konsolide kamu kesimine aittir (Giambiagi, 2002, IPEA, Tablo 1).
- Kamu borcu için sırasıyla IMF Fiscal Monitor, Historical Public Debt ve WDI kullanıldı.
- Özel kredi BIS verisidir ve enflasyon grafiğindeki 12 aylık TÜFE değişimiyle reelleştirildi. UYU’da WDI’ın kredi/GSYH oranı kullanılır.
- Sınır ötesi banka alacakları BIS yerleşik bankacılık istatistiklerindendir, 1977’den.
- Yabancı payı IMF yatırımcı tabanı veri setinin 11 Aralık 2026 sürümündendir. 2004 Q1 – 2026 Q2 dönemini kapsar, İsrail yoktur.

## İşgücü piyasası

ILOSTAT (15 yaş ve üstü) ve TÜİK. Türkiye’nin aylık ve çeyreklik verileri mevsim etkisinden arındırılmıştır, diğer ülkelerin çeyreklik anketleri arındırılmamıştır.

- Yıllık oranlar 1991’den itibaren ILO tahminidir. Anketle fark MXN 1992 ve 1994, ZAR 2008 öncesi ve 2025, INR 2018 öncesi ve IDR 2024’te görülür.
- MXN 1994 anket oranı (%10,4) aynı anketin kişi sayılarıyla (%3,5) çelişir. ILO tahmini %4,4’tür.
- 1991 öncesi kişi sayıları yalnızca ülke genelini kapsayan anketlerden alındı: BRL, CLP, IDR, ILS, PLN. Seriler ILO düzeyine ortak yılda bağlandı.
- Türkiye’nin yıllık kişi sayıları TÜİK anketindendir. Nüfus tabanı 2004’te değişti, istihdam 21,1 milyondan 19,6 milyona indi.
- Türkiye’nin atıl işgücü oranı 2004–2013’te ILO’dan, 2014’ten itibaren TÜİK aylıklarının ortalamasındandır. 2005–2020 aylık sonuçları TÜİK’in model tahminidir.
- Çeyreklik anket kapsamı UYU’da 2006, ZAR’da 2008, ILS’de 2012 başında değişir. ARS anketi yalnızca büyük kentleri kapsar.
- COP 1980 işsizlik oranı ve ILS 2017 çeyreklik kişi sayıları tutarsız olduğu için boştur.
- Atıl işgücü oranı ILS, INR, MXN ve RUB için yoktur. ARS’de 2024’te başlar.

## Kur baskısı endeksi (EMP)

Standart sapmalar cari ay hariç önceki 36 aydan, en az 24 gözlemle hesaplanır. Alt sınır kurda aylık %0,144, rezervde %0,5’tir. Ortalama çıkarılmadığı için ilan edilmiş değer kayıpları endeksi yükseltir.

Rezervlerin dolar değerindeki kur etkisi ayrıştırılmaz. Ülkelerin rezerv bileşimi düzenli yayımlanmaz, ortak bir sepet varsayımı ise IDR, UYU ve MXN’de gerçekleşen değerlemeyle uyuşmaz.

## Yayımlanma gecikmeleri

Program tablolarında yalnızca o tarihte yayımlanmış olduğu varsayılan veriler kullanılır. Varsayılan süreler gün cinsindendir.

| Seri | Gecikme |
| --- | --- |
| TCMB haftalık rezervleri | 7 |
| TÜFE | 20 |
| Rezerv, REER | 30 |
| Rezerv / ithalat | 45 |
| Çeyreklik GSYH, ödemeler dengesi, QEDS | 90 |
| BIS | 120 |
| Yıllık veriler, yatırımcı tabanı | 180 |

Değerler revize edilmiş son sürümlerdir. Gecikme yok sayıldığında çıkış öncesi GSYH 12 çıkışın 10’unda değişir, ortalama fark 1,9 puandır. Enflasyonda 9 çıkış değişir, ortalama fark 0,6 puandır.

## Olay tarihleri

`data/programs.json` · Her olayın kaynağı belirtilmiştir. Günü doğrulanamayan olaylarda yalnızca ay yazılır. Kaynakları çelişen olaylar eklenmedi: Arjantin Şubat 1981 devalüasyonu ve 11 Şubat 2002 serbest kuru, Brezilya 13 Ocak 1999 devalüasyonu, Meksika 1991 bandının ve Polonya 1999 bant genişletmesinin ayı.

## Sağlama

Seçilmiş getiri, CVR ve EMP değerleri ile 13 programın başlangıç ve çıkış REER değerleri ham veriden ayrıca hesaplandı ve aynı bulundu. TCMB rezervleri EVDS ile 414 ortak haftada aynıdır. İşgücü oranları kişi sayılarıyla en çok 0,4 puan farkla tutarlıdır.
