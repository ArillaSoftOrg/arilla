# 0374 — Sohbette gerçek işlem göstergesi (Aşama 1)

Durum: kabul; bayrak `CHAT_PROGRESS=on` + `CHAT_PROGRESS_USERS` (varsayılan kapalı; `*` = herkes, ayrıca onayla).

## Karar

- Mesaj beklenirken tek satır, ikincil bir gösterge gerçekten koşan işi söyler: düşünme, görsel analizi, katalog,
  benzer ürün, internet, ikinci el, değerlendirme, karşılaştırma, link. Süreye bağlı ya da uydurma aşama yoktur.
- Model çağrısı, arama, kaynak seçimi, sıralama ve sohbet geçmişi değişmez. Gösterge saklanmaz.
- Aşamalar Redis hash'ine yazılır (`chat:progress:u<kullanıcı>:<sohbet>:<mesaj sırası>`). Her işlem örneği kendi
  alanını yazar ve yalnız onu siler; alanların süresi vardır; tur aşamaları `lease_epoch` taşır. Yazım beklenmez,
  hata fırlatmaz.
- Taşıma: `/api/sohbet/[id]/olaylar?ilerleme=1&seq=N` (tam anlık durum; veritabanı olay kimliği taşımaz). Kullanıcı
  başına akış sınırı tur akışından ayrıdır.
- Arama turunda yorumlayıcının giriş metni erken önizleme olarak gösterilmez; nihai yanıtla birlikte görünür.

## Gerekçe

Uzun işlerin çoğu tur kapandıktan sonra, sayfa çizilirken koşar; `chat_turn_event` bunları göremez.

## Reddedilen alternatifler

- Süreye dayalı mesajlar: gerçekleşmeyen işi söyleyebilir.
- `chat_turn_event`'e yeni olaylar: migration ve tur dışı aşamalar için yaşam döngüsü gerektirir.
- Akışlı (streaming) yorum çağrısı: 10 mesajlık ölçümde ilk cümle ortanca 0,90 sn erken geldi (eşik ≥ 1,0 sn),
  toplam süre +0,35 sn arttı (eşik ≤ 0,3 sn). Alan sırası 10/10, şema geçerliliği 20/20. Seçilmedi.

## Kapsam dışı (sonraki aşamalar)

Araştırma ve link yoklamalarında aynı görünüm, misafir etiketi, mobil.

## Aşama 2 — geçici başlangıç cümlesi

Bayrak `CHAT_PROGRESS_OPENING=on` (ayrıca `CHAT_PROGRESS`); varsayılan kapalı. Kapalıyken model istemi ve şeması
değişmez.

- Cümle aynı yorumlayıcı çağrısının `opening` alanıdır. Akış kullanılmadığı için sunucu kararından sonra yayımlanır:
  tur soruya dönerse, yanında soru sorarsa ya da model aramaya karar vermediyse gösterilmez.
- Denetim (`chat/opening.ts`): 6-20 kelime, tek cümle; sonuç/bulunurluk iddiası, kaynak/yöntem, kullanıcının
  vermediği sayı, marka ya da model, soru, "satın al" ve "dupe" reddedilir. "ucuz" yalnız kullanıcı yazdıysa.
- Bilinen sınır: cümlenin İLK sözcüğü büyük harfle başladığı için marka denetiminden geçmez.
- Yanıt hazır olunca yazım yarıda olsa da cümle kaldırılır.
- Açılış koşulu: istem değiştiği için `chat-need-bench` ve `chat-director-bench` aynı sette `BENCH_OPENING` kapalı ve
  açık koşulur; gerileme varsa bayrak açılmaz. Bu ölçüm HENÜZ yapılmadı.
