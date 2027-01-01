# Metin bankası

Kullanıcıya görünen tüm metinler burada. Aynı eylem her yerde aynı isimle
anılır. Yeni metin eklenecekse önce bu dosyaya yazılır.

Kurallar `design.md` içinde: cümle düzeni, ALL CAPS yok, "satın al" yok,
"dupe" yok, "ucuz" yerine "daha uygun fiyatlı".

## Ana sayfa

| Anahtar | Metin |
| --- | --- |
| `home.tagline` | Bir ürün bul, aynısını veya benzerini farklı mağazalarda karşılaştır. |
| `home.hero_title_lead` | Alışveriş mi? (başlık aynı alanda "ManiCepte." ile dönüşümlü; ~1,6 sn / ~2 sn) |
| `home.hero_title_accent` | ManiCepte. |
| `home.hero_title` | Bugün ne arıyorsun? (ana sayfa hero başlığı; sabit, kategoriden bağımsız) |
| `home.hero_placeholder` | Ne aradığını anlat veya bağlantı yapıştır… (ana sayfa kapsül kutusunun yer tutucusu; hızlı arama kutusu `search.placeholder` kullanır) |
| `home.hero_link_placeholder` | Ürün bağlantısını buraya yapıştır… (bağlantı düğmesine basılınca boş kutuda) |
| `home.hero_link_label` | Ürün bağlantısı ekle (kapsül kutudaki bağlantı ikonunun erişilebilir adı ve ipucu) |
| `home.hero_image_label` | Görselle ara (kapsül kutudaki görsel ikonunun erişilebilir adı ve ipucu) |
| `home.hero_tagline` | Yapay zekâ destekli alışveriş asistanın. (hero başlığının altı) |
| `home.hero_capabilities_label` | ManiCepte ile yapabileceklerin (kutunun altındaki yetenek listesinin erişilebilir adı) |
| `home.hero_capability_discover` | Ürün keşfet (bilgi amaçlı gösterge; tıklanmaz) |
| `home.hero_capability_compare` | Karşılaştır (bilgi amaçlı gösterge; tıklanmaz) |
| `home.hero_capability_alternatives` | Alternatiflerini bul (bilgi amaçlı gösterge; tıklanmaz) |
| `home.hero_scroll_cue` | Aşağıdaki içeriğe geç (hero alt ortasındaki aşağı ok bağlantısının erişilebilir adı) |
| `home.hero_subline` | Ne aradığını anlat, görselini yükle veya linkini bırak. |
| `home.search_ideas_title` | Arama fikirleri |
| `home.how_it_works_status` | Yakında |
| `home.recent_price_label` | Fiyatı incele |
| `home.trends_title` | Trendler |
| `home.trends_eyebrow` | ManiCepte'de öne çıkanlar |
| `home.trends_subtitle` | Sezonun dikkat çeken ürünleri ve alışveriş fikirleri. |
| `home.trends_cta` | Tüm trendleri keşfet |
| `home.trends_prev` / `home.trends_next` | Önceki trendler / Sonraki trendler |
| `home.trends_empty_title` | Güncel seçkiler hazırlanıyor. |
| `home.trends_empty_description` | Bu sırada aradığın ürünü yukarıdaki arama kutusundan bulabilirsin. |
| `home.discovery_title` | Arilla'da keşfedilenler |
| `home.discovery_eyebrow` | İlgini çekebilecek ürünler |
| `home.discovery_description` | Farklı mağazalardan keşfedilmeye değer ürünler ve alışveriş fikirleri. |
| `home.discovery_more` | Daha fazla keşfet |

## Nasıl çalışır

| Anahtar | Metin |
| --- | --- |
| `home.how_it_works_title` | Arilla nasıl çalışır? |
| `home.how_it_works_subtitle` | Ürünü tarif et veya fotoğrafını yükle. Arilla aynı ve benzer seçenekleri farklı mağazalarda karşılaştırmana yardımcı olur. |
| `home.how_it_works_text_search_title` | Metinle ara |
| `home.how_it_works_text_search_description` | Ürün adını, markayı ya da kısa bir tarifle ara. Arilla fiyat aralığı ve kategori gibi ayrıntıları anlar. |
| `home.how_it_works_photo_search_title` | Fotoğrafla ara |
| `home.how_it_works_photo_search_description` | Ürünün fotoğrafını yükle, Arilla aynı veya benzer seçenekleri bulsun. Fotoğrafın sistemde kalıcı olarak saklanmaz. |
| `home.how_it_works_link_search_title` | Bağlantıyla bul |
| `home.how_it_works_link_search_description` | Beğendiğin bir ürünün bağlantısını paylaşarak arama. |
| `home.how_it_works_link_search_status` | Yakında |
| `home.how_it_works_outcome` | Hangi yolu seçersen seç, sonuçlarda aynı ve benzer ürünleri inceleyebilir, farklı mağaza tekliflerini ve stok durumunu karşılaştırabilirsin. |

## Şeffaflık (Faz 5)

Bu bölüm sosyal kanıt değildir - doğrulanmamış sayı/istatistik içermez
(bkz. docs/design.md, görev talimatı). Affiliate ve fiyat/stok metinleri
`legal.*` anahtarlarıyla AYNI, tekrar yazılmaz.

| Anahtar | Metin |
| --- | --- |
| `home.trust_title` | Karar vermene nasıl yardımcı oluyoruz |
| `home.trust_point_alternatives` | Aynı ürünü veya görsel ve metin olarak benzer alternatiflerini bulursun. |
| `home.trust_point_compare` | Farklı mağazalardaki teklifleri kargo dahil toplam fiyata ve stok durumuna göre karşılaştırırsın. |
| `home.trust_point_freshness` | Fiyat ve stok bilgisi doğrudan mağaza kaynaklarından gelir, güncellenme zamanıyla birlikte gösterilir. |
| `home.trust_point_commission` | Bazı mağaza bağlantılarından komisyon kazanabiliriz. Bu, gösterilen fiyatı değiştirmez; sıralamada komisyon belirleyici değildir. |
| `home.trust_point_alternatives_title` | Aynı ve benzer ürünler |
| `home.trust_point_compare_title` | Mağazaları karşılaştır |
| `home.trust_point_freshness_title` | Kaynağı ve zamanı belli |
| `home.trust_point_commission_title` | Açık komisyon bildirimi |

`home.trust_point_commission` altbilgideki `legal.affiliate_notice`'in tekrarı
değil, sıralama ilkesinin açıklamasıdır (CLAUDE.md: komisyon sıralamada
belirleyici değildir; bugünkü sıralama kodu komisyonu hiç kullanmıyor).

## Altbilgi (Faz 5-6)

| Anahtar | Metin |
| --- | --- |
| `footer.product_group_title` | Ürün |
| `footer.account_group_title` | Hesap |
| `footer.legal_group_title` | Yasal |
| `footer.social_group_title` | Takipte kal |
| `footer.last_updated_prefix` | Son güncelleme: |

## Gezinme

| Anahtar | Metin |
| --- | --- |
| `nav.trends` | Trendler |
| `nav.discover` | Keşfet |
| `nav.how_it_works` | Nasıl Çalışır |
| `nav.account` | Hesabım |
| `account.theme_title` | Görünüm (`/hesap`, karar 0276) |
| `account.theme_options` | Otomatik / Açık / Koyu |
| `nav.theme_toggle` | Koyu tema (üst çubuktaki tema düğmesinin erişilebilir adı; durum `aria-pressed` ile, karar 0092) |
| `nav.deals` | Fırsatlar |
| `nav.saved` | Kaydettiklerim |
| `nav.alerts` | Alarmlarım |
| `nav.history` | Geçmişim |
| `nav.personal` | Kişisel (menü panelinin oturumlu kullanıcıya özel bölüm başlığı) |
| `nav.privacy` | Gizlilik |
| `nav.terms` | Kullanım Koşulları |
| `nav.cookies` | Çerez Politikası |
| `nav.kvkk` | KVKK Aydınlatma |
| `nav.affiliate` | Affiliate Açıklaması |
| `nav.company` | Şirket Bilgileri |
| `nav.cookie_preferences` | Çerez Tercihleri |
| `nav.contact` | İletişim |
| `nav.feedback` | Geri bildirim |
| `nav.skip_to_content` | İçeriğe geç |
| `home.beta_label` | Beta |

## İletişim (karar 0061)

İletişim formu `/geri-bildirim` ile aynı yazma yolunu kullanır. Metinler
`apps/web/app/iletisim/contact-copy.ts`; hitap "siz". E-posta adresi metin
değil yapılandırmadır: tek kaynağı `apps/web/app/site-config.ts`
(`PUBLIC_CONTACT_EMAIL`). Telefon, adres, unvan, çalışma saati bilerek yok.

| Anahtar | Metin |
| --- | --- |
| `contact.title` | İletişim |
| `contact.description` | Sorunuzu, talebinizi veya bildirmek istediğiniz bir hatayı aşağıdaki formla iletebilirsiniz. Gerekirse bıraktığınız e-posta adresinden size dönüş yaparız. |
| `contact.faq_prompt` | Yanıtını aradığınız soru |
| `contact.faq_link` | Sıkça sorulan sorular |
| `contact.faq_prompt_end` | sayfasında olabilir. |
| `contact.name_label` | Adınız |
| `contact.email_label` | E-posta |
| `contact.email_hint` | Size dönüş yapmamız gerekirse bu adresi kullanırız. |
| `contact.category_label` | Konu |
| `contact.subject_label` | Başlık |
| `contact.subject_placeholder` | Ürün sayfasında fiyat farklı görünüyor |
| `contact.message_label` | Mesajınız |
| `contact.message_hint` | Ürün adı veya sayfa bağlantısı eklemeniz incelememizi kolaylaştırır. |
| `contact.auth_notice` | Giriş yaptığınız için mesajınız hesabınızla ilişkilendirilecektir. |
| `contact.privacy_note` | Bilgilerinizi yalnızca talebinizi yanıtlamak için kullanırız. Ayrıntılar |
| `contact.privacy_link` | Gizlilik Politikası |
| `contact.privacy_and` | ve |
| `contact.kvkk_link` | KVKK Aydınlatma Metni |
| `contact.privacy_note_end` | içinde. |
| `contact.email_alternative` | Dilerseniz doğrudan e-posta da gönderebilirsiniz: |
| `contact.submit` | Mesajı gönder |
| `contact.submitting` | Gönderiliyor… |
| `contact.success_title` | Mesajınız bize ulaştı. |
| `contact.success_body` | Mesajınızı inceleyeceğiz; gerekirse bıraktığınız e-posta adresinden size dönüş yaparız. |
| `contact.success_another` | Yeni mesaj gönder |
| `contact.error_name_required` | Adınızı yazın. |
| `contact.error_name_length` | Ad 2 ile 100 karakter arasında olmalı. |
| `contact.error_email_required` | Yanıt verebilmemiz için e-posta adresinizi yazın. |
| `contact.error_email` | Geçerli bir e-posta adresi girin. |
| `contact.error_category` | Bir konu seçin. |
| `contact.error_subject_required` | Bir başlık yazın. |
| `contact.error_subject_length` | Başlık 3 ile 120 karakter arasında olmalı. |
| `contact.error_message_required` | Mesajınızı yazın. |
| `contact.error_message_length` | Mesaj 10 ile 5000 karakter arasında olmalı. |
| `contact.error_fix_fields` | Lütfen işaretli alanları düzeltin. |
| `contact.error_malformed` | Form gönderilemedi. Sayfayı yenileyip tekrar deneyin. |
| `contact.error_too_large` | Mesajınız çok uzun. Lütfen kısaltıp tekrar deneyin. |
| `contact.error_rate_limited` | Kısa sürede çok fazla mesaj gönderdiniz. Birkaç dakika sonra tekrar deneyin. |
| `contact.error_unavailable` | Mesajınızı şu an kaydedemedik. Biraz sonra tekrar deneyin ya da e-posta gönderin. |
| `contact.error_network` | Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin. |
| `contact.error_session_expired` | Oturumunuz sona ermiş. Mesajınızın hesabınızla ilişkilendirilmesi için tekrar giriş yapın. |
| `contact.login_again` | Tekrar giriş yap |
| `privacy.contact_prefix` | Verilerinle ilgili soruların için |
| `privacy.contact_suffix` | adresine yazabilirsin. |

Konu etiketleri (`CONTACT_CATEGORY_LABELS`, değer `feedback.category`):

| Değer | Etiket |
| --- | --- |
| `general` | Genel soru |
| `account` | Hesap ve giriş |
| `price_error` | Yanlış fiyat veya ürün bilgisi |
| `bug` | Teknik sorun |
| `partnership` | Mağaza ve iş birliği |
| `privacy` | Gizlilik ve KVKK talebi |
| `other` | Diğer |

## SSS (karar 0061)

Soru ve yanıtların TEK kaynağı `apps/web/app/sss/faq-content.ts`; burada
tekrarlanmaz (iki kopya ayrışır). Sayfa metinleri `apps/web/app/sss/faq-page-copy.ts`.
Yanıtlarda "satın al", "dupe", "ucuz" geçmez; sayı veren ayarlanabilir
sınırlar (ücretsiz arama sayısı vb.) yazılmaz.

| Anahtar | Metin |
| --- | --- |
| `nav.faq` | Sıkça sorulan sorular |
| `faq.meta_title` | Sıkça sorulan sorular |
| `faq.meta_description` | ManiCepte nasıl çalışır, fiyatlar ne kadar güncel, hesap gerekir mi, verileriniz nasıl kullanılır? Sık sorulan soruların yanıtları. |
| `faq.title` | Sıkça sorulan sorular |
| `faq.description` | Merak ettiğiniz bir konunun yanıtı büyük olasılıkla burada. |
| `faq.more_title` | Sorunuzun yanıtını bulamadınız mı? |
| `faq.more_body` | Bize yazın; mesajınızı inceleyip gerekirse e-posta ile size dönüş yapalım. |
| `faq.more_action` | İletişime geçin |

## Eylemler

| Anahtar | Metin |
| --- | --- |
| `action.search` | Ara |
| `action.upload_photo` | Fotoğraf yükle |
| `action.paste_link` | Link yapıştır |
| `action.open_at_merchant` | {mağaza}'da aç |
| `action.save` | Kaydet |
| `action.saved` | Kaydedildi |
| `action.create_alert` | Fiyat alarmı kur |
| `action.find_cheaper` | Daha uygununu bul |
| `action.follow` | Takip et |
| `action.following` | Takip ediliyor |
| `action.login` | Giriş yap |
| `action.close` | Kapat |
| `action.send_link` | Bağlantı gönder |
| `action.retry` | Tekrar dene |
| `action.clear_history` | Geçmişi sil |
| `action.delete_account` | Hesabı sil |
| `action.sign_out` | Çıkış yap |
| `action.sign_out_short` | Çıkış (menü panelinin alt hesap alanındaki kısa düğme) |
| `action.share` | Paylaş |

## Arama

| Anahtar | Metin |
| --- | --- |
| `search.placeholder` | ManiCepte’ye sor... |
| `search.placeholder_results` | Ürün adı, marka ya da kısa bir tarif yaz |
| `search.input_label` | Ürün ara |
| `search.quick_label` | Hızlı arama (yüzen arama kutusunun bölge adı, karar 0093) |
| `search.quick_attach` | Fotoğraf eklemek için ana arama kutusuna git ("+" düğmesinin erişilebilir adı) |
| `search.quick_dismiss` | Hızlı aramayı kapat ("×" düğmesinin erişilebilir adı) |
| `search.title_empty_query` | Ne arıyorsun? |
| `search.title` | “{q}” için sonuçlar |
| `search.empty_query` | Aramak için aşağıya bir şey yaz ya da fotoğraf yükle. |
| `search.result_count` | {n} sonuç (binlik ayraçlı) |
| `search.loading_results` | Sonuçlar yükleniyor (yalnızca ekran okuyucu) |
| `search.tab_match_unavailable` | Bu arama için kullanılamıyor |
| `search.pagination_label` | Sayfalama |
| `search.page_status` | Sayfa {n} / {total} |
| `search.page_previous_label` | Önceki sayfa |
| `search.page_next_label` | Sonraki sayfa |
| `search.retry` | Tekrar dene |
| `search.offer_count` | {n} mağaza |
| `search.tab_balanced` | Bizim seçtiklerimiz |
| `search.tab_deals` | En iyi fırsatlar |
| `search.tab_match` | En yakın eşleşmeler |
| `search.clarify_intro` | Hangisini arıyorsun? |
| `search.clarify_other` | Başka bir şey |
| `search.clarify_other_placeholder` | Ne arıyorsun? |
| `search.loading` | Benzerlerini arıyoruz |
| `rights.summary` | Bugün kalan {kalan}/{limit} · Bonus {bonus} (fotoğraf ve link araması; 0047, 0080). Tek satır, en kısıtlayıcı pencere: hafta ya da ay daha az bırakırsa "Bu hafta kalan …" / "Bu ay kalan …"; dört pencere de sunucuda uygulanır. Rozet etiketi: "Fotoğraf ve link araması: …"; link araması kapalıyken (`LINK_SEARCH_PUBLIC = false`) "Fotoğraf araması: …" |
| `rights.reset` | Günlük hakların {saat}'da yenilenir. Hafta sınırlıyken: Haftalık hakların pazartesi 00:00'da yenilenir. Ay sınırlıyken: Aylık hakların ayın 1'inde 00:00'da yenilenir. |
| `rights.no_rights` | Bugünkü arama hakların ve bonus hakların bitti. Hakların gece 00:00'da yenilenir. |
| `rights.no_rights_hour` | Bu saat için arama sınırına ulaştın. Hakların bir sonraki saat başında yenilenir. (bonus aşamaz; bonus bağlantısı gösterilmez) |
| `rights.no_rights_week` | Bu haftaki arama hakların ve bonus hakların bitti. Hakların pazartesi 00:00'da yenilenir. |
| `rights.no_rights_month` | Bu ayki arama hakların ve bonus hakların bitti. Hakların ayın 1'inde 00:00'da yenilenir. |
| `rights.earn_link` | Bonus hak kazanmanın yolları |
| `rights.rate_limited` | Biraz hızlı gittin. Bir dakika sonra tekrar dener misin? |
| `rights.busy` | Önceki araman hâlâ sürüyor. Bitince yenisini başlatabilirsin. |
| `rights.section_title` | Arama hakların |
| `search.empty` | Bu aramada sonuç bulamadık. |
| `search.empty_hint` | Daha genel bir arama dene: fiyat, renk ya da beden gibi ayrıntıları çıkarabilir veya farklı kelimeler kullanabilirsin. |
| `search.empty_nearest` | Sana en yakın bulduklarımız |
| `search.page_previous` | Önceki |
| `search.page_next` | Sonraki |
| `search.error` | Arama şu an çalışmıyor. |
| `search.error_body` | Birazdan tekrar dener misin? |
| `visual_search.title` | Fotoğrafına benzeyen ürünler |
| `visual_search.empty` | Bu fotoğrafa benzeyen ürün bulamadık. |
| `visual_search.empty_hint` | Ürünün tek başına ve net göründüğü başka bir fotoğraf dene ya da ürünün adını yazarak ara. |
| `visual_search.new_search` | Yeni bir arama yap |

## Link öneki

| Anahtar | Metin |
| --- | --- |
| `link.resolving` | Bu ürünü arıyoruz, birazdan hazır olur. |
| `link.not_found` | Bu bağlantıyı çözemedik. Ürünü mağazada açabilirsin. |
| `link.open_original` | Orijinal bağlantıyı aç |

## Ürün

| Anahtar | Metin |
| --- | --- |
| `product.saving` | {tutar} tasarruf |
| `product.price_lowest_90d` | Son 90 günün en düşük fiyatı |
| `product.price_dropped_count` | Son 90 günde fiyat {n} kez düştü |
| `product.price_dropped_count_multi` | Son 90 günde bir mağazada fiyat {n} kez düştü |
| `product.list_price_note` | Liste fiyatı {gün} gün önce {tutar} idi. |
| `product.updated_at` | {süre} önce güncellendi |
| `product.out_of_stock` | Şu an stokta yok |
| `product.out_of_stock_note` | Bu bilgi son kontrole ait; mağazada durum değişmiş olabilir. |
| `product.check_at_merchant` | {mağaza}'da kontrol et |
| `product.notify_restock` | Stoğa gelince haber ver |
| `product.stock_unknown` | Stok durumu mağazada görülür (kaynak stok bildirmediğinde; "stokta yok" yazılmaz, karar 0130) |
| `product.your_size` | Senin bedenin |
| `product.size_unavailable` | Bu beden şu an yok |
| `product.alternatives` | Daha uygun fiyatlı alternatifler |
| `product.shipping_included` | Kargo dahil {tutar} |
| `product.free_shipping` | Kargo bedava |
| `product.merchant_error` | Bu mağazadan fiyat alamadık. Ürünü mağazada açabilirsin. |
| `product.offer_count_suffix` | mağaza ilanı (ör. "3 mağaza ilanı"; aynı mağazanın iki ilanı iki sayılır, karar 0396) |
| `product.sr_list_price` | Liste fiyatı (yalnızca ekran okuyucu) |
| `product.sr_current_price` | En uygun teklif (yalnızca ekran okuyucu) |
| `product.no_offers` | Şu an bu ürün için mağaza fiyatı yok. |
| `product.compare_offers_link` | {n} mağaza ilanını karşılaştır |
| `product.offer_columns` | Mağaza · Kargo ve stok · Fark · Toplam |
| `product.offer_difference` | +{tutar} / −{tutar} / Aynı tutar (ekran okuyucuda "Fark: …") |
| `product.offers_title` | Mağaza fiyatları |
| `product.offers_sorted_note` | Fiyatlar kargo dahil toplamdır, en uygundan sıralanır. |
| `product.shipping_cost` | {tutar} kargo |
| `product.in_stock` | Stokta |
| `product.best_offer` | En uygun fiyat |
| `product.starting_price` | Başlangıç fiyatı |
| `product.variant_label` | Boyut |
| `product.variant_choose_hint` | Fiyat boyut seçimine göre değişir. Karşılaştırmak için bir seçenek seç. |
| `product.variant_missing` | Seçtiğin boyut şu an hiçbir mağazada yok. Başka bir seçenek dene. |
| `product.variant_from` | {fiyat}'den |
| `product.best_offer_for_variant` | En uygun teklif, {varyant} |
| `product.unit_price` | 100 ml: {fiyat} (tamamlayıcı; mağaza fiyatının yerine geçmez) |
| `product.variant_unknown` | Boyutu belirtilmemiş |
| `product.offers_for_variant` | Mağaza fiyatları, {varyant} |
| `product.offers_sorted_variant_note` | Fiyatlar kargo dahil toplamdır, yalnızca bu seçenek için en uygundan sıralanır. |
| `product.offers_grouped_note` | Fiyatlar seçeneğe göre gruplanır; farklı boyutlar birbirinin daha uygun alternatifi değildir. |
| `product.card_price_from` | {fiyat}'den başlayan (yalnızca varyantları farklı fiyatlı ürünlerde) |
| `product.variant_history_unavailable` | {varyant} için henüz yeterli fiyat geçmişi yok. |
| `product.variant_history_needs_selection` | Fiyat geçmişi, bir boyut seçildiğinde yalnızca o boyut için gösterilir. |
| `product.variant_history_coverage` | Geçmiş, bu boyutu satan {toplam} mağazanın {katılan} tanesinin verisini içeriyor. |
| `product.variant_restock` | Stok gelince haber ver |
| `product.variant_restock_created` | {varyant} stoğa gelince haber vereceğiz. |
| `product.variant_restock_unavailable` | Bu seçenek hiçbir mağazada listelenmediği için stok alarmı kurulamaz. |
| `product.last_seen_price` | Son görülen fiyat |
| `product.last_seen_best_offer` | Son görülen en düşük fiyat |
| `product.observed_on` | {tarih} tarihinde gözlendi |
| `product.alert_last_seen_price` | Son görülen fiyat: {tutar} · {tarih} tarihinde gözlendi |
| `product.colors` | Renk |
| `product.buy_bar_notice` | Komisyon kazanabiliriz. |
| `product.gallery_open` | Tam ekranda aç |
| `product.gallery_controls` | Kapat · Önceki · Sonraki · Yakınlaştır · Uzaklaştır |
| `product.breadcrumb` | Kategori izi (yalnızca ekran okuyucu) |
| `product.alert_current_price` | Güncel fiyat: {tutar} |
| `product.alert_current_price_variants` | Güncel en düşük fiyat (tüm seçenekler): {tutar} |
| `product.alert_target_label` | Hedef fiyat (TL) |
| `product.alert_target_hint` | Güncel fiyatın altında bir tutar yaz. |
| `product.alert_target_invalid` | Geçerli bir tutar yaz. Örneğin 1250 ya da 1.249,90. |
| `product.alert_target_not_below` | Hedef fiyat güncel fiyatın ({tutar}) altında olmalı. |
| `product.alert_price_changed` | Güncel fiyat değişti. Hedef fiyat güncel fiyatın altında olmalı. |
| `product.alert_price_unknown_title` | Güncel fiyat bilinmiyor |
| `product.alert_price_unknown` | Bu ürünün güncel fiyatını doğrulayamıyoruz, bu yüzden hedef fiyat alarmı şu an kurulamıyor. |
| `product.alert_confirm` | Giriş yapmadan önce girdiğin hedef aşağıda. Kurmak için onayla. |
| `product.alert_created` | Fiyat {tutar} ya da altına düşünce haber vereceğiz. |
| `product.alert_exists` | Bu üründe zaten bir fiyat alarmın vardı; yeni tutar uygulanmadı. |
| `product.alert_exists_pending` | Bu üründe zaten bir fiyat alarmın var; girdiğin {tutar} uygulanmadı. |
| `product.alert_sold_out_pending` | Ürün şu an stokta görünmüyor; fiyat alarmı kurulmadı. |
| `product.history_single` | Tek fiyat gözlemi var. Geçmiş, sonraki gözlemlerle birlikte burada oluşacak. |
| `product.history_single_in_range` | Bu dönemde tek gözlem var. Değişimi görmek için daha uzun bir dönem seç. |
| `product.history_empty_range` | Seçilen dönemde fiyat gözlemi yok. |
| `product.size_label` | Beden |
| `product.color_fallback` | Renk {n} |
| `product.price_history_title` | Fiyat geçmişi |
| `product.price_chart_toggle` | Fiyat grafiği |
| `product.price_range_90d` | Son 90 günde {min} ile {max} arasında değişti. |
| `product.price_flat_90d` | Son 90 günde fiyat {tutar} olarak kaldı. |

Çıkış eylemi "{Mağaza}'da aç" ünlü uyumuyla yazılır ('da/'de/'ta/'te):
`packages/ui/src/locative.ts` `withLocativeSuffix`.

## Fırsatlar

| Anahtar | Metin |
| --- | --- |
| `deals.title` | Fırsatlar |
| `deals.lead` | Fiyatı son günlerde düşen ürünler. Düşüş, ürünün son 90 gündeki olağan fiyatına göre hesaplanır. |
| `deals.list_label` | Fiyatı düşen ürünler |
| `deals.empty_title` | Şu an öne çıkan bir fırsat yok. |
| `deals.empty_body` | Fiyatı gerçekten düşen ürünler her gün yeniden belirlenir. Bu arada aradığın ürünü arayabilir veya keşfedilen ürünlere göz atabilirsin. |
| `deals.empty_search_action` | Ürün ara |
| `deals.savings_percent` | %{n} daha uygun |
| `deals.savings_amount` | {tutar} tasarruf |

## Mağaza ve yurt dışı teklifleri (karar 0114)

| Anahtar | Metin |
| --- | --- |
| `offers.title` | Mağaza teklifleri |
| `offers.lead` | Henüz bir ürün sayfasıyla eşleşmemiş teklifler. Her teklif mağazanın kendi sayfasına gider. |
| `offers.tab_domestic` | Türkiye'deki mağazalar |
| `offers.tab_international` | Yurt dışı teklifleri |
| `offers.international_note` | Yurt dışı tekliflerinde fiyat mağazanın para birimiyle verilir. TL tutarı mağazanın kesin satış fiyatı değildir; kaynağı ve zamanı belirtilen kurla hesaplanır. Kargo, gümrük ve vergi bilinmediği için toplam tutar farklı olabilir; bu teklifler fiyat sıralamasına girmez. |
| `offers.approx` | {tutar} (sürekli "≈" işareti yok, karar 0255) |
| `offers.rate_note` | TCMB kuru, {tarih} · canlı kurda: Kur: Exchangerate.dev, {tarih saat} |
| `offers.not_store_price` | TL tutarı mağazanın kesin satış fiyatı değildir. |
| `offers.fx_credit` | Rates by Exchangerate.dev (https://exchangerate.dev bağlantısı; canlı kur gösterilen her yüzeyde zorunlu) |
| `offers.no_rate` | TL karşılığı için güncel kur yok |
| `offers.no_rate` | Kur bilgisi yok; TL tutarı gösterilmiyor. |
| `offers.shipping_unknown` | Kargo ve vergi belirsiz |
| `offers.source_international` | Yurt dışı |
| `offers.sort_price` | En uygun fiyat |

## Doğrulanamayan fiyat (karar 0156)

Ürün sayfasında hiçbir teklif gösterilemiyorsa ve ürünün beslemede uzun süredir görülmeyen
yurt dışı teklifi varsa "Şu an bu ürün için mağaza fiyatı yok." yerine çıkar. Fiyat ve çıkış
düğmesi gösterilmez.

| Anahtar | Metin |
| --- | --- |
| `offers.price_unverified` | Güncel fiyat doğrulanamadı. |
| `offers.price_unverified_seen` | Yurt dışı teklifi en son {tarih} tarihinde görüldü. |

## Yurt dışı teklif zamanları (fiyat kaydı ile kaynakta görülme ayrı)

Ürün sayfasında yurt dışı teklifin yanında iki ayrı zaman yazılır; ikisi aynı şey değildir.
"Son fiyat kaydı" fiyatın (ya da stokun) en son kaydedildiği andır; "kaynakta görüldü"
teklifin beslemede en son bulunduğu andır. Teklif beslemenin son tamamlanmış sürümünde
yoksa üçüncü satır eklenir. Fiyat gizlenmez; yalnızca güncel diye sunulmaz (MVP kararı,
`config.freshness` kapalı).

| Anahtar | Metin |
| --- | --- |
| `offers.price_recorded_at` | Son fiyat kaydı {tarih} |
| `offers.source_seen_at` | Kaynakta en son {tarih} görüldü |
| `offers.not_in_latest_source` | Kaynağın son sürümünde yok; güncel olarak doğrulanamadı |

Fiyat geçmişi grafiği TL teklifi yoksa yurt dışı teklifin kendi para biriminde (ör. USD)
çizilir; tutarlar TL'ye çevrilmez.

## Keşfet

| Anahtar | Metin |
| --- | --- |
| `discover.description` | Farklı kategorilerden bugün öne çıkan ürünler. |
| `discover.curated_title` | Bugün öne çıkanlar |
| `discover.organic_title` | Kullanıcıların bulduğu |
| `discover.grid_heading` | Ürünler (yalnız ekran okuyucu) |
| `discover.personal_title` | Senin için |
| `discover.personal_description` | Son baktığın ve aradığın ürünlere yakın seçenekler. |

## Giriş

| Anahtar | Metin |
| --- | --- |
| `auth.modal_title` | Sonuçlarını kaydedelim mi? |
| `auth.modal_body` | Hesabın yok mu? Ücretsiz kaydol, bu sonuçları senin için saklayalım. |
| `auth.modal_save_title` | Ürünü kaydetmek için giriş yap |
| `auth.modal_save_body` | Girişten sonra bu sayfaya dönersin; Kaydet'e yeniden basman yeterli. |
| `auth.modal_price_alert_title` | Fiyat alarmı için giriş yap |
| `auth.modal_price_alert_body` | {tutar} hedefin korunacak. Girişten sonra onayınla alarmı kurarız. |
| `auth.modal_restock_title` | Stok bildirimi için giriş yap |
| `auth.modal_restock_body` | Girişten sonra bu sayfaya dönersin; bildirim düğmesine yeniden basman yeterli. |
| `auth.modal_size_restock_body` | Girişten sonra bu sayfaya dönersin; bedene yeniden basman yeterli. |
| `auth.email_label` | E-posta adresin |
| `auth.link_sent_title` | Bağlantıyı gönderdik |
| `auth.link_sent_body` | E-postana bir giriş bağlantısı gönderdik. Bağlantı 15 dakika geçerli. |
| `auth.rate_limited` | Az önce bir bağlantı gönderdik. Birkaç dakika sonra tekrar dene. |
| `auth.token_expired` | Bu bağlantının süresi dolmuş. Google ya da Apple ile giriş yapabilirsin. |
| `auth.token_used` | Bu bağlantı zaten kullanılmış. |
| `auth.google_failed` | Google ile giriş şu an tamamlanamadı. Apple ile devam edebilir ya da biraz sonra tekrar deneyebilirsin. |
| `auth.apple_failed` | Apple ile giriş şu an tamamlanamadı. Google ile devam edebilir ya da biraz sonra tekrar deneyebilirsin. |
| `auth.confirm_title` | Girişi tamamla |
| `auth.confirm_body` | Giriş yapmak için aşağıdaki düğmeye bas. Bağlantı yalnızca bir kez kullanılabilir. |
| `auth.login_title` | Giriş yap |
| `auth.login_intro` | E-posta adresini yaz, sana tek kullanımlık bir giriş bağlantısı gönderelim. Şifre gerekmez. |
| `auth.submit` | Bağlantı gönder |
| `auth.submitting` | Gönderiliyor… |
| `auth.link_sent_hint` | Birkaç dakika içinde gelmezse gereksiz klasörüne de göz at. |
| `auth.invalid_email` | Geçerli bir e-posta adresi gir. |
| `auth.send_failed` | Bağlantıyı şu an gönderemedik. Biraz sonra tekrar dene. |
| `auth.provider_unavailable` | şu an kullanılamıyor |
| `auth.phone_unavailable` | Telefonla giriş şu an kullanılamıyor. Başka bir yöntemle devam edebilirsin. |
| `auth.phone_country_unsupported` | Şu an yalnızca Türkiye (+90) numaralarıyla giriş yapılabiliyor. |
| `auth.credential_entry` | E-posta ile devam edin |
| `auth.modal_email` | E-posta ile devam et |
| `auth.modal_marketing_consent` | ManiCepte'nin yeni özelliklerinden, kampanyalarından ve fırsatlarından e-posta ile haberdar olmak istiyorum. Dilediğim zaman abonelikten çıkabilirim. |
| `auth.legal_note` | Devam ederek, ManiCepte'nin Kullanım Koşulları'nı kabul etmiş ve Gizlilik Politikamızı okuduğunuzu onaylamış olursunuz. |
| `auth.credential_invalid` | E-posta adresi ya da şifre hatalı. |
| `auth.credential_check_email_title` | E-postanı kontrol et |
| `auth.credential_check_email_body` | Hesabını doğrulaman için e-posta adresine bir bağlantı gönderdik. Bağlantı 15 dakika geçerlidir. E-posta birkaç dakika içinde ulaşmazsa spam klasörünü kontrol edebilirsin. |
| `auth.verify_expired` | Doğrulama bağlantısının süresi dolmuş (15 dakika geçerlidir). E-posta adresini aşağıya yazarak yeni bir doğrulama bağlantısı isteyebilirsin. |
| `auth.password_show` / `auth.password_hide` | Şifreyi göster / Şifreyi gizle |
| `auth.password_generate` | Güçlü şifre oluştur |
| `auth.credential_reset_sent` | Bu adresle bir hesap varsa şifre belirleme bağlantısını gönderdik. Bağlantı 30 dakika geçerli. Gelmezse gereksiz klasörüne de bak. |
| `auth.credential_rate_limited` | Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene. |
| `email.credential_verify_subject` | ManiCepte hesabını doğrula |
| `email.credential_welcome_subject` | ManiCepte'ye hoş geldin |
| `email.credential_reset_subject` | ManiCepte şifreni sıfırla |
| `email.credential_changed_subject` | ManiCepte şifren değiştirildi |
| `email.credential_add_password_subject` | ManiCepte hesabına şifre ekle |
| `email.credential_exists_subject` | ManiCepte hesabın zaten var |

Gövde metinleri `packages/core/src/email/transactional-templates.ts` içindedir (karar 0151).

`auth.rate_limited` mesajı hesabın var olup olmadığını belli etmez; her iki
durumda da aynı metin gösterilir.

Giriş ekranı (`/giris`) Google ve Apple'ın yanında, SMTP ve Argon2id hazırsa
"E-posta ile devam edin" gösterir (karar 0150; metinlerin tamamı
`apps/web/app/giris/credential-copy.ts`). `/yonetim/giris` yalnızca Google
gösterir. Tek kullanımlık e-posta bağlantısı ve telefon metinleri,
backend'leri yeniden açılabilsin diye burada kalır.

`auth.credential_invalid`, `auth.credential_check_email_*` ve
`auth.credential_reset_sent` hesabın var olup olmadığını belli etmez; var olan
ve olmayan adres için aynı metin gösterilir. Parola hatası ve token durumu
metinleri `credential-copy.ts` içindedir.

## Erken erişim

Lansman öncesi ürün kapalıyken (`PRODUCT_ACCESS` açık değil) ana sayfa,
giriş ekranı, üst çubuk ve `/erken-erisim` bu metinleri kullanır.

| Anahtar | Metin |
| --- | --- |
| `early_access.cta` | Erken erişime katıl |
| `early_access.progress_label` | Erken erişim listesindeki kişi |
| `early_access.progress_unit` | kişi |
| `early_access.progress_value_text` | {target} kişilik hedefin {count} kişisi tamamlandı |
| `early_access.landing_note` | ManiCepte şu an erken erişimde. Listeye katıl, açıldığında haber verelim. |
| `early_access.login_title` | Erken erişime katıl. Hesabınla devam et ya da yeni hesap aç. |
| `early_access.nav_status` | Erken erişim |
| `early_access.joined_title` | Listedesin. |
| `early_access.joined_body` | Erken erişim listesine katıldın. ManiCepte açıldığında haber vereceğiz. |
| `early_access.returning_title` | Erken erişim listesindesin. |
| `early_access.returning_body` | ManiCepte açıldığında haber vereceğiz. O zamana kadar yapman gereken bir şey yok. |
| `early_access.not_yet_open` | ManiCepte henüz kullanıma açık değil. Açıldığında aynı hesapla devam edebileceksin. |
| `early_access.joined_on` | Katılım tarihi: {tarih} |
| `early_access.in_list` | Erken erişim listesindesin. |
| `early_access.view_status` | Durumunu gör |
| `early_access.join_title` | Erken erişim listesine katıl |
| `early_access.join_body` | Listeye katıl, ManiCepte açıldığında haber verelim. |
| `early_access.join_submit` | Listeye katıl |
| `early_access.back_home` | Ana sayfaya dön |

`joined_*` katılımdan sonraki ilk dakikalarda, `returning_*` daha sonra
dönen kullanıcıya gösterilir (`apps/web/app/erken-erisim/state.ts`).

## Lansman öncesi landing

Ürün kapalıyken ana sayfa. İlk ekranda sabit selam pozundaki maskotla tanışma,
ürün vaadi, erken erişime katılım ve gerçek ilerleme görünür. Ardından tarif,
fotoğraf ve bağlantı girişlerini gösteren açıkça temsili bir ürün önizlemesi gelir.
Hizmet henüz açık değildir; sahte fiyat, tasarruf, sayaç, yorum ya da tarih yok.
Konuşmalar önceden yazılmış tanıtım metinleridir; model çağrısı veya çalışan arama değildir.
Metinler `apps/web/app/coming-soon-copy.ts` içinde; marka `SITE_BRAND`'den gelir.
5.000 kişi ilk topluluk hedefidir; sayaç otomatik ürün erişimi açmaz. Gerçek
kişi sayısı ve hedef sunucudan gelir. Hero maskotu animasyon oynatmaz; elini
kaldırmış selam pozu sabittir. Aşağıdaki rehber maskotlar görünür alana girince
sade biçimde belirir ve azaltılmış hareket tercihinde doğrudan görünür.

| Anahtar | Metin |
| --- | --- |
| `coming_soon.headline` | Tarif et, fotoğrafını göster veya linkini bırak. |
| `coming_soon.hero_description` | Aradığın ürünü bulmanı, özelliklerini anlamanı ve alternatifleri karşılaştırmanı kolaylaştırmak için geliştiriliyor. |
| `coming_soon.body` | ManiCepte ürünleri bulsun, benzerlerini çıkarsın ve mağaza fiyatlarını karşılaştırsın. |
| `coming_soon.hero_details_label` | ManiCepte ne yapar? |
| `coming_soon.greeting` | Selam, hoş geldin! |
| `coming_soon.greeting_body` | Ne aradığını birlikte bulacağız. |
| `coming_soon.greeting_invitation` | Hazır olduğumuzda seni de bekliyorum. |
| `coming_soon.stage_note` | Şu an erken erişim aşamasındayız. |
| `coming_soon.progress_goal` | İlk {hedef} kişiden biri ol. |
| `coming_soon.progress_note` | Erken erişim listemiz gerçek kayıtlarla güncelleniyor. Sıran geldiğinde sana haber vereceğiz. |
| `coming_soon.availability` | Henüz kullanıma açık değil. Birlikte başlamak için hazırlanıyoruz. |
| `coming_soon.cta_note` | Hesabınla devam et ya da yeni hesap aç; listeye otomatik eklenirsin. |
| `coming_soon.privacy_note` | Bilgilerin yalnızca erişim listesi için kullanılır. |
| `coming_soon.how_it_works_anchor` | Nasıl çalıştığını gör |
| `coming_soon.demo_eyebrow` | Örnek deneyim |
| `coming_soon.demo_title` | ManiCepte nasıl çalışır? |
| `coming_soon.demo_body` | Aklındakini tarif et, fotoğrafını göster veya linkini bırak. ManiCepte seçenekleri bulup karşılaştırsın. |
| `coming_soon.demo_scroll_label` | Aşağı Kaydır |
| `coming_soon.demo_notice` | Temsili önizleme |
| `coming_soon.demo_mode_describe` | Tarif et |
| `coming_soon.demo_mode_photo` | Fotoğraf göster |
| `coming_soon.demo_mode_link` | Link bırak |
| `coming_soon.demo_user_label` | Sen |
| `coming_soon.demo_assistant_label` | ManiCepte |
| `coming_soon.demo_user_message` | Gün boyu yürüyebileceğim, sade ve açık renkli bir spor ayakkabı arıyorum. |
| `coming_soon.demo_assistant_message` | Seni anladım. Rahat seçenekleri bulup fiyat ve özelliklerini karşılaştırıyorum. |
| `coming_soon.demo_composer_placeholder` | Ne aradığını anlat, fotoğrafını göster veya linkini bırak... |
| `coming_soon.demo_phase_labels` | Seni dinliyorum. · İhtiyacını alıyorum. · Neye önem verdiğini anlıyorum. · Seçenekleri araştırıyorum. · En iyi dengeyi buldum. |
| `coming_soon.demo_scroll_steps` | İhtiyacını anlat · ManiCepte anlasın · Seçenekleri araştırsın · En iyi dengeyi gör |
| `coming_soon.demo_product_insights` | Günlük rahatlık / Ekonomik seçenek / Sade tasarım, Hafif taban · Yürüyüş desteği / Dengeli seçenek / Destekli taban, Nefes alan yüzey · Hafif kullanım / Dayanıklı seçenek / Sağlam yapı, Kolay temizlik |
| `coming_soon.demo_price_label` | Fiyat (yanında üç parçalı göreli seviye çubuğu; tutar, para birimi ya da sayı yok) |
| `coming_soon.demo_price_levels` | seviyesi düşük · seviyesi orta · seviyesi yüksek (yalnızca ekran okuyucu) |
| `coming_soon.demo_winner` | En iyi fiyat-kalite dengesi |
| `coming_soon.demo_winner_short` | En iyi denge (dar ekranda görünen kısa rozet; tam metin ekran okuyucuda kalır) |
| `coming_soon.enrolled_title` | Listedesin. İyi ki geldin. |
| `coming_soon.build_eyebrow` | Geliştirme durumu |
| `coming_soon.build_title` | Neler hazırlıyoruz? |
| `coming_soon.build_body` | Erken erişim öncesindeki çalışma başlıklarımız. |
| `coming_soon.build_status_done` | Hazır |
| `coming_soon.build_status_in_progress` | Geliştiriliyor |
| `coming_soon.build_status_planned` | Planlanıyor |
| `coming_soon.build_item_link` | Ürün linkinden bulma |
| `coming_soon.build_item_natural` | Doğal dille arama |
| `coming_soon.build_item_image` | Görselle arama |
| `coming_soon.build_item_extension` | Chrome eklentisi |
| `coming_soon.follow_title` | Gelişmeleri takip et |
| `coming_soon.social_eyebrow` | ManiCepte günlüğü |
| `coming_soon.social_title` | Gelişmeleri birlikte takip edelim. |
| `coming_soon.social_body` | Yeni özellikleri, erken erişim davetlerini ve geliştirme notlarını resmi hesaplarımızda paylaşacağız. |
| `coming_soon.faq_eyebrow` | Merak ettiklerin |
| `coming_soon.faq_title` | Kısa cevaplar. |
| `coming_soon.questions.0.question` | ManiCepte'yi hemen kullanabilir miyim? |
| `coming_soon.questions.0.answer` | Henüz değil. Ürün bulma ve karşılaştırma deneyimini geliştiriyoruz. Listeye katılırsan hazır olduğunda haber alırsın. |
| `coming_soon.questions.1.question` | Erken erişime nasıl katılırım? |
| `coming_soon.questions.1.answer` | Erken erişime katıl butonundan hesabınla devam et veya yeni hesap aç. Listeye otomatik eklenirsin. |
| `coming_soon.questions.2.question` | Ne zaman açılacak? |
| `coming_soon.questions.2.answer` | İlk topluluk hedefimiz 5.000 kişi. Açılış için kesin bir tarih yok; ürün hazır olduğunda listedeki herkese haber vereceğiz. |
| `coming_soon.admin_login` | Admin Girişi |
| `coming_soon.admin_login_title` | Hesabınla giriş yap. |
| `coming_soon.footer_description` | ManiCepte yakında: aradığın ürünü bul, alternatiflerini keşfet, fiyatları karşılaştır. |
| `coming_soon.meta_title` | ManiCepte – Yakında |
| `coming_soon.meta_description` | ManiCepte yakında: aradığın ürünü bul, alternatiflerini keşfet ve farklı mağazalardaki fiyatları karşılaştır. Erken erişim listesine katıl. |
| `error.not_found_body_closed` | Bağlantı değişmiş ya da taşınmış olabilir. |

## Boş durumlar

| Anahtar | Metin |
| --- | --- |
| `empty.saved` | Henüz kaydettiğin ürün yok. |
| `empty.saved_description` | Beğendiğin bir ürünü kaydet; burada toplansın, fiyatlarını tek yerden takip et. |
| `empty.saved_action` | Keşfet |
| `saved.count` | {n} ürün (`/kaydettiklerim` başlığının yanındaki sayı) |
| `saved.remove` | Kaydettiklerimden kaldır: {ürün} (kart üstü kalp düğmesinin erişilebilir adı) |
| `saved.remove_error` | Ürün kaldırılamadı. Tekrar dener misin? |
| `saved.price_change_down` | Kaydettiğinden beri {tutar} düştü (%{yüzde}) — yüzde 0'a yuvarlanırsa parantez yazılmaz (karar 0159) |
| `saved.price_change_up` | Kaydettiğinden beri {tutar} arttı (%{yüzde}) |
| `saved.price_change_same` | Kaydettiğinden beri fiyatı değişmedi |
| `saved.price_change_insufficient` | Karşılaştırma için yeterli veri yok |
| `empty.alerts` | Alarmın yok. Bir ürünün fiyatı düşünce ya da bedenin gelince haber verelim. |
| `empty.history` | Henüz gezindiğin ürün yok. |
| `empty.creator_visitor` | Bu vitrin hazırlanıyor. |
| `empty.creator_owner` | İlk koleksiyonunu oluştur ve beğendiğin ürünleri ekle. |
| `empty.discovery` | Bugünlük içerik hazırlanıyor. |
| `empty.discovery_description` | Bu sırada aradığın ürünü yazarak ya da fotoğrafını yükleyerek başlayabilirsin. |
| `empty.discovery_action` | Aramaya başla |

## Alarm ve e-posta

| Anahtar | Metin |
| --- | --- |
| `alert.price_created` | {tutar} altına düşünce haber vereceğiz. |
| `alert.restock_created` | Stoğa girince haber vereceğiz. |
| `alert.size_created` | {beden} bedeni gelince haber vereceğiz. |
| `alert.sizes_created` | {bedenler} bedenleri gelince haber vereceğiz. |
| `email.login_subject` | Giriş bağlantın |
| `email.login_title` | Giriş bağlantın hazır |
| `email.login_action` | Giriş yap |
| `email.price_drop_subject` | {ürün} fiyatı düştü |
| `email.restock_subject` | {ürün} yeniden stokta |
| `email.price_drop_title` | Takip ettiğin ürünün fiyatı düştü |
| `email.restock_title` | Takip ettiğin ürün yeniden stokta |
| `email.size_restock_title` | Beklediğin beden yeniden stokta |
| `email.alert_action_price` | Teklifleri karşılaştır |
| `email.alert_action_restock` | Ürünü gör |
| `email.alert_done` | Bu alarm bir kez haber verir ve şimdi tamamlandı. Diğer alarmlarını {adres} adresinden görebilirsin. |
| `email.support_line` | Sorun mu var? {adres} adresine yazabilirsin. |
| `email.weekly_subject` | Kaydettiklerinden {n} tanesinin fiyatı düştü |
| `email.unsubscribe` | Bu bildirimleri almak istemiyorsan buradan kapatabilirsin. |
| `email.marketing_reason` | Bu e-postayı, {marka} hesabında {kapsam} için e-posta iznin açık olduğu için aldın. |
| `email.marketing_manage` | İzinlerini hesabından da yönetebilirsin. |
| `email.marketing_test_notice` | Bu bir test iletisidir. Gerçek alıcılara gönderilmedi; abonelikten çıkma bağlantısı test iletisinde çalışmaz. |
| `email.team_contact_title` | Yeni iletişim mesajı |
| `email.team_feedback_title` | Yeni geri bildirim |
| `email.team_body` | Gönderenin bilgileri ve mesajın metni bu e-postada yer almaz; gelen kutusundan okuyabilirsin. |
| `email.team_footer` | Bu bildirim, yönetimdeki e-posta ayarlarında ekip bildirimi açık olduğu için gönderildi. |
| `email.team_eyebrow` | Ekip bildirimi |
| `email.team_intro` | Formdan yeni bir kayıt geldi. Kısa özeti: |
| `email.team_action` | Gelen kutusunda aç |
| `email.visitor_contact_title` | Mesajını aldık |
| `email.visitor_feedback_title` | Geri bildirimini aldık |
| `email.visitor_contact_followup` | Mesajını inceleyip bu adrese yanıt vereceğiz. Eklemek istediğin bir şey olursa bu e-postayı yanıtlaman yeterli. |
| `email.visitor_feedback_followup` | Her geri bildirime tek tek yanıt veremeyebiliriz; ürünü geliştirirken hepsini dikkate alırız. |
| `email.visitor_not_you` | Bunu sen göndermediysen bu e-postayı yok sayabilirsin; başka bir işlem gerekmez. |
| `unsubscribe.title` | E-posta aboneliği |
| `unsubscribe.body` | Şu konulardaki e-postaları almak istemiyorsan aşağıdaki düğmeye bas: {kapsam}. |
| `unsubscribe.submit` | Abonelikten çık |
| `unsubscribe.done_title` | Abonelikten çıktın |
| `unsubscribe.done_body` | Artık {kapsam} için e-posta almayacaksın. Güvenlik iletileri ve kurduğun fiyat alarmları gibi hesap iletileri bundan etkilenmez. |
| `unsubscribe.invalid_title` | Bağlantı geçersiz |
| `unsubscribe.invalid_body` | Bu bağlantı geçersiz ya da artık kullanılamıyor. Test iletilerindeki bağlantı da çalışmaz. |

Ekibe bildirim ve ziyaretçiye onay (karar 0222) de işlemseldir. Ekip bildirimi gönderenin
e-postasını ve mesaj metnini **taşımaz**; ziyaretçi onayı kullanıcının yazdığı metni
**yankılamaz**. İkisi de yönetimde `/yonetim/eposta` anahtarlarıyla açılır ve varsayılan
olarak kapalıdır.

Giriş, fiyat alarmı ve stok bildirimi **işlemsel iletidir.** Haftalık özet ve
yönetimden gönderilen e-posta kampanyaları **ticari iletidir** ve ayrı izin
gerektirir (`kvkk.md`, karar 0048). Ticari iletinin altbilgisi
(`email.marketing_reason`, `email.unsubscribe`, `email.marketing_manage`)
yönetici tarafından değiştirilemez.

## Yönetim

Rol gerektiren `/yonetim/*` ekranları için. Erişim `requireCapability(<yetenek>)`
ile her sayfa ve server action'da ayrı ayrı zorlanır (`app/lib/dal.ts`); core
mutasyonu aynı yeteneği tekrar denetler (docs/decisions/0039).

| Anahtar | Metin |
| --- | --- |
| `admin.login.title` | Yönetim girişi |
| `admin.login.intro` | Yönetim paneline yetkili hesabınla giriş yap. Yönetim oturumu en fazla 7 gün sürer. |
| `admin.login.no_access` | Bu hesabın yönetim yetkisi yok. Yetkili bir hesapla giriş yap. |
| `admin.login.expired` | Yönetim oturumun 7 günü doldurdu. Güvenlik için yeniden giriş yap. |
| `admin.login.idle` | 24 saattir işlem yapılmadığı için yönetim oturumun kapandı. Yeniden giriş yap. |
| `admin.login.reauth` | Bu işlem için yakın zamanda giriş yapmış olman gerekiyor. Yeniden giriş yap. |
| `admin.login.back` | Siteye dön |
| `admin.reauth_link` | Yeniden giriş yap |
| `admin.matching.title` | Eşleştirme kuyruğu |
| `admin.matching.queue_count` | Kuyrukta {n} eşleştirme bekliyor |
| `admin.matching.offer_label` | Mağaza teklifi |
| `admin.matching.product_label` | Kayıtlı ürün |
| `admin.matching.approve` | Onayla |
| `admin.matching.reject` | Reddet |
| `admin.matching.skip` | Atla |
| `admin.matching.shortcuts` | Kısayollar: A onayla, R reddet, S atla |
| `admin.matching.empty` | Kuyruk boş. |
| `admin.matching.batch_done` | Bu grup bitti. Yeni bir grup için sayfayı yenile. |
| `admin.matching.reload` | Yenile |
| `admin.lexicon.title` | Sözlük |
| `admin.lexicon.add` | Yeni satır ekle |
| `admin.lexicon.save` | Kaydet |
| `admin.lexicon.cancel` | Vazgeç |
| `admin.lexicon.edit` | Düzenle |
| `admin.lexicon.filter` | Filtrele |
| `admin.lexicon.clear_filter` | Temizle |
| `admin.lexicon.field_kind` | Tür |
| `admin.lexicon.field_surface` | Yüzey |
| `admin.lexicon.field_normalized` | Normalize |
| `admin.lexicon.field_weight` | Ağırlık |
| `admin.lexicon.search_placeholder` | Ara |
| `admin.lexicon.kind_all` | Tümü |
| `admin.lexicon.empty` | Sözlükte satır yok. |
| `admin.lexicon.tier3_heading` | Son 7 günde kademe 3'e düşen sorgular |
| `admin.lexicon.tier3_empty` | Şu an aday yok. Kademe 3 (model) henüz devrede değil; o zamana kadar bu liste boş kalır. |
| `admin.lexicon.intro` | Kaydedilen değişiklik aramayı hemen etkiler ve denetim kaydına yazılır. |
| `admin.lexicon.delete` | Sil |
| `admin.lexicon.delete_title` | Satırı sil |
| `admin.lexicon.delete_body` | "{yüzey}" ({tür}) sözlükten silinecek. Arama hemen etkilenir; silinen değer denetim kaydında kalır. |
| `admin.lexicon.duplicate` | Bu tür ve yüzeyle başka bir satır zaten var. |
| `admin.lexicon.not_found` | Satır bulunamadı; başka bir yerde silinmiş olabilir. Sayfayı yenile. |
| `admin.lexicon.save_failed` | Kaydedilemedi. Tekrar dene. |
| `admin.lexicon.prev_page` | Önceki |
| `admin.lexicon.next_page` | Sonraki |
| `admin.matching.conflict` | Bu teklif bu arada başka bir ürüne bağlanmış. Reddedebilir ya da atlayabilirsin. |
| `admin.matching.already_decided` | Bu satır başka bir yerde zaten karara bağlanmış. |
| `admin.matching.save_failed` | Karar kaydedilemedi. Tekrar dene. |
| `admin.shell.title` | Arilla yönetim |
| `admin.shell.back_to_site` | Siteye dön |
| `admin.shell.nav_overview` | Genel bakış |
| `admin.shell.nav_audit` | Denetim kaydı |
| `admin.confirm.cancel` | Vazgeç |
| `admin.overview.title` | Genel bakış |
| `admin.overview.no_search_metrics` | Arama sayısı ve sonuçsuz arama oranı burada yok: arama günlüğü henüz tutulmuyor. |
| `admin.overview.attention_heading` | Dikkat gerektiren mağazalar |
| `admin.overview.attention_empty` | Son koşusu başarısız ya da kısmi biten mağaza yok. |
| `admin.audit.title` | Denetim kaydı |
| `admin.audit.intro` | Yönetim ekranlarındaki her değişiklik burada, değiştirilemez olarak tutulur. Yeniden eskiye. |
| `admin.audit.empty` | Kayıt yok. |
| `admin.audit.older` | Daha eski kayıtlar |
| `admin.audit.newest` | En yeniye dön |
| `admin.matching.reject_reason_title` | Red nedeni |
| `admin.matching.reason.not_same_product` | Farklı ürün |
| `admin.matching.reason.different_color` | Farklı renk |
| `admin.matching.reason.different_size` | Farklı boyut/hacim |
| `admin.matching.reason.bad_data` | Bozuk veri |
| `admin.matching.reason.other` | Diğer |
| `admin.matching.reason.superseded` | Başka aday onaylandı |
| `admin.matching.reject_without_reason` | 0 Belirtmeden reddet |
| `admin.matching.copy_url` | Adresi kopyala |
| `admin.matching.history_title` | İnceleme geçmişi |
| `admin.merchants.title` | Mağazalar |
| `admin.merchants.readonly_note` | Feed ayarları, komisyon ve para birimi kanıtı burada düzenlenmez; kaynakta ve komut satırında kalır. |
| `admin.merchants.deactivate` | Veri toplamayı kapat |
| `admin.merchants.activate` | Veri toplamayı aç |
| `admin.merchants.deactivate_body` | Kapalı mağaza için sonraki toplama koşusu çalışmadan durur. Mevcut teklifler silinmez. |
| `admin.merchants.activate_body` | Açmak Shopify para birimi kapısını atlamaz; doğrulanmamış mağaza yine toplanmaz. |
| `admin.merchants.reason_label` | Gerekçe (denetim kaydına yazılır) |
| `admin.merchants.confirm_label` | Onaylamak için mağazanın kısa adını yaz: {slug} |
| `admin.merchants.stale_session` | Güvenlik için bu işlemden önce yeniden giriş yap (son girişin 1 saatten eski). |
| `admin.merchants.aggregates_pending` | Kaydedildi. Ürünlerin fiyat özeti gece onarımında tamamlanacak. |
| `admin.ingest.title` | Veri toplama |
| `admin.ingest.note` | Koşular komut satırı ya da zamanlayıcıdan çalışır; bu ekran yalnızca izlerini gösterir. |
| `admin.ingest.quarantine_note` | Karantinada: dosya önceki sürümlerden çok küçük. Kendiliğinden kalkmaz; onay komutu İşlemler sayfasında. |
| `admin.catalog.products_title` | Ürünler |
| `admin.catalog.offers_title` | Teklifler |
| `admin.search_diagnostics.title` | Arama tanısı |
| `admin.search_diagnostics.note` | Bir sorgunun /ara'da nasıl işlendiğini gösterir. Gerçek arama çalışır ama önbelleğe, arama sayacına ve analitiğe yazılmaz. |
| `admin.search_diagnostics.rate_limited` | Dakikada en fazla {n} tanı çalıştırılabilir. Biraz bekle. |
| `admin.link.title` | Link araması |
| `admin.images.title` | Görsel arama |
| `admin.images.note` | Yüklenen görseller burada gösterilmez; ham dosya en fazla 30 gün saklanır. |
| `admin.seo.title` | SEO tanısı |
| `admin.seo.not_search_console` | Arilla'nın kendi katalog ve sitemap verisinden üretilir. Search Console verisi değildir: tarama, dizine ekleme, gösterim ya da tıklama sayısı burada yok. |
| `admin.operations.title` | İşletim |
| `admin.operations.note` | Veritabanından okunabilen sağlık sinyalleri. İş geçmişi tablosu olmadığı için işlerin durumu ürettikleri verinin tazeliğinden okunur ("son kanıt"). |
| `admin.users.title` | Kullanıcılar |
| `admin.users.note` | Destek için tek hesap bulma. Arama ve görüntüleme denetim kaydına yazılır; aranan değer yazılmaz. |
| `admin.users.not_found` | Bu bilgiyle eşleşen hesap yok. |
| `admin.users.input_invalid` | E-posta, telefon (+90…) ya da hesap kimliği gir. |

## Trend yayın takvimi (karar 0319, `TRENDS_SCHEDULE_POLICY=on`)

Public bilgi notları (`/trendler/<slug>`; yalnız politika açıkken) ve yönetim metinleri. Tarihler
Europe/Istanbul günleridir; "son gün" dahildir.

| Anahtar | Metin |
| --- | --- |
| `trend.schedule.season_ended` | Bu koleksiyonun sezonu sona erdi. Fiyatlar ve stok durumu güncel olmayabilir; ürün sayfalarında güncel fiyatları görebilirsin. |
| `trend.schedule.campaign_ended` | Bu kampanya sona erdi. Fiyatlar ve stok durumu güncel olmayabilir; ürün sayfalarında güncel fiyatları görebilirsin. |
| `trend.schedule.upcoming` | Bu koleksiyon {gün} tarihinde yayına girecek. ({gün} örn. 15 Nisan 2027) |
| `trend.schedule.upcoming_fallback` | Bu koleksiyon yakında yayına girecek. |
| `admin.trend.phase.permanent` | Kalıcı |
| `admin.trend.phase.live` | Sezonda |
| `admin.trend.phase.upcoming` | Yaklaşıyor |
| `admin.trend.phase.ended` | Sezon dışı (kampanyada: Bitti) |
| `admin.trend.phase.unscheduled` | Takvimsiz |
| `admin.trend.warn.published_ended` | Yayında ama takvimi bitti. |
| `admin.trend.warn.published_upcoming` | Yayında ama takvimi henüz başlamadı. |
| `admin.trend.warn.featured_inactive` | Öne çıkan işaretli ama sezon dışı; öne çıkanlarda etkisiz. |
| `admin.trend.warn.seasonal_unscheduled` | Sezonluk ama takvimi yok; her zaman listelenir. |
| `admin.trend.warn.campaign_incomplete` | Kampanyada başlangıç ve bitiş günü ikisi de gerekli. |
| `admin.trend.warn.draft_expired` | Taslak ama takvimi çoktan bitti; yeniden planla ya da arşivle. |
| `admin.trend.warn.evergreen_window` | Kalıcı koleksiyonda tarih yok sayılır. |
| `admin.trend.schedule.legend` | Yayın takvimi (Europe/Istanbul günleri) |
| `admin.trend.schedule.first_day` | İlk gün (isteğe bağlı) |
| `admin.trend.schedule.last_day` | Son gün, bu gün dahil (isteğe bağlı) |
| `admin.trend.schedule.shift_year` | Tarihleri +1 yıl taşı (29 Şubat, hedef yıl artık değilse 28 Şubat olur) |
| `admin.trend.schedule.legacy` | Kayıtlı tarih gün sınırında değil (eski saatli kayıt). Bu alanlara dokunmadığın sürece olduğu gibi korunur. |
| `admin.trend.schedule.policy_off` | Takvim politikası KAPALI: bu tarihler şu an public listeleri etkilemez; yalnız açıldığında geçerli olur. |
| `admin.trend.schedule.policy_on` | Takvim politikası açık: bu gün sınırları public listeleri belirler. |
| `admin.trend.schedule.err_range` | Başlangıç günü bitiş gününden sonra olamaz. |
| `admin.trend.schedule.err_campaign` | Kampanya için başlangıç ve bitiş günü zorunlu. |
| `admin.trend.list.not_listed` | Listede değil (takvim) |
| `admin.trend.list.leaves_on_policy` | Politika açılınca listeden çıkar |

## Hukuki

| Anahtar | Metin |
| --- | --- |
| `legal.affiliate_notice` | Bazı bağlantılardan alışveriş yaptığında komisyon kazanabiliriz. Bu, sana gösterdiğimiz fiyatı değiştirmez. |
| `legal.sponsored_badge` | Sponsorlu |
| `legal.price_disclaimer` | Fiyat ve stok bilgisi mağazalardan alınır, gecikmeli olabilir. |
| `legal.consent_history` | Gezinme geçmişimi kaydet, bana daha iyi öneriler göster. |
| `legal.consent_marketing` | E-posta ile {kapsam} gelsin. Güvenlik ve hesap e-postaları bundan etkilenmez. |
| `legal.consent_discovery` | Bulduğum ürünler isimsiz olarak keşfet akışında görünebilsin. |
| `legal.delete_warning` | Bu işlem geri alınamaz. |
| `account.delete_failed` | Hesabın silinemedi. Biraz sonra tekrar dene. |
| `history.clear_confirm` | Gezinme geçmişin silinsin mi? |
| `history.clear_description` | Baktığın ürünlerin listesi silinir. Bu işlem geri alınamaz. |
| `history.clear_confirm_action` | Geçmişi sil |
| `history.clear_pending` | Siliniyor |
| `account.delete_confirm` | Hesabın silinsin mi? |
| `account.delete_confirm_action` | Hesabımı sil |
| `account.delete_pending` | Siliniyor |
| `history.clear_failed` | Geçmişin silinemedi. Biraz sonra tekrar dene. |
| `account.data_download` | Verilerimi indir |
| `account.delete_staff_blocked` | Yönetim yetkisi olan bir hesap silinemez. Önce yetkinin kaldırılması için ekiple iletişime geç. |
| `account.logout_all` | Tüm cihazlardan çıkış yap |
| `admin.users.revoke_sessions` | Tüm oturumları kapat |
| `admin.campaign.test_recipient_not_allowed` | Test e-postası yalnızca kendi adresine ya da izinli test adreslerine gönderilebilir. |

Rıza kutuları **işaretsiz** gelir ve girişin ön koşulu değildir.

Yasal sayfaların gövde metni (hitap "siz") sayfa dosyalarında durur:
`apps/web/app/{gizlilik,kvkk-aydinlatma,cerez,kosullar,affiliate-aciklamasi,sirket-bilgileri}/page.tsx`.
Şirket kimliği metin değil yapılandırmadır: tek kaynağı
`packages/core/src/config/legal-identity.ts` (karar 0038).

| Anahtar | Metin |
| --- | --- |
| `legal.affiliate_notice_link` | Affiliate açıklaması |
| `legal.identity_pending` | Hizmeti işleten tüzel kişiliğin tescil bilgileri tamamlandığında bu sayfada yayımlanacaktır. |

## Çerez rızası (karar 0038)

Karar 0330: çerez bandı kaldırıldı; `consent.banner_*` ve `consent.manage` artık gösterilmez.
Kayıt panelinde işaretli gelen kutu: "E-posta ile {marka} haberleri gönder: {kapsam}. İstediğin zaman kapatabilirsin."

`{kapsam}` her yerde aynıdır (karar 0333): "ürün güncellemeleri, yeni özellikler, kampanya ve fırsatlar".

Banner ve tercih paneli sitenin genel "sen" dilindedir. Üç düğme aynı görsel
ağırlıktadır; hiçbiri vurgulanmaz.

| Anahtar | Metin |
| --- | --- |
| `consent.banner_title` | Çerez tercihleri |
| `consent.banner_body` | Zorunlu çerezler siteyi çalıştırır. Diğerleri yalnızca izninle kullanılır. |
| `consent.reject_all` | Reddet |
| `consent.manage` | Ayarla |
| `consent.accept_all` | Kabul et |
| `consent.save` | Tercihleri Kaydet |
| `consent.close` | Kapat |
| `consent.panel_title` | Çerez tercihleri |
| `consent.panel_description` | Kesinlikle gerekli çerezler her zaman açıktır. Diğer kategoriler sen açmadıkça kapalı kalır. |
| `consent.necessary_title` | Kesinlikle gerekli |
| `consent.necessary_body` | Oturum, güvenlik, giriş, arama limiti, tema ve bu tercihin kaydı. Kapatılamaz. |
| `consent.functional_title` | İşlevsel |
| `consent.functional_body` | İsteğe bağlı site özelliklerini hatırlar. |
| `consent.analytics_title` | Analitik / performans |
| `consent.analytics_body` | Sitenin nasıl kullanıldığını ve performansını ölçer. |
| `consent.marketing_title` | Reklam / affiliate ölçüm |
| `consent.marketing_body` | Google Ads ve Meta reklamlarının etkisini cihazında ölçer. |
| `consent.category_unused` | Şu an bu kategoride kullandığımız bir teknoloji yok. (yalnız işlevsel kategoride) |
| `consent.always_on` | Her zaman açık. |
| `consent.links_label` | Politikalar |

## SEO

Arama sonucunda görünen ama sayfada gösterilmeyen metinler (D6). `{ürün}` ve
`{marka}` ham veriden gelir, yazılı metin değildir.

| Anahtar | Metin |
| --- | --- |
| `seo.product_title` | {ürün} – {marka} fiyat karşılaştırma |
| `seo.product_title_no_brand` | {ürün} fiyat karşılaştırma |
| `seo.product_description` | {ürün} fiyatlarını karşılaştır, en uygun fiyatlı mağazayı bul. |

Paylaşım önizlemesi (Open Graph, Twitter Card) aynı başlık ve açıklamayı kullanır; trend
sayfasında başlık marka eki olmadan trend adıdır (marka `og:site_name`'de). Önizlemede fiyat
yazılmaz: platformlar önizlemeyi günlerce önbellekte tutar, fiyat bayatlar.

## Paylaşım

Ürün ve trend sayfasındaki "Paylaş" düğmesi. Giriş istemez, analitik olayı göndermez.
Paylaşılan adres kanonik sayfa adresidir (sorgu dizisi yok).

| Anahtar | Metin |
| --- | --- |
| `share.copied` | Bağlantı kopyalandı |
| `share.failed` | Bağlantı kopyalanamadı. Adresi seçip kopyalayabilirsin. |
| `share.field_product` | Ürün bağlantısı |
| `share.field_trend` | Koleksiyon bağlantısı |

### Sohbet paylaşımı (karar 0256)

Sohbet başlığındaki dairesel Paylaş düğmesi ve herkese açık sayfa. Analitik olayı göndermez.

| Anahtar | Metin |
| --- | --- |
| `share.conversation_action` | Paylaş (erişilebilir ad: Sohbeti paylaş) |
| `share.conversation_copied` | Bağlantı kopyalandı. |
| `share.conversation_shared` | Bağlantı paylaşıldı. |
| `share.conversation_notice` | Bağlantıyı bilen herkes bu sohbeti görebilir. Görsellerin paylaşılmaz. |
| `share.conversation_revoke` | Paylaşımı kapat |
| `share.conversation_revoked` | Paylaşım kapatıldı. Bağlantı artık açılmıyor. |
| `share.conversation_failed` | Bağlantı kopyalanamadı. Adresi seçip kopyalayabilirsin. |
| `share.conversation_rate_limited` | Bugün çok fazla bağlantı oluşturdun. Yarın yeniden dene. |
| `share.conversation_page_title` | Paylaşılan sohbet |
| `share.conversation_page_intro` | Bu sohbet bir kullanıcı tarafından paylaşıldı. Görseller ve oylar gösterilmez. |

Kaynak: `apps/web/app/sohbet/share-copy.ts`.

## Link araması

Kaynak: `apps/web/app/ara/link/link-search-copy.ts` (docs/decisions/0035).

Geçici olarak kapalı (`LINK_SEARCH_PUBLIC = false`): `/ara/link` yalnızca
"Yakında" durumunu gösterir — başlık `Yakında`, açıklama "Link ile ürün arama
özelliği yakında aktif olacak. Şimdilik ürün adını yazarak ya da fotoğraf
yükleyerek arayabilirsin.", arama kutusu "Ürün adı, marka ya da kısa bir tarif
yaz". Ana sayfa "Ürün linki yapıştır" kartını ve kutudaki "Ürün linki"
ifadesini göstermez.

| Anahtar | Metin |
| --- | --- |
| `link_search.pending_title` | Ürün inceleniyor… |
| `link_search.results_title` | Bu ürüne benzer sonuçlar |
| `link_search.same_title` | Bu ürün ManiCepte'de de var |
| `link_search.source_label` | İncelediğin ürün |
| `link_search.source_note` | Bu ürün başka bir sitede. Aşağıdakiler ManiCepte kataloğundan. |
| `link_search.empty_title` | Bu ürüne benzeyen bir şey bulamadık. |
| `link_search.timeout_title` | İnceleme beklenenden uzun sürüyor. |
| `link_search.robots_disallowed` | Bu site ürün sayfasının okunmasına izin vermiyor. |
| `link_search.no_product` | Bu sayfada ürün bilgisi bulamadık. |
| `link_search.daily_limit` | Bugünlük bağlantı arama hakkın doldu. |

"Aynı ürün" yalnızca barkod ya da marka + üretici kodu eşleşmesinde yazılır;
görsel benzerlik "aynı" diye etiketlenmez.

## Sohbette link araması (karar 0090)

Kaynak: `apps/web/app/sohbet/chat-copy.ts` (`CHAT_LINK_COPY`) ve çekirdekteki
`chatLinkFailureCopy`. Bayrak: `CHAT_LINK_ENABLED` (varsayılan kapalı).

| Anahtar | Metin |
| --- | --- |
| `chat_link.pending_title` | Bağlantıdaki ürün inceleniyor… |
| `chat_link.pending_description` | Ürün bilgilerini okuyup kataloğumuzda benzerlerini arıyorum. |
| `chat_link.wait_timed_out` | İnceleme beklenenden uzun sürüyor. Sayfayı yenileyerek tekrar bakabilirsin. |
| `chat_link.source_label` | İncelediğin ürün |
| `chat_link.same_title` | Aynı ürün |
| `chat_link.similar_title` | Benzer ürünler |
| `chat_link.text_only_note` | Ürün görseli kullanılamadı, ürün adına ve markasına göre aradım. |
| `chat_link.preferences_label` | Tercihlerin |
| `chat_link.unapplied` | Şu tercihi uygulayamadım, katalog verisi yetersiz: renk. |

Kaynak ürünün fiyatı yalnızca sayfanın yapılandırılmış verisinden geliyorsa
yazılır; fiyatsız kaynakta fiyat gösterilmez. Mağaza bağlantısı yalnızca
`/git/<offerId>?surface=search` ile verilir.

## Sohbette yapılandırılmış aksiyon (karar 0233)

Kaynak: `packages/core/src/chat/service.ts` (`ACTION_ASSISTANT_TEXT`) ve `apps/web/app/sohbet/chat-copy.ts`. Bayrak: `CHAT_TURN_V3`
(varsayılan kapalı). Çip ya da takip önerisinin etiketi kullanıcı mesajı olarak yazılır; model
çağrılmaz.

| Anahtar | Metin |
| --- | --- |
| `chat.action_applied` | Tercihini uyguladım. |
| `chat.action_busy` | Önce devam eden yanıtı bekle, sonra tekrar dene. |
| `chat.action_stale` | Sonuçlar bu arada değişti. Sayfayı yenileyip tekrar dener misin? |
| `chat.action_failed` | Bu tercihi şu an uygulayamadım, tekrar dener misin? |

## Sohbette bütçe sorusu (plan F2, netleştirme kapısı)

Kaynak: `packages/core/src/chat/clarify-gate.ts`. Bayrak: `CHAT_CLARIFY_POLICY` (`off` | `shadow` | `on`,
varsayılan kapalı). Seçenekler kategorinin gerçek fiyat yüzdeliklerinden (p25/p50/p75, 2 anlamlı
basamağa yuvarlanmış TL) üretilir; model çağrılmaz. "Atla" ve serbest cevap her zaman açıktır.

| Anahtar | Metin |
| --- | --- |
| `chat.budget_title` | Bütçen ne kadar? |
| `chat.budget_message` | Sonuçları senin için daraltmak adına önce bütçeni sorayım; istersen atlayabilirsin. |
| `chat.budget_option_below` | {a} TL altı |
| `chat.budget_option_range` | {a} TL – {b} TL |
| `chat.budget_option_above` | {c} TL üstü |

**Model önerili soru (karar 0245, `CHAT_MODEL_QUESTION=on`).** Soru başlığı ve seçenekler modelden
gelir (kullanım amacı / stil / alt tür; doğrulanır). Sunucu yalnız aşağıdaki mesajı ekler.

| Anahtar | Metin |
| --- | --- |
| `chat.model_question_message` | Sonuçları daha isabetli göstermem için tek bir şey sorayım; istersen atlayabilirsin. |

## Sohbette uyarlanabilir soru paneli (karar 0283, `CHAT_CLARIFY_V2=on`)

Kaynak: `apps/web/app/sohbet/chat-copy.ts`. Soru başlığı, seçenekler ve açıklamalar modelden ya da
katalogdan gelir; sabit kategori metni yoktur. Katalog kaynaklı soruda mesaj, soru başlığının
kendisidir (şablon cümle yok). "Atla" ve serbest cevap her zaman açıktır.

| Anahtar | Metin |
| --- | --- |
| `chat.panel_multi_hint` | Birden fazla seçebilirsin. |
| `chat.panel_continue` | Devam |
| `chat.panel_other_placeholder` | Başka bir cevap yaz |

## Sohbette takip önerileri (plan F3, karar 0246, `CHAT_FOLLOWUPS=on`)

Kaynak: `packages/core/src/chat/follow-ups.ts` (`FOLLOW_UP_COPY`). Öneriler gösterilen kartların gerçek
fiyatlarından ve güncel niyetten türetilir; tıklama modele gitmez. Bütçe eşiği kart fiyatlarının medyanının
iki anlamlı basamağa yuvarlanmış TL değeridir ve altında en az üç ürün yoksa önerilmez.

| Anahtar | Metin |
| --- | --- |
| `chat.followups_label` | Sonraki adımlar |
| `chat.followup_budget` | {tl} TL altını göster |
| `chat.followup_cheaper` | Daha uygun fiyatlıları göster |
| `chat.followup_relax_price` | Fiyat sınırını kaldır |
| `chat.followup_relax_colors` | Renk filtresini kaldır |
| `chat.followup_relax_size` | Beden filtresini kaldır |
| `chat.followup_relax_brand` | Marka filtresini kaldır |
| `chat.followup_facet` | {değer} olanları göster (karar 0252; değer facet profilinden) |

## Sohbette cevap ürün kartları (karar 0270, `CHAT_ANSWER_PRODUCT_REFS=on`)

Kaynak: `apps/web/app/sohbet/chat-copy.ts`. Kartlar doğrulanan cevabın dayandığı gerçek ürünlerdir; öneri ya da gerekçe metni eklenmez.

| Anahtar | Metin |
| --- | --- |
| `chat.answer_products` | Cevabın dayandığı ürünler |

## Sohbette görsel karşılaştırma (karar 0268, `CHAT_COMPARE_SAFE=on`)

Kaynak: `chat-copy.ts` ve `packages/core/src/chat/safe-compare.ts` (açıklama paragrafları). Kazanan ya da öneri etiketi yoktur.

| Anahtar | Metin |
| --- | --- |
| `chat.compare_label` | Karşılaştırma |
| `chat.compare_gap` | Fiyat farkı: {tutar} (yüksek fiyata göre %{yüzde}) |
| `chat.compare_same_price` | Fiyatlar aynı |
| `chat.compare_gap_unknown` | Fiyat farkı hesaplanamadı; en az bir ürünün fiyatı yok. |
| `chat.compare_approximate` | kurla çevrilmiş yaklaşık tutar |
| `chat.compare_starting_prices` | başlangıç fiyatlarına göre |
| `chat.compare_unknown` | Belirtilmemiş |
| `chat.compare_gap_condition` | Ürün durumları farklı olduğu için fiyat farkı hesaplanmadı; fiyatlar doğrudan kıyaslanamaz. |
| `chat.compare_no_distinct` | Ayırt edici değer yok |
| `chat.compare_open` | Ayrıntılı karşılaştır |
| `chat.compare_partner_unknown` | “{seçenek}” ile neyi karşılaştıracağımı anlayamadım; diğer modeli de yazar mısın? |
| `chat.compare_option_missing` | “{seçenek}” için eşleşen ürün bulamadım, karşılaştırma yapamadım. |

## Sohbette sonuç değerlendirmesi (karar 0234, `CHAT_ANALYSIS=on`)

Paragraflar modelden gelir ve her biri sunucuda kart verilerine karşı doğrulanır (0203); aşağıdakiler
sabit metinlerdir.

| Anahtar | Metin |
| --- | --- |
| `chat.analysis_label` | Asistanın değerlendirmesi |
| `chat.analysis_pending` | Sonuçları değerlendiriyorum… |
| `chat.analysis_basis` | (kaldırıldı) |
| `chat.analysis_slow` | Biraz uzun sürüyor, ürünlere bu sırada bakabilirsin. |
| `chat.reason_more` | Devamı |
| `chat.reason_less` | Daha az |
| `chat.price_at_analysis` | Değerlendirme yazıldığında: {fiyat} |
| `chat.summary` | {n} ürün bulundu |
| `chat.advisor_picks_label` | Öne çıkanlar |
| `chat.advisor_notes_label` | Farklar ve fiyat |
| `chat.advisor_advice_label` | Karar verirken |
| `chat.advisor_followups_label` | Devam önerileri |
| `chat.advisor_open_product` | Ürünü aç |

## Sohbet turu aşama satırı (karar 0247, `CHAT_SSE=on`)

| Anahtar | Metin |
| --- | --- |
| `chat.stage_searching` | Sonuçları getiriyorum… |

## Sohbette fotoğraf izni (karar 0101, 0105, 0309)

Kaynak: `apps/web/app/sohbet/chat-image-consent-copy.ts`. Metin değişince `CHAT_IMAGE_CONSENT_VERSION` artar.
Yalnızca kodun gerçekte yaptığı şeyler yazılır; hukuk onayı bekleyen beyanlar (model eğitimi, sağlayıcı
saklama süresi, aktarım dayanağı) yazılmaz. Kutudaki fotoğraf önizlemesine bağlı balon; telefonda kompakt
alt panel (karar 0309; metin ve sürüm 0105 ile aynı). Özet cümle gruplarına bölünerek (karakteri
değişmeden) gösterilir.

| Anahtar | Metin |
|---|---|
| `chat_image.title` | Fotoğrafı eklemek için iznin gerekiyor |
| `chat_image.summary` | Gönder'e basana kadar fotoğraf cihazından çıkmaz. Gönderince sunucumuzda küçültülür, konum gibi üst bilgileri silinir ve aradığın ürünü anlamak için Google'ın Gemini yapay zekâ hizmetine gönderilir; bu, verinin yurt dışına aktarılması anlamına gelebilir. Sohbetinle birlikte en geç 90 gün saklanır, yalnızca sen görürsün. Başka kişilerin yer aldığı ya da kimlik, kart, adres gibi bilgi içeren fotoğraf ekleme. |
| `chat_image.accept` | İzin ver ve fotoğrafı ekle |
| `chat_image.decline` | Vazgeç |
| `chat_image.withdraw` | İznini istediğin zaman Hesabım > Gizlilik tercihleri sayfasından geri çekebilirsin. |

Hesabım > Gizlilik tercihleri: aynı bilgilendirme, izin durumu ve geri çekme düğmesi. Kabul ve ret eşit görsel ağırlıkta, onay kutusu yok, önceden işaretli bir şey yok.

## Sohbet geri bildirimi (karar 0079)

Hitap "sen". Metinler `apps/web/app/sohbet/chat-copy.ts`. Neden kodları kodda
İngilizce, metinleri Türkçedir.

| Anahtar | Metin |
| --- | --- |
| `chat.feedback_question` | Bu yardımcı oldu mu? |
| `chat.feedback_yes` | Evet, yardımcı oldu |
| `chat.feedback_no` | Hayır, yardımcı olmadı |
| `chat.feedback_thanks` | Teşekkürler, not aldım. |
| `chat.feedback_failed` | Kaydedemedim, tekrar dener misin? |
| `chat.feedback_rate_limited` | Çok sık oy verdin. Biraz sonra tekrar dener misin? |
| `chat.feedback_dialog_title` | Bu yanıtı nasıl iyileştirebiliriz? |
| `chat.feedback_reason_label` | Sorun nedeni |
| `chat.feedback_reason_placeholder` | Bir neden seç (isteğe bağlı) |
| `chat.feedback_reason.not_found` | Aradığım ürünleri bulamadı |
| `chat.feedback_reason.irrelevant` | Alakasız ürünler önerdi |
| `chat.feedback_reason.misunderstood` | İsteğimi yanlış anladı |
| `chat.feedback_reason.wrong_info` | Yanlış bilgi verdi |
| `chat.feedback_reason.wrong_price_or_product` | Fiyat veya ürün bilgisi hatalı |
| `chat.feedback_reason.slow` | Yanıt çok yavaştı |
| `chat.feedback_reason.other` | Diğer |
| `chat.feedback_comment_label` | Ayrıntı ekle (isteğe bağlı) |
| `chat.feedback_comment_placeholder` | Ne yanlıştı ya da ne eksikti? |
| `chat.feedback_comment_hint` | Kişisel bilgi yazma. En fazla 500 karakter. |
| `chat.feedback_cancel` | İptal |
| `chat.feedback_submit` | Gönder |
| `chat.feedback_submitting` | Gönderiliyor |

## Geri bildirim (karar 0045)

Hitap "siz" (ürün sahibinin verdiği metin). Ürün adı bu metinlerde de
yayındaki marka "ManiCepte" (karar 0045 §9). Metinler
`apps/web/app/geri-bildirim/feedback-copy.ts`.

| Anahtar | Metin |
| --- | --- |
| `feedback.title` | ManiCepte'yi birlikte geliştirelim |
| `feedback.description` | Eksik gördüğünüz, geliştirilmesini istediğiniz veya sorun yaşadığınız noktaları bize iletebilirsiniz. |
| `feedback.category_label` | Geri bildirim türü |
| `feedback.category_placeholder` | Tür seçin |
| `feedback.category.*` | Öneri · Hata bildirimi · Özellik isteği · Tasarım / kullanım deneyimi · Ürün / mağaza önerisi · Diğer |
| `feedback.title_label` | Başlık |
| `feedback.title_placeholder` | Arama sonuçlarında filtreleme olmalı |
| `feedback.message_label` | Açıklama |
| `feedback.priority.*` | Düşük · Orta · Yüksek |
| `feedback.email_label` | E-posta (isteğe bağlı) |
| `feedback.email_hint` | Yanıt almak isterseniz e-posta adresinizi bırakabilirsiniz. |
| `feedback.auth_notice` | Giriş yaptığınız için geri bildiriminiz hesabınızla ilişkilendirilecektir. |
| `feedback.privacy_note` | Kişisel verilerinizin nasıl işlendiğini Gizlilik Politikası'nda bulabilirsiniz. |
| `feedback.submit` | Geri bildirim gönder |
| `feedback.submitting` | Gönderiliyor… |
| `feedback.success_title` | Geri bildiriminiz alındı. |
| `feedback.success_body` | ManiCepte'yi geliştirmemize yardımcı olduğunuz için teşekkür ederiz. |
| `feedback.success_another` | Yeni geri bildirim gönder |
| `feedback.error_category` | Bir geri bildirim türü seçin. |
| `feedback.error_title_required` | Bir başlık yazın. |
| `feedback.error_title_length` | Başlık 3 ile 120 karakter arasında olmalı. |
| `feedback.error_message_required` | Bir açıklama yazın. |
| `feedback.error_message_length` | Açıklama 10 ile 5000 karakter arasında olmalı. |
| `feedback.error_priority` | Listeden bir önem seviyesi seçin. |
| `feedback.error_email` | Geçerli bir e-posta adresi girin ya da alanı boş bırakın. |
| `feedback.error_fix_fields` | Lütfen işaretli alanları düzeltin. |
| `feedback.error_malformed` | Form gönderilemedi. Sayfayı yenileyip tekrar deneyin. |
| `feedback.error_too_large` | Gönderdiğiniz metin çok uzun. Lütfen kısaltıp tekrar deneyin. |
| `feedback.error_rate_limited` | Kısa sürede çok fazla geri bildirim gönderdiniz. Birkaç dakika sonra tekrar deneyin. |
| `feedback.error_unavailable` | Geri bildiriminizi şu an kaydedemedik. Biraz sonra tekrar deneyin. |
| `feedback.error_network` | Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin. |
| `feedback.error_session_expired` | Oturumunuz sona ermiş. Geri bildiriminizin hesabınızla ilişkilendirilmesi için tekrar giriş yapın. |
| `feedback.login_again` | Tekrar giriş yap |
| `feedback.early_access_prompt` | Bir fikriniz mi var? ManiCepte'yi birlikte geliştirelim. |

## Hata

| Anahtar | Metin |
| --- | --- |
| `error.generic` | Bir şeyler ters gitti. Tekrar dener misin? |
| `error.not_found` | Aradığın sayfayı bulamadık. |
| `error.not_found_code` | Hata 404 |
| `error.not_found_body` | Bağlantı eskimiş ya da sayfa taşınmış olabilir. Aramaya ana sayfadan yeniden başlayabilir veya keşfedilen ürünlere göz atabilirsin. |
| `error.home_action` | Ana sayfaya dön |
| `error.generic_title` | Bu sayfa şu an açılamadı. |
| `error.global_title` | ManiCepte şu an açılamadı. |
| `error.document_title` | Bir hata oluştu – ManiCepte |
| `action.retry` | Tekrar dene |
| `error.rate_limited` | Çok hızlı gidiyorsun. Biraz bekleyip tekrar dene. |
| `error.upload_too_large` | Fotoğraf çok büyük. 4 MB'tan küçük bir dosya dener misin? |
| `error.visual_search_unavailable` | Fotoğrafla arama şu an kullanılamıyor. Biraz sonra tekrar dener misin? |
| `error.upload_not_product` | Bu fotoğrafta bir ürün göremedik. Ürünün net göründüğü bir fotoğraf dener misin? |
| `error.daily_limit` | Bugünlük görsel arama hakkın doldu. Yarın tekrar bekleriz. |
| `error.upload_unprocessable` | Bu görseli işleyemedik. Başka bir fotoğrafla yeniden dener misin? |

Hatalar özür dilemez, ne olduğunu ve ne yapılacağını söyler.

## Anket (karar 0058)

Hitap "sen". Form başlığı, açıklaması ve soruları yönetimden gelir (ilk
onboarding formu `0043_forms.sql`). Sabit arayüz metinleri
`apps/web/app/anket/survey-copy.ts`'tedir.

| Anahtar | Metin |
| --- | --- |
| `survey.submit` | Gönder |
| `survey.back` | Geri |
| `survey.next` | İleri |
| `survey.finish` | Tamamla |
| `survey.progress_label` | Anket ilerlemesi |
| `survey.step_of` | Soru {n} / {toplam} |
| `survey.skip` | Şimdilik geç |
| `survey.success_title` | Teşekkürler, yanıtın alındı. |
| `survey.success_body` | Cevapların ürünü senin ihtiyaçlarına göre geliştirmemize yardımcı olacak. |
| `survey.auth_notice` | Giriş yaptığın için yanıtın hesabınla ilişkilendirilecek. |
| `survey.anonymous_notice` | Bu formda kimliğin istenmez; yanıtın hesabınla ilişkilendirilmez. |
| `survey.onboarding_prompt` | Seni biraz daha tanıyalım: birkaç kısa soru. |
| `survey.onboarding_cta` | Şimdi doldur |
| `survey.closed_title` | Bu form artık yanıt almıyor. |
| `survey.not_started_title` | Bu form henüz açılmadı. |
| `survey.login_title` | Bu formu yanıtlamak için giriş yap. |
| `survey.early_access_title` | Bu form erken erişim üyelerine özel. |
| `survey.responded_title` | Bu formu zaten yanıtladın. |
| `survey.error_required` | Bu soru zorunlu. |

## Kütüphane (karar 0217)

| Anahtar | Metin |
| --- | --- |
| `library.trigger` | Kütüphane |
| `library.title` | Kütüphane |
| `library.panel_label` | Kütüphane: aramalarında öne çıkan ürünler |
| `library.close` | Kütüphaneyi kapat |
| `library.all` | Tümü |
| `library.categories_label` | Kategoriler |
| `library.search_label` / `library.search_placeholder` | Kütüphanede ara |
| `library.loading` | Yükleniyor |
| `library.prev_page` | Önceki sayfa |
| `library.next_page` | Sonraki sayfa |
| `library.page_label` | Sayfa |
| `library.remove` | Kütüphaneden kaldır |
| `library.clear` | Tümünü temizle |
| `library.empty` | Aramalarında öne çıkan ürünler burada birikir. |
| `library.empty_filtered` | Bu filtreyle eşleşen ürün yok. |
| `library.consent_off` | Kütüphane için kişiselleştirme iznini açman gerekir. |
| `library.consent_link` | İzinleri aç |
| `library.error` | Kütüphane şu an yüklenemedi. |
| `library.retry` | Tekrar dene |

## Sohbet silme (karar 0367)

Metinler `apps/web/app/kutuphane/library-copy.ts` içinde `CHAT_DELETE_COPY`.

| Anahtar | Metin |
| --- | --- |
| `chat_delete.open` | Sohbeti sil |
| `chat_delete.title` | Sohbet silinsin mi? |
| `chat_delete.description` | Mesajlar, eklediğin fotoğraflar ve varsa paylaşım bağlantısı silinir. Bu işlem geri alınamaz. |
| `chat_delete.confirm` | Sohbeti sil |
| `chat_delete.pending` | Siliniyor |
| `chat_delete.cancel` | Vazgeç |
| `chat_delete.close` | Kapat |
| `chat_delete.failed` | Sohbet silinemedi. Bağlantını kontrol edip tekrar dene. |
| `chat_delete.signed_out` | Oturumun sona ermiş. Giriş yapıp tekrar dene. |
| `chat_delete.missing` | Bu sohbet bulunamadı. Daha önce silinmiş olabilir. |

## Onay pencereleri (karar 0395)

Başlık tek soru cümlesidir ("… silinsin mi?", "… sonlandırılsın mı?", "… çıkış yapılsın mı?").
Onay düğmesi "Evet" demez, işlemi adlandırır ("Sohbeti sil"). Vazgeçme düğmesi her pencerede
"Vazgeç"tir. İşlem sürerken onay düğmesi bekleme adını alır ("Siliniyor", "Sonlandırılıyor").

## Canlı araştırma çizelgesi (karar 0266 önerisi, `CHAT_RESEARCH_TIMELINE=on`)
Metinler `apps/web/app/sohbet/research-timeline-copy.ts` içindedir ve yalnız gerçekleşen olayı anlatır.
| Aşama | Aktif | Tamam |
|---|---|---|
| understood | İsteğini anlıyorum | İsteğini anladım |
| searching | Katalogda arıyorum | Katalogda aradım (sonuç olayı yoksa: Katalog araması başlatıldı) |
| results | Sonuçları hazırlıyorum | N ürün listelendi / Eşleşen ürün listelenemedi |
| clarify / actions | - | Sana bir soru sordum / Seçenekler hazır |
| son | - | Tamamlandı · Eşleşen sonuç bulunamadı · Arama süresi doldu · Araştırma tamamlanamadı · Araştırma yarıda kesildi |
Özet (daraltılmış): "Araştırma tamamlandı · N adım". "Bulundu/incelendi" denmez (aday ve değerlendirilen sayı olay akışında yok).

## Sohbette sonuç özeti ve tablo (karar 0274)

| Anahtar | Metin |
|---|---|
| `chat.result_summary` | {n} ürün |
| `chat.table_region` | Tablo (kaydırılabilir bölgenin erişilebilir adı) |

## Araştırma cevabı (karar 0277)
Metinler `apps/web/app/sohbet/research-copy.ts` içindedir.

| Anahtar | Metin |
| --- | --- |
| `research.purchase` | Satın alma seçenekleri |
| `research.no_offer` | Bu modeller için şu anda doğrulanmış bir satış bağlantısı bulunmuyor. |
| `research.over_budget` | Bu modeller için bulduğum satış seçenekleri bütçenin üzerinde. |
| `research.sources` | Kaynaklar · {n} |
| `research.supports` | Dayanak: {ürün: özellik} |

## Araştırma gizlilik notu (karar 0279)

- Gizlilik süzgeci araştırmayı durdurursa: "Bu isteği kişisel veri içerebileceği için ayrıntılı araştırmaya gönderemedim. Telefon, kimlik, IBAN ya da seri numarası gibi bilgileri çıkarıp yalnızca ürün adlarıyla yeniden yazarsan bakarım." İçerik tekrarlanmaz.

## Sohbet ürün kartı doğrulama rozeti (karar 0282)

| Anahtar | Metin |
| --- | --- |
| `chat.seller_verified` | Doğrulanmış veri kaynağı |
| `chat.seller_verified_help` | Bu bilgi, doğrulanmış bir veri kaynağından geliyor. Ürün ya da satıcı kalitesi için güvence anlamına gelmez. |

## Sohbet çubuğu, kütüphane sekmeleri, paylaşım kapsamı (karar 0284)

| Anahtar | Metin |
| --- | --- |
| `chat.new_search` | Yeni arama |
| `library.tabs_label` | Kütüphane bölümleri |
| `library.tab_chats` | Sohbetler |
| `library.tab_products` | Ürünler |
| `library.chat_search` | Sohbetlerde ara |
| `library.chat_empty` | Geçmiş sohbetlerin burada listelenir. |
| `library.chat_empty_filtered` | Bu aramayla eşleşen sohbet yok. |
| `share.scope` | Paylaşılan kapsam: bu sohbetteki {n} mesaj ve ürün sonuçları, yalnızca okunabilir. |
| `share.scope_newer` | Bağlantı oluşturulduktan sonra {n} yeni mesaj eklendi; bunlar paylaşılmıyor. |
| `share.extend` | Yeni mesajları da ekle |
| `share.extended` | Yeni mesajlar bağlantıya eklendi. |

## Kütüphane paneli: araştırma geçmişi (karar 0285)

Kaynak: `apps/web/app/kutuphane/library-copy.ts`. Sekme, "Tümünü temizle" ve kapat/sil çarpıları yok
(yukarıdaki `library.remove`, `library.clear`, `library.close`, `library.tabs_*` artık panelde kullanılmaz).

| Anahtar | Metin |
| --- | --- |
| `library.categories` | Tümü, Moda, Elektronik, Mobilya, Parfüm, Ev ve Yaşam, Diğer |
| `library.search_open` / `library.search_label` / `library.search_placeholder` | Araştırmalarda ara |
| `library.empty` | Araştırmaların burada listelenir. |
| `library.empty_filtered` | Bu süzgeçle eşleşen araştırma yok. |
| `library.error` / `library.retry` | Kütüphane şu an yüklenemedi. / Tekrar dene |
| Sayfa göstergesi | `1 / 3` (toplam her zaman bilinir) |

## Sohbet açılamadığında (karar 0299)

| Anahtar | Metin |
|---|---|
| `chat.unavailable_quota_hour` | Saatlik sohbet mesajı sınırına ulaştın. Mesajın duruyor, biraz sonra tekrar dene. |
| `chat.unavailable_quota_day` | Bugünkü sohbet mesajı sınırına ulaştın. Mesajın duruyor, sınır yarın yenilenir. |
| `chat.unavailable_quota_week` | Bu haftaki sohbet mesajı sınırına ulaştın. Sınır gelecek hafta yenilenir. |
| `chat.unavailable_quota_month` | Bu ayki sohbet mesajı sınırına ulaştın. Sınır gelecek ay yenilenir. |
| `chat.unavailable` | Yapay zekâ sohbeti şu anda kullanılamıyor. Mesajın duruyor. |
| `chat.unavailable_session` | Oturumun sona ermiş görünüyor. Giriş yapıp tekrar dener misin? Mesajın duruyor. |
| `chat.unavailable_error` | Sohbet açılamadı. Mesajın duruyor, tekrar dener misin? |
| `chat.unavailable_retry` | Tekrar dene |
| `chat.unavailable_classic` | Klasik aramayla ara |

## Mobil sohbet paneli (karar 0300)

| Anahtar | Metin |
|---|---|
| `panelGenericHeading` | Yanıtını seç |
| `composerPlaceholderShort` | Bir ayrıntı ekle… |
| `composerPlaceholderAnswer` | Veya cevabını yaz… |
| `panelCollapse` / `panelExpand` | Seçenekleri küçült / Seçenekleri göster |
| `copyLabel` / `copyDone` / `copyFailed` | Kopyala / Kopyalandı / Kopyalanamadı |

## Koleksiyon detayı (`/trendler/<slug>`, editoryal tasarım)

| Anahtar | Metin |
| --- | --- |
| `trend.detail.products_title` | Koleksiyondaki ürünler |
| `trend.detail.continue_title` | Keşfetmeye devam et |
| `trend.detail.continue_all` | Tüm koleksiyonlar |

## Sohbette tamamlanmayan arama (karar 0346)

Kaynak: `apps/web/app/sohbet/chat-copy.ts`. Her neden ayrı söylenir; kesilen tarama kesin "yok" diye
sunulmaz. Düğme yalnız denenmemiş bir strateji kaldıysa görünür.

| Anahtar | Metin |
| --- | --- |
| `chat.search_incomplete` | Bu ayrıntıların hepsini taşıyan bir ürün bulamadım. Taramanın bir bölümü tamamlanmadı, bu yüzden kesin olarak yok diyemem. |
| `chat.search_timed_out` | Arama süresinde tamamlanamadı. Aramanı sakladım, daha dar bir taramayla yeniden deneyebilirim. |
| `chat.search_still_running` | Arama hâlâ sürüyor. Bitince sonuçlar burada görünecek. |
| `chat.search_retry_exhausted` | Bir ayrıntıyı değiştirip yazarsan yeniden ararım. |
| `chat.search_retrying` | Yeniden arıyorum |
| `chat.search_retry_failed` | Yeniden arama başlatılamadı. Biraz sonra dener misin? |
| `chat.web_results_not_kept` | İnternetten gelen sonuçları saklamıyorum, bu yüzden sayfa yenilenince burada görünmezler. |
| `chat.live_auto.intro` | Aradığın ürünü katalogda bulamadım, internette de baktım. |
| `chat.live_auto.exact_title` | Aradığın ürünün internetteki karşılıkları |
| `chat.live_auto.no_exact` | Aradığın ürünün tam karşılığını internette de bulamadım. |
| `chat.live_auto.similar_title` | Benzer ürünler |
| `chat.live_auto.none_found` | İnternette de baktım ama uygun ürün bulamadım. |

## Sohbet hata kartı düğmeleri

Kaynak: `apps/web/app/sohbet/chat-copy.ts`; hangi düğmenin çıkacağı `chat-retry.ts`. Kullanım hakkı
dolduğunda ve tekrar denemenin işe yaramayacağı hatalarda düğme gösterilmez.

| Anahtar | Metin | Durum |
| --- | --- | --- |
| `chat.retry.resend` | Yeniden gönder | Mesaj kaydedilemedi |
| `chat.retry.regenerate` | Yanıtı yeniden üret | Mesaj kayıtlı, yanıt yok |
| `chat.retry.check` | Durumu kontrol et | Tur sürüyor |
| `chat.retry.refresh` | Yenile | Seçenek geçersizleşti |
| `chat.results.reload` | Sonuçları yeniden yükle | Sonuçlar okunamadı |

## price_drops

Metinlerin tek kaynağı `apps/web/app/fiyati-dusenler/copy.ts` (`price_drops.*`); menü adı
`nav.price_drops` = "Fiyatı Düşenler". Kısa geçmişli üründe "Önceki gözleme göre".
Piyasa verisine dayanan üründe "Cimri piyasa verisi · <gün ay> fiyatı" (karar 0402).
