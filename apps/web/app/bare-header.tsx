import { Container } from "@arilla/ui";
import { SUBPAGE_SECTION_LINKS, siteNavItems } from "./home-footer-groups.ts";
import { SITE_BRAND } from "./site-config.ts";
import styles from "./system-state.module.css";

/**
 * Hata ekranlarının üst çubuğu: marka ve ana gezinme. Kök kabuk oturum okuduğu için hata sınırında
 * kullanılamaz; buradaki her şey sabittir, veri bağımlılığı yoktur. Düz `<a>`: tam sayfa yüklemesi
 * hata durumunu da temizler.
 */
export function BareHeader() {
  return (
    <header className={styles.bareHeader}>
      <Container size="wide" className={styles.bareHeaderInner}>
        <a href="/" className={styles.bareBrand}>
          {SITE_BRAND}
        </a>
        <nav aria-label="Ana gezinme" className={styles.bareNav}>
          {siteNavItems(SUBPAGE_SECTION_LINKS).map((item) => (
            <a key={item.href} href={item.href} className={styles.bareNavLink}>
              {item.label}
            </a>
          ))}
        </nav>
      </Container>
    </header>
  );
}
