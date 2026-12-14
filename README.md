# Dezenflasyon Programlarında Unhedged Carry

Tarihsel kur çıpası programlarının kur riski, faiz farkı ve çıkış sonrası makroekonomik sonuçları. Türkiye’nin 2023 sonrası programı karşılaştırma için yer alır.

[Canlı uygulama](https://cemkarakutuk.github.io/historical-unhedged-carry-trade/) ve [veri ve yöntem](https://cemkarakutuk.github.io/historical-unhedged-carry-trade/#yontem).

| Bölüm | İçerik |
| --- | --- |
| Getiri | Fonlama para birimi cinsinden dönem getirisi, pozisyon hesabı ve kur gözlemleri |
| Risk | Carry/oynaklık oranı, emsal faiz primi, başa baş kur hareketi ve tarihsel kuyruk göstergeleri |
| CDI | Carry, kur oynaklığı ve emsal faiz priminin tarihsel yüzdelik sıralarına dayanan ayrışma endeksi |
| Makro | Dış finansman, reel büyüme, maliye, kredi ve program çıkışından sonraki enflasyon ile rezervler |
| Pivot | Ülke ve program serilerinin takvim ya da olay zamanında karşılaştırılması |
| Programlar | Faiz ve kur kapsamı, hedef vadesi program sonrasına uzanan pozisyonlar ve bileşik endeks |

## Getiri hesabı

Getiri, kapanışta fonlama para birimine çevrilen hedef bakiyeden birikmiş borcun düşülmesiyle bulunur. Payda başlangıçta borçlanılan tutardır. Kur kotasyonu bir birim fonlama para birimi başına hedef para birimini gösterir.

```
R = [S(t₀) / S(t₁)] × G_C − G_F
```

Model aylık faiz kotasyonlarını takvim günlerine uygular. Basit yıllık ve efektif yıllık kotasyonlar için seri bazında belirlenen varsayımlar kullanılır. Getiri fonlama maliyetini ve seçilen borçlanma marjını içerir. Vergi, kur makası ve diğer işlem maliyetleri kapsam dışındadır.

## Veri

- `data/raw/monthly_rates.csv` aylık faiz kotasyonları. Seri tanımları ve vekil faizler [veri denetim notlarında](data/raw/KONTROL_RAPORU.md).
- `data/raw/fx_usd_daily.csv` ve `data/raw/fx_bis_monthly.csv` BIS kur gözlemleri. Aylık görünüm, uygun olduğunda ayın son günlük gözlemini, erken dönemlerde ise işaretli aylık ortalamayı kullanır.
- `data/programs.json` program tarihleri ve olay takvimi. `data/fx_paths.json` seçili programların ilan edilen parite ve bantları.
- `data/macro.json` makroekonomik seriler. Kaynak ve dönüşümler `scripts/fetch_macro.py` ve `scripts/build_data.py` içinde belgelenir.

Site GitHub Pages üzerinde statik olarak çalışır. Ham veri güncellendiğinde JSON dosyalarını yeniden üretmek için:

```sh
pip install pandas
python scripts/build_data.py
```

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Veri serileri ilgili yayıncılara aittir.
