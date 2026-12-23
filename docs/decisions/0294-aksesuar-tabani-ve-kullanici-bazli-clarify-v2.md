# 0294 — Ürün türü uygunluğu sayıdan bağımsız; canlı aksesuar boşlukları; CLARIFY_V2 kullanıcı listesi

Durum: kabul. 0292'yi tamamlar.

## Canlı gözlem (üretim, gerçek sohbet, gerçek Gemini)
`telefon` turu artık eski iPhone sorgusunu taşımıyor ve gerçek telefon döndürüyor; fakat listeye
"Cüzdan Telefon Arkası Kartlık", "Kablosuz Şarj Standı", "Telefon ve Tablet Tutucu Stand" gibi başlıklar ana ürün
olarak karışıyor. Yerelde ise ana ürün sayısı 6'nın altında kalınca aksesuar kademesi satırları listede kalıyordu.

## Karar
- `fallback/pipeline.ts`: 0292'deki "≥6 ana ürün" eşiği kaldırıldı. Ana ürün aramasında (aksesuar istenmiyor) kural
  paketinin aksesuar saydığı başlık, sonuç sayısından bağımsız listeye girmez; hiç ana ürün yoksa liste boş döner
  ve fallback sürer. Aksesuar istenen sorgularda davranış değişmez.
- Kural paketi (`builtin.ts`, mevcut 0225 altyapısı): `case` → kartlık / telefon arkası / cüzdan; `charger` → şarj
  stand; `holder` → tutucu stand; telefon türüne `stand` ve `tripod` sınıfları. Parite fikstürü yenilendi.
  Üretimin etkin kural sürümü DB'dedir: bu değişiklik yeni bir taslak/yayın olarak panelden yayımlanmadıkça
  üretimde etkili olmaz (ayrı etkinleştirme).
- `CHAT_CLARIFY_V2_USERS` (`clarifyV2ModeFor`): `CHAT_CLARIFY_V2=on` ve liste TANIMLIYSA yalnız listedeki kullanıcılar
  `on`, diğerleri `shadow`. Liste tanımsızsa eski davranış (bayrak herkes için). Bu yüzden sıra: önce liste,
  sonra `on`.

## Seri/serisi normalizasyonu
"seri/serisi…" bağlaç sözcüğüdür; İngilizce `series` ve model adları dokunulmaz (testli: apple watch series 9,
xbox series x, galaxy s24 serisi → galaxy s24).

## Açık
- Aksiyon kamera tripodu gibi başlıkta cihaz sözcüğü ("telefon") geçen zayıf yüzeyler `unless` kuralıyla
  ana ürün kalır; ölçüm gerektirir.
