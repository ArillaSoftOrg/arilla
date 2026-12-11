# 0274 — Sohbette zengin yanıt ve sade sonuç görünümü

## Karar

- Asistan metni `react-markdown` + `remark-gfm` ile çizilir (`ChatMarkdown`). Ham HTML ve görsel
  çizilmez. Yalnız site içi bağlantı tıklanır: dış mağaza bağlantısı `click` kaydı olmadan
  verilemez (kural 8). Araştırma kaynakları (0273) kendi yapılandırılmış listesinde kalır.
- Model cevabı (0203) paragraf içinde kalın, liste, `###` başlık ve tablo kullanabilir. Ek model
  çağrısı yoktur. Doğrulayıcı biçim işaretlerinden arındırılmış metni denetler; tabloda her satır tek
  ürüne ait olmalıdır; hücredeki her sözcük ve sayı o ürünün verisinde geçer ya da "belirtilmemiş"tir
  (alıntı sayısından bağımsız: gerçek modelde 8 delil sınırı satırları alıntısız bırakıyordu).
  Satırlı blok 900, düz paragraf 400, cevap toplamı 1900 karakterdir; delil sınırı 8.
- Arama parametresi çipleri gösterilmez; niyet ve filtreler aynen çalışır, "Filtreleri düzenle" ve
  takip önerileri kalır. Sonuç özeti yalnız "{n} ürün".
- Araştırma (0273) sürerken genel arama bloğu çizilmez: ürün gösterilip sonra kaldırılmaz.
- Durum metinleri zaman bildirmez ("arıyorum" kalıcı mesajda kullanılmaz).

## Gerekçe

Markdown'ı elle ayrıştırmak güvenlik ve bozuk girdi açısından kırılgandır; kütüphane varsayılan
olarak güvenlidir. Metin akışı (token streaming) yoktur: cevap doğrulanmadan gösterilemez.

## Reddedilenler

- Token akışı: doğrulanmamış model metni kullanıcıya ulaşırdı.
- Modelin ürün özelliğine göre takip önerisi üretmesi ("emiş gücüne göre"): katalogda öznitelik
  verisi yok; öneriler gerçek fiyat ve facet profilinden gelmeye devam eder (0246, 0252).
- Dış bağlantıları tıklanır yapmak: atıfsız mağaza çıkışı üretirdi.
