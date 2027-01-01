# 0412 — Soru kartında serbest cevap kartın içinden yazılır

**Tarih:** 2 Ocak 2027
**Durum:** Kabul edildi. 0300'ün "Başka bir şey…" davranışını değiştirir (alt mesaj kutusuna odaklanmak yerine kart içi alan).

## Karar

- "Başka bir şey…" kartın içinde tek satırlık bir giriş alanı açar ve odaklar; gönder ikonu ya da Enter gönderir
  (IME birleştirmesini onaylayan Enter göndermez, Esc alanı kapatır). Web (masaüstü ve mobil web) ve mobil
  uygulama (Android, iOS) aynı davranışı taşır.
- Kart içi taslak alt mesaj kutusunun taslağından bağımsızdır; gönderim başarısız olursa kaybolmaz. Boş metin ve
  gönderim sürerken ikinci gönderim engellenir. Hazır seçenek, çoklu seçim ve Atla açık alanla birlikte çalışır.
- Kart içinden giden metin mevcut `{ kind: "text" }` isteğidir; isteğe bağlı `questionId` eklenir. Sunucu bunu
  işlem içinde (konuşma satırı kilitliyken) bekleyen soruyla karşılaştırır; eşleşmezse `invalid_option` döner ve
  hiçbir şey yazılmaz. Böylece eski kartın metni yeni soruya bağlanmaz ve normal mesaj olarak da gönderilmez.
  Alt kutu ve eski istemciler alanı göndermez; davranışları değişmez.
- `MobileQuestion`'a eklemeli `mode?: "single" | "multi" | "open"` alanı gelir (`multi` durur). `allowCustomAnswer`
  ve `mode: "open"` her iki platformda aynı kuralla okunur: kart içi alan `allowCustomAnswer || mode === "open"`
  (ya da seçeneksiz soru) iken görünür.

## Gerekçe

Kullanıcıyı karttan alt kutuya göndermek, cevabın sorunun parçası olduğunu gizliyordu; mobilde uygulama kartta
hiç özel cevap sunmuyordu. Bekleyen soruyu işlem anında sunucu belirlediği için iki sekmede ya da yenilemeden
sonra eski kartın metni yeni soruya yazılabiliyordu (yalnız seçenek ve Atla doğrulanıyordu).

## Reddedilen alternatif

Yeni bir "özel cevap" isteği türü ya da uç: gerekli değil, mevcut metin yolu ve `payload.answersQuestion` yeterli.
Doğrulamayı yalnız istemcide yapmak: istemci hiçbir zaman yetki vermez (karar 0390).
