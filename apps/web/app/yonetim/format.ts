/** /yonetim ekranlarının ortak gösterim yardımcıları. Saat dilimi: Türkiye. */

// İstemci bileşenleri de bu dosyayı içe aktarır: core'dan yalnızca TİP ve saf
// alt yol (`@arilla/core/cost-truth`) alınır, sunucu kodu pakete girmez.
import type {
  AdminAction,
  AdminTargetType,
  AttentionState,
  PipelineStage,
  PipelineStageState,
  RunOutcome,
  RunOutcomeKind,
  Severity,
} from "@arilla/core";
import { type CostSummary, costState } from "@arilla/core/cost-truth";

const DATE_TIME = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

/** A statistic that may not be computed: "—", never 0. */
export function formatStat(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : formatCount(value);
}

export function formatDateTime(value: Date): string {
  return DATE_TIME.format(value);
}

export function formatCount(n: number): string {
  return n.toLocaleString("tr-TR");
}

/** `api_usage.cost_micros`: TRY'nin milyonda biri (tamsayı). */
export function formatCostMicros(micros: number): string {
  const lira = micros / 1_000_000;
  return `${lira.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
}

/**
 * Maliyetin dürüst gösterimi (karar 0051, core `costState`). Fiyatlanamayan
 * çağrılar (oran ya da kur tanımsız, fiyat kuralı olmayan model, kullanım
 * bilgisi gelmeyen deneme; karar 0082) 0 maliyetle yazılır; "0,00 TL" gerçek
 * harcama gibi görünmesin diye bu durumda tutar yerine "Hesaplanmadı" / "en
 * az" yazılır. Tutar her durumda tahminidir, sağlayıcı faturası değildir.
 */
export function formatCost(summary: CostSummary): { value: string; note: string | null } {
  const state = costState(summary);
  const unpriced = `${formatCount(summary.unpricedCalls)} çağrı fiyatlanmadı (oran, kur ya da kullanım bilgisi yok)`;
  if (state === "unpriced") return { value: "Hesaplanmadı", note: unpriced };
  if (state === "partial") {
    return { value: `en az ${formatCostMicros(summary.costMicros)}`, note: unpriced };
  }
  return { value: formatCostMicros(summary.costMicros), note: null };
}

/** Çağrı / önbellek / birim özeti; tutardan bağımsız, her zaman gerçek. */
export function formatUsage(summary: CostSummary): string {
  return `${formatCount(summary.calls)} çağrı · ${formatCount(summary.cacheHits)} önbellekten · ${formatCount(summary.units)} birim`;
}

const ATTENTION_LABELS: Record<AttentionState, string> = {
  stuck: "Takılı koşu (2 saattir sürüyor)",
  failed: "Son koşu başarısız",
  currency_unverified: "Para birimi doğrulanmadı (toplama reddedilir)",
  never_ran: "Hiç toplanmadı",
  stale: "Veri yenilenmedi (24 saatten eski)",
};

export function attentionLabel(state: AttentionState): string {
  return ATTENTION_LABELS[state];
}

/** Boru hattı aşaması: ad, kanıtın ne olduğu ve elle çalıştırma komutu (ops.md). */
export const PIPELINE_STAGE_INFO: Record<
  PipelineStage,
  { label: string; evidence: string; command: string | null }
> = {
  collect: {
    label: "Veri toplama",
    evidence: "son başarılı ya da kısmi toplama koşusu",
    command: "python -m collect.bootstrap",
  },
  resolve: {
    label: "Eşleştirme",
    evidence: "en yeni eşleştirme adayı (yalnızca yeni çiftler iz bırakır)",
    command: "python -m resolve",
  },
  prices: {
    label: "Fiyat özeti",
    evidence:
      "en yeni fiyat istatistiği; ürünün teklif sayısı ve en düşük fiyatı bununla yenilenir",
    command: "python -m similarity --prices",
  },
  enrich: {
    label: "Zenginleştirme (vektör)",
    evidence: "en yeni ürün/teklif embedding'i",
    command: "python -m enrich",
  },
  edges: {
    label: "Benzerlik kenarları",
    evidence: "en yeni benzerlik kenarı",
    command: "python -m similarity --edges",
  },
  link: {
    label: "Link çözümleme",
    evidence: "en son tamamlanan link isteği",
    command: null,
  },
};

const PIPELINE_STATE_LABELS: Record<PipelineStageState, string> = {
  ok: "güncel",
  behind: "geride olabilir",
  warning: "müdahale gerekli",
  none: "kanıt yok",
  unknown: "okunamadı",
};

export function pipelineStateLabel(state: PipelineStageState): string {
  return PIPELINE_STATE_LABELS[state];
}

const PIPELINE_REASON_LABELS: Record<string, string> = {
  stuck_runs: '2 saattir "sürüyor" kalan toplama koşusu var',
  stale_feed: "son başarılı toplama 24 saatten eski",
  link_stuck: "10 dakikadır işlenen link isteği var",
  link_queue_old: "10 dakikadan uzun bekleyen link isteği var",
};

export function pipelineReasonLabel(reason: string): string {
  return PIPELINE_REASON_LABELS[reason] ?? reason;
}

const STATUS_LABELS: Record<string, string> = {
  // ingest_run
  running: "sürüyor",
  success: "başarılı",
  partial: "kısmi",
  failed: "başarısız",
  // link_resolution_request
  queued: "kuyrukta",
  processing: "işleniyor",
  resolved: "çözüldü",
  // image_upload
  pending: "bekliyor",
  embedded: "işlendi",
  rejected_not_product: "ürün değil",
  rejected_moderation: "moderasyon reddi",
  // match_candidate
  auto_accepted: "otomatik kabul",
  accepted: "onaylandı",
  rejected: "reddedildi",
  // marketing_campaign (karar 0048)
  draft: "taslak",
  sending: "gönderiliyor",
  completed: "tamamlandı",
  partially_failed: "kısmen başarısız",
  cancelled: "iptal edildi",
  // form (karar 0058)
  published: "yayında",
  closed: "kapalı",
  // marketing_campaign_delivery: "sent" = sağlayıcı kabul etti, teslim değil
  sent: "sağlayıcıya verildi",
  skipped: "atlandı",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** `Record<AdminAction, …>`: denetime yeni eylem eklenince etiketi derlemede istenir (karar 0082). */
const ACTION_LABELS: Record<AdminAction, string> = {
  "matching.approve": "Eşleştirme onaylandı",
  "matching.reject": "Eşleştirme reddedildi",
  "lexicon.create": "Sözlük satırı eklendi",
  "lexicon.update": "Sözlük satırı düzenlendi",
  "lexicon.delete": "Sözlük satırı silindi",
  "search_rules.import": "Yerleşik kural seti taslağa alındı",
  "search_rules.save": "Kural taslağı düzenlendi",
  "search_rules.publish": "Kural seti yayınlandı",
  "search_rules.activate": "Kural seti sürümü etkinleştirildi",
  "search_rules.candidate": "Kural adayı karara bağlandı",
  "merchant.activate": "Mağaza açıldı",
  "merchant.deactivate": "Mağaza kapatıldı",
  "catalog_collection.start": "Katalog toplama başlatıldı",
  "catalog_collection.schedule_start": "Zamanlanmış katalog yenilemesi başlatıldı",
  "catalog_collection.close": "Katalog toplama kapatıldı",
  "catalog_collection.approve_download": "Katalog indirmesi onaylandı",
  "catalog_collection.presence": "Kaldırılma takibi işlendi",
  "catalog_collection.template_save": "Toplama şablonu kaydedildi",
  "catalog_collection.template_delete": "Toplama şablonu silindi",
  "users.lookup": "Kullanıcı arandı",
  "users.search": "Kullanıcı arandı (kısmi)",
  "users.view": "Kullanıcı ayrıntısı görüntülendi",
  "users.list": "Kullanıcı listesi görüntülendi",
  "users.view_tab": "Kullanıcı hassas sekmesi görüntülendi",
  "users.reveal_contact": "Tam iletişim bilgisi gösterildi",
  "users.role_change": "Rol değiştirildi",
  "marketing.campaign_create": "E-posta kampanyası oluşturuldu",
  "marketing.campaign_update": "E-posta kampanyası düzenlendi",
  "marketing.test_send": "Test e-postası gönderildi",
  "marketing.send_start": "E-posta kampanyası gönderimi başlatıldı",
  "marketing.campaign_cancel": "E-posta kampanyası iptal edildi",
  "forms.create": "Form oluşturuldu",
  "forms.update": "Form güncellendi",
  "forms.publish": "Form yayınlandı",
  "forms.close": "Form kapatıldı",
  "forms.results_view": "Form sonuçları görüntülendi",
  "messages.list_view": "Gelen kutusu görüntülendi",
  "chat_feedback.list_view": "AI geri bildirimleri görüntülendi",
  "chat_feedback.view": "AI geri bildirim ayrıntısı görüntülendi",
  "early_access.counter_set": "Erken erişim sayacı güncellendi",
  "security.access_denied": "Yetkisiz yönetim erişimi reddedildi",
  "security.admin_session_ended": "Yönetim oturumu sonlandırıldı",
  "sessions.revoke_all": "Tüm oturumlar kapatıldı",
  "sessions.revoke_own": "Kendi oturumunu kapatma",
  "trends.publish": "Trend yayınlandı",
  "trends.unpublish": "Trend yayından kaldırıldı",
  "trends.archive": "Trend arşivlendi",
  "trends.restore": "Trend arşivden taslağa alındı",
  "trends.feature": "Trend öne çıkarıldı",
  "trends.unfeature": "Trend öne çıkarılmaktan çıkarıldı",
  "trends.reorder": "Trend sırası değişti",
  "trends.create": "Koleksiyon oluşturuldu",
  "trends.update": "Koleksiyon ayrıntıları düzenlendi",
  "trends.curation": "Ürün seçimi yöntemi değişti (elle/otomatik)",
  "trends.products": "Koleksiyon ürünleri değişti",
  "trends.classify": "Koleksiyon kategori/temaları değişti",
  "trends.cover_upload": "Koleksiyon kapağı yüklendi",
  "trends.cover_settings": "Koleksiyon kapağı ayarları değişti",
  "trends.cover_clear": "Koleksiyon kapağı kaldırıldı",
  "trend_terms.create": "Trend terimi oluşturuldu",
  "trend_terms.update": "Trend teriminin etiketi değişti",
  "trend_terms.visibility": "Trend teriminin görünürlüğü değişti",
  "trend_terms.reorder": "Trend terimlerinin sırası değişti",
  "trend_terms.priority": "Tema tekilleştirme önceliği değişti",
  "trend_terms.description": "Tema açıklaması değişti",
  "trend_showcases.publish": "Vitrinin yayın durumu değişti",
  "trend_showcases.schedule": "Vitrinin yayın tarihleri değişti",
  "trend_showcases.archive": "Vitrin arşivlendi ya da arşivden çıkarıldı",
  "trend_showcases.members": "Vitrindeki koleksiyonlar değişti",
  "trend_showcases.order": "Vitrindeki koleksiyon sırası değişti",
  "trend_showcases.limit": "Görünen vitrin sınırı değişti",
  "messages.status_change": "Mesaj durumu değişti",
  "messages.priority_change": "Mesaj önceliği değişti",
  "league.report_decision": "Sorun bildirimi karara bağlandı",
  "league.feedback_award": "Geri bildirime puan verildi",
  "league.invite_block": "Davet durduruldu",
  "reports.generate": "Kullanım raporu üretildi",
  "reports.download": "Kullanım raporu indirildi",
  "data.build": "Veri seti üretildi",
  "data.export": "Veri seti dışa aktarımı",
  "data.export_cancel": "Veri seti dışa aktarımı iptal edildi",
  "data.export_download": "Veri seti dosyası indirildi",
  "data.accuracy_sample": "Doğruluk örneği çekildi",
  "data.accuracy_label": "Doğruluk etiketi girildi",
  "links.create": "Takip bağlantısı oluşturuldu",
  "links.update": "Takip bağlantısı düzenlendi",
  "links.activate": "Takip bağlantısı açıldı",
  "links.deactivate": "Takip bağlantısı kapatıldı",
  "email_settings.update": "E-posta ayarları değişti",
  "catalog_publish.limit_update": "Katalog yayın kotası değişti",
};

export function actionLabel(action: string): string {
  return (ACTION_LABELS as Record<string, string>)[action] ?? action;
}

/** Denetim hedef türleri; `Record<AdminTargetType, …>` eksik etiketi derlemede yakalar. */
export const TARGET_TYPE_LABELS: Record<AdminTargetType, string> = {
  match_candidate: "Eşleştirme adayı",
  lexicon: "Sözlük satırı",
  search_rule: "Kural taslağı",
  search_rule_set: "Kural seti sürümü",
  merchant: "Mağaza",
  app_user: "Hesap",
  marketing_campaign: "E-posta kampanyası",
  form: "Form / anket",
  feedback: "Gelen kutusu",
  chat_feedback: "AI geri bildirimi",
  early_access_counter: "Erken erişim sayacı",
  collection_run: "Katalog toplama kosusu",
  capability: "Yetenek",
  trend: "Trend",
  trend_term: "Trend terimi",
  data_build: "Veri seti sürümü",
  data_export: "Veri seti dışa aktarımı",
  admin_report: "Kullanım raporu",
  tracking_link: "Takip bağlantısı",
  email_settings: "E-posta ayarları",
  collection_template: "Toplama şablonu",
  mp_report: "Sorun bildirimi",
  referral: "Davet",
};

export function targetTypeLabel(targetType: string): string {
  return (TARGET_TYPE_LABELS as Record<string, string>)[targetType] ?? targetType;
}

export const ADMIN_ACTIONS = Object.keys(ACTION_LABELS);

export const REVIEW_REASON_LABELS: Record<string, string> = {
  not_same_product: "Farklı ürün",
  different_color: "Farklı renk",
  different_size: "Farklı boyut/hacim",
  bad_data: "Bozuk veri",
  other: "Diğer",
  superseded: "Başka aday onaylandı",
};

export function reviewReasonLabel(reason: string | null): string {
  return reason ? (REVIEW_REASON_LABELS[reason] ?? reason) : "Belirtilmedi";
}

/** Kuruş → "1.299,90 TL". Para asla float saklanmaz; yalnızca gösterim. */
export function formatKurus(kurus: number | null): string {
  if (kurus === null) return "—";
  const lira = Math.trunc(kurus / 100);
  const rest = Math.abs(kurus % 100);
  return `${lira.toLocaleString("tr-TR")}${rest ? `,${String(rest).padStart(2, "0")}` : ""} TL`;
}

/**
 * Küçük birim → kendi para birimiyle tutar: TRY "1.299,90 TL", diğerleri
 * "12,34 USD". TRY dışı tutar TL'ye çevrilmez ve TL gibi yazılmaz (karar 0113).
 */
export function formatMinor(minor: number | null, currency: string): string {
  if (currency === "TRY") return formatKurus(minor);
  if (minor === null) return "—";
  const whole = Math.trunc(minor / 100);
  const rest = Math.abs(minor % 100);
  return `${whole.toLocaleString("tr-TR")},${String(rest).padStart(2, "0")} ${currency}`;
}

/** Para birimi başına en düşük yurt dışı fiyat: "12,34 USD · 9,99 EUR"; yoksa "—". */
export function formatForeignPrices(
  prices: readonly { currency: string; minPrice: number }[],
): string {
  return prices.length > 0
    ? prices.map((price) => formatMinor(price.minPrice, price.currency)).join(" · ")
    : "—";
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1_000) return `${ms} ms`;
  if (ms < 60_000)
    return `${(ms / 1_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn`;
  return `${Math.round(ms / 60_000).toLocaleString("tr-TR")} dk`;
}

export function formatDateOrDash(value: Date | null): string {
  return value ? formatDateTime(value) : "—";
}

/** URL arama parametresinden pozitif tamsayı (imleç, sayfa, kimlik); değilse undefined. */
export function positiveInt(value: string | undefined): number | undefined {
  if (!value || !/^\d{1,15}$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

/** `?a=1&b=` → yalnızca dolu parametrelerle adres. */
export function hrefWith(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Sözlük türleri (`LEXICON_KINDS`) arayüzde Türkçe; değer olarak İngilizce kalır. */
const LEXICON_KIND_LABELS: Record<string, string> = {
  color: "Renk",
  category: "Kategori",
  brand: "Marka",
  size: "Beden / ölçü",
  material: "Malzeme",
  style: "Stil",
  synonym: "Eş anlamlı",
};

export function lexiconKindLabel(kind: string): string {
  return LEXICON_KIND_LABELS[kind] ?? kind;
}

const ROLE_LABELS: Record<string, string> = {
  user: "Kullanıcı",
  creator: "Creator",
  moderator: "Moderatör",
  admin: "Yönetici",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

/** `user_consent.kind` (CONSENT_KINDS). */
const CONSENT_KIND_LABELS: Record<string, string> = {
  browsing_history: "Gezinme geçmişi",
  marketing_email: "Pazarlama e-postası",
  personalization: "Kişiselleştirme",
  public_discovery: "Keşfet'te görünme",
  // 0037: çerez kategorileri ve aydınlatma metni kaydı (rıza değil)
  cookie_functional: "İşlevsel çerezler",
  cookie_analytics: "Analitik çerezler",
  cookie_marketing: "Pazarlama çerezleri",
  privacy_notice: "Aydınlatma metni gösterildi",
  adult_declaration: "18 yaş üstü beyanı",
  ai_chat: "Mobil yapay zekâ izni",
};

export function consentKindLabel(kind: string): string {
  return CONSENT_KIND_LABELS[kind] ?? kind;
}

/** Arama hakkı (0034/0047) - değerler veritabanındaki CHECK listeleriyle aynı. */
const SEARCH_OPERATION_LABELS: Record<string, string> = {
  visual_search: "Fotoğrafla arama",
  link_search: "Linkle arama",
};

const CHARGE_STATE_LABELS: Record<string, string> = {
  reserved: "Ayrıldı (sürüyor)",
  settled: "Kullanıldı",
  refunded: "İade edildi",
};

const LEDGER_REASON_LABELS: Record<string, string> = {
  search_charge: "Arama harcaması",
  search_refund: "Arama iadesi",
  referral_inviter: "Davet ödülü (davet eden)",
  referral_invitee: "Davet ödülü (davet edilen)",
  feedback_first: "İlk geri bildirim ödülü",
  admin_grant: "Yönetici tanımı",
  campaign: "Kampanya",
};

const REFUND_REASON_LABELS: Record<string, string> = {
  provider_error: "Sağlayıcı hatası",
  provider_unavailable: "Sağlayıcıya ulaşılamadı",
  internal_error: "İç hata",
  link_failed: "Link çözülemedi",
  link_stale: "Link isteği zaman aşımı",
  link_reused: "Önceki sonuç kullanıldı",
  queue_unavailable: "Kuyruğa ulaşılamadı",
};

const REFERRAL_STATUS_LABELS: Record<string, string> = {
  pending: "Beklemede (henüz kesinleşen arama yok)",
  qualified: "Geçerli",
};

export function searchOperationLabel(value: string): string {
  return SEARCH_OPERATION_LABELS[value] ?? value;
}

export function chargeStateLabel(value: string): string {
  return CHARGE_STATE_LABELS[value] ?? value;
}

export function ledgerReasonLabel(value: string): string {
  return LEDGER_REASON_LABELS[value] ?? value;
}

export function refundReasonLabel(value: string): string {
  return REFUND_REASON_LABELS[value] ?? value;
}

export function referralStatusLabel(value: string): string {
  return REFERRAL_STATUS_LABELS[value] ?? value;
}

/** İşaretli tam sayı: `+5`, `-1`. */
export function formatDelta(n: number): string {
  return n > 0 ? `+${formatCount(n)}` : `-${formatCount(Math.abs(n))}`;
}

/** Kampanya alıcı önizlemesi ve teslim sorunları (karar 0048). */
const MARKETING_REASON_LABELS: Record<string, string> = {
  no_email: "E-posta adresi yok",
  invalid_email: "Geçersiz e-posta adresi",
  unverified_email: "E-posta doğrulanmamış",
  no_consent: "Pazarlama izni hiç verilmemiş",
  consent_revoked: "Pazarlama izni geri alınmış",
  duplicate_email: "Aynı adres başka hesapta",
  // teslim
  not_eligible: "Gönderim anında uygun değildi",
  account_deleted: "Hesap silinmiş",
  cancelled: "Kampanya iptal edildi",
  invalid_recipient: "Alıcı adresi reddedildi",
  provider_rejected: "Sağlayıcı reddetti",
  temporary_error: "Geçici hata (denemeler tükendi)",
  configuration_error: "Yapılandırma hatası",
  unknown_outcome: "Sonuç belirsiz (yeniden denenmedi)",
  bulk_send_disabled: "Gerçek gönderim bu ortamda kapalı",
  switched_off: "Pazarlama gönderimi E-posta ayarlarında kapalı",
};

export function marketingReasonLabel(code: string): string {
  return MARKETING_REASON_LABELS[code] ?? code;
}

// ---------------------------------------------------------------------------
// Kullanıcı listesi ve ayrıntı sekmeleri (karar 0049)
// ---------------------------------------------------------------------------

const DATE_ONLY = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeZone: "Europe/Istanbul",
});

export function formatDate(value: Date): string {
  return DATE_ONLY.format(value);
}

/** NULL sayaç "bilinmiyor"dur, asla 0 değil. Başlangıç tarihi varsa eklenir. */
export function formatCounterSince(n: number | null, since: Date | null): string {
  if (n === null) return "Bilinmiyor";
  return since ? `${formatCount(n)} (${formatDate(since)} tarihinden beri)` : formatCount(n);
}

const SIGNUP_PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  apple: "Apple",
  phone: "Telefon",
  email: "E-posta bağlantısı",
};

export function signupProviderLabel(value: string | null): string {
  return value ? (SIGNUP_PROVIDER_LABELS[value] ?? value) : "Bilinmiyor";
}

/** Liste: analitik rızası (0049 §1b: açık / kapalı / kayıt yok). */
const LIST_ANALYTICS_LABELS: Record<string, string> = {
  accepted: "Açık",
  declined: "Kapalı",
  none: "Kayıt yok",
};

export function listAnalyticsLabel(value: string): string {
  return LIST_ANALYTICS_LABELS[value] ?? value;
}

/** Ayrıntı: türetilmiş rıza durumu. "Kayıt yok" asla "kabul" gibi gösterilmez. */
const CONSENT_STATUS_LABELS: Record<string, string> = {
  accepted: "Kabul",
  rejected: "Ret",
  revoked: "Geri alındı",
  unknown: "Kayıt yok",
};

export function consentStatusLabel(value: string): string {
  return CONSENT_STATUS_LABELS[value] ?? value;
}

const CONSENT_SOURCE_LABELS: Record<string, string> = {
  account_settings: "Hesap ayarları",
  cookie_banner: "Çerez bandı",
  cookie_sync: "Girişte çerezden aktarıldı",
  sign_in: "Giriş",
  unsubscribe_link: "Abonelikten çıkma bağlantısı",
};

export function consentSourceLabel(value: string | null): string {
  return value ? (CONSENT_SOURCE_LABELS[value] ?? value) : "Bilinmiyor";
}

const AUTH_EVENT_LABELS: Record<string, string> = {
  sign_up: "Kayıt",
  sign_in: "Giriş",
  sign_out: "Çıkış",
  session_revoked: "Oturum sonlandırıldı",
};

export function authEventLabel(value: string): string {
  return AUTH_EVENT_LABELS[value] ?? value;
}

const DEVICE_CLASS_LABELS: Record<string, string> = {
  mobile: "Mobil",
  tablet: "Tablet",
  desktop: "Masaüstü",
  other: "Diğer",
};

const BROWSER_FAMILY_LABELS: Record<string, string> = {
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  edge: "Edge",
  samsung: "Samsung Internet",
  opera: "Opera",
  other: "Diğer",
};

/** Kaba cihaz/tarayıcı/ülke: "Mobil · Safari · TR"; hiçbiri yoksa "Bilinmiyor". */
export function deviceContextLabel(context: {
  deviceClass: string | null;
  browserFamily: string | null;
  countryCode: string | null;
}): string {
  const parts = [
    context.deviceClass ? (DEVICE_CLASS_LABELS[context.deviceClass] ?? context.deviceClass) : null,
    context.browserFamily
      ? (BROWSER_FAMILY_LABELS[context.browserFamily] ?? context.browserFamily)
      : null,
    context.countryCode,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Bilinmiyor";
}

const ACTIVITY_KIND_LABELS: Record<string, string> = {
  search_submitted: "Metin araması",
  product_viewed: "Ürün görüntüleme",
  merchant_exit: "Mağazaya geçiş",
};

export function activityKindLabel(value: string): string {
  return ACTIVITY_KIND_LABELS[value] ?? value;
}

const CHANNEL_LABELS: Record<string, string> = {
  web: "Web",
  mcp: "MCP",
  extension: "Eklenti",
  api: "API",
  prefix_link: "Link öneki",
};

export function channelLabel(value: string): string {
  return CHANNEL_LABELS[value] ?? value;
}

const CLICK_SURFACE_LABELS: Record<string, string> = {
  search: "Arama",
  collection: "Koleksiyon",
  alert: "Alarm",
  compare: "Karşılaştırma",
};

export function clickSurfaceLabel(value: string | null): string {
  return value ? (CLICK_SURFACE_LABELS[value] ?? value) : "—";
}

const CONVERSION_STATUS_LABELS: Record<string, string> = {
  pending: "Beklemede",
  confirmed: "Onaylandı",
  cancelled: "İptal",
  paid: "Ödendi",
};

export function conversionStatusLabel(value: string): string {
  return CONVERSION_STATUS_LABELS[value] ?? value;
}

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: "Kritik",
  warning: "Uyarı",
  unknown: "Bilinmiyor",
  info: "Bilgi",
  healthy: "Sağlıklı",
};

export function severityLabel(severity: Severity): string {
  return SEVERITY_LABELS[severity];
}

// --- S2 search/dictionary ---

const SEARCH_FILTER_LABELS: Record<string, string> = {
  category: "Kategori",
  color: "Renk",
  price_min: "En düşük fiyat",
  price_max: "En yüksek fiyat",
  size: "Beden",
  brand_include: "Marka",
  brand_exclude: "Hariç marka",
};

/** Arama filtresi adı (`FilterPredicateName`) arayüzde Türkçe. */
export function searchFilterLabel(name: string): string {
  return SEARCH_FILTER_LABELS[name] ?? name;
}

/** Skor çarpanı: 3 ondalık, yoksa tire. */
export function formatFactor(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : value.toFixed(3);
}

const SEARCH_QUALITY_KIND_LABELS: Record<string, string> = {
  zero: "Sonuçsuz",
  fallback: "Yedek listeye düşen",
  unrecognized: "Tanınmayan kelimeli",
  frequent: "En sık",
};

export function searchQualityKindLabel(kind: string): string {
  return SEARCH_QUALITY_KIND_LABELS[kind] ?? kind;
}

/** Arama tanısı adresi (sorgu ön dolu; isteğe bağlı ürün sorgusu). */
export function diagnosticsHref(query: string, product?: string): string {
  return hrefWith("/yonetim/arama/tani", { q: query, urun: product });
}

// --- S1 matching/catalog ---
// Eşleştirme kanıtı ve katalog kalitesi (karar 0053).

const IDENTIFIER_STATE_LABELS: Record<string, string> = {
  equal: "Aynı",
  conflict: "Çatışıyor",
  different: "Farklı",
  missing: "Eksik",
};

export function identifierStateLabel(state: string): string {
  return IDENTIFIER_STATE_LABELS[state] ?? state;
}

const SIGNAL_TONE_LABELS: Record<string, string> = {
  supports: "Destekliyor",
  weakens: "Zayıflatıyor",
  neutral: "Bilgi",
};

export function signalToneLabel(tone: string): string {
  return SIGNAL_TONE_LABELS[tone] ?? tone;
}

const SCORE_POSITION_LABELS: Record<string, string> = {
  below_queue: "kuyruk eşiğinin altında",
  review_band: "insan onayı bandında",
  auto_band: "otomatik kabul bandında, ama kabule uygun değil",
};

export function scorePositionLabel(position: string): string {
  return SCORE_POSITION_LABELS[position] ?? position;
}

/** 0–1 skor, Türkçe ondalık: 0,84. */
export function formatScore(score: number): string {
  return score.toFixed(2).replace(".", ",");
}

// --- S3 ops/ux ---

const PIPELINE_REASON_LABELS_0055: Record<string, string> = {
  job_failed: "son iş koşusu başarısız",
  job_stuck: '2 saattir "sürüyor" kalan iş koşusu var',
  // Karar 0174
  job_blocked_upstream: "son koşu engellendi: önceki aşamanın çıktısı eksik",
  job_invalid_outcome: "son koşu geçersiz sonuç kaydetti",
};

// --- Karar 0174: iş sonucu (PR1b) ---

/** Sözleşmedeki altı sonuç (gösterimde durum sütununda yer alır). */
const JOB_OUTCOME_KINDS: ReadonlySet<RunOutcomeKind> = new Set([
  "completed",
  "no_input",
  "skipped_locked",
  "partial",
  "failed",
  "blocked_upstream",
]);

const JOB_OUTCOME_LABELS: Record<Exclude<RunOutcomeKind, "legacy">, string> = {
  completed: "tamamlandı",
  no_input: "çalıştı — uygun girdi bulunamadı",
  skipped_locked: "atlandı — başka koşu sürüyordu",
  partial: "kısmi — öğe hataları var",
  failed: "başarısız",
  blocked_upstream: "engellendi — önceki aşamanın çıktısı eksik",
  invalid: "geçersiz sonuç kaydı",
  running: "sürüyor",
};

/** Eski biçim kaydın (outcome yok) notu: arıza değildir. */
export const LEGACY_OUTCOME_NOTE = "Sonuç kaydı yok";

/**
 * Koşunun sonuç etiketi. Eski biçimde `status` etiketi (karar 0055 davranışı);
 * not ayrıca `LEGACY_OUTCOME_NOTE` ile gösterilir.
 */
export function jobOutcomeLabel(outcome: RunOutcome, status: string): string {
  return outcome.kind === "legacy" ? statusLabel(status) : JOB_OUTCOME_LABELS[outcome.kind];
}

const JOB_OUTCOME_REASON_LABELS: Record<string, string> = {
  no_eligible_offers: "işlenecek uygun teklif yok",
  no_eligible_products: "bağlı aktif teklifi olan ürün yok",
  lock_busy: "eşleştirme kilidi başka koşuda",
  offer_errors: "teklif bazlı hatalar",
  exception: "işlenmeyen hata",
  invalid_outcome: "iş geçersiz sonuç adı verdi",
  no_embeddings: "vektör (embedding) yok",
};

/** Doğrulanmış çıktı sayacı olan aşamalar (core `OUTPUT_COUNTERS`). */
const STAGES_WITH_OUTPUT: ReadonlySet<PipelineStage> = new Set(["resolve", "prices", "edges"]);

/**
 * Boru hattı aşamasının son koşu sonucu ve son çıktısı: "son koşu: tamamlandı ·
 * son çıktı: 08.11.2026 02:31". Çıktı sayacı olmayan aşamada son çıktı yazılmaz.
 */
export function pipelineOutcomeText(
  stage: PipelineStage,
  kind: RunOutcomeKind,
  lastProducedAt: Date | null,
): string {
  const run = kind === "legacy" ? LEGACY_OUTCOME_NOTE : JOB_OUTCOME_LABELS[kind];
  const head = `son koşu: ${run}`;
  if (!STAGES_WITH_OUTPUT.has(stage)) return head;
  return `${head} · son çıktı: ${lastProducedAt ? formatDateTime(lastProducedAt) : "kanıt yok"}`;
}

/** Sonuç gerekçesi; bilinmeyen kod olduğu gibi (biçimi core'da doğrulandı). */
export function jobOutcomeReasonLabel(reason: string | null): string | null {
  return reason ? (JOB_OUTCOME_REASON_LABELS[reason] ?? reason) : null;
}

/** Boru hattı nedeni; 0055 nedenleri dahil (`pipelineReasonLabel`'a düşer). */
export function pipelineReasonText(reason: string): string {
  return PIPELINE_REASON_LABELS_0055[reason] ?? pipelineReasonLabel(reason);
}

/** "son çalıştı" (`job_run`) ya da "son kanıt" (verinin zamanı). */
export function pipelineSourceLabel(source: "job_run" | "data"): string {
  return source === "job_run" ? "son çalıştı (iş koşusu)" : "son kanıt (veri zamanı)";
}

const JOB_TRIGGER_LABELS: Record<string, string> = {
  manual: "elle",
  cron: "zamanlayıcı",
  worker: "işçi",
};

export function jobTriggerLabel(trigger: string): string {
  return JOB_TRIGGER_LABELS[trigger] ?? trigger;
}

/**
 * `job_run.detail` (düz sayılar) → "anahtar 12 · diğer 3"; boşsa "—". Sonuç
 * geçerliyse `outcome`/`reason` durum sütununda gösterildiği için burada
 * tekrarlanmaz; bozuk sonuçta ham değer teşhis için kalır.
 */
export function formatJobDetail(detail: Record<string, unknown>, outcome?: RunOutcome): string {
  const shown = outcome && JOB_OUTCOME_KINDS.has(outcome.kind);
  const parts = Object.entries(detail)
    .filter(([key]) => !(shown && (key === "outcome" || key === "reason")))
    .filter(([, value]) => ["number", "boolean", "string"].includes(typeof value))
    .slice(0, 12)
    .map(
      ([key, value]) => `${key} ${typeof value === "number" ? formatCount(value) : String(value)}`,
    );
  return parts.length > 0 ? parts.join(" · ") : "—";
}

/** `datetime-local` alanı için Türkiye saatiyle `YYYY-MM-DDTHH:mm` (UTC+3, DST yok). */
export function toDateTimeLocalValue(date: Date | null): string {
  if (!date) return "";
  return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

/* ---- Karar 0085: analitik merkez etiketleri ---- */

const PERCENT_FORMAT = new Intl.NumberFormat("tr-TR", {
  style: "percent",
  maximumFractionDigits: 1,
});

/** Pay/payda yüzdesi; payda 0 ise "—" (0/0 oran uydurulmaz). */
export function formatPercent(part: number, whole: number): string {
  return whole > 0 ? PERCENT_FORMAT.format(part / whole) : "—";
}

const INTERPRETATION_STATUS_LABELS: Record<string, string> = {
  accepted: "Kabul edildi",
  empty: "Niyet bulunamadı",
  invalid: "Geçersiz çıktı",
};

export function interpretationStatusLabel(value: string): string {
  return INTERPRETATION_STATUS_LABELS[value] ?? value;
}

const CHAT_KIND_LABELS: Record<string, string> = {
  clarify: "Netleştirme sorusu",
  search: "Arama yanıtı",
  notice: "Bilgi / sınır mesajı",
};

export function chatKindLabel(value: string): string {
  return CHAT_KIND_LABELS[value] ?? value;
}

const AFFILIATE_STATUS_LABELS: Record<string, string> = {
  none: "Yok",
  pending: "Bekliyor",
  active: "Etkin",
  suspended: "Askıda",
};

export function affiliateStatusLabel(value: string): string {
  return AFFILIATE_STATUS_LABELS[value] ?? value;
}

const MATCH_METHOD_LABELS: Record<string, string> = {
  gtin: "GTIN",
  mpn: "MPN",
  text: "Metin",
  image: "Görsel",
  hybrid: "Karma",
};

export function matchMethodLabel(value: string): string {
  return MATCH_METHOD_LABELS[value] ?? value;
}

const IMAGE_STATUS_LABELS: Record<string, string> = {
  active: "Etkin",
  removed: "Kaynaktan kalktı",
  broken: "Kırık",
};

export function imageStatusLabel(value: string): string {
  return IMAGE_STATUS_LABELS[value] ?? value;
}

/* ---- Karar 0086: yönetim etiketleri ---- */

const TREND_STATUS_LABELS: Record<string, string> = {
  draft: "Taslak",
  published: "Yayında",
  archived: "Arşiv",
};

export function trendStatusLabel(value: string): string {
  return TREND_STATUS_LABELS[value] ?? value;
}

const TREND_WINDOW_LABELS: Record<string, string> = {
  none: "Pencere yok",
  upcoming: "Başlamadı",
  open: "Açık",
  ended: "Bitti",
};

export function trendWindowLabel(value: string): string {
  return TREND_WINDOW_LABELS[value] ?? value;
}

/** Karar 0149: bağların sahibi. */
const TREND_CURATION_LABELS: Record<string, string> = {
  manual: "Elle seçilmiş",
  auto: "Otomatik",
};

export function trendCurationLabel(value: string): string {
  return TREND_CURATION_LABELS[value] ?? value;
}

const TREND_CATEGORY_LABELS: Record<string, string> = {
  moda: "Moda",
  guzellik: "Güzellik",
  "ev-yasam": "Ev & Yaşam",
  ogrenci: "Öğrenci",
  genel: "Genel",
};

export function trendCategoryLabel(value: string): string {
  return TREND_CATEGORY_LABELS[value] ?? value;
}

const TREND_TYPE_LABELS: Record<string, string> = {
  evergreen: "Kalıcı",
  seasonal: "Sezonluk",
  campaign: "Kampanya",
};

export function trendTypeLabel(value: string): string {
  return TREND_TYPE_LABELS[value] ?? value;
}

/** Karar 0149: ürün kartı uyarıları (veri tazeliği/tutarlılığı; orijinallik iddiası değil). */
const TREND_PRODUCT_WARNING_LABELS: Record<string, string> = {
  not_published: "Yayında değil",
  missing_image: "Görsel yok",
  no_try_price: "TL fiyatı yok",
  out_of_stock: "Stokta değil",
  stale_price: "Fiyat 7 günden eski",
  stale_offer: "Teklif 7 gündür görülmedi",
  thin_price_history: "Fiyat geçmişi tek gözlem",
  price_spread: "Mağazalar arası fiyat farkı çok büyük",
  no_affiliate: "Affiliate bağlantısı yok",
};

export function trendProductWarningLabel(value: string): string {
  return TREND_PRODUCT_WARNING_LABELS[value] ?? value;
}

const INBOX_STATUS_LABELS: Record<string, string> = {
  new: "Yeni",
  reviewing: "İnceleniyor",
  planned: "Planlandı",
  resolved: "Çözüldü",
  rejected: "Reddedildi",
};

export function inboxStatusLabel(value: string): string {
  return INBOX_STATUS_LABELS[value] ?? value;
}

const INBOX_PRIORITY_LABELS: Record<string, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  none: "Atanmamış",
};

export function inboxPriorityLabel(value: string | null): string {
  return INBOX_PRIORITY_LABELS[value ?? "none"] ?? value ?? "Atanmamış";
}

const CONFIG_STATE_LABELS: Record<string, string> = {
  set: "Tanımlı",
  default: "Varsayılan",
  missing: "Tanımsız",
  invalid: "Geçersiz",
  unknown: "Bilinmiyor",
  code: "Kod sabiti",
};

export function configStateLabel(value: string): string {
  return CONFIG_STATE_LABELS[value] ?? value;
}

const CONFIG_GROUP_LABELS: Record<string, string> = {
  product: "Ürün ve erişim",
  ai: "AI ve arama",
  analytics: "Trafik ölçümü (GA4)",
  email: "E-posta",
  auth: "Kimlik",
  infrastructure: "Altyapı",
  runtime: "Çalışma ortamı",
};

export function configGroupLabel(value: string): string {
  return CONFIG_GROUP_LABELS[value] ?? value;
}

const QUOTA_POOL_LABELS: Record<string, string> = {
  search_rights: "Arama hakkı (fotoğraf/link)",
  chat_message: "Sohbet mesajı",
  realtime_interpretation_user: "Anlık yorum (girişli)",
  realtime_interpretation_anonymous: "Anlık yorum (anonim)",
};

export function quotaPoolLabel(value: string): string {
  return QUOTA_POOL_LABELS[value] ?? value;
}

/* ---- Karar 0087: trafik (GA4) ---- */

const TRAFFIC_ERROR_LABELS: Record<string, string> = {
  auth: "GA4 kimlik doğrulaması başarısız (servis hesabı anahtarı geçersiz ya da iptal edilmiş).",
  identity_unavailable:
    "Çalışma ortamı kimlik belirteci (OIDC) sağlamadı; bu ortamda federe kip desteklenmiyor, anahtar kipine geçin.",
  federation_rejected:
    "Google federe kimliği reddetti (sağlayıcı, audience ya da yalnızca production koşulu).",
  impersonation_denied:
    "Federe kimliğin servis hesabını kullanma izni yok (Workload Identity User rolü).",
  permission:
    "Servis hesabının bu GA4 mülküne erişimi yok (mülkte Görüntüleyici olarak eklenmeli).",
  quota: "GA4 Data API kotası doldu; bir süre sonra yeniden denenir.",
  quota_guard: "GA4 kotası koruma eşiğinin altında; yeni istek atılmadı.",
  timeout: "GA4 yanıt vermedi (zaman aşımı).",
  network: "GA4'e bağlanılamadı.",
  upstream: "GA4 geçici bir sunucu hatası döndürdü.",
  bad_request: "GA4 isteği reddetti (rapor tanımı ya da mülk kimliği).",
  invalid_response: "GA4 yanıtı beklenen biçimde değil.",
};

export function trafficErrorLabel(code: string): string {
  return TRAFFIC_ERROR_LABELS[code] ?? "GA4 verisi alınamadı.";
}

const MONTHS_SHORT = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];

/** GA4 kova anahtarı → kısa etiket (`20261009` → "9 Eki", `202641` → "41. hafta", `202610` → "Eki 2026"). */
export function trafficBucketLabel(key: string, granularity: string): string {
  if (granularity === "gun" && /^\d{8}$/.test(key)) {
    return `${Number(key.slice(6, 8))} ${MONTHS_SHORT[Number(key.slice(4, 6)) - 1] ?? ""}`;
  }
  if (granularity === "hafta" && /^\d{6}$/.test(key)) return `${Number(key.slice(4))}. hafta`;
  if (granularity === "ay" && /^\d{6}$/.test(key)) {
    return `${MONTHS_SHORT[Number(key.slice(4, 6)) - 1] ?? ""} ${key.slice(0, 4)}`;
  }
  return key;
}

/** Önceki döneme göre değişim; önceki 0 ise null (sonsuz yüzde gösterilmez). */
export function trafficDelta(current: number, previous: number): string | null {
  if (previous <= 0) return null;
  const change = (current - previous) / previous;
  const sign = change > 0 ? "+" : change < 0 ? "−" : "±";
  return `${sign}${new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 }).format(Math.abs(change))}`;
}

const ACQUISITION_CHANNEL_LABELS: Record<string, string> = {
  Direct: "Doğrudan",
  "Organic Search": "Organik arama",
  "Paid Search": "Ücretli arama",
  "Organic Social": "Organik sosyal",
  "Paid Social": "Ücretli sosyal",
  Referral: "Yönlendiren site",
  Email: "E-posta",
  Affiliates: "Ortaklık",
  Display: "Görüntülü reklam",
  "Organic Video": "Organik video",
  "Paid Video": "Ücretli video",
  "Organic Shopping": "Organik alışveriş",
  "Paid Shopping": "Ücretli alışveriş",
  "Cross-network": "Ağlar arası",
  Unassigned: "Atanmamış",
};

/** GA4 varsayılan kanal grubu → Türkçe (bilinmeyen aynen). */
export function acquisitionChannelLabel(value: string): string {
  return ACQUISITION_CHANNEL_LABELS[value] ?? value;
}

const DEVICE_LABELS: Record<string, string> = {
  desktop: "Masaüstü",
  laptop: "Dizüstü",
  mobile: "Mobil",
  tablet: "Tablet",
  "smart tv": "Akıllı TV",
};

export function deviceLabel(value: string): string {
  return DEVICE_LABELS[value] ?? value;
}

/** 0..1 oranı yüzde olarak yazar (ör. 0,873 -> "%87,3"). */
export function formatRatio(value: number): string {
  return `%${(value * 100).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

const AI_PROVIDER_LABELS: Record<string, string> = {
  gemini: "Gemini",
  jina: "Jina",
  other: "Diğer",
};

export function aiProviderLabel(value: string): string {
  return AI_PROVIDER_LABELS[value] ?? value;
}

const AI_ERROR_CLASS_LABELS: Record<string, string> = {
  timeout: "Zaman aşımı",
  rate_limited: "Hız sınırı",
  quota: "Kota",
  auth: "Kimlik doğrulama",
  bad_request: "Geçersiz istek",
  schema_invalid: "Şema dışı çıktı",
  safety_blocked: "Güvenlik engeli",
  empty_output: "Boş ya da yarım çıktı",
  server_error: "Sağlayıcı hatası",
  network: "Ağ hatası",
  unknown: "Sınıflanamadı",
};

export function aiErrorClassLabel(value: string): string {
  return AI_ERROR_CLASS_LABELS[value] ?? value;
}

const EVAL_FAILURE_LABELS: Record<string, string> = {
  wrong_action: "Yanlış eylem",
  false_match: "Yanlış eşleştirme",
  missed_match: "Kaçan eşleştirme",
  zero_result: "Sıfır sonuç",
  low_rank: "Düşük sıra",
};

export function evalFailureClassLabel(value: string): string {
  return EVAL_FAILURE_LABELS[value] ?? value;
}

/** Katalog toplama izin dayanagi (0117, 0118). Bildirilen izin, incelenmis belge DEGILDIR. */
export function formatPermissionBasis(basis: string): string {
  switch (basis) {
    case "verbal_reported":
      return "kullanıcının bildirdiği sözlü izin";
    case "written_email_reported":
      return "kullanıcının bildirdiği yazılı (e-posta) izin";
    case "declared_extended":
      return "kullanıcının bildirdiği genişletilmiş kapsam";
    case "written_agreement":
      return "yazılı sözleşme";
    case "public_feed":
      return "herkese açık besleme";
    default:
      return basis;
  }
}

/** Bilinen kamu yolları (ölçüm yolu arındırılmıştır; bkz. `sanitizePagePath`). */
const PAGE_NAMES: Record<string, string> = {
  "/": "Ana sayfa",
  "/(diger)": "Diğer sayfalar",
  "/affiliate-aciklamasi": "Gelir ortaklığı açıklaması",
  "/alarmlar": "Alarmlar",
  "/blog": "Blog",
  "/cerez": "Çerez politikası",
  "/destek": "Destek",
  "/firsatlar": "Fırsatlar",
  "/fiyati-dusenler": "Fiyatı düşenler",
  "/gecmis": "Geçmiş",
  "/geri-bildirim": "Geri bildirim",
  "/giris": "Giriş",
  "/gizlilik": "Gizlilik",
  "/hakkinda": "Hakkında",
  "/hesap": "Hesabım",
  "/hesap-silme": "Hesap silme",
  "/hesap/gizlilik": "Gizlilik ayarları",
  "/icerik-ureticileri": "İçerik üreticileri",
  "/iletisim": "İletişim",
  "/kaydettiklerim": "Kaydettiklerim",
  "/kesfet": "Keşfet",
  "/kosullar": "Kullanım koşulları",
  "/kvkk-aydinlatma": "KVKK aydınlatma metni",
  "/markalar-icin": "Markalar için",
  "/nasil-calisir": "Nasıl çalışır",
  "/ortakliklar": "Ortaklıklar",
  "/sirket-bilgileri": "Şirket bilgileri",
  "/sohbet": "Sohbet ve arama",
  "/sohbet/[id]": "Sohbet konuşması",
  "/sohbet/yeni": "Yeni sohbet",
  "/sss": "Sık sorulan sorular",
  "/trendler": "Trendler",
};

const PAGE_PREFIX_NAMES: readonly (readonly [string, string])[] = [
  ["/urun/", "Ürün sayfası"],
  ["/blog/", "Blog yazısı"],
  ["/trendler/", "Trend sayfası"],
  ["/anket/", "Anket"],
  ["/fiyati-dusenler/", "Fiyatı düşenler kategorisi"],
];

/** Yolun Türkçe sayfa adı; bilinmiyorsa `null` (yol olduğu gibi gösterilir). */
export function pageName(path: string): string | null {
  return (
    PAGE_NAMES[path] ?? PAGE_PREFIX_NAMES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null
  );
}

const REGION_NAMES = new Intl.DisplayNames(["tr"], { type: "region", fallback: "none" });
let englishRegionCodes: Map<string, string> | null = null;

/** GA4 ülkeyi İngilizce adla verir: adın ISO koduna dönüşü `Intl`'den kurulur, elle liste yoktur. */
function regionCodeOf(name: string): string | undefined {
  if (!englishRegionCodes) {
    const english = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    englishRegionCodes = new Map([["Turkey", "TR"]]);
    for (const first of letters) {
      for (const second of letters) {
        const label = english.of(first + second);
        if (label && !englishRegionCodes.has(label)) englishRegionCodes.set(label, first + second);
      }
    }
  }
  return englishRegionCodes.get(name);
}

/** ISO kodu ya da İngilizce ülke adı → Türkçe ad; tanınmayan değer aynen. */
export function countryLabel(value: string): string {
  const code = /^[A-Z]{2}$/.test(value) ? value : regionCodeOf(value);
  return (code && REGION_NAMES.of(code)) || value;
}
