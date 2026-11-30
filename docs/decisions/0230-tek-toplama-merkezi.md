# 0230 — Tek toplama merkezi: tüm kaynaklar tek sayfa, tek zamanlayıcı, kaynak kaydı

**Tarih:** 30 Kasım 2026 · **Durum:** kabul edildi (kullanıcı isteği). Migration 0125 bu kararla
birlikte. `CATALOG_AUTO_COLLECT_ENABLED` ve üretimde migration uygulaması **ayrı kullanıcı
kararıdır**; bu karar bayrak ya da üretim değiştirmez.
**İlişkili:** 0117 (HB yönetici tarayıcısı), 0118 (Trendyol eklentisi), 0220/0221 §B (ortak
zamanlayıcı), 0228 (kapanan koşu → katalog), 0229 (toplama şablonları).

## Bağlam

Hepsiburada ve Trendyol toplaması altyapıda ortaktır (`collection_source`, `collection_run`, kota
tetikleyicisi, tek API, `scheduleVerdict`, Python `auto-import`), ama yönetimde iki ayrı sayfa,
iki ayrı zamanlayıcı döngüsü ve kopya metin/tablo vardır. Kayıtlı şablonlar (0229) yalnız
Trendyol'dadır; HB zamanlaması "son kapanmış koşu"ya bağlıdır. Pazarama ve N11 ile anlaşma
aşamasındayız; veri yöntemleri (resmi API/feed ya da tarayıcıdan okuma) henüz belli değil. Her yeni
kaynak için ayrı sayfa ve ayrı başlatma yeri kurmak sürdürülemez.

## Karar

1. **Tek sayfa.** `/yonetim/katalog/toplama` kaynak sekmelidir; üstte tüm kaynakların özeti (kota,
   sıradaki zamanlanmış koşu, engel, tazelik). `/yonetim/katalog/toplama/trendyol` aynı sayfayı
   Trendyol sekmesiyle açar (eklenti 0.3.x relay'i bu yola eşleşir; geriye uyum).
2. **Kaynak kaydı (`packages/core`).** Her kaynak tek kayıt girdisidir: yöntem
   (`browser_fetch` | `browser_extension` | `server_api` | `server_feed`), ortam bayrağı, doğrulama
   kuralları, birim türleri, şablon türü (`queries` | `urls`), fiyat tazelik sınırı, şablon
   normalizasyonu. Yeni kaynak = yeni kayıt girdisi + yürütücü/bağlayıcı; yeni sayfa değil.
3. **HB şablonu sorgu listesidir (migration 0125).** `collection_template.queries`; bir şablon ya
   adres (Trendyol, 1–500) ya sorgu (HB, 1–5000) taşır, ikisini birden değil. HB'de
   `pages_per_list` sorgu başına sayfa tavanıdır. 0229'daki "Hepsiburada için şablon tanımlanamaz"
   maddesi bu kararla kalkar. Sorgu normalizasyonu sunucuda, saf ve testli (kırpma, boş ve
   200 karakter üstü atılır, tekilleştirme).
4. **Zamanlama: yalnız kota + sıra (değişmez).** Kaynak içinde en uzun süredir çalışmayan etkin
   şablon; kaynaklar arasında vadesi gelmiş tarayıcı kaynaklarından en eski koşulanı. Aynı anda
   **tek** zamanlanmış koşu (sekme ve eklenti çakışmasın). Kota, aralık ve bütçe yine
   `collection_source` politikasından; veritabanı tetikleyicisi son sözü söyler.
5. **Sunucu bağlayıcıları (API/feed) yalnız sözleşme olarak.** Kayıt `server_*` yöntemini tanır;
   bu kaynaklar tarayıcı zamanlayıcısına girmez, `services/ingest` altında bağlayıcı ve opt-in
   systemd zamanlayıcısıyla (`collection-import-timers` kalıbı) çalışır. Gerçek Pazarama/N11
   bağlayıcısı anlaşma sonrası ayrı karardır.

## Gerekçe

Kullanıcı tek yerden, şablonla, iki kaynakta otomatik toplama istiyor ve yeni kaynakların yöntemi
belli değil. Kayıt modeli yöntemi kaynak eklenirken seçtirir; kota ve izin modeli değişmez.

## Reddedilen

- **Şablon başına saat/cron ya da sıklık:** kullanıcı yalnız kota + sıra istedi; kota zaten
  politikada, ikinci bir zaman modeli çelişki doğurur.
- **Sunucu tarafı gezgin (HB/Trendyol için):** 0229 ile aynı gerekçe (0118 izin kapsamı, scraping
  birincil kaynak olamaz, bot koruması).
- **Kaynak başına ayrı sayfa (bugünkü durum):** kopya döngü ve metin, yeni kaynakta yeni sayfa.

## Açık kalan (kullanıcı kararı)

Üretimde migration 0125 uygulaması, `CATALOG_AUTO_COLLECT_ENABLED=true`, Pazarama/N11 veri yöntemi.
