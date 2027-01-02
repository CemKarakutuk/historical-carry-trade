# Döviz Kuruna Dayalı Dezenflasyon ve Carry Trade

13 dezenflasyon programı ile 14 gelişmekte olan ülkede carry getirileri, döviz kuru, dış denge ve makroekonomik göstergeler.

[Uygulama](https://cemkarakutuk.github.io/historical-carry-trade/) · [Veri ve yöntem](https://cemkarakutuk.github.io/historical-carry-trade/#yontem)

| Bölüm | İçerik |
| --- | --- |
| Getiri | Dönem getirisi, getiri hesabı, faiz ve kurlar |
| Risk | Faiz farkı, kur volatilitesi, CVR, kur baskısı endeksi (EMP), başabaş noktası, kuyruk riski |
| Makro | Enflasyon, faizler, reel kur, rezervler, dış finansman, büyüme, işgücü, kamu maliyesi, kredi |
| Karşılaştırma | Program başlangıcı, çıkışı veya seçilen ayın öncesi ve sonrası, programlar ve ülkeler |
| Programlar | Program dönemlerinde göstergeler, giriş ve çıkış tabloları, olay takvimi |

## Getiri hesabı

```
R = [S(t₀) / S(t₁)] × G_C − G_F
```

S, bir birim fonlama parasının hedef para karşılığıdır. G_C yatırımın, G_F marj dâhil borcun birikim katsayısıdır. Vergi, kur makası ve işlem ücretleri hariçtir.

## Veriler

Ham veriler `data/raw/`, indirme kodları `scripts/` klasöründedir. Kaynaklar ve eksikler [veri notlarındadır](data/raw/KONTROL_RAPORU.md).

Site verisini yeniden oluşturmak için:

```sh
pip install pandas
python scripts/build_data.py
```

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Veriler ilgili kurumlara aittir.
