# Döviz Kuruna Dayalı Dezenflasyon ve Carry Trade

13 tarihsel dezenflasyon programı ile 14 gelişmekte olan ekonominin ülkeler arası analizi: carry getirileri, döviz kuru dinamikleri, dış ticaret, dış kırılganlıklar ve makroekonomik gelişmeler.

[Uygulama](https://cemkarakutuk.github.io/historical-carry-trade/) · [Veri ve yöntem](https://cemkarakutuk.github.io/historical-carry-trade/#yontem)

| Bölüm | İçerik |
| --- | --- |
| Getiri | Dönem getirisi, getiri hesabı, faiz ve kurlar |
| Risk | Faiz farkı, kur volatilitesi, CVR değişiminin kaynakları, kur baskısı endeksi (EMP), başabaş noktası ve kuyruk riski |
| Makro | Enflasyon, reel efektif kur, rezerv yeterliliği, dış finansman, büyüme, işgücü piyasası, kamu maliyesi ve kredi |
| Karşılaştırma | Program başlangıcı, çıkışı veya seçilen bir ayın öncesi ve sonrası, program ortalamaları, iki programın karşılaştırması |
| Programlar | Göstergelerin program dönemlerindeki seyri, başlangıçtaki REER düzeyi, giriş ve çıkış tabloları, olay takvimi |

## Getiri hesabı

```
R = [S(t₀) / S(t₁)] × G_C − G_F
```

S bir birim fonlama parası karşılığındaki hedef para miktarıdır. G_C yatırımın, G_F marj dâhil borcun birikim katsayısıdır. Getiri, ilk borç tutarına göre hesaplanır. Vergiler, kur makası ve işlem ücretleri hariçtir.

## Veriler

Kaynaklar, düzeltmeler ve eksikler [veri notlarındadır](data/raw/KONTROL_RAPORU.md).

| Veri | Dosya |
| --- | --- |
| Faizler | `data/raw/monthly_rates.csv`, `data/try_rates.json`, `data/daily_rates.json` |
| BIS kurları | `data/raw/fx_usd_daily.csv`, `data/raw/fx_bis_monthly.csv` |
| Makroekonomik seriler | `data/macro.json` |
| Programlar, kur bantları | `data/programs.json`, `data/fx_paths.json` |
| Boş gözlemler için ek değerler | `data/raw/supplement.csv` |

Ham veriler `data/raw/` klasöründedir. İndirme kodları `scripts/fetch_*.py` dosyalarındadır, her dosyanın başında kaynağı yazar.

JSON dosyalarını yeniden oluşturmak için:

```sh
pip install pandas
python scripts/build_data.py
```

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Veriler ilgili kurumlara aittir.
