# 0411 — Yetişkin ve cinsel sağlık ürünleri aranmaz, listelenmez

Tarih: 2027-01-01

## Karar
- Cinsel oyuncaklar, erotik ürünler, fantezi iç giyim, prezervatif, kayganlaştırıcı ve benzeri cinsel sağlık
  ürünleri aranmaz, listelenmez, arama ya da model sağlayıcısına sorgu olarak gönderilmez (kullanıcı kararı).
- Kural tek bir veri dosyasıdır: `packages/core/src/safety/adult-rules.json`; toplama servisi birebir kopyasını
  okur (test eşitliği zorlar). Modelsiz ve deterministiktir.
- İstek tarafı: sohbet turu link, canlı arama ve modelden önce kapanır; misafir, `/ara`, link araması aynı kuralı
  uygular. Fotoğraf ve dolaylı anlatımda modelin çıkardığı sorgu aynı kuraldan geçer (ek çağrı yok).
- Engellenen mesaj sonraki turların model bağlamına ve yedek sorgusuna girmez; arama sayaçlarına, ürün talebine
  ve aktiviteye yazılmaz.
- Katalog: eşleşen ürün `held` / `adult_content` olur (silinmez; `price_point` dokunulmaz). Keşfet, trendler, ürün
  sayfası ve site haritası yalnız `published` okuduğu için kendiliğinden süzülür. Yayın kapısı bu ürünü açmaz.
  Mevcut yayındakiler: `python -m catalog_build adult-hold [--confirm]`; geri alma `--release --confirm`.
- Tek başına "vibratör" gibi belirsiz ifadede sohbette kısa bir soru sorulur.

## Gerekçe
Kullanıcı kararı. İstek yolunda model beklemeden, misafir ve üyede aynı davranış.

## Reddedilen alternatifler
- Ürünleri veritabanından silmek: geri alınamaz, fiyat geçmişi değiştirilemez (kural 4).
- Yalnız modele sınıflandırtmak: model erişilemezse ham metin aranırdı.
- Mevcut hassas veri listesini (`SENSITIVE_PATTERNS`) kullanmak: "yetişkin bezi" gibi olağan istekleri de yakalar.

## Bilinen sınırlar
Liste dışı yazım ve anlatımlar kaçabilir. Fotoğraf model görmeden sınıflandırılamaz. Adresinden anlaşılmayan bir
linkin sayfası bir kez okunur, sonuç gösterilmez. Başlığı belirsiz ürünler katalogda kalabilir.
