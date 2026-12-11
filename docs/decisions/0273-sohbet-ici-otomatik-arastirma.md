# 0273 — Sohbet içinde otomatik araştırma

## Karar

Ayrı mod olmadan, asistan gerekli gördüğünde normal sohbet turunun ardından bir **araştırma koşusu**
çalıştırır: sorgu planı → web araması → kaynak seçimi → sayfa okuma → bilgi çıkarma → uzlaştırma →
sentez → doğrulama. Motor `packages/core/src/research/` içindedir.

- Arama: sağlayıcıdan bağımsız adaptör; Perplexity Search ve Linkup ölçümle kıyaslanır.
- Model: Gemini. Yorum çağrısı değişmez; koşu içinde plan/sentez ve çıkarma/doğrulama modelleri ayrıdır.
- Kanıt: yalnız üretici, bağımsız inceleme ve topluluk sayfaları. Perakendeci sayfaları kanıt olmaz
  (tıklama kaydı kuralı ve fiyat güvenilirliği); fiyat katalogdan gelir.
- Sayfa robots kurallarına uyularak okunur, güvenilmeyen veri sayılır ve saklanmaz. Saklanan: adres,
  başlık, çıkarılan bilgi, kısa alıntı. Bu okuma katalog toplama kaynağı değildir.
- Bir bilgi ancak alıntısı sayfada aynen geçiyor ve aynı bölümde model kimliği doğrulanıyorsa kabul edilir.
  Rapor yalnız kabul edilmiş bilgilere atıf yapar.
- Bütçe: test aşamasında günde 5 USD (model ve arama ücretleri). Kullanıcı başına yeni kota yok.
- Koşu başına en fazla 18 model çağrısı ve 2 arama turu; kesin süre 70 sn.

## Sohbet bağlantısı

- Tur her zamanki gibi hemen kapanır. Soru biçimindeki mesajda (ucuz ön süzgeç) `research_run`
  kuyruklanır; "araştırma gerekli mi, hangi kapsamda" kararını koşunun plan çağrısı verir (`depth: none`
  ise blok gizlenir). Yorum çağrısının şeması değişmez; planda öngörülen `research` alanı bu yüzden yok.
- Koşuyu ilerleme ucu (`/api/sohbet/[id]/arastirma`) yanıt sonrası yürütür; istemci SSE yerine kısa
  aralıkla yoklar. Yarıda kalan koşu yeniden çalıştırılmaz (ikinci ücret), başarısız sayılır.
- Yeni mesaj süren koşuyu İPTAL ETMEZ: önceki cevap kendi yerinde tamamlanır, takip sorusu sırasını
  bekleyip önceki kanıtı kullanır, eksikse yeniden arar.
- Tablolar: `research_run` (plan, bilgi ve rapor tek satırda), `research_event`, `research_spend`.
  Ayrı kaynak/bilgi tabloları bilgi önbelleği gelene kadar yok.
- Kart eşleşmesi `chat/research-match.ts`: aksesuar, yedek parça, uyumluluk listesi, set, çoklu paket
  ve yan sürüm elenir; yenilenmiş/teşhir etiketlenir. Emin olunmayan yerde "kataloğumuzda yok" denir.
- Koşu kuyrukta, sürüyor, bitti ya da soru soruyorsa eski arama ve karşılaştırma bloğu çizilmez.
- Tabloda birimler metrik ve Türkçe yazılır, eş adlı satırlar birleşir; %5'i aşan kaynak farkı
  "başka kaynakta" notuyla gösterilir.
- Kullanıcı koşuyu durdurabilir; 10 dakika izlenmeyen kuyruk kaydı ve kirası dolan koşu çalıştırılmaz.
- Takip sorusunda eski kanıt karar cümlesi üretemezse hafif kapsamda yeniden aranır.
- Ad yalnız sunucuda cümleye eklenir; modele ve arama servisine gitmez. Fiyat ve kart yalnız katalogdan,
  yalnız tam model eşleşmesiyle.

## Cevap kalitesi (canlı testten sonra)

İlk sürümde cevap kısa maddelerdi, doğrulayıcı yorumu da siliyor, silinen cümlenin ardından yarım
metin kalıyordu. Şimdi (`research/synthesis.ts`):

- Yapı sabit değil: dar soruda kısa, karşılaştırma ve tavsiyede günlük kullanıma etkiyi anlatan paragraflar.
- Hakem olgu ile yorumu ayırır: yorumun sonucu alıntıda yazmak zorunda değildir; yeni özellik, yeni sayı,
  kanıtsız mutlak iddia ve belirsizlik söylenmeyen kesin hüküm yine reddedilir.
- Reddedilen cümleler gerekçesiyle yazara bir kez geri gönderilir; desteksiz olan yayımlanmaz.
- Dayanağı silinen cümlenin bağlacı atılır, muhtaç kalan cümle gösterilmez.

Soru, koşul ve model seçimi davranışı karar 0275 ile değişti.

## Yol haritası (başlanmadı)

Kullanıcıya seçilebilir modlar: Otomatik (bugünkü davranış), Hızlı, Detaylı araştırma, Derin araştırma.
Ayrım kapsam sınırlarında (kaynak sayısı, tur sayısı, süre, model ve bütçe) olacak; motor aynı kalacak.
Ayrı karar gerektirir.

## Durum

Üretimde yalnız izin listesindeki hesapta açık (11 Aralık 2026). Açmak için `CHAT_RESEARCH=true`, `CHAT_RESEARCH_USERS`,
`PERPLEXITY_API_KEY` (yedek `LINKUP_API_KEY`), migration 0140, aydınlatma metni ve
`RESEARCH_LEGAL_APPROVED=true` gerekir. Adımlar: `docs/ops.md` "Sohbet içi araştırma".

## Reddedilenler

Google Search temellendirme (sonucu analiz etmek, saklamak ve birleştirmek yasak), Brave (saklama ve türev
yasak), Exa (türev yasak), Tavily (girdiyle eğitim hakkı); ilk sürümde ayrı "derin araştırma" modu; planlayıcı pilotundaki
ek katalog araması yelpazesi.
