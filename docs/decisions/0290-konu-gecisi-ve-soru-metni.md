# 0290 — Konu geçişi koruması ve cevaplanmış soru metni

**Karar.** (1) Cevaplanmış netleştirme sorusunun gerçek metni sohbet geçmişinde kalır
(mesajda geçmiyorsa kart başlığı ayrıca çizilir). (2) Model yeni ürün konusunu `refine`/ilişkisiz
döndürse bile, yazılan metin önceki sorguyla hiç sözcük paylaşmıyor ve kategori aynı değilse
yorumlayıcı bunu `new_independent` + `reset` sayar (`impliesNewTopic`); böylece tercih defteri,
soru sayacı ve önceki tercihler yeni konuya sızmaz. (3) "Farklı bir kategoriye geçiyorum" gibi
mekanik geçiş cümleleri model mesajından atılır; istem de bunu yasaklar.

**Gerekçe.** Gerçek hata: bilgisayar → okul/öğrenci → "iPhone" doğrudan arama yapıp telefon dışı
ürün listeliyordu. Yeni model çağrısı, sabit kategori-soru tablosu ya da paralel sistem yok.

**Reddedilen.** Kategori ağacıyla sabit konu tablosu (kural 0283: sabit şablon yok); yalnız model
`relation` alanına güvenmek (gerçek hatanın nedeni).

**Not.** `CHAT_CLARIFY_V2` üretimde `shadow`; bu PR üretim bayrağını değiştirmez.
Açık: `iPhone ... Uyumlu Kablosuz Şarj Standı` başlığı "iphone" aramasında ana ürün sayılıyor;
`charger` sınıfına "sarj stand" yeni kural sürümüyle eklenmeli (0225 süreci, aktivasyon ayrı).
