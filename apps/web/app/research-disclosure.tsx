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
        açıksa, sorunuz bir araştırma başlatabilir. Bu durumda kişisel veri süzgecinden geçen
        sorunuz yurt dışında yerleşik yapay zekâ sağlayıcısı Google&apos;a (Gemini API); sorudan
        üretilen ürün arama sorguları yurt dışında yerleşik arama hizmeti sağlayıcıları Perplexity
        veya Linkup&apos;a gönderilir. Adınız, e-posta adresiniz, kullanıcı kimliğiniz, IP adresiniz
        ve yüklediğiniz görseller bu sağlayıcılara gönderilmez. Arama sağlayıcıları sorguları kendi
        koşullarına göre bir süre saklayabilir. Süzgeçler riski azaltır ancak her kişisel veriyi
        ayıklayacağını garanti edemez; lütfen sorularınıza kişisel veya hassas bilgi yazmayın.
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
