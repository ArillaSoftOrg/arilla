import { isResearchDisclosed } from "@arilla/core";

/**
 * Karar 0273: sohbet içi araştırmanın aydınlatması. YALNIZ `RESEARCH_LEGAL_APPROVED=true` iken
 * görünür: metin hukuk onayından önce yayımlanmaz, özellik de onsuz üretimde açılmaz.
 * Kontrol listesi: docs/kvkk.md "Sohbet içi araştırma".
 */
export function ResearchDisclosure() {
  if (!isResearchDisclosed()) return null;
  return (
    <>
      <h3>Sohbette ürün araştırması</h3>
      <p>
        Sohbette bir ürün sorusu sorduğunuzda (karşılaştırma, tavsiye gibi) ve bu özellik size
        açıksa, sorunuz bir araştırma başlatabilir. Bu durumda yurt dışında yerleşik yapay zekâ
        sağlayıcısı Google&apos;a (Gemini API) sorunuz, aynı sohbetteki son mesajlar, anlaşılan
        tercihleriniz (ürün türü, marka, bütçe gibi), gösterilen ürün adları, önceki araştırmanın
        özeti ve varsa eklediğiniz görselden çıkarılan kısa metin gönderilir. Yurt dışında yerleşik
        arama hizmeti sağlayıcısı Perplexity&apos;ye, yanıt alınamazsa Linkup&apos;a yalnızca
        bunlardan üretilen kısa ürün arama sorguları gönderilir; sohbet geçmişiniz gönderilmez.
        Adınız, e-posta adresiniz, kullanıcı kimliğiniz, IP adresiniz ve görsel dosyanız bu
        sağlayıcılara gönderilmez. Süzgeçler riski azaltır ancak her kişisel veriyi ayıklayacağını
        garanti edemez; lütfen sorularınıza kişisel veya hassas bilgi yazmayın.
      </p>
      <p>
        Arama sağlayıcıları sorguları kendi koşullarına göre saklayabilir; bu koşullarda belirli bir
        saklama süresi yazmaz. Perplexity gönderilen içeriği model eğitiminde kullanmayacağını
        taahhüt eder. Linkup&apos;ın kullanım koşulları ise sorguları hizmetini geliştirmek ve model
        eğitmek için kullanmasına izin verir. Bu özellik şu an kapalı testtedir: Perplexity ve
        Linkup ile KVKK&apos;nın 9. maddesi kapsamında bir aktarım sözleşmesi henüz imzalanmamıştır
        ve bu sayfadaki genel aktarım dayanağı ifadeleri bu iki sağlayıcıyı kapsamaz.
      </p>
      <p>
        Sunucularımız herkese açık üretici ve inceleme sayfalarını okur; sayfa metni saklanmaz.
        Sorunuz, kaynak adresleri, kısa alıntılar ve üretilen rapor sohbetinizle birlikte hesabınıza
        bağlı olarak en fazla 90 gün saklanır; sohbeti ya da hesabınızı sildiğinizde silinir. Rapor
        yapay zekâ yardımıyla hazırlanır ve hata içerebilir; fiyat ve ürün kartları yalnızca
        ManiCepte kataloğundan gelir.
      </p>
    </>
  );
}
