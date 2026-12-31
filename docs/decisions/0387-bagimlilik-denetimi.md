# 0387 — Üretim bağımlılıkları için ayrı güvenlik denetimi

**Karar.** `dependency-audit` workflow'u her PR'da, her gün ve elle koşar; pnpm workspace'inin ve
`apps/mobile`'ın üretim bağımlılıklarını yüksek ve kritik açıklar için denetler. Zorunlu kontrol
değildir ve dağıtım kapılarında yer almaz. Registry erişilemezse ya da geçersiz yanıt verirse iş
başarısız olur.

**Gerekçe.** İmaj yayını `ci` workflow'unun başarısına bağlıdır. Denetim orada olsaydı yeni
yayımlanan bir duyuru ilgisiz bir acil düzeltmeyi de durdururdu.

**Reddedilen alternatifler.** `ci.yml` içine iş eklemek; `--ignore-registry-errors` (denetlenmemiş
koşuyu başarılı gösterir).

**Kapsam dışı.** Geliştirme bağımlılıkları (Dependabot uyarıları) ve Python bağımlılıkları (kilit
dosyası yok; imajlar Trivy ile taranır). Zorunlu kontrole dönüştürme ayrı karar ister.
