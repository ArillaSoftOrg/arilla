# 0300 — Mobil sohbet deneyimi

## Karar

640 px altında (`max-width: 639.98px`) sohbet kabuğunda (`main[data-chrome="chat"]`):

- Bekleyen netleştirme sorusu composer'ın hemen üstünde tek yuvarlatılmış panelde gösterilir
  (numaralı seçenekler, küçültme chevron'u, "Başka bir şey…" ve "Atla"). Panel `CHAT_CLARIFY_V2`
  bayrağından ve karar algoritmasından bağımsızdır; yalnız mevcut soru verisini sunar. Soru
  iki kez gösterilmez: mesaj metni yalnız soruysa konuşma akışında gizlenir, değilse panel
  genel başlık ("Yanıtını seç") taşır. Atla (`skip`) ile Fark etmez (`any`) semantiği değişmez.
- Composer kapsul, otomatik büyür; yer tutucu "Bir ayrıntı ekle…" / "Veya cevabını yaz…".
  Klavye payı `VisualViewport`'tan hesaplanır; yakınlaştırma (scale > 1) klavye sayılmaz.
- Sonuç sayısı ve araştırma adımları tek açılır satır; sayı gerçekte gösterilen kartlardan.
- Önizleme telefonda 6, geniş ekranda 9 tam kart; "Tüm N sonucu gör" yalnız gerçek kartları sayar.
- Tamamlanmış asistan metinlerinde kopyala düğmesi; takip önerileri tekrarsız kompakt kapsüller.
- Zamana dayalı "listeliyorum" bekleme ifadeleri kaldırıldı (gerçek işlem durumu kalır).

640 px ve üstü, ana sayfa, Keşfet ve Trendler değişmez. Yeni bayrak, migration, bağımlılık ve
model çağrısı yoktur; geri alma bu değişikliğin geri alınmasıdır.

## Gerekçe

Dar ekranda büyük soru kartı ve alt çubuk içeriği kapatıyordu; panel ve sıkı tipografi görünür
alanı geri verir.

## Reddedilen

- Yeni özellik bayrağı: panel yalnız mevcut veriyi sunuyor, ek kapı gereksiz.
- `viewport-fit=cover`: diğer sayfalarda safe-area davranışını değiştirir.

## Ek (cilalama)

- Panel: açık gri kenarlık, 28 px köşe, hafif gölge; numaralar daire; ayırıcılar içeriden hizalı; "Başka bir şey…" kalem simgeli; "Atla" açık gri kapsül (dokunma alanı 44 px). Açıklama yalnız sorunun kendi `description` alanından gösterilir.
- "Yeni yanıt" yalnız son yanıtın başı ekran dışındayken çıkar; kullanıcı eski mesajları okurken otomatik kaydırma yoktur.
- Takip önerileri aksiyon amacına göre tekilleştirilir (fiyat tavanı ve "daha uygun" aynı amaç sayılır).
- Üst çubuk: "+" Yeni arama, resim çerçevesi Kütüphane düğmesidir; Paylaş `CHAT_SHARE_ENABLED` bayrağına bağlıdır (üretimde kapalı).

## Ek (2 Ocak 2027): soru metinde tekrar edilmez

Yukarıdaki "Soru iki kez gösterilmez" kuralı değişti: netleştirme metnindeki soru cümlesi (ve sonrası) hiç
çizilmez, panel başlığı her zaman sorunun kendisidir, genel başlık kullanılmaz. Cevaplanınca (ya da
atlanınca) soru başlığı panelin yerinde asistan metni olarak kalır. Kayıtlı veri ve model bağlamı değişmez.
