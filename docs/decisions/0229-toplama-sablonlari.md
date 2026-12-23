# 0229 — Toplama şablonları: zamanlanmış Trendyol toplaması için kayıtlı adres listeleri

**Tarih:** 30 Kasım 2026 · **Durum:** kabul edildi (kullanıcı isteği). Kod ve migration 0124 bu kararla
birlikte; zamanlayıcıyı açmak (`CATALOG_AUTO_COLLECT_ENABLED`) **ayrı kullanıcı kararıdır** (0221) ve
bu karar bayrağı değiştirmez.
**İlişkili:** 0118 (yönetici tarayıcısında okuma), 0221 §B (ortak zamanlayıcı), 0228 (kapanan koşu →
katalog), `docs/trendyol-toplama-isletim.md`.

## Bağlam

Zamanlanmış toplama yalnızca "son kapanmış koşunun okunan sayfalarını" tekrarlayabiliyordu (0221 §B3).
Sonuçları:

1. Yeni kategori (örn. telefon) otomatiğe eklenemiyordu: önce elle bir koşu yapmak gerekiyordu.
2. Sayfalama (`?pi=2`, `?pi=3`) şablona girmiyordu; liste yolu sorgusuz kaydedildiği için hep 1. sayfa.
3. Elle toplamayı otomasyon (Claude tarayıcı eklentisi) sürmüştü; bu bir bağımlılık ve gözetimsiz çalışmaz.

## Karar

- **`collection_template` tablosu (migration 0124).** Kaynak, ad (kaynak başına tekil), taban adresler
  (1–500), `pages_per_list` (1–10), `enabled`, `last_run_at`, `updated_by`. Yalnız ekleme.
- **Şablon yalnızca adres listesidir.** Kota, aralık, istek bütçesi, izin dayanağı kaynağın politikasından
  (`collection_source`) gelir; şablon bunları gevşetemez ya da sıkılaştıramaz. Sunucu/VPS Trendyol'a
  **istek atmaz**: adresleri yöneticinin tarayıcısındaki zamanlayıcı toplayıcı eklentiye açtırır (0221 §B4).
- **Seçim:** zamanlayıcı etkin şablonlardan en uzun süredir çalışmayanı seçer (hiç çalışmayan önce,
  eşitlikte küçük kimlik); koşu açılınca `last_run_at` yazılır, sıra döner. Etkin şablon yoksa
  önceki davranış (son kapanmış koşu) aynen sürer.
- **Doğrulama (sunucuda, saf ve testli):** yalnız `https://www.trendyol.com` ürün ya da `-x-` liste yolu;
  `/sr` arama adresi **reddedilir** (aynı anahtara düşüp kuyrukta birbirini ezer, ve çıkarıcı arama
  sayfasını güvenilir okumaz; `docs/trendyol-toplama-isletim.md` ders 8, 11); sorgu ve parça **atılır**,
  yalnız `pi` (2–50) korunur; tekrarlar tekilleşir; genişlemiş toplam ≤ 500 (koşu bütçesiyle aynı).
- **Sayfalama:** sayfa numarası yazılmamış liste adresi `pages_per_list` kadar sayfaya genişler.
  Ürün adresleri ve açık `pi`'li adresler olduğu gibi kalır.
- **Yönetim:** `/yonetim/katalog/toplama/trendyol#sablonlar` (yetenek `catalog.write`): ekle, düzenle,
  aç/kapat, sil (onay kutusu). Her değişiklik aynı işlemde `admin_audit_event`'e yazılır
  (`catalog_collection.template_save` / `template_delete`; hedef `collection_template`; yalnız ad,
  adres **sayısı**, sayfa sayısı, etkinlik; adres listesi denetim kaydına girmez).
- Hepsiburada için şablon tanımlanamaz (sorgu tabanlı, 0220). **0230 ile değişti:** HB şablonu sorgu listesidir (migration 0125).

## Gerekçe

Telefon gibi yeni bir kategoriyi, ya da laptop listelerinin 2.–3. sayfalarını otomatiğe almak elle
koşu + dış otomasyon gerektiriyordu. Şablon, kararı (hangi adresler) yöneticiye, hızı ve kotayı
politikaya bırakır; yeni bir izin ya da erişim yolu açmaz.

## Reddedilen

- **Sunucu tarafı gezgin (headless crawler):** 0118'in izin kapsamı (yönetici tarayıcısı) dışında,
  CLAUDE.md "scraping'i birincil kaynak yapma" kuralına aykırı, Trendyol bot korumasına takılır.
- **Şablona kota/bütçe alanı:** istemci hedef ya da bütçe seçemez ilkesi (0220) bozulurdu.
- **Arama (`/sr`) adresleri:** bkz. yukarı.

## Açık kalan (kullanıcı kararı)

`CATALOG_AUTO_COLLECT_ENABLED=true` ve eklentinin 0.3.0+ olması gerekir; yönetim sayfası açık ve
görünür bir tarayıcı sekmesinde kalmalıdır.
