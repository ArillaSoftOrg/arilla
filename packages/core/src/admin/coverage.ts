/**
 * Yönetim kapsam kaydı (docs/decisions/0082). "Platformda olan her anlamlı
 * şey yönetimde görünür mü?" sorusunun tek, test edilen cevabı.
 *
 * Bu dosya ekran DEĞİLDİR ve hiçbir veri okumaz: alt sistemlerin, tabloların,
 * model işlemlerinin, cron uçlarının, yeteneklerin ve denetim hedeflerinin
 * yönetimdeki durumunu sınıflandırır. Testler (`coverage.test.ts`, web
 * tarafında `coverage-pages.test.ts`) depodaki gerçek listelerle karşılaştırır:
 * yeni bir tablo, model işlemi, cron ucu ya da iş adı burada sınıflandırılmadan
 * eklenirse test kırılır.
 *
 * Durumlar:
 * - `visible`        Yönetimde görünür (en az bir sayfada).
 * - `data_no_ui`     Veri var, yönetim ekranı yok.
 * - `unmeasured`     Veri yok; ölçüm (kod/şema) gerekir.
 * - `external`       Veri platform dışında; dış entegrasyon gerekir.
 * - `not_applicable` Bu üründe yok (gerekçe zorunlu).
 *
 * Gizlilik sınırları (0049, 0074, 0079) burada da geçerlidir: "data_no_ui"
 * bir ekranın kişi bazında açılacağı anlamına gelmez; `privacy` notu sınırı
 * yazar.
 */
import type { AdminTargetType } from "./audit.ts";
import type { Capability } from "./capabilities.ts";

export type CoverageStatus =
  | "visible"
  | "data_no_ui"
  | "unmeasured"
  | "external"
  | "not_applicable";

export interface CoverageGap {
  /** Eksik sinyal; operatörün sorusu biçiminde. */
  signal: string;
  status: Exclude<CoverageStatus, "visible">;
}

export interface SubsystemCoverage {
  id: string;
  label: string;
  /** Bu alt sistemin sahip olduğu tablolar (`docs/schema.sql`). */
  tables: readonly string[];
  /** Ana durum: alt sistemin temel sinyali bugün nerede. */
  status: CoverageStatus;
  /** Görünür olduğu yönetim sayfaları (`/yonetim/...`); `visible` ise en az bir tane. */
  adminPaths: readonly string[];
  /** Bilinen eksikler (Faz B+ iş listesi). */
  gaps: readonly CoverageGap[];
  /** Gizlilik ya da kapsam sınırı; boş olabilir. */
  privacy?: string;
  /** `not_applicable` ve `external` için gerekçe. */
  note?: string;
}

export const ADMIN_SUBSYSTEMS: readonly SubsystemCoverage[] = [
  {
    id: "merchants_ingest",
    label: "Mağazalar ve veri toplama",
    tables: ["merchant", "ingest_run"],
    status: "visible",
    adminPaths: ["/yonetim/magazalar", "/yonetim/ingest"],
    gaps: [],
  },
  {
    // Karar 0111: besleme kesfi ve artimli senkronizasyon. Yonetim gorunumu sonraki PR'da.
    id: "feed_sync",
    label: "Besleme kaynaklari ve senkronizasyon",
    tables: [
      "feed_source",
      "source_snapshot",
      "ingest_chunk",
      "ingest_error",
      "search_outbox",
      "feed_source_offer",
      // Karar 0227: dogrulanamayan fiyatin gece on hesaplamasi (Python `feeds unverified-refresh`).
      "offer_price_unverified",
      "product_price_unverified",
    ],
    status: "visible",
    // Karar 0113: kaynaklar, son aktarim, sayilar, hata kayitlari ve fiyat dogrulama durumu.
    adminPaths: ["/yonetim/ingest/beslemeler"],
    gaps: [
      // Karar 0136: tuketici yok (arama PostgreSQL'i dogrudan okur); birikim `pnpm db:health`te.
      {
        signal: "Arama indeksi olay kuyrugu (search_outbox) birikimi; tuketici yok",
        status: "data_no_ui",
      },
    ],
  },
  {
    id: "price_verification",
    label: "Fiyat dogrulama ve doviz kuru",
    tables: ["price_verification", "price_verification_request", "fx_rate", "fx_rate_live"],
    status: "visible",
    adminPaths: ["/yonetim/ingest/beslemeler"],
    gaps: [],
  },
  {
    id: "catalog_collection",
    label: "Katalog toplama (yonetici tarayicisi)",
    tables: [
      "collection_source",
      "collection_run",
      "collection_template",
      "collection_unit",
      "collection_usage_day",
      "catalog_intake_record",
      "source_product_snapshot",
      "catalog_discovery",
    ],
    status: "visible",
    adminPaths: ["/yonetim/katalog/toplama"],
    gaps: [],
  },
  {
    // Karar 0389: sunucu toplayicisi; yonetim ekrani henuz yok.
    id: "store_crawl",
    label: "Sunucu mağaza toplayıcısı ve karşılanamayan aramalar",
    tables: ["crawl_url", "crawl_store", "product_demand"],
    status: "data_no_ui",
    adminPaths: [],
    gaps: [
      { signal: "Hangi aramalar karşılanamadı, kaç kez istendi?", status: "data_no_ui" },
      { signal: "Hangi mağaza duraklatıldı, neden?", status: "data_no_ui" },
    ],
    privacy:
      "product_demand yalnız süzgeçten geçen ürün metnini tutar; kullanıcı, oturum ya da IP yok.",
  },
  {
    id: "catalog",
    label: "Katalog: ürün, teklif, varyant, fiyat",
    tables: [
      "product",
      // Karar 0121: kaynak ilanından taslak ürün aktarımının kontrol noktası.
      "catalog_build_state",
      "catalog_discovery_build_state",
      "catalog_discovery_scan_state",
      "product_slug_history",
      "brand",
      "category",
      "offer",
      "offer_variant",
      "variant_price_event",
      "variant_stock_event",
      "price_point",
      "price_point_2026_09",
      "price_point_2026_10",
      "price_point_default",
      "product_price_stats",
      // Karar 0379: gozlenen fiyat dususleri (turetilmis).
      "price_drop",
      // Karar 0385: izinli karsilastirma kaynagindan piyasa verisi (pilot).
      "market_product",
      "market_offer",
      "market_price_day",
      // Karar 0111: pazaryeri saticisi, kanonik varyant, kaynak kategori esleme.
      "seller",
      "canonical_variant",
      "category_source_map",
      // Karar 0133: urun siniflandirma kaniti ve kontrol noktasi (panelde sayaclar).
      "product_classification",
      "product_classification_state",
      // Karar 0143: dis kaynak (Trendyol) kategori referansi; yonetim sayfasi yok, siniflandirici okumaz.
      "external_category_import",
      "external_category",
      "external_category_map",
      // Karar 0154: dinamik siniflandirma kapsam anahtari; bos gelir, yonetim sayfasi yok (CLI).
      "classifier_scope",
      // Karar 0231: magaza basina yayin kotasi (`/yonetim/katalog/yayin`).
      "catalog_publish_setting",
      // Plan F2 (0129): kategori facet profili; gece isi yazar, netlestirme okur; panel yok (CLI).
      "category_facet_profile",
      // Karar 0236 (0130): bas isim aday havuzu; gece isi yazar, arama okur (bayrakla); panel yok.
      "search_head_pool_key",
      "search_head_pool",
      // Karar 0261: cevrimdisi baslik turu denetimi; toplu is yazar, arama okur (bayrakla); panel yok (CLI).
      "product_title_type",
      // Karar 0293: kaynaktan bagimsiz kategori farkindalikli urun ozelligi; toplu is yazar, panel yok (CLI).
      "attribute_definition",
      "product_attribute",
      // Karar 0296: marka kimligi (magaza marka kimligi -> kanonik marka, takma ad); CLI yazar, panel yok.
      "source_brand",
      "brand_alias",
      // Karar 0297: kaynak urun kimligi (model, konfigurasyon, varyant, GTIN, belirsizlik); CLI yazar, panel yok.
      "source_product_identity",
      // Karar 0301: kaynak urun aciklamasi normalize gorunumu; CLI yazar, panel yok.
      "source_product_description",
    ],
    status: "visible",
    adminPaths: [
      "/yonetim/katalog/urunler",
      "/yonetim/katalog/teklifler",
      "/yonetim/katalog/kalite",
      "/yonetim/katalog/siniflandirma",
      "/yonetim/katalog/yayin",
    ],
    // Karar 0085: tazelik, stok ve liste fiyatı şişirme sayısı kalite sayfasında.
    gaps: [
      {
        signal: "Liste fiyatı şişirilen ürünlerin listesi (bugün yalnızca sayı)",
        status: "data_no_ui",
      },
      { signal: "Pazaryeri saticisi ve kanonik varyant (0111)", status: "data_no_ui" },
      { signal: "Kaynak kategori esleme onayi (0111)", status: "data_no_ui" },
    ],
  },
  {
    id: "catalog_images",
    label: "Ürün görselleri",
    tables: ["offer_image"],
    status: "visible",
    adminPaths: ["/yonetim/katalog/kalite"],
    gaps: [
      { signal: "Görsel boyutu ve kopya (perceptual_hash) dağılımı", status: "data_no_ui" },
      { signal: "Kırık görsel (status='broken' hiç yazılmıyor)", status: "unmeasured" },
    ],
  },
  {
    id: "matching",
    label: "Eşleştirme",
    tables: ["match_candidate", "product_identity", "identity_observation", "match_decision_log"],
    status: "visible",
    adminPaths: ["/yonetim/eslestirme", "/yonetim/eslestirme/gecmis"],
    gaps: [
      {
        signal: "Kesin kimlik (GTIN/MPN) celiskileri ve otomatik bag kararlari (0111)",
        status: "data_no_ui",
      },
    ],
  },
  {
    id: "similarity_enrichment",
    label: "Vektör, benzerlik ve AI içerik",
    tables: [
      "embedding",
      "product_text_embedding",
      "product_text_embedding_d384",
      "product_text_embedding_d1024",
      "embedding_index",
      "semantic_shadow_event",
      "embedding_dataset",
      "similarity_edge",
      "generated_content",
    ],
    status: "visible",
    adminPaths: ["/yonetim/islemler"],
    gaps: [
      { signal: "AI özet (generated_content) kapsamı", status: "data_no_ui" },
      {
        signal: "Ürün metin vektörü kapsamı (0177; koşu job_run'da, kapsam oranı panelde yok)",
        status: "data_no_ui",
      },
      {
        signal: "Anlamsal arama gölge ölçümü (0178; semantic_shadow_event, panelde özet yok)",
        status: "data_no_ui",
      },
    ],
  },
  {
    id: "search_text",
    label: "Metin araması ve sözlük",
    tables: ["search_query_day", "query_resolution", "lexicon"],
    status: "visible",
    // Karar 0083: 7 günlük arama ve sonuçsuz oranı genel bakışta.
    adminPaths: ["/yonetim", "/yonetim/sozluk", "/yonetim/arama/tani", "/yonetim/yolculuk"],
    gaps: [{ signal: "query_resolution önbellek isabeti", status: "data_no_ui" }],
    privacy: "search_query_day kimliksizdir; kişisel veri içeren sorgu hiç yazılmaz (0052).",
  },
  {
    id: "search_rules",
    label: "Negatif eşleşme kural seti (karar 0225)",
    tables: [
      "search_rule_type",
      "search_rule_class",
      "search_rule_surface",
      "search_negative_rule",
      "search_rule_set",
      "search_rule_candidate",
      "product_search_role",
      "search_rule_day",
    ],
    status: "visible",
    adminPaths: ["/yonetim/sozluk/kurallar"],
    gaps: [{ signal: "product_search_role istek yolunda kullanımı", status: "data_no_ui" }],
    privacy: "search_rule_day yalnız sayaçtır; sorgu metni ve kullanıcı yazılmaz.",
  },
  {
    id: "search_interpretation",
    label: "Gemini sorgu yorumu (toplu + anlık)",
    tables: ["query_interpretation"],
    status: "visible",
    adminPaths: ["/yonetim/ai", "/yonetim/arama/tani"],
    gaps: [],
  },
  {
    id: "search_visual",
    label: "Fotoğrafla arama",
    tables: ["image_upload"],
    status: "visible",
    adminPaths: ["/yonetim/arama/gorsel"],
    gaps: [{ signal: "Sonuç sayısı", status: "unmeasured" }],
    privacy: "Görsel, nesne anahtarı ve yükleyen gösterilmez (0041).",
  },
  {
    id: "search_link",
    label: "Link araması",
    tables: ["link_resolution_request"],
    status: "visible",
    adminPaths: ["/yonetim/arama/link"],
    gaps: [],
    privacy: "Adres sorgu dizisi olmadan gösterilir (redact.ts).",
  },
  {
    id: "search_rights",
    label: "Arama hakkı ve bonus",
    tables: ["ai_quota_day", "ai_search_charge", "bonus_account", "bonus_ledger"],
    status: "visible",
    adminPaths: ["/yonetim/kullanicilar", "/yonetim/ai", "/yonetim/yolculuk"],
    gaps: [],
  },
  {
    id: "referral",
    label: "Davet",
    tables: ["referral"],
    status: "visible",
    adminPaths: ["/yonetim/yolculuk"],
    gaps: [],
  },
  {
    id: "chat",
    label: "Konuşmalı keşif (sohbet)",
    tables: [
      "conversation",
      "chat_message",
      "chat_attachment",
      "chat_turn",
      "chat_turn_event",
      "chat_turn_result",
      "chat_turn_metric",
      "conversation_share",
      "research_run",
      "research_event",
      "research_spend",
    ],
    status: "visible",
    adminPaths: ["/yonetim/ai"],
    gaps: [
      {
        // Karar 0244: gecikme, cagri ve token `/yonetim/ai` kartinda; icerik bilerek gosterilmez.
        signal: "Tur olay günlüğü ve snapshot içeriği (0233; panelde yalnızca sayısal metrikler)",
        status: "data_no_ui",
      },
      { signal: "Sohbet ve anlık yorum kota reddi (Redis, kalıcı değil)", status: "unmeasured" },
      {
        // Karar 0273: maliyet api_usage uzerinden gorunur; kosu icerigi bilerek gosterilmez.
        signal: "Araştırma koşusu durumu, süresi ve günlük harcama (0273)",
        status: "data_no_ui",
      },
    ],
    privacy: "Sohbet metni ve ekleri yalnızca sahibine görünür (0074, 0078, 0079 m.10).",
  },
  {
    id: "chat_feedback",
    label: "Sohbet yanıt oyu, neden ve yorum",
    tables: ["chat_result_feedback", "chat_explanation_feedback"],
    status: "visible",
    adminPaths: ["/yonetim/ai-geri-bildirim"],
    // Karar 0202: degerlendirme oyu (0116) toplanir, yonetim kartı henuz yok.
    gaps: [
      {
        signal: "Degerlendirme metnine verilen oylar ve nedenleri (chat_explanation_feedback)",
        status: "data_no_ui",
      },
    ],
    privacy:
      "Sohbet metni gösterilmez; her liste/ayrıntı görüntülemesi denetime yazılır, yorum 90 gün (0079).",
  },
  {
    id: "ai_usage",
    label: "Model kullanımı ve maliyet",
    tables: ["api_usage"],
    status: "visible",
    adminPaths: ["/yonetim/islemler", "/yonetim/ai"],
    gaps: [
      { signal: "Çağrı sonucu (başarılı/hata) ve gecikme", status: "unmeasured" },
      { signal: "Girdi/çıktı token ayrımı (yalnızca toplam saklanıyor)", status: "unmeasured" },
      { signal: "Gerçek faturalanan tutar", status: "external" },
    ],
    privacy: "Sohbet satırlarında user_id var: kullanıcı başına AI maliyeti gösterilmez.",
  },
  {
    id: "accounts",
    label: "Hesaplar, kimlikler, oturumlar",
    tables: [
      "app_user",
      "user_identity",
      "session",
      "auth_token",
      "phone_login_code",
      "email_credential_token",
      "password_credential",
      "user_size_profile",
    ],
    status: "visible",
    adminPaths: ["/yonetim/kullanicilar", "/yonetim/yolculuk"],
    gaps: [{ signal: "Başarısız giriş denemesi", status: "unmeasured" }],
    privacy: "İletişim bilgisi maskeli; tam gösterim taze giriş + denetim (0049).",
  },
  {
    id: "auth_events",
    label: "Giriş olayları",
    tables: ["auth_event"],
    status: "visible",
    adminPaths: ["/yonetim/kullanicilar", "/yonetim/yolculuk"],
    gaps: [
      {
        signal: "Cihaz sınıfı ve ülke dağılımı (toplu; sağlayıcı yolculukta)",
        status: "data_no_ui",
      },
    ],
  },
  {
    id: "consent",
    label: "Rıza kayıtları",
    tables: ["user_consent"],
    status: "visible",
    adminPaths: ["/yonetim/kullanicilar", "/yonetim/yolculuk"],
    gaps: [],
  },
  {
    id: "user_activity",
    label: "Kullanıcı aktivitesi ve gezinme",
    tables: ["user_activity_event", "user_activity_summary", "product_view", "library_item"],
    status: "visible",
    adminPaths: ["/yonetim/kullanicilar", "/yonetim/yolculuk"],
    gaps: [{ signal: "Anonim ziyaret ve kimliksiz huni", status: "unmeasured" }],
    privacy:
      "Yalnızca girişli + analitik rızalı kullanıcılar (0049): toplamlar 'rızalı örneklem' diye etiketlenir.",
  },
  {
    id: "early_access",
    label: "Erken erişim",
    tables: ["early_access", "early_access_counter"],
    status: "data_no_ui",
    adminPaths: [],
    gaps: [],
    note: "Lansman sonrası yönetim görünümü kaldırıldı (karar 0327); kayıtlar tabloda durur.",
  },
  {
    id: "inbox",
    label: "İletişim ve geri bildirim gelen kutusu",
    tables: ["feedback"],
    status: "visible",
    adminPaths: ["/yonetim/mesajlar"],
    // Karar 0086: durum/öncelik triyajı var; sorumlu kişi kolonu yok (migration).
    gaps: [{ signal: "Sorumlu kişi ve ilgilenme zamanı", status: "unmeasured" }],
  },
  {
    id: "forms",
    label: "Formlar ve anketler",
    tables: [
      "form",
      "form_question",
      "form_question_option",
      "form_response",
      "form_answer",
      "form_skip",
    ],
    status: "visible",
    adminPaths: ["/yonetim/formlar"],
    gaps: [],
  },
  {
    id: "marketing",
    label: "Pazarlama e-postası",
    tables: ["marketing_campaign", "marketing_campaign_delivery"],
    status: "visible",
    adminPaths: ["/yonetim/kampanyalar"],
    gaps: [],
  },
  {
    id: "price_alerts",
    label: "Fiyat alarmları",
    tables: ["alert"],
    status: "visible",
    adminPaths: ["/yonetim/yolculuk"],
    gaps: [{ signal: "İşlemsel e-posta teslimi", status: "unmeasured" }],
  },
  {
    id: "affiliate_clicks",
    label: "Mağaza çıkışı (attribution)",
    tables: ["click", "external_click", "creator_affiliate_account"],
    status: "visible",
    adminPaths: ["/yonetim/affiliate"],
    gaps: [{ signal: "Bot/şüpheli tıklama", status: "unmeasured" }],
    privacy:
      "click davranış analitiğine, kullanıcı sayacına ya da segmente kaynak olmaz (events.md, 0049 §5).",
  },
  {
    id: "affiliate_conversions",
    label: "Dönüşüm ve gelir",
    tables: ["conversion"],
    status: "external",
    adminPaths: ["/yonetim/affiliate"],
    gaps: [],
    note: "Tabloya yazan kod yok; affiliate ağı raporu/postback entegrasyonu gerekir.",
  },
  {
    id: "creator_content",
    label: "Creator, koleksiyon, takip, kaydetme",
    tables: ["creator", "collection", "collection_item", "follow", "saved_item"],
    status: "data_no_ui",
    adminPaths: [],
    gaps: [{ signal: "Creator/koleksiyon moderasyonu", status: "data_no_ui" }],
  },
  {
    id: "league",
    label: "Hesabım ligleri (karar 0381)",
    tables: [
      "league_member",
      "league_comparison",
      "league_event",
      "league_week",
      "league_badge",
      "mp_member",
      "mp_ledger",
      "mp_achievement",
      "mp_pause",
      "mp_report",
      "mp_feedback_award",
      "mp_invite_block",
      "mp_redemption",
    ],
    status: "data_no_ui",
    adminPaths: [],
    gaps: [
      { signal: "Lig dağılımı ve puan hareketi için salt okunur rapor", status: "data_no_ui" },
    ],
  },
  {
    id: "discovery",
    label: "Keşfet, kullanıcı keşfi, sponsorlu trend",
    tables: ["discovery_slot", "public_find", "trend_snapshot"],
    status: "data_no_ui",
    adminPaths: [],
    gaps: [{ signal: "Slot içeriği, public_find kaynağı, sponsor rozeti", status: "data_no_ui" }],
  },
  {
    id: "trends",
    label: "Trend koleksiyonları",
    tables: [
      "trend",
      "trend_product",
      "trend_term",
      "trend_term_link",
      "trend_term_ownership",
      "trend_showcase_setting",
    ],
    status: "visible",
    adminPaths: [
      "/yonetim/trendler",
      "/yonetim/trendler/terimler",
      "/yonetim/trendler/vitrinler",
      "/yonetim/trendler/denetim",
    ],
    // Karar 0086: durum, öne çıkarma, sıra yönetimde; ürün bağları curate işinde kalır.
    gaps: [{ signal: "Yayın penceresi ve kapak görseli düzenleme", status: "data_no_ui" }],
  },
  {
    id: "jobs",
    label: "İş koşuları",
    // Karar 0368 (0164): admin_stat_snapshot'ı günlük toplu iş yazar, yönetim sayfaları okur.
    tables: ["job_run", "admin_stat_snapshot"],
    status: "visible",
    adminPaths: ["/yonetim/islemler", "/yonetim/islemler/isler"],
    gaps: [{ signal: "Uyarı geçmişi ve bildirim", status: "unmeasured" }],
  },
  {
    id: "ai_eval",
    label: "AI değerlendirme ve model hata veri seti",
    tables: ["dataset_snapshot", "ai_eval_run", "ai_eval_case", "ai_error_event"],
    status: "visible",
    adminPaths: ["/yonetim/ai/kalite"],
    // Karar 0096/0097: şema, yazıcı ve panel var; üretim çağıranları hata kaydına bağlı değil.
    gaps: [{ signal: "Canlı Gemini/Jina hata kaydı (üretim çağıranları)", status: "unmeasured" }],
  },
  {
    id: "data_intelligence",
    label: "Veri zekâsı (toplulaştırılmış veri setleri)",
    tables: ["di_dataset_build", "di_export", "di_accuracy_label"],
    status: "visible",
    adminPaths: ["/yonetim/veri-zekasi"],
    // Karar 0102: üretim ve dışa aktarım hukuki bayrağa bağlı (varsayılan kapalı).
    gaps: [
      { signal: "Olay kayıp oranı ve üretim–kayıt gecikmesi", status: "unmeasured" },
      { signal: "Alternatif ürün tercihi olayı (yazan yüzey yok)", status: "unmeasured" },
    ],
    privacy:
      "Satırlar yalnızca k-eşikli toplulaştırılmış hücrelerdir; kişi, oturum, sorgu metni, görsel yoktur. Dışa aktarım hukuki onaya bağlı.",
  },
  {
    id: "tracking_links",
    label: "Takip bağlantıları (kısa adresler)",
    tables: ["tracking_link", "tracking_link_click_hour"],
    status: "visible",
    adminPaths: ["/yonetim/takip-baglantilari"],
    gaps: [
      {
        signal: "Hedef sayfa ziyaretçi ve kampanya analitiği (Umami, 2. aşama)",
        status: "external",
      },
    ],
    privacy:
      "Yalnızca saat başına tıklama sayacı; IP, User-Agent, oturum, çerez ve yönlendiren adres yazılmaz (karar 0115).",
  },
  {
    id: "email_settings",
    label: "E-posta ayarları",
    tables: ["email_setting"],
    status: "visible",
    adminPaths: ["/yonetim/eposta"],
    gaps: [
      {
        signal: "Gönderilen e-postaların teslim durumu (sağlayıcı geri bildirimi)",
        status: "external",
      },
    ],
    privacy:
      "Yalnızca dört açık/kapalı anahtar. Ekibe bildirim kişisel veri, gönderen e-postası ya da mesaj metni taşımaz (karar 0222).",
  },
  {
    id: "audit",
    label: "Denetim kaydı",
    tables: ["admin_audit_event"],
    status: "visible",
    adminPaths: ["/yonetim/denetim"],
    gaps: [{ signal: "KVKK dışa aktarım talebi kaydı", status: "unmeasured" }],
  },
  {
    id: "app_errors",
    label: "Uygulama hataları (5xx, istisna)",
    tables: [],
    status: "external",
    adminPaths: [],
    gaps: [],
    note: "Hata izleme yok; log akışı gerekir, kişisel veri taşımamalı.",
  },
  {
    id: "infrastructure",
    label: "Veritabanı, depolama, Search Console",
    tables: [],
    status: "external",
    adminPaths: [],
    gaps: [],
    note: "R2 paneli ve Search Console API'si; panelde yalnızca kendi SEO tanımız var.",
  },
  {
    id: "web_traffic",
    label: "Site trafiği (GA4, rızalı)",
    // Veri GA4'te; veritabanında tablo yok (karar 0087).
    tables: [],
    status: "visible",
    adminPaths: ["/yonetim/trafik"],
    gaps: [
      {
        signal: "Analitik rızası vermeyen ziyaretçi (bilerek ölçülmez)",
        status: "unmeasured",
      },
    ],
    privacy:
      "Yalnızca rızalı ve arındırılmış page_view; 5 kullanıcı altı coğrafya/kaynak satırı birleştirilir.",
  },
  {
    id: "umami_analytics",
    label: "Ziyaretçi analitiği (Umami, rızalı)",
    // Veri Umami'nin kendi veritabanında; Arilla veritabanında tablo yok (karar 0116).
    tables: [],
    status: "visible",
    adminPaths: ["/yonetim/analitik"],
    gaps: [
      {
        signal: "Kampanya bazlı dönüşüm kırılımı (olay verisi API'si doğrulanamadı)",
        status: "external",
      },
      { signal: "Analitik rızası vermeyen ziyaretçi (bilerek ölçülmez)", status: "unmeasured" },
    ],
    privacy:
      "Yalnızca rızalı, arındırılmış sayfa yolu ve güvenli utm_*; satır düzeyi ziyaretçi verisi gösterilmez, 5 altı hücreler Diğer'e katılır.",
  },
  {
    id: "reports",
    label: "Kullanım raporları",
    tables: ["admin_report", "report_metric_snapshot"],
    status: "visible",
    adminPaths: ["/yonetim/raporlar"],
    gaps: [{ signal: "GA4 ve geçerli (bot ayıklanmış) tıklama sayısı", status: "unmeasured" }],
    privacy: "Yalnızca toplam sayılar; hesap kimliği, e-posta, IP ya da arama metni yok.",
  },
  {
    id: "configuration",
    label: "Özellik bayrakları ve tavanlar",
    tables: [],
    status: "visible",
    adminPaths: ["/yonetim/ayarlar"],
    gaps: [],
    privacy:
      "Sırlar yalnızca tanımlı/tanımsız/geçersiz olarak; değer asla gösterilmez (karar 0086).",
  },
  {
    id: "mcp",
    label: "MCP / B2B / uzantı kanalı",
    tables: [],
    status: "not_applicable",
    adminPaths: [],
    gaps: [],
    note: "apps/mcp depoda yok; api_usage.b2b_client_id hiç yazılmıyor.",
  },
];

/** `api_usage.operation` değerleri; yeni değer sınıflandırılmadan yazılamaz (test). */
export type AiPricing =
  /** `llm/pricing.ts` sürümlü kuralları + kur (karar 0082). */
  | "llm_rule"
  /** `EMBEDDING_COST_MICROS_PER_1K_TOKENS` (TS ve Python aynı kural). */
  | "embedding_env"
  /** `llm/pricing.ts` `GROUNDING_PRICE_RULES` (sorgu basina) + kur (karar 0102). */
  | "grounding_rule"
  /** Harici saglayici kredisi (SerpApi, karar 0322): ucretsiz planda artimli maliyet yok, "fiyatlanmamis" = 0. */
  | "provider_credit";

export interface AiOperationCoverage {
  label: string;
  writer: "core" | "python";
  pricing: AiPricing;
}

export const AI_OPERATIONS: Readonly<Record<string, AiOperationCoverage>> = {
  visual_search: { label: "Görsel arama embedding", writer: "core", pricing: "embedding_env" },
  image_embedding: {
    label: "Katalog görsel embedding",
    writer: "python",
    pricing: "embedding_env",
  },
  text_embedding: { label: "Katalog metin embedding", writer: "python", pricing: "embedding_env" },
  // Karar 0177: urun duzeyinde metin vektoru (jina-embeddings-v3, `enrich.products`).
  product_text_embedding: {
    label: "Ürün metin embedding",
    writer: "python",
    pricing: "embedding_env",
  },
  // Karar 0178: anlamsal arama sorgu vektoru (gölge mod).
  semantic_query_embedding: {
    label: "Anlamsal arama sorgu embedding",
    writer: "core",
    pricing: "embedding_env",
  },
  chat_turn: { label: "Sohbet turu (Gemini)", writer: "core", pricing: "llm_rule" },
  // Karar 0234: snapshot uzerinde kanitli analiz (turun ikinci cagrisi).
  chat_analysis: { label: "Sohbet analizi (Gemini)", writer: "core", pricing: "llm_rule" },
  query_interpretation: {
    label: "Sorgu yorumu, toplu (Gemini)",
    writer: "core",
    pricing: "llm_rule",
  },
  query_interpretation_realtime: {
    label: "Sorgu yorumu, anlık (Gemini)",
    writer: "core",
    pricing: "llm_rule",
  },
  // Karar 0261: cevrimdisi baslik turu denetimi (Gemini, toplu is); kur `TITLE_AUDIT_TRY_PER_USD`, yoksa 0.
  title_audit: {
    label: "Başlık türü denetimi, toplu (Gemini)",
    writer: "python",
    pricing: "llm_rule",
  },
  // Karar 0102: token ve grounding sorgusu AYRI satır; kur yoksa "fiyatlanmamış".
  web_search_grounded: {
    label: "İnternet ürün araması, token (Gemini)",
    writer: "core",
    pricing: "llm_rule",
  },
  web_search_grounding_queries: {
    label: "İnternet ürün araması, Google arama sorgusu (grounding)",
    writer: "core",
    pricing: "grounding_rule",
  },
  // Karar 0322 (Faz B): SerpApi canlı alışveriş. Arama (liste) ve ürün detayı (mağaza bağlantısı çözümleme) AYRI
  // kredi; model çağrısı değildir. Ücretsiz planda maliyet 0 ("fiyatlanmamış"), ücretli plan için kural eklenir.
  live_shopping_search: {
    label: "Canlı alışveriş araması, liste (SerpApi)",
    writer: "core",
    pricing: "provider_credit",
  },
  live_shopping_resolve: {
    label: "Canlı alışveriş, mağaza bağlantısı çözümleme (SerpApi)",
    writer: "core",
    pricing: "provider_credit",
  },
};

/** `apps/web/app/api/cron/<ad>` → yazdığı `job_run.job` (KNOWN_JOBS'ta olmalı). */
export const CRON_ROUTES: Readonly<Record<string, { job: string }>> = {
  "cleanup-auth": { job: "cleanup_auth" },
  "generate-discovery-slots": { job: "discovery_slots" },
  "interpret-queries": { job: "query_interpretation" },
  "marketing-campaigns": { job: "marketing_campaigns" },
  "recover-turns": { job: "chat_turn_recovery" },
  "refresh-product-aggregates": { job: "product_aggregates" },
  "trigger-alerts": { job: "trigger_alerts" },
};

export type CapabilityClass = "monitor" | "analyze" | "manage" | "audit" | "platform";

export interface CapabilityCoverage {
  class: CapabilityClass;
  /** Kişisel veri açar; her görüntüleme denetime yazılmalı. */
  sensitive: boolean;
  /** Tanımlı ama henüz kullanılmayan (gerekçeli); test kullanılmamasına izin verir. */
  reserved?: string;
}

/** Her yetenek sınıflandırılır; `Record<Capability, …>` eksik yeteneği derlemede yakalar. */
export const CAPABILITY_COVERAGE: Readonly<Record<Capability, CapabilityCoverage>> = {
  "maintenance.read": { class: "monitor", sensitive: false },
  "maintenance.manage": { class: "manage", sensitive: false },
  "admin.access": { class: "monitor", sensitive: false },
  "merchant.read": { class: "monitor", sensitive: false },
  "ingest.read": { class: "monitor", sensitive: false },
  "operations.read": { class: "monitor", sensitive: false },
  "catalog.read": { class: "analyze", sensitive: false },
  "diagnostics.read": { class: "analyze", sensitive: false },
  "users.read": { class: "analyze", sensitive: true },
  "users.activity.read": { class: "analyze", sensitive: true },
  "users.contact.reveal": { class: "analyze", sensitive: true },
  "messages.read": { class: "analyze", sensitive: true },
  "feedback.chat.read": { class: "analyze", sensitive: true },
  "matching.review": { class: "manage", sensitive: false },
  "dictionary.write": { class: "manage", sensitive: false },
  "merchant.manage": { class: "manage", sensitive: false },
  // Karar 0115: yalnizca Hepsiburada katalog toplama kosusu; urun duzenleme DEGIL.
  "catalog.write": { class: "manage", sensitive: false },
  "users.sessions.revoke": { class: "manage", sensitive: false },
  "forms.manage": { class: "manage", sensitive: true },
  "marketing.manage": { class: "manage", sensitive: false },
  "audit.read": { class: "audit", sensitive: true },
  "product.preview": { class: "platform", sensitive: false },
  // Karar 0085: yalnızca toplamlar; kişi bazında görünüm yok.
  "ai.read": { class: "monitor", sensitive: false },
  "analytics.read": { class: "analyze", sensitive: false },
  "affiliate.read": { class: "analyze", sensitive: false },
  // Karar 0086: yönetim (gerekçe + taze giriş + denetim) ve salt okunur yapılandırma.
  "trends.manage": { class: "manage", sensitive: false },
  "messages.triage": { class: "manage", sensitive: true },
  "league.manage": { class: "manage", sensitive: true },
  "config.read": { class: "monitor", sensitive: false },
  // Karar 0087: GA4 toplamları; kişi düzeyi yok.
  "traffic.read": { class: "analyze", sensitive: false },
  // Karar 0103: toplulaştırılmış veri seti; üretim ve dışa aktarım hukuki bayrağa bağlı.
  "data.read": { class: "analyze", sensitive: false },
  "data.build": { class: "manage", sensitive: true },
  "data.export": { class: "manage", sensitive: true },
  // Karar 0386: yalnızca toplam sayılar.
  "reports.read": { class: "analyze", sensitive: false },
  "reports.generate": { class: "manage", sensitive: false },
  // Karar 0115: yalnızca sayaç; kişi tanımlayıcısı yok.
  "links.read": { class: "analyze", sensitive: false },
  "links.manage": { class: "manage", sensitive: false },
  // Karar 0222: giden e-postayı açıp kapatır; anahtar değerleri dışında veri yok.
  "email.manage": { class: "manage", sensitive: false },
};

/** Her denetim hedefi bir alt sisteme bağlıdır (`Record` eksik hedefi derlemede yakalar). */
export const AUDIT_TARGET_SUBSYSTEM: Readonly<Record<AdminTargetType, string>> = {
  match_candidate: "matching",
  lexicon: "search_text",
  search_rule: "search_rules",
  search_rule_set: "search_rules",
  merchant: "merchants_ingest",
  app_user: "accounts",
  marketing_campaign: "marketing",
  form: "forms",
  feedback: "inbox",
  chat_feedback: "chat_feedback",
  trend: "trends",
  admin_report: "reports",
  trend_term: "trends",
  early_access_counter: "early_access",
  collection_run: "merchants_ingest",
  collection_template: "merchants_ingest",
  capability: "audit",
  data_build: "data_intelligence",
  data_export: "data_intelligence",
  tracking_link: "tracking_links",
  referral: "Davet",
  mp_report: "Sorun bildirimi",
  email_settings: "email_settings",
};

/** Kayıtta geçen bütün tablolar (test: `docs/schema.sql` ile birebir). */
export function coveredTables(): string[] {
  return ADMIN_SUBSYSTEMS.flatMap((s) => s.tables);
}
