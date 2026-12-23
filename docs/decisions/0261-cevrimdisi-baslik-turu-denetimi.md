# 0261 — Çevrimdışı başlık türü denetimi (`product_title_type`)

**Karar.** Bir toplu iş (`python -m title_audit`) ürün başlığını Gemini'ye okutur, ürünün ne olduğunu
(`product_type`, `product_role` = main/part/accessory/other, `type_confidence`) `product_title_type`
tablosuna bir kez yazar. İstek yolu yalnızca bu satırı okur (ayrı PR, bayrak arkasında). İstek yolunda
model çağrısı yoktur (değişmez kural 1); sonuç saklanır (kural 3); her çağrı `api_usage`'a `title_audit`
işlemiyle yazılır (kural 9).

**Gerekçe.** Kural tabloları ("dizüstü bilgisayar" sorgusunda `laptop × bag`, parça, çevre birimi; 0225)
yalnızca yüzey sözcüklerine bakar. "Laptop" sözcüğü başlıkta hem özellik hem uyumluluk hedefi olabildiğinden
(klavye, hoparlör, RAM, ekran sürücü kartı) kurallar bunları ayıramaz. 6 Ara ölçümü: "laptop" havuzunda
kuralların ana ürün saydığı 120 rastgele başlığın 5'i gerçek laptop (%4). Gemini pilotunda (yerel, 120 + 120
başlık) 5/5 gerçek laptop yakalandı, 115 parça/aksesuardan hiçbiri laptop sayılmadı.

**Neden ayrı tablo, `product` kolonu değil.** `product` ~25,8M satır ve sıcak; her kolon yazımı satırı yeniden
yazar (WAL, karar 0185). Satır yalnız denetlenen ürün için vardır; boş satır = denetlenmemiş, arama
davranışı değişmez. PK ile okunur. `title_hash` (md5) başlık değişince satırı bayat sayar; `model_version`
(`<model>/<istem sürümü>`) istem ya da model değişince yeniden denetim sağlar.

**Maliyet ve işletim.** `gemini-3.1-flash-lite`, 40 başlık/çağrı. ~0,06 USD / 1.000 başlık; ~268k "laptop"
başlığı ≈ 15 USD. İş idempotent, kaldığı yerden sürer, `--confirm` ister, `--limit`/`--max-seconds` ile
sınırlanır, ardışık 3 hatada durur. Başlık güvenilmez girdidir: yalnız numaralı veri satırı olarak gider,
çıktı katı şema + doğrulama ile sınırlıdır (enum rol, ≤80 karakter tür); modelden gelen hiçbir şey SQL
ya da talimat olmaz.

**Reddedilen.** (1) İstek anında başlık okutmak: kural 1, gecikme, sorgu başına maliyet. (2) `product`'a
kolon eklemek: WAL ve tuple yeniden yazımı. (3) Yerel e5-small: gömme modeli, tür etiketleyemez; ek
sınıflandırıcı ve doğruluğu belirsiz. (4) Tüm kataloğu ilk koşuda denetlemek: önce başlığında "laptop"
geçen ürünler; sonuç ölçülmeden genişletilmez.

**Açık.** Üretimde migration ve toplu koşu kullanıcı onayı ister (CLAUDE.md üretim güvenliği). Okuma yolu
`TITLE_AUDIT_MODE=off|on` (varsayılan `off`) ile açılır.

**Okuma yolu.** Yalnızca `SEARCH_RULES_MODE=on`, sorgu kipi `main` ve baş tür `TITLE_AUDIT_DEVICE_TYPES` içinde (şimdilik yalnız `laptop`; "main" = bitmiş cihaz, klavye/fare gibi çevre birimi türlerinde anlamsız) iken. Satır yoksa, `title_hash` bayatsa ya da güven < 0,8 ise etki yok. Denetimin ana ürün değil dediği ürün kademe 2 olur (`GREATEST` ile kural kademesinin üstüne); havuzda ≥10 ana ürün varsa elenir, yoksa sona iner (0225 koşullu eleme ile aynı). Aday kümesi değişmez (yalnız sıralama/eleme), bu yüzden aday kotasını boşa harcayan ürünler kalır.
