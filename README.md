# Dezenflasyon Programlarında Carry Trade

13 programda kur riskine açık carry işlemlerinin getirisi, kur oynaklığı ve program sonrasındaki ekonomik göstergeler. Türkiye’nin 2023 programı karşılaştırma amacıyla yer alır.

[Uygulama](https://cemkarakutuk.github.io/historical-carry-trade/) · [Veri ve yöntem](https://cemkarakutuk.github.io/historical-carry-trade/#yontem)

| Bölüm | İçerik |
| --- | --- |
| Getiri | Dönem getirisi, pozisyon hesabı, faiz ve kurlar |
| Risk | Faiz farkı, kur oynaklığı, CVR ayrıştırması, kur piyasası baskısı (EMP), başa baş noktası ve kuyruk riski |
| Makro | Enflasyon, rezerv yeterliliği, dış finansman, büyüme, kamu maliyesi ve kredi |
| Pivot | Takvim tarihine veya seçilen bir aya göre karşılaştırma |
| Programlar | Göstergelerin karşılaştırması, başlangıçtaki REER düzeyi, veri kapsamı, vadesi program çıkışını aşan işlemler ve kümülatif getiriler |

## Getiri hesabı

```
R = [S(t₀) / S(t₁)] × G_C − G_F
```

S bir birim fonlama parası karşılığındaki hedef para miktarıdır. G_C yatırımın, G_F marj dâhil borcun birikim katsayısıdır. Getiri, ilk borç tutarına göre hesaplanır. Vergiler, kur makası ve işlem ücretleri hariçtir.

## Veriler

- Aylık faizler ve [vekil seriler](data/raw/KONTROL_RAPORU.md) · `data/raw/monthly_rates.csv`
- BIS kurları · `data/raw/fx_usd_daily.csv`, `data/raw/fx_bis_monthly.csv`
- Programlar ve kur bantları · `data/programs.json`, `data/fx_paths.json`
- Makroekonomik seriler · `data/macro.json`, `scripts/fetch_macro.py`
- Rezerv yeterliliği ve REER geçmişi · `scripts/fetch_reserves.py`, `scripts/fetch_reer_history.py`, `scripts/fetch_tr_reer.py`
- Polonya TÜFE’si, 1987–1996 (GUS) · `scripts/fetch_pl_cpi.py`
- Boş gözlemler için ek değerler · `data/raw/supplement.csv` (ana kaynak her zaman önceliklidir)

Ham veriler güncellendiğinde JSON dosyalarını yeniden oluşturmak için aşağıdaki komutları çalıştırın.

```sh
pip install pandas
python scripts/build_data.py
```

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Veriler ilgili kurumlara aittir.
