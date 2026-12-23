# 0300 — Sohbet ve arama kalitesi: bayrakla açılan düzeltmeler

**Durum:** Kabul edildi (13 Aralık 2026). Hepsi varsayılan kapalı; açılış ölçümle, tek tek.

## Karar
- `CHAT_SOFT_PREFERENCES=on`: niyetin `use_case/style/recipient/occasion` özelliklerindeki kelimeler ve
  yanlarına sızan dolgu ("seyahat **tipi**") zorunlu başlık kelimesi olmaz; seçtiklerimiz sekmesinde
  başlığında geçenler öne alınır, hiçbiri elenmez. Ürün adı tamlaması, marka, fiyat, renk, beden ve
  dışlama hiç dokunulmaz; geriye ikiden az kelime kalacaksa sorgu aynen korunur.
- `SEARCH_QUALITY_V2=on`:
  - aksesuar kipinde (ör. "telefon tutucu") istenmeyen sınıflar (kılıf, cüzdan…) eleme değil **kademe
    düşürme** alır (`demoteOtherClasses`, yeni kelime listesi yok, mevcut sınıf kuralları);
  - yurt dışı güven çarpanı 0.8 → 0.95: belirgin alaka farkı mağaza kökenini ezer, eşit alakada TRY önde;
  - fiyat sekmesinde alakası 0.75'in altındaki ürünler ucuzluğa bakılmadan sona gider;
  - aynı başlık / aynı görsel+fiyat ilanları tek karta iner (daha az ürün gösterilir).
- `CHAT_CLARIFY_V2=on` artık yalnız `CHAT_CLARIFY_V2_USERS` içinde açıkça yazan kimliklere uygulanır;
  liste tanımsız/boş/bozuksa herkes `shadow` kalır. Soru paneli de aynı kullanıcı bazlı modu kullanır.

## Reddedilen
- Kategoriye özel soru akışı / yeni negatif kelime listesi / mağaza kotası.
- Aday penceresini büyütmek (sorgu başına tarama maliyeti): ölçüm sonrası ayrı karar.

## Üretim ölçümü sonrası düzeltme (13 Aralık)
`SEARCH_QUALITY_V2` ilk açılışta "telefon tutucu → araç içi" sonucunu KÖTÜLEŞTİRDİ (38 araç tutucusu → 29
ürün, masaüstü/motosiklet/şişe tutucu karışımı): "diğer sınıfları aşağı it" kuralı, tutucunun kendisi olan
araç aparatı sınıflarını da itti. Bu parça ayrı, varsayılan kapalı bayrağa alındı (`SEARCH_OTHER_CLASS_DEMOTION`).
Yerine sorun kaynağı doğrudan hedeflendi: aksesuar kipinde başlık BAŞI istenen sınıf sözünü taşımıyorsa
("Notebook + Çanta" paketi; "laptop çantası" 30/39 dizüstü bilgisayar döndürüyordu) kademe düşer (eleme yok).

## Yumuşak tercih: önce zorunlu arama (13 Aralık)
`CHAT_SOFT_PREFERENCES` üretimde "telefon tutucu → araç" sonucunu bozdu (tercih kelimesi aday havuzundan
çıkınca alakasız tutucular girdi), "notebook soğutucu → yüksek performans" ise zorunlu kelimeyle 9 ürüne
daraldı. Çözüm: kelimeler önce zorunlu aranır; en az 12 sonuç varsa gevşetilmez, azsa yumuşak terime
çevrilip öne çıkarılır. İkinci arama yalnız yumuşak kelime çıkarıldığında çalışır.


## Sorgu anlamı (14 Aralık)
`CHAT_QUERY_SENSE` (varsayılan kapalı): "küçük salon için koltuk" kuaför koltuğu, tek "koltuk" araç örtüsü
getiriyordu, "ikili koltuk" doğru kanepeleri. Sohbet talimatına genel kural: bağlam sözleri zorunlu kelime
olmaz, çok anlamlı adda bağlamın gösterdiği ayırt edici ürün adı yazılır. Model çağrısı sayısı değişmez.
