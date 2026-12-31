# Dezenflasyon Programlarında Carry Trade

13 programda kur riskine açık carry işlemlerinin getirisi, kur volatilitesi ve program sonrasındaki ekonomik göstergeler. Türkiye’nin 2023 programı karşılaştırma amacıyla yer alır.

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

- Aylık faizler · `data/raw/monthly_rates.csv`
- BIS kurları · `data/raw/fx_usd_daily.csv`, `data/raw/fx_bis_monthly.csv`
- Programlar ve kur bantları · `data/programs.json`, `data/fx_paths.json`
- Makroekonomik seriler · `data/macro.json`, `scripts/fetch_macro.py`
- Rezerv yeterliliği ve REER geçmişi · `scripts/fetch_reserves.py`, `scripts/fetch_reer_history.py`, `scripts/fetch_tr_reer.py`
- İşgücü piyasası (ILO, TÜİK) · `scripts/fetch_labour.py`
- Polonya TÜFE’si, 1987–1996 (GUS) · `scripts/fetch_pl_cpi.py`
- Boş gözlemler için ek değerler · `data/raw/supplement.csv`

JSON dosyalarını yeniden oluşturmak için:

```sh
pip install pandas
python scripts/build_data.py
```

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Veriler ilgili kurumlara aittir.
