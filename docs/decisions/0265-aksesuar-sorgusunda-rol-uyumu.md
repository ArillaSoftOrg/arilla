# 0265 — Aksesuar sorgusunda rol uyumu (paket içeriği / başka ürünün hedefi)

## Sorun
"laptop çantası" ve "laptop bag" sorgularında dengeli sıralamada ilk 40'ın 0'ı gerçek çantaydı;
`lowest_price` 35/40 veriyordu. Aday havuzu ikisinde aynı (ölçüldü: 433 aday, `lowest_price` ilk 40'ı
dengeli pencerenin içinde). Fark sıralamadan geliyordu: alaka (`tm.rel`) başlıkta sözcük varsa 1,0
(rol/konum kör), güven yerli 0,5 / yurt dışı 0,4, fiyat yüzdeliği yok (0,5), stok 1,0. "Laptop + Çanta"
paketi (yerli) 0,25 skorla, gerçek çanta (AliExpress) 0,2 skorla geriye düşüyordu; tüm yurt dışı
adaylar tam eşitti ve sıra `id` ile belirleniyordu.

## Karar
`SEARCH_ROLE_FIT=on` (varsayılan kapalı, yalnız `SEARCH_RULES_MODE=on` iken) aksesuar kipindeki
sorguda alakayı bir çarpanla düzeltir (`rules/role-fit.ts`, saf desen; TS ve SQL ikizi):
- **paket** x0,5: başlık, sınıf sözünden ÖNCE bir cihaz sözü taşıyor ve sınıf sözü yalnız "+", "with",
  "hediyeli" sonrası geçiyor ("Dizüstü Bilgisayar + Çanta");
- **hedef** x0,8: sınıf sözü yalnız "for"/"fur" sonrası geçiyor ve öncesinde başka ürün sözü var
  ("Air Duster For Keyboard Laptop"). Türkçe "için" işaret DEĞİL ("iPhone 15 için Kılıf" gerçek kılıftır).
Sınıf ve tür yüzeyleri etkin kural setinden gelir (laptop'a özel değil: telefon kılıfı, süpürge filtresi,
makine yedek parçası de aynı yoldan geçer). Model, API, embedding, etiketleme yok.

## Reddedilen
- Yabancı güven çarpanını kaldırmak: ana sorguları da etkiler, eşitliği çözmez.
- Yalnız kategori: çantada kısmen işe yarar, klavyede yaramaz (185/185 genel `elektronik`).
- Gemini rol etiketi: kapsam %1,1; ayrı onay.

## Sınırlar (bilerek kapsam dışı)
- "laptop keyboard": kural setinde `keyboard` sınıfının İngilizce yüzeyi yok (özellik sözü olduğu için
  bilerek); plan ana kipte kalır. Yüzey eklemek kural yayınıdır, ayrı onay.
- "tv kumandası", "yazıcı kartuşu": sınıf (remote, cartridge) yok; ayrı kural seti işi.
- Eşit skorda `id` sırası ve havuz örneklemesi ikinci aşamadır.

## Ölçüm (9 Ara 2026, prod salt okunur, dengeli sıralama, kural seti v8, `SEARCH_ROLE_FIT` kapalı → açık)
- "laptop çantası" / "laptop bag": ilk 10'da paket 10 → 0, gerçek çanta 0 → 10; ilk 40'ta paket 40 → 0, gerçek çanta 0 → 40.
- "laptop", "dizüstü bilgisayar", "gaming laptop": ilk 40 birebir aynı.
- Gecikme değişmedi (1,0–1,8 sn aralığında, gürültü içinde). SQL–TS parite: 76/76 başlık×sorgu.
