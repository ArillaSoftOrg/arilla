# Migration'lar

`docs/schema.sql` referans belgedir, calistirilmaz. Gercek semayi bu klasordeki
migration'lar olusturur.

## Kurallar

- Dosya adi: `NNNN_kisa_ad.sql`, sirali.
- Ilk satir `-- kind: schema|data|grant|concurrent`. Buyuk tabloya indeks
  `-- kind: concurrent` dosyasiyla eklenir/kaldirilir: islem disi, yalnizca
  `CREATE INDEX CONCURRENTLY IF NOT EXISTS` / `DROP INDEX CONCURRENTLY IF EXISTS`;
  calistirici yarim kalmis gecersiz indeksi kaldirip yeniden kurar (karar 0125).
- **Geriye uyumlu yazilir.** Once kolon eklenir, kod dagitilir, sonra eski
  kolon kaldirilir. Tek adimda kolon silen migration reddedilir.
- Semanin tek sahibi `packages/db`. Python tarafi okur ve yazar, migration
  uretmez.
- Her migration staging'de calismadan production'a gitmez.
- `docs/schema.sql` her migration'dan sonra guncellenir; ikisi ayrisirsa
  referans belge yalan soyler.

## Sira

| Dosya | Icerik |
| --- | --- |
| `0001_extensions.sql` | vector, pg_trgm, uuid-ossp |
| `0002_catalog.sql` | merchant, brand, category, product, product_slug_history, offer, offer_variant, variant_stock_event |
| `0003_price_history.sql` | price_point (partitioned + default), product_price_stats |
| `0004_semantic.sql` | embedding, match_candidate, similarity_edge, generated_content |
| `0005_auth.sql` | app_user, auth_token, session |
| `0006_creator.sql` | creator, creator_affiliate_account, collection, collection_item, follow, saved_item, alert |
| `0007_attribution.sql` | click, conversion, api_usage, ingest_run |
| `0008_search.sql` | query_resolution, lexicon |
| `0009_discovery.sql` | product_view, user_size_profile, user_consent, trend_snapshot, public_find, discovery_slot |
| `0010_append_only_grants.sql` | arilla_app rolu, GRANT/REVOKE, append-only yetkileri |
| `0011_click_result_position.sql` | click.source_similarity_kind, click.result_position |
| `0013_user_intake.sql` | image_upload, link_resolution_request (D4: görsel arama, kök catch-all link çözümleme) |
| `0014_polymorphic_integrity.sql` | embedding/generated_content polimorfik `target_id` icin silme yonu trigger'lari (0020) |
| `0015_polymorphic_trigger_comments.sql` | 0014 trigger fonksiyonlarina `COMMENT ON` ile yetki notu (0021) |
| `0016_category_expansion.sql` | `category.slug` UNIQUE kisiti (eksik kalmisti) + 8 yeni ana kategori + kozmetik→saglik-kozmetik yeniden ebeveynleme (0023) |
| `0017_offer_variant_sku_and_shopify_source.sql` | `offer_variant.sku` kolonu + `merchant.source_type` CHECK'ine `'shopify'` eklendi (0024 — Shopify connector'i renk/beden/SKU'yu destekliyor) |
| `0018_merchant_shopify_discovery.sql` | brand-discovery/endpoint-verification zincirinden 19 merchant kaydi, `is_active = FALSE` (0023; `source_type`/`feed_config.mapping` 0024 icin yerinde guncellendi — para birimi hala dogrulanmadigi icin `is_active` FALSE kaldi). 0017'den SONRA calismali: source_type='shopify' 0017'nin genislettigi CHECK'e bagli. |
| `0019_product_title_fold_trgm.sql` | Katlanmis (Turkce+ASCII) `product.title` uzerinde trigram GIN indeksi; metin aramasinin aday kapisi icin (0029). Yalnizca ekleme. |
| `0020_lexicon_synonym_kind.sql` | `lexicon.kind` CHECK'ine `'synonym'` + gercek katalog bosluklarindan baslangic esanlam seti (0029). Genisletici. |
| `0021_shopify_currency_verified.sql` | 0018'in 18 merchant'ina `feed_config.currency = "TRY"`, `currency_verified = true` (0031; kanit `services/ingest/bootstrap/currency_verification_20260926.json`). Yalnizca veri; `is_active` DEGISMEZ, `turkish-finds` (PHP) dokunulmaz. Beklenmeyen durumda RAISE EXCEPTION ile durur. |
| `0022_link_search_signals.sql` | `link_resolution_request`: `normalized_url` (onbellek anahtari) + `source` (sayfa sinyalleri) + `error_code` + `image_embedding_id` + kismi indeks (0035). Yalnizca ekleme. |
| `0023_offer_variant_gtin.sql` | `offer_variant.gtin` + `gtin_source` + kismi indeks: varyant duzeyinde barkod (0036). Yalnizca ekleme. |
| `0024_oauth_identity.sql` | `user_identity`: Google OAuth `sub` kimligini mevcut `app_user`/`session` modeline baglar; OAuth token'lari saklanmaz. |
| `0025_apple_phone_identity.sql` | `user_identity.provider`a `apple` + `phone`; `app_user.email` NULL olabilir; `phone_login_code` (HMAC kod, TTL, `consumed_at`, deneme sayisi). Geriye uyumlu. |
| `0026_variant_price_event.sql` | `variant_price_event` (append-only): cok boyutlu tekliflerde boyut bazli fiyat gecmisi, yalnizca degisimde yazilir (0037). Yalnizca ekleme. |
| `0027_admin_audit_event.sql` | `admin_audit_event` (append-only): `/yonetim` mutasyonlarinin denetim izi — aktor, eylem, hedef, izinli alanlarla once/sonra (0039). Yalnizca ekleme. |
| `0028_match_review_reason_and_explain.sql` | `match_candidate.review_reason` (CHECK'li red nedeni) + `explain` JSONB (resolver skor aciklamasi) + `reviewed_by` FK (NOT VALID, sonra VALIDATE) (0041). Yalnizca ekleme. |
| `0029_link_resolution_request_created_idx.sql` | `link_resolution_request (created_at DESC, id DESC)` indeksi: `/yonetim/arama/link` listesi tam tarama yerine indeksle okur (EXPLAIN kaniti migration icinde) (0041). Yalnizca ekleme. |
| `0030_auth_cleanup_indexes.sql` | `auth_token (expires_at)` + `phone_login_code (expires_at)` indeksleri: suresi dolmus giris kayitlarinin gunluk temizligi. Yalnizca ekleme. |
| `0031_early_access.sql` | `early_access` (PK `user_id`, `status` yalnizca `pending`): lansman oncesi erken erisim listesi; giriste idempotent yazilir. Yalnizca ekleme. |
| `0032_feedback.sql` | `feedback`: `/geri-bildirim` formu; nullable `user_id` FK (CASCADE), kategori/oncelik/durum/kaynak CHECK'leri, kaynak-kullanici tutarlilik kisiti (0045). Yalnizca ekleme. |
| `0034_search_entitlement.sql` | Arama hakki (0047): `ai_quota_day` (gunluk hak, `(user_id, day)`), `bonus_account` (bakiye >= 0), `ai_search_charge` (reserved/settled/refunded, kullanici basina tek `reserved`), `referral`, append-only `bonus_ledger` (benzersiz `idempotency_key`) + `app_user.referral_code`. 0032 (geri bildirim, 0045) ve 0033 (pazarlama e-postasi, 0046) acik dallara ayrildi; sira bosluklu kalabilir, calistirici dosya adina gore uygulanmamislari uygular. Yalnizca ekleme. |
| `0035_marketing_campaign.sql` | Pazarlama e-postasi kampanyalari (0048): `marketing_campaign` (draft/sending/completed/partially_failed/failed/cancelled, icerik ve test surumu) + `marketing_campaign_delivery` (alici basina tek satir: UNIQUE `(campaign_id, user_id)`, adres SAKLANMAZ, iptal token'i yalnizca SHA-256 ozeti). `user_consent` icin `marketing_email` son-satir indeksi, `app_user (lower(email))` indeksi. arilla_app iki tabloda DELETE/TRUNCATE yapamaz. 0032/0033 acik dallara ayrildi. Yalnizca ekleme. |
| `0036_user_activity.sql` | Kullanici aktivitesi (0049): `auth_event` (sign_up/sign_in/sign_out/session_revoked; hesap basina tek `sign_up` kismi UNIQUE; IP/UA/token yok), `user_activity_event` (rizali analitik: search_submitted/product_viewed/merchant_exit; tipli kolonlar + tur basina bicim CHECK'i, JSON yok), `user_activity_summary` (kullanici basina tek satir; NULL sayac = bilinmiyor), `session`'a kaba `device_class`/`browser_family`/`country_code`, `app_user (created_at DESC, id DESC)` indeksi. arilla_app iki olay tablosunda UPDATE/TRUNCATE yapamaz (yalnizca `query_norm` kolonunda UPDATE); saklama suresi icin DELETE yapabilir. Backfill yok. Yalnizca ekleme. |
| `0037_user_consent_categories.sql` | `user_consent` genisletmesi (0049 §6): `kind` CHECK'ine `cookie_functional`/`cookie_analytics`/`cookie_marketing`/`privacy_notice` (riza degil, aydinlatma surumu kaydi), nullable `source` ve `text_version` (eski satirlar NULL = "surumsuz kayit", gecerli), `(user_id, kind, granted_at DESC, id DESC)` indeksi. Yetkiler degismez, veri tasinmaz. Yalnizca genisletme. |
| `0038_user_search_fold_trgm.sql` | Yonetim kullanici aramasi icin katlanmis `app_user.display_name`/`email` ve `user_identity.email`/`display_name` trigram GIN indeksleri (0049 §1a). 200 bin kullanicida seyrek terim 778 ms -> 6 ms (EXPLAIN kaniti migration icinde). Yalnizca ekleme. |
| `0039_admin_security_hardening.sql` | Guvenlik sertlestirme (0050): `app_user.role` degisikligi icin denetim tetikleyicisi (`app_user_role_change_audit` → `admin_audit_event` `users.role_change`, aktor `arilla.audit_*` ayarlarindan, `after.dbRole`) + mevcut yetkili hesaplar icin bir kez backfill. `admin_audit_event.actor_user_id` NULL olabilir ve `match_candidate.reviewed_by` ile birlikte FK `ON DELETE SET NULL` (rolu dusurulmus hesap silinebilir, denetim satiri kalir). Kolon silinmez; geriye uyumlu. |
| `0040_search_query_day.sql` | Arama kalitesi gunluk ozeti (0052): `(day, query_norm)` basina tek satir (arama, sonucsuz, yedek liste, netlestirme sayaci, son sonuc sayisi, taninmayan kelimeler <= 8). Kullanici/oturum/IP YOK; 90 gun saklanir. Yalnizca ekleme. |
| `0041_job_run.sql` | Operasyonel is kosusu gecmisi (0052): is adi, tetik (manual/cron/worker), durum, sure, kucuk `detail` (<= 4 KB), kisa sirsiz `error_summary`. Denetim/analitik/log degil; 180 gun saklanir. `(job, started_at DESC)` indeksi. Yalnizca ekleme. |
| `0042_revoke_data_api_access.sql` | Supabase Data API kapatma (0057): `public` semadaki tum tablo/sequence'larda ve migration rolunun fonksiyonlarinda `anon`/`authenticated` yetkileri geri alinir; migration rolunun varsayilan yetkileri bu rollere vermez. Roller yoksa (yerel/CI) hicbir sey yapmaz; tekrar calistirilabilir. 0040/0041 (yonetim) ve 0038 (kullanici arama) acik dallara ayrildi. Yetki degisikligi, sema degismez. |
| `0043_forms.sql` | Form / anket merkezi (0058): `form` (draft/published/closed, kitle, tur, tek/cok yanit), `form_question`, `form_question_option`, `form_response` (tek yanitli formda kismi UNIQUE: kullanici basina bir yanit), `form_answer` (secenek ya da metin), `form_skip` ("Simdilik gec"). Yayinda en fazla bir onboarding formu (kismi UNIQUE). Ilk onboarding formu (`seni-taniyalim`) veri olarak eklenir, tekrar calistirilabilir. Hesap silinince yanitlar silinir. Yalnizca ekleme. |
| `0044_query_interpretation.sql` | Cevrimdisi model sorgu yorumu onbellegi (0059): `query_interpretation`, kimlik UNIQUE `(query_norm, taxonomy_hash, model_version)`, durum `accepted`/`empty`/`invalid`, yalnizca dogrulanmis yorum ve sabit red kodlari. Kullanici/oturum/IP ve ham model yaniti YOK. Toplu is yazar, istek yolu yalnizca okur. Yalnizca ekleme. |
| `0045_onboarding_and_signup_consent.sql` | Karsilama durumu ve yeni hesap riza varsayilanlari (0060): `app_user.onboarded_at` (mevcut hesaplar `created_at` ile doldurulur), `user_consent.source` CHECK'ine `signup_default`, `onboarding`. Geriye uyumlu. |
| `0046_revoke_unused_app_privileges.sql` | En az yetki (0059): `arilla_app`'ten kullanilmayan `api_usage` DELETE ve `query_interpretation` UPDATE geri alinir. `api_usage` SELECT/INSERT/UPDATE ve `query_interpretation` SELECT/INSERT/DELETE korunur. Yalnizca yetki; sema degismez. `db:verify` sinar. |
| `0047_feedback_contact.sql` | Iletisim formu (0061) `feedback`'i paylasir: `kind` ('feedback' varsayilan / 'contact'), nullable `name`; kategori CHECK'i ture gore iki listeye ayrilir; iletisimde e-posta ve ad zorunlu; `(kind, created_at, id)` indeksi (yonetim gelen kutusu). Mevcut satirlar 'feedback' kalir. Geriye uyumlu, yetki degismez. |
| `0048_activate_shopify_merchants.sql` | 0021'in dogruladigi 18 Shopify merchant aktiflestirilir, `max_products = 3500`, `retry.max_retries = 2` (0063). `admin_audit_event`e kayit. `turkish-finds` kapsam disi. Yalnizca veri. |
| `0050_early_access_counter.sql` | Erken erisim sayaci (0065): tek satirlik `early_access_counter` (platform disi gercek basvurular, baslangic 78). Gosterilen sayi = bu deger + `early_access` satir sayisi; yonetici elle gunceller, denetim kaydi ile. Uygulamadan INSERT/DELETE/TRUNCATE geri alinir. Yeni tablo, geriye uyumlu. |
| `0054_conversation.sql` | Konusmali urun kesfi (0074): `conversation` (sahip `user_id`, birlestirilmis `current_search_intent`, acik `pending_question`, `processing_until` kirasi) ve `chat_message` (UNIQUE `(conversation_id, seq)`, kismi UNIQUE `(conversation_id, client_request_id)`, role/kind CHECK). Mesajlar kisisel veridir: hesap silinince CASCADE, 90 gun saklama. `arilla_app`'ten `chat_message` UPDATE geri alinir. Yeni tablolar, geriye uyumlu. |
| `0055_chat_result_feedback.sql` | Sohbet sonuc geri bildirimi (0075): mesaj basina tek evet/hayir oyu (`chat_result_feedback`, PK `message_id`, CASCADE). Metin tasimaz. Yeni tablo, geriye uyumlu. |
| `0056_trend_collections.sql` | Editoryal trend koleksiyonlari (0077): `trend` (slug UNIQUE, status/trend_type/category CHECK, yayin penceresi, `hero_image_url` bos olabilir) ve `trend_product` (PK `(trend_id, product_id)`, ertelenmis UNIQUE `(trend_id, sort_order)`, FK CASCADE) + 50 trendin kimlik tohumu. Urun baglari burada yok; `services/ingest/curate` doldurur. `trend_snapshot` ayri kalir. Yeni tablolar, geriye uyumlu. |
| `0057_chat_attachment.sql` | Sohbet gorsel eki (0078): `chat_attachment` (on islenmis <=512 px gorsel BYTEA, <=512 KB CHECK, sohbete CASCADE, UPDATE geri alindi). Yeni tablo, geriye uyumlu. |
| `0058_chat_feedback_details.sql` | Sohbet geri bildirimi ayrintilari (0079): `chat_result_feedback`e `reasons text[]` (izinli kodlar, <=3), `comment` (<=500, 90 gun sonra NULL), `model_version`; olumlu oyda neden/yorum yasak (CHECK); iki indeks. Yalnizca ekleme, veri tasinmaz. |
| `0060_ai_eval.sql` | AI degerlendirme ve hata veri seti (0096, Faz 1A-2): `dataset_snapshot` (icerik parmak izi, degismez), `ai_eval_run` (bilesen, algoritma/model surumu, metrikler, maliyet ozeti, gecikme p50/p95; cevrimdisi kosu maliyet yazamaz), `ai_eval_case` (vaka anahtari = fixture SHA-256 oneki, ham metin yok), `ai_error_event` (saglayici x hata sinifi, kullanici/oturum/istem yok; DELETE 180 gun saklama icin acik). Maliyet `api_usage`, kosu `job_run`, ret nedeni `match_candidate.review_reason` yeniden kullanilir. 0059 baska dalda (api_usage token ayrimi) ayrildi. Yalnizca ekleme. |
| `0061_activity_event_id.sql` | Davranissal olaylara `event_id` (nullable, kullanici kapsamli UNIQUE) ve `schema_version` (1 = eski, 2 = event_id zorunlu) (0100). Tekrar yazimlar `ON CONFLICT DO NOTHING` ile tekillesir. Yalnizca ekleme, veri tasinmaz. 0059/0060 baska dallarda. |
| `0063_chat_image_consent.sql` | Sohbet gorsel eki acik rizasi (0101): `user_consent.kind` CHECK'ine `chat_image`, `source` CHECK'ine `chat_image_prompt`. Yalnizca CHECK genisletme, veri tasinmaz. |
| `0064_data_intelligence.sql` | Veri zekasi MVP (0103): `di_dataset_build` (degismez, surumlu, k-esikli toplulastirilmis satirlar + kalite/anonimlik raporu), `di_export` (disa aktarim kaydi; yalnizca durum kolonlari guncellenir), `di_accuracy_label` (elle dogruluk etiketi). Kullanici/oturum/sorgu/gorsel kolonu yok. Yalnizca ekleme. |
| `0065_catalog_feed_model.sql` | Katalog ve besleme modeli (0111): `seller` (pazaryeri saticisi, `(merchant_id, external_id)`), `canonical_variant` (urun x normalize varyant anahtari), `feed_source` (ag beslemesi; kesifle `discovered`, merchant'siz etkinlesemez, kimlik bilgisi yok), `source_snapshot` (sha256 surumu; tekrar tespiti en son tam surumle), `ingest_chunk` (parca kontrol noktasi), `ingest_error` (dead-letter, boyut sinirli), `product_identity` (gtin->varyant, marka+mpn->urun, model_hint benzersiz degil; aktif deger tek), `identity_observation` ve `match_decision_log` (append-only), `category_source_map`, `search_outbox`. `offer`, `offer_variant`, `ingest_run`'a NULL/varsayilanli kolonlar. Yalnizca ekleme. |
| `0066_feed_source_offer.sql` | Besleme x offer uyeligi (0112): ayni urun birden fazla beslemede olabilir; offer ancak hicbir etkin/duraklatilmis beslemede kalmayinca (ve bekleme suresi dolunca) pasiflesir. `offer.affiliate_url`: kaynagin takip baglantisi, kanonik `url`'den ayri (yalnizca https). Yalnizca ekleme. |
| `0067_price_verification_fx.sql` | Bagimsiz fiyat dogrulama ve kur (0113): `fx_rate` (TCMB, bulten tarihli, append-only), `price_verification` (beslemeden ayri sonuc: kaynak, guvenilirlik, para birimi, varyant/satici, zaman, sonuc, kargo/vergi/indirim/kupon kosullari; append-only; izinli kaynak yoksa satir yazilmaz), `price_verification_request` (kuyruk; offer basina tek acik istek). Yalnizca ekleme. |
| `0068_feed_source_offer_fillfactor.sql` | Besleme uyeligi `fillfactor=70` (0114, olcum): her senkronizasyondaki uyelik guncellemesi HOT olur, indeksler yeniden yazilmaz. Yalnizca depolama parametresi; tablo yeniden yazilmaz. |
| `0069_offer_title_fts.sql` | Eslesmemis teklif aramasi trigram GIN yerine `to_tsvector('simple', title_raw)` GIN (0114, olcum: trigram indeksi ilk yukleme WAL'inin %48'i). Kismi indeks degisir; veri ve kolon degismez. |
| `0070_catalog_collection.sql` | Yonetici tarayicisindan katalog toplama (0117): `collection_source` (kaynak politikasi: >= 7 gun aralik, ayda <= 4, ilk yukleme ve guncelleme icin AYRI istek butcesi; sozlu izin kapsami CHECK ile gevsetilemez; varsayilan kapali), `collection_run` (kota defteri; tetikleyici aralik/ay/tek acik kosu/degismezlik/ilk-guncelleme ayrimini zorlar), `collection_unit` (kapsam: sorgu x sayfa), `catalog_intake_record` (ara depo; TS yalnizca ekler, Python `feeds hb-merge` offer modeline birlestirir). Yalnizca ekleme. |
| `0071_offer_merchant_state_idx.sql` | `offer (merchant_id, is_active, product_id)`: yonetim magaza sayfalarindaki toplam/aktif/eslesmemis sayimlari indeks-yalniz taramayla (2,8M teklifte statement_timeout 57014 duzeltmesi). Yalnizca ekleme. |
| `0072_quality_check_indexes.sql` | Katalog kalite denetimleri: `offer (first_seen_at, id) WHERE product_id IS NULL AND is_active` ve `offer (id) INCLUDE (merchant_id, last_seen_at) WHERE is_active` (adaysiz/bayat teklif denetimlerinin 2,8M teklifte statement_timeout duzeltmesi). Yalnizca ekleme. |
| `0073_catalog_discovery.sql` | Katalog keşif defteri (0120): `catalog_discovery` (fiyatsız ürün kimliği, PK `(source, external_id)`, `price_state`), `collection_source` güvenlik sınırları (istek aralığı, bayt tavanı, engel soğuması, ilk yükleme süresi), `collection_run` bayt muhasebesi/indirme onayı/aktarım kaynağı, `collection_unit` türü `sitemap_file`, durumu `pending`, `unit_seq`/`attempts`. Kota mantığı aynı. Yalnızca ekleme/genişletme. 0072 (#149) kümeyi birleştirmeli. |
| `0075_collection_request_quota.sql` | Hepsiburada kota modeli (karar 0124): gunluk 20.000 / aylik 60.000 HTTP istegi ve aylik 5.000.000 urun tavani; 7 gun aralik ve ayda 4 kosu siniri kaldirildi (politikada 0/NULL). `collection_run.requests_reserved` (HTTP isteginden once atomik rezervasyon, iade yok) + `products_counted`; `collection_usage_day` (UTC gun defteri, yalniz SECURITY DEFINER tetikleyici yazar). Kolon silinmez; mevcut kosular `requests_made` ile doldurulur. |
| `0078_hepsiburada_no_product_cap.sql` | Hepsiburada aylik urun tavani kaldirildi (karar 0124): `monthly_max_products = NULL`; yalniz gunluk 20.000 / aylik 60.000 istek siniri. `products_counted` izleme icin kalir. Yalniz veri. 0076/0077 acik dala ayrildi. |
| `0080_tracking_link.sql` | Takip baglantilari (0115): `tracking_link` (ad, degismez slug, hedef, kaynak, kampanya, aktiflik; silinmez, pasife alinir) + `tracking_link_click_hour` (saat basina SAYAC; IP, User-Agent, oturum, cerez yok). arilla_app tracking_link uzerinde DELETE/TRUNCATE yapamaz. Yalnizca ekleme. |
| `0074_source_listing_catalog.sql` | Kaynak ilanindan urun (karar 0121): `product.publication_state` (draft/ready/held/published; mevcut urunler `published`), `hold_reason`, `published_at`, kaynak kimligi `(source_merchant_id, source_external_id)` benzersiz + `source_offer_id`, yalniz kaynak ilani yayinlanmamis olabilir (CHECK), `catalog_build_state` (kontrol noktasi). Baslik trigram GIN indeksleri yalniz yayinlanmislari kapsar. `offer`a dokunmaz. 0073 = kesif defteri (karar 0120). |
| `0077_drop_redundant_indexes.sql` | Yinelenen indeksler kaldirilir: `price_point_offer_time_idx` (PK ile ayni), `embedding_target_idx`, `user_consent_idx`, `auth_token_cleanup_idx`, `discovery_slot_date_idx` (baska indeksin on eki) ve her `/ara` isabetinde artan kolonu indeksleyen `query_resolution_popular_idx` (HOT'u engelliyordu). Yalnizca indeks; geriye uyumlu. |
| `0081_pg_stat_statements.sql` | Sorgu istatistikleri: `pg_stat_statements` ayri `monitoring` semasina kurulur (uygulama rolu okuyamaz; `public` varsayilan yetkileri uzanmaz). Sayaclar `shared_preload_libraries` ile Postgres yeniden baslatilinca toplanir; rapor `pnpm db:health`. Yalnizca ekleme. |
| `0083_product_title_partition_trgm.sql` | `kind: concurrent` (karar 0129): metin aramasinin aday bolumleri icin iki kismi trigram GIN: `product_title_fold_try_trgm` (`published AND offer_count > 0`) ve `product_title_fold_foreign_trgm` (`published AND offer_count = 0`). Yalnizca yayindakiler; taslaklar girmez. Yalnizca ekleme; eski `product_title_fold_trgm` yonetim aramasi icin kalir. 0079/0080 acik PR'lara ayrildi. |
| `0086_refresh_product_aggregates_fn.sql` | Urun fiyat ozetinin tek kaynagi: `refresh_product_aggregates(bigint[]) RETURNS integer` (karar 0127/0129 anlami: TRY fiyat/magaza sayilari + `foreign_offer_count`). Degismeyen satir yazilmaz, kimlik sirasiyla kilitler. TS (`refresh-aggregates.ts`) ve Python (`db/product_aggregates.py`) yalnizca bunu cagirir. `PUBLIC`'ten geri alinir, `arilla_app` EXECUTE. Yalnizca ekleme. 0084/0085 acik dallarda ayrildi. |
| `0087_lexicon_tr_en_product_synonyms.sql` | Turkce sorgu <-> Ingilizce urun basligi esanlamlilari (karar 0131): kilif/case/cover, hoparlor/speaker, oyuncu/gaming, akilli saat/smart watch, sarj/charger, canta/bag ve ekli bicimler (kılıfı, kulaklığı). Sohbet ve `/ara` AliExpress basliklarini Turkce sorguyla bulur. Yalnizca veri, ON CONFLICT DO NOTHING. 0084/0085 = #171, 0086 = #173. |
| `0088_product_classification.sql` | Urun siniflandirmasi (karar 0133): `category_source_map`e `confidence`/`rule_version` (kural onerisi; onay/ret yoneticinin), `product_classification` (urun basina marka/kategori kaniti, durum applied/review/error, uyumluluk markalari, `wrote_*` = bu isin yazdigi deger; kismi indeks yalniz inceleme/hata), `product_classification_state` (kural surumu + kapsam basina kontrol noktasi). Urun tablosuna kolon/indeks EKLENMEZ. Yeni tablolar, geriye uyumlu. |
| `0089_category_taxonomy.sql` | Merkezi kategori agaci (karar 0133): 0016 kokleri altina ~135 Turkce alt dal, YOLA gore idempotent (var olan yol atlanir, ebeveyni olmayan atlanip NOTICE verir), slug = yolun tireli bicimi. Ic giyim/mayo/saglik/cinsel saglik/petshop alti `is_discoverable=FALSE`. Yalnizca veri; urunlere dokunmaz. Arama sozlugu bu migration ile ACILMAZ (`classify lexicon --apply`). |
| `0090_product_aggregate_values_fn.sql` | Fiyat ozeti kurali salt okunur fonksiyona tasindi (karar 0135): `product_aggregate_values(bigint[]) RETURNS TABLE` (STABLE; `PUBLIC`'ten geri alinir, `arilla_app` EXECUTE). `refresh_product_aggregates` ayni imza ve anlamla onu okur (OR REPLACE). Toplu yayin ozeti `published` yazdigi tek UPDATE'te kullanir: urun satiri parti basina bir kez yazilir. Yalnizca ekleme. |
| `0092_catalog_discovery_presence.sql` | Keşif defterinde kaldırılma takibi (karar 0140): `catalog_discovery.presence` (`present`/`missing`/`removed`) ve `missed_scans`; kaynak başına `catalog_discovery_scan_state`. Yalnızca ekleme; satır silinmez. |
| `0093_catalog_discovery_unhealthy_idx.sql` | Kaldırılma takibi için kısmi indeks (karar 0140): yalnızca `presence <> present` ya da `missed_scans <> 0` satırları. `kind: concurrent`, tablo kilitlenmez. |
| `0094_category_taxonomy_v4.sql` | `kind: data` (karar 0141): kategori agaci genislemesi, YALNIZCA EKLEME ve idempotent (0089/0091 kalibi): `oto-bahce/tekne-deniz`, `saglik-kozmetik/kisisel-bakim/banyo-vucut`, `kitap-muzik-hobi/masa-kart-oyunlari`. Var olan yol/kimlik/slug degismez, ebeveyni olmayan dugum NOTICE ile atlanir. 0092/0093 karar 0140 (acik PR #201) icin ayrilmistir; numara bosluklari db:lint-migrations icin sorun degildir. Geri alma: karar 0141 §7. |
| `0095_category_taxonomy_v5.sql` | `kind: data` (karar 0142): kategori agaci genislemesi, YALNIZCA EKLEME ve idempotent (0089/0091/0094 kalibi): `moda/canta/spor-seyahat-cantasi` ("Luggage & Bags > Travel Bags" kovasi valiz degil). Var olan yol/kimlik/slug degismez, ebeveyni olmayan dugum NOTICE ile atlanir. Geri alma: karar 0142 §7. |
| `0096_external_category_reference.sql` | `kind: schema` (karar 0143): dis kaynak kategori referansi — `external_category_import`, `external_category` (kaynak kimligi + `parent_external_id` hiyerarsisi, `path_ids`), `external_category_map` (bos; `category`'ye eslesme), `external_category_usage` gorunumu (kullanilmayan kategori raporu). Yalnizca yeni tablo/gorunum; `category`/`product`/siniflandirici degismez. Geri alma: karar 0143 §6. |
| `0097_trendyol_category_reference_seed.sql` | `kind: data` (karar 0143): Trendyol agaci tohumu, URETILMIS (`pnpm --filter @arilla/db db:trendyol-categories --generate`): 3.867 kategori / 16 ana / 6 seviye; YALNIZCA EKLEME, `ON CONFLICT DO NOTHING`. Eslesme yazmaz. |
| `0098_external_category_unknown_hierarchy.sql` | `kind: schema` (karar 0144, **0096'ya bagimli**): `external_category` hiyerarsisi bilinmeyen kaynagi destekler — `hierarchy_status` (`verified`/`unknown`), `depth/is_leaf/path_ids/path_text` NULL'lanabilir (kisit `unknown` iken hepsinin bos olmasini ister), `quality` (`valid`/`suspect`) + `quality_reason`, `slug`, `source_url`, `name_basis`, `source_attrs`; `external_category_import.source_kind/suspect_count`; `id = 0` yalniz supheli; supheli kayit eslestirilemez (tetikleyici). Mevcut Trendyol satirlari degismez. Geri alma: karar 0144 §6. |
| `0099_hepsiburada_category_reference_seed.sql` | `kind: data` (karar 0144): Hepsiburada sitemap tohumu, URETILMIS (`pnpm --filter @arilla/db db:hepsiburada-categories --generate`), `source = 'hepsiburada_sitemap'`: 6.320 kayit (6.293 gecerli + 27 supheli), hiyerarsi YOK; YALNIZCA EKLEME, `ON CONFLICT DO NOTHING`. Eslesme yazmaz. |
| `0100_trend_curation_mode.sql` | `trend.curation` (karar 0147): `'auto'` (varsayilan; curate `trend_product`'i yeniden yazar, 0077 davranisi) / `'manual'` (editor secimi; curate okumaz, yazmaz). Sabit varsayilanli NOT NULL kolon, tablo yeniden yazilmaz; mevcut 50 trend `auto` kalir. Yalnizca ekleme, veri ve yetki degismez. 0098/0099 karar 0144 (acik dal) icin ayrilmistir. |
| `0101_email_password_auth.sql` | `kind: schema` (karar 0150): `password_credential` (PK `user_id`, Argon2id PHC ozeti; yalnizca e-posta kontrolu kanitlandiktan sonra yazilir) + `email_credential_token` (`verify_email`/`reset_password`, HMAC token ozeti, kayit dogrulamada bekleyen sifre ozeti). Mevcut tablolara dokunmaz. Yalnizca ekleme; geri alma migration basligindadir. |
| `0102_trendyol_category_tree.sql` | `kind: data` (karar 0153): Trendyol'un 3.867 kategorisi aktif `category` agacina (URETILMIS; `db:trendyol-category-tree --generate`): 5 dugum mevcutla `exact_name` eslesir, 3.862'si olusturulur (13 yeni ana kategori, azami derinlik 6), hepsi `external_category_map`te kalici eslenir. Mevcut 158 dugum degismez; yeni dugumler `is_discoverable = FALSE`; idempotent, uydurmadan atla-ve-raporla; geri alma `docs/reference/trendyol/category-tree-rollback.sql` |
| `0103_classifier_scope.sql` | `kind: schema` (karar 0154): `classifier_scope` — dinamik kategori motorunun kapsam bazlı etkinleştirme tablosu (`off`/`apply`); bos gelir, hicbir kapsam etkin degildir |
| `0104_drop_product_title_fold_trgm.sql` | `kind: concurrent` (karar 0169): yedek `product_title_fold_trgm` GIN'i kaldirilir (0083 bolum indeksleri ayni satirlari kapsar); yayinda `UPDATE product` −%41, WAL −%27 (yerel). Onkosul: yonetim aramasinin bolum kollarina tasinmasi dagitilmis olmali. Yalnizca kaldirma; geri alma icin yeniden CONCURRENTLY kurulur. |
| `0105_product_text_embedding.sql` | `kind: schema` (karar 0177, pilot 0170): `product_text_embedding` — urun basina model basina tek `halfvec(768)` metin vektoru; FK `ON DELETE CASCADE`, `content_hash`/`source_hash` (16 bayt), `text_version`; `(model_version, content_hash)` indeksi (API'siz kopya). HNSW yok: yukleme sonrasi ayri `kind: concurrent` dosya. 0106'dan sonra uygulanabilir (calistirici uygulanmamislari dosya adina gore uygular). Yalnizca yeni tablo. |
| `0106_lexicon_mouse_synonyms.sql` | `kind: data` (0087 kalibi, karar 0176 izi): `fare/faresi/fareyi/fareler` <-> `mouse/mice` esanlam grubu; YALNIZCA EKLEME, `ON CONFLICT (kind, surface) DO NOTHING`. 0105 semantik pilot dali icin ayrilmistir. |
| `0107_lexicon_tr_en_product_vocabulary.sql` | `kind: data` (sozluk denetimi, 8 Kasim 2026): 232 Turkce<->Ingilizce urun ismi ve niteleyici esanlam grubu (~1.000 satir; ekli Turkce bicimler dahil). Uretim basliklarinin neredeyse tamami Ingilizce; her Ingilizce yuzey uretim orneklemindeki (121 bin baslik) en az 5 baslikta gecer. AI taslagi; YALNIZCA EKLEME, `ON CONFLICT (kind, surface) DO NOTHING`. |
| `0108_semantic_shadow_event.sql` | `kind: schema` (karar 0178): `semantic_shadow_event` — anlamsal arama golge olcumu; arama basina bir satir, yalniz sayisal olculer (sonuc, ilk 10 ortusmesi, kapidan gecen/yeni giren aday, gecikme). Sorgu metni/ozeti, kullanici/oturum ve urun kimligi yok. `created_at` indeksi (90 gun saklama). Yalnizca yeni tablo. |
| `0109_embedding_dataset.sql` | `kind: schema` (karar 0179): `embedding_dataset` — saglayicidan alinan her (kanonik metin, `halfvec(768)` vektor) cifti, `(model_version, content_hash)` anahtariyla tek satir; urune FK yok (silinen/degisen urunde kalir), `first_product_id` yalniz iz. arilla_app UPDATE/DELETE/TRUNCATE yapamaz (yalniz ekleme). Kullanici sorgu metni yazilmaz. Yalnizca yeni tablo. |
| `0111_drop_offer_active_price_idx.sql` | `kind: concurrent` (karar 0185, B1): `offer_active_price_idx` kaldirilir (uretimde ~4 haftada 0 tarama; `ORDER BY current_price` sorgulari tek urunun teklifleri uzerinde `offer_product_idx` kullanir). `current_price` dizinli olmadigi icin fiyat/stok degisimi HOT olabilir. Yalnizca kaldirma; geri alma `CREATE INDEX CONCURRENTLY`. |
| `0112_offer_fillfactor.sql` | `kind: schema` (karar 0185, B1): `offer` `fillfactor=80` (0068 kalibi; satir ~1,1 KB, %90 yeni surume yetmez; yerel olcum WAL -%36, toplam boyut ~ayni). Yalniz depolama parametresi; tablo yeniden yazilmaz. Geri alma `RESET (fillfactor)`. |
| `0113_drop_search_outbox_pending_idx.sql` | `kind: concurrent` (karar 0185, B4): `search_outbox_pending_idx` kaldirilir; tuketici yok (karar 0136), dizin tum satirlari tasiyordu (uretimde 647 MB). SATIR SILINMEZ. `db:health` dizin yoksa tahmin raporlar. Tuketici gelince `CREATE INDEX CONCURRENTLY` ile yeniden kurulur. |
| `0119_collection_weekly_quota.sql` | `kind: schema` (karar 0220/0221 eki): `collection_source.max_runs_per_week` (NULL = uygulanmaz) + kota tetikleyicisinde kayan 7 gunluk kosu denetimi (`collection_quota_week`). HB ve Trendyol haftalik 100 (yalniz NULL ise), HB aylik 400 (yalniz NULL ise); Trendyol 7 gun / ayda 4 politikasi DEGISMEZ (sahip rol gunceller). Kullanici beyani 26 Kasim 2026, belge incelenmedi. Geriye uyumlu. |
| `0121_lexicon_computer_ambiguity.sql` | `kind: data` (0107 duzeltmesi): belirsiz tek kelime yuzeyler gruplarindan cikarilir: `desktop`/`pc` (bilgisayar; AliExpress'te "masaustu/tezgah ustu" ve polikarbonat) ve `notebook` (laptop; defter). Yalniz 0107 bicimindeki satirlar silinir; `masaüstü bilgisayar(ı)`/`desktop computer` -> bilgisayar eklenir (`ON CONFLICT DO NOTHING`). Uretimde "bilgisayar" aramasinin ilk 24 sonucunun hicbiri bilgisayar degildi. Geri alma: uc satiri 0107 degerleriyle yeniden eklemek. |
| `0122_search_negative_rules.sql` | Negatif eslesme kural seti (karar 0225): taslak `search_rule_type`/`search_rule_class`/`search_rule_surface`/`search_negative_rule` (row_version iyimser kilit), yayinlanmis derlenmis surum `search_rule_set` (tek etkin, kismi UNIQUE), Python onerileri `search_rule_candidate`, urun rolu `product_search_role` (yalniz rol > 0), gunluk sayac `search_rule_day` (sorgu metni yok). Yalnizca ekleme. |
| `0123_price_unverified.sql` | Dogrulanamayan fiyatin gece on hesaplamasi (karar 0227): `offer_price_unverified` (teklif, `reason` offer_missing/source_stale/feed_closed, `product_id` kopyasi, kismi indeks) ve `product_price_unverified` (aktif tekliflerinin hicbiri dogrulanmamis urun). Python `feeds unverified-refresh` artimli yazar; okuma yolu birincil anahtarla okur. offer/product'a yazilmaz (WAL). Yalnizca ekleme. |
| `0125_collection_template_queries.sql` | Tek toplama merkezi (karar 0230): `collection_template.queries TEXT[]` (HB arama sorgusu sablonu). Eski `urls` CHECK'i `collection_template_items_check` ile degisti: ya urls 1-500 ya queries 1-5000, ikisi birden degil. Yalnizca ekleme. |
| `0126_catalog_publish_setting.sql` | Katalog yayin kotasi yonetimden (karar 0231): `catalog_publish_setting` (magaza basina `publish_limit` 1.000-5.000.000, `updated_by`, `updated_at`). Satir varsa `catalog_build auto --publish-limit` yerine gecer. AliExpress 1.000.000 ile doger. Yalnizca ekleme. |
| `0136_fx_rate_open_er_api.sql` | Kur ikinci kaynak (karar 0255): `fx_rate.source` CHECK'i `('tcmb','open_er_api')` olur. Yalnizca genisleme; eski satirlar ve kod aynen calisir. |
| `0137_fx_rate_live.sql` | Canli kur (karar 0255): `fx_rate_live` (source `exchangerate_dev`, `rate`, saglayici `effective_at`, `market_session`, `is_derived`; UNIQUE `(source,base,quote,effective_at)`; `arilla_app` UPDATE/DELETE/TRUNCATE yok). `fx_rate` degismez. Yalnizca ekleme. |
| `0138_conversation_share.sql` | Sohbet paylasim baglantisi (karar 0256): `conversation_share` (konusma basina tek aktif satir, `token` 22 karakter base64url yetki, `revoked_at` ile iptal, konusma/kullanici silinince CASCADE). `CHAT_SHARE_ENABLED` arkasinda; yalnizca ekleme. |
| `0076_product_foreign_offer_count.sql` | Yurt disi teklif sayisi (karar 0127): `product.foreign_offer_count` (aktif magazanin fiyatli aktif TRY disi teklifi olan farkli magaza sayisi, varsayilan 0, CHECK >= 0). Fiyat ozeti TRY-only kalir; yonetim paneli "fiyatsiz/magazasiz" sayaclari bunu da okur. Deger fiyat ozeti onarimiyla yazilir. Yalnizca ekleme. |
| `0084_discovery_catalog_build.sql` | Kesif defterinden taslak urun (karar 0130): `catalog_discovery_build_state` (kaynak basina metin anahtarli kontrol noktasi; sayaclar + `skipped` neden bazinda). Fiyatsiz kesif satiri yalniz `draft` urun olur, `offer` acilmaz. Yeni tablo, geriye uyumlu. |
| `0085_source_catalog_count_indexes.sql` | `kind: concurrent` (karar 0130): `product_source_state_idx` (kaynak ilani urunleri magaza + durum + neden; yonetim hunisi sayimi AliExpress urunlerini taramaz) ve `catalog_discovery_priced_idx` (yalniz fiyat durumu bilinen kesif satirlari). Yalnizca indeks. |
| `0079_trendyol_collection.sql` | Trendyol yonetici toplamasi (0118), 0070 (karar 0117) uzerine: `collection_source` `trendyol` satiri (KAPALI, `written_email_reported`, 7 gun / ayda 4 / kosu 500 sayfa), `collection_unit.kind` `product_page`/`listing_page` 0073'ten (degismez), `catalog_intake_record`a NULL olabilen alanlar (`image_urls` <=6, `group_external_id`, `variant_external_id`, kosullu `basket_price_minor` - satis fiyati degil, `source_page`). 0071 acik PR #144'un (0068 main ile cakisiyor) yeniden numaralanmasina birakildi. Geriye uyumlu (CHECK yalniz genisletilir). |

Not: `0016` repodaki ilk veri-tasiyan migration'dir — buraya kadar hepsi saf
DDL'ydi (`grep -l "INSERT INTO" migrations/*.sql` bos donerdi). Kategori
verisi referans/lookup verisi oldugu icin (kullanici verisi degil) migration
icinde tutuluyor; gelecekte "migration = sadece sema" varsayimiyla
sasirmayin.

## Calistirma

```bash
pnpm db:migrate          # sirayla uygular, uygulananlari schema_migration'da tutar
pnpm db:bootstrap-role   # arilla_app rolune LOGIN + parola verir (APP_DB_PASSWORD)
pnpm db:partitions       # icinde bulunulan ay + 3 ay ileri
pnpm db:verify           # Drizzle semasi uyumu + append-only yetki kaniti + polimorfik butunluk
pnpm db:orphans --check  # yetim embedding/generated_content satiri var mi (izleme)
pnpm seed                # gelistirme katalogu (A3) — mevcut katalogu SILER
```

Her migration kendi isleminde calisir: biri patlarsa oncekiler kalir,
sonrakiler denenmez.

## Guvenlik kurallari (karar 0111)

- `pnpm db:lint-migrations` (CI'da da kosar): numara tekrari, `price_point`
  degistiren SQL, `CONCURRENTLY` her dosyada reddedilir. 0065 ve sonrasi ayrica:
  ilk satir `-- kind: schema|data|grant`; yikici DDL (DROP TABLE/COLUMN, RENAME,
  ALTER COLUMN ... TYPE, SET NOT NULL, TRUNCATE) yalnizca
  `-- allow-destructive: <gerekce>` ile; BEGIN/COMMIT yazilmaz; veri migration'i
  `RAISE EXCEPTION` ile dagitimi dusurmez (uretimdeki belirli satirlari varsaymaz,
  beklenmeyeni atlar ve raporlar).
- Calistirici ayni anda tek kosar (advisory lock) ve her dosyada
  `lock_timeout=5s`, `statement_timeout=15min` uygular (`MIGRATION_LOCK_TIMEOUT`,
  `MIGRATION_STATEMENT_TIMEOUT`). Kilit alinamazsa dosya geri alinir; sorgular
  arkasinda birikmez.
- CI `migrations-ingest` isi: main'in semasi + tohum veri -> bu dalin yeni
  migration'lari (dolu tablolarda) -> ikinci kosu bos gecmeli -> `db:verify` ->
  Python entegrasyon testleri.

## Roller

| Rol | Kim kullanir | Yetki |
| --- | --- | --- |
| `arilla` | migration, partition uretimi, tohum verisi | sahip, superuser |
| `arilla_app` | `apps/*`, `services/ingest` | tablo basina GRANT; `price_point` ve `variant_stock_event` uzerinde **yalnizca SELECT ve INSERT** |

Uygulama `arilla` ile baglanirsa append-only kurali **etkisiz kalir** —
superuser butun yetki kontrollerini atlar. `pnpm db:verify` bu durumu yakalar
ve hata verir.

`0014`'un trigger fonksiyonlari `SECURITY DEFINER`'dir: sahip rolun
(`arilla`) yetkisiyle kosarlar. Bu yuzden polimorfik butunluk icin
`arilla_app`'e HICBIR ek yetki verilmez — rol fonksiyonu dogrudan cagirma
yetkisine bile sahip degildir (`PUBLIC`'ten `EXECUTE` geri alinmistir),
trigger yine de calisir. `search_path` fonksiyon uzerinde sabitlenmistir.

> **`arilla_app`'in yetkilerini degistirecekseniz once
> `docs/decisions/0021-security-definer-yetki-istisnasi.md` okuyun.**
> `DEFINER` cagiranin yetkisini atlar, yani yetki daraltmasi bu trigger'lari
> SESSIZCE etkisiz birakmaz — calismaya devam ederler. `embedding` ya da
> `generated_content` append-only yapilirsa `0014` o kuralin bilincli
> istisnasi olur ve kendini ilan etmez. 0021 kontrol listesini icerir.

`arilla_app` migration tarafindan parolasiz olusturulur; parola
`APP_DB_PASSWORD` ortam degiskeninden `db:bootstrap-role` ile verilir. Parola
depoya girmez (`docs/ops.md`).

## Partition bakimi

`price_point` aya gore partition'li. Iki katmanli korunur:

1. **Onceden uretim.** `scripts/partitions.ts` icinde bulunulan ay ve **en az
   3 ay ileri** icin partition acar. Uc ay, tek bir kacirilmis cron kosusunun
   veri kaybina donusmemesi icindir. Idempotent; aylik cron ile calistirilir.
2. **`price_point_default` guvenlik agi.** Aralik disi bir satir gelirse INSERT
   patlamaz, default'a duser.

**Default partition normal durumda BOSTUR.** Dolu olmasi, partition uretiminin
calismadigi anlamina gelir ve kritik uyaridir — sessiz bir cop kutusu degildir.

```bash
pnpm db:partitions --check   # dolu ise sifirdan farkli cikis kodu
```

Dolu bulundugunda izlenecek adimlar `docs/ops.md` icindeki runbook'tadir.
Ozetle: dolu default varken o ayin partition'i **olusturulamaz**, once default
DETACH edilir.
| `0053_offer_image.sql` | Coklu urun gorseli (0073): `offer_image` (offer basina <=6 kaynak gorsel, `source_position` magaza sirasi, `display_rank` gosterim sirasi NULL=gosterilmez, `r2_url` NULL, `is_variant_specific`, `status` active/removed/broken; UNIQUE `(offer_id,url_hash)` ve ertelenmis UNIQUE `(offer_id,display_rank)`). Binary yok. `offer.image_url`/`product.primary_image_url` degismez. Yalnizca ekleme. |
| `0139_product_title_type.sql` | Cevrimdisi baslik turu denetimi (karar 0261): `product_title_type` (product_id PK, product_type, product_role main/part/accessory/other, type_confidence, model_version, title_hash). Yalnizca yeni tablo; `product` degismez. |
| `0140_chat_research.sql` | Sohbet ici arastirma kosusu, olaylari ve gunluk harcama defteri (0273) |
| `0142_source_product_snapshot.sql` | Izinli zengin urun bilgisi anlik goruntusu (karar 0286): `source_product_snapshot` (kosu basina bir satir; kategori kimlik zinciri, marka kimlikleri, ozellik/varyant satirlari, satici aciklamasi, celiski bayraklari). Yeni tablo, yalnizca ekleme (UPDATE/DELETE uygulama rolunden kaldirildi) |
| `0143_snapshot_gender.sql` | Snapshot'a HAM cinsiyet / hedef kitle (karar 0289): `gender_id/label`, `web_gender_id/label` (NULL olabilir; Trendyol `product.gender`/`webGender`, anlam yorumu siniflandirmada). Yalnizca ekleme |
| `0144_product_attribute.sql` | Kaynaktan bagimsiz kategori farkindaligi olan urun ozelligi (karar 0293): `attribute_definition` (kanonik sozluk aynasi) ve `product_attribute` (urun x kanonik anahtar x kaynak: normalize sayi/metin/mantiksal/liste, aralik ve sinir, ham deger izi, esleme/normalizer surumu, snapshot). Yeni tablolar, yalnizca ekleme; toplu geri doldurma yok |
| `0145_product_attribute_value_kind.sql` | `product_attribute.value_kind` (exact/range/alternatives/min/max/text/boolean/list) ve `value_alternatives` (karar 0293): "50 Hz / 60 Hz" gibi alternatif degerler surekli aralik sayilmaz; mevcut satirlar turetilerek doldurulur. Yalnizca ekleme |
| `0146_brand_identity.sql` | Marka kimligi (karar 0296): `source_brand` (magaza marka kimligi -> kanonik `brand`; durum linked/unlinked/ambiguous/junk/seller/conflict, dayanak, kanit, cozumleyici surumu) ve `brand_alias` (insan onayli takma ad). Yeni tablolar, yalnizca ekleme; `brand`/`product.brand_id` degismez |
| `0147_source_product_identity.sql` | Kaynak urun kimligi (karar 0297): `source_product_identity` (model kodu + dayanak, model surumu, kategoriye gore konfigurasyon, varyant eksenleri/barkodlari, GTIN, uyumluluk, belirsizlik, cozumleyici surumu). Yeni tablo, yalnizca ekleme; urun birlestirmez, `product_identity`ye yazmaz |
| `0148_source_product_description.sql` | Kaynak urun aciklamasi normalize gorunumu (karar 0301): `source_product_description` (temiz metin, bloklar, ayiklananlar, olgu kumeleri ve kayip, olcumler, kapsam, tutarlilik; ham metin snapshot'ta kalir; `verification` yalniz unverified). Yeni tablo, yalnizca ekleme |
| `0149_trend_terms.sql` | Trendler kategori/tema sistemi (karar 0317, asama 1): `trend_term` (kind category|theme, slug tekil, kimlik cakisma CHECK'leri), `trend_term_link` (ana/ikincil/uye rol, en cok bir ana kategori), `trend_term_ownership` (kalici sahiplik; arilla_app yazisiyla tetiklenir), `trend_classification` gorunumu; daraltilmis yetkiler. Bos baslar, eski kod etkilenmez |
| `0150_trend_term_legacy_sync.sql` | Trendler F1 (karar 0317): eski `trend.category`/`trend_type` yazmasini ayni islemde `trend_term_link`'e yansitan AFTER ROW tetikleyicileri; `trend_term_legacy_desired` (tek esleme yeri), `trend_term_sync_legacy`, SECURITY DEFINER `trend_term_sync_trigger` (sahiplenme uretmez; EXECUTE PUBLIC'ten alinir) |
| `0151_trend_term_seed_backfill.sql` | Trendler F1 (karar 0317): 12 kategori + 2 tema tohumu (ON CONFLICT DO NOTHING) ve deterministik geri doldurma (moda/guzellik/ev-yasam ana kategori, ogrenci tema, genel iliskisiz, evergreen olmayan -> Sezonluk); sahiplenilmis koleksiyona dokunmaz |
| `0152_trend_term_dedupe_rank.sql` | Trendler (karar 0317): `trend_term.dedupe_rank INTEGER NOT NULL DEFAULT 100 CHECK (>= 0)` (tema tekilleştirme önceliği; küçük = yüksek; sort_order'dan bağımsız) + `arilla_app` icin UPDATE (dedupe_rank) |
| `0153_trend_term_dedupe_rank_seed.sql` | Trendler (karar 0317): baslangic verisi `ogrenci`=10; yeniden calismada editor degisikligini ezmez (denetimde `trend_terms.priority` yoksa ve deger hala 100 ise) |
| `0154_trend_term_description.sql` | Trendler (karar 0317): `trend_term.description TEXT NULL` (1–200 karakter, kirpilmis; bos metin NULL) + `arilla_app` icin UPDATE (description) |
| `0155_trend_term_description_seed.sql` | Trendler (karar 0317): Sezonluk/Ogrenci aciklamalari; yalniz NULL ve `trend_terms.description` denetim kaydi yoksa (editoru ezmez, kaldirmayi geri getirmez) |
| `0163_lexicon_drop_knitted_synonym.sql` | `kind: data` (karar 0364): "knitted" -> "kazak" es anlam satiri silinir (orme sapka/elbise/sus kazak sayiliyordu). Sema degismez |
| `0165_session_authenticated_at.sql` | `session.authenticated_at`: mobil giris devriyle acilan oturum gercek kimlik dogrulama anini devralir (karar 0370). Yalnizca ekleme. |
| `0167_report_metric_snapshot.sql` | `report_metric_snapshot`: ham kayitlar silinmeden once saklanan gunluk/aylik/birikimli toplu sayilar; `arilla_app` yalniz SELECT + INSERT (karar 0380). Yalnizca ekleme. |
| `0168_account_leagues.sql` | Hesabim ligleri (karar 0381): `league_member`, `league_event`, `league_comparison`, `league_week`, `league_badge`. Yalnizca ekleme; kaynak hareketi ve rozet uygulama rolunce degistirilemez. |
| `0169_mani_points.sql` | ManiPuan (karar 0375): `league_event.flavor`, `mp_member`, `mp_ledger`, `mp_achievement`. Yalnizca ekleme; defter uygulama rolunce degistirilemez. |
| `0170_mani_rewards.sql` | ManiPuan asama 3 (karar 0382): `mp_pause`, `mp_report`, `mp_feedback_award`, `mp_invite_block`, `mp_redemption`. Yalnizca ekleme. |
| `0171_market_price.sql` | Piyasa verisi pilotu (karar 0385): `market_product`, `market_offer`, `market_price_day`; `price_point` degildir. Yalnizca ekleme. |
| `0172_admin_report.sql` | `admin_report`: numarali kullanim raporlari (belge, CSV, SHA-256); `arilla_app` yalniz SELECT + INSERT (karar 0386). Yalnizca ekleme. |
| `0177_adult_declaration.sql` | ManiPuan 18+ beyani (karar 0403): `user_consent.kind` CHECK'ine `adult_declaration` ve `ai_chat`. |
| `0178_lexicon_false_synonyms.sql` | Eş anlamlı olmayan sözlük satırları ayrılır ya da silinir (karar 0411). Yalnızca veri. |
| `0179_purchasable_min_price.sql` | `kind: schema` (karar 0415): `offer_stock_tier`, `offer_total`; `product.min_price` satin alinabilir teklifin fiyati olur. Satir yeniden hesaplanmaz. |
