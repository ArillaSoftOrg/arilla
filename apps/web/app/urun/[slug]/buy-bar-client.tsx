"use client";

import { type ReactNode, useEffect, useState } from "react";
import styles from "./product-page.module.css";

/**
 * Mobil sabit fiyat ve mağaza çubuğu (karar 0372, 0396). Sayfadaki birincil çıkış ekranda tam
 * görünürken gizlenir (aynı düğme iki kez durmaz); altta ya da yukarıda kaldığında görünür, böylece
 * ilk ekranda da bir mağaza çıkışı vardır. Akıştaki yeri her zaman ayrılır (`visibility`), bu yüzden
 * görünüp kaybolması yerleşimi kaydırmaz. Sunucu çizimi ve betiksiz durum: görünür.
 */
export function BuyBar({ anchorId, children }: { anchorId: string; children: ReactNode }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    // Kaydırma ölçümü: bağlantıyla sıçramada IntersectionObserver aşağıdan yukarı geçişi bildirmez.
    const update = () => {
      const rect = document.getElementById(anchorId)?.getBoundingClientRect();
      setVisible(!rect || rect.top < 0 || rect.bottom > window.innerHeight);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [anchorId]);

  return (
    <section className={styles.buyBar} aria-label="Fiyat ve mağaza" data-visible={visible}>
      {children}
    </section>
  );
}
