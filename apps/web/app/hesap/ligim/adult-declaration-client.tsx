"use client";

import { useState } from "react";
import { declareAdultAction } from "./actions.ts";
import styles from "./league.module.css";

/** ManiPuan'a ilk katilim: tek seferlik 18+ beyani (karar 0403). Belge istenmez. */
export function AdultDeclaration() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <section className={styles.card} aria-labelledby="mp-yas">
      <h2 id="mp-yas" className={styles.heading}>
        ManiPuan 18 yaş ve üzeri içindir
      </h2>
      <p className={styles.hint}>
        Puan kazanmak ve ödül kullanmak için bir kez beyan vermen yeterli. Kimlik ya da fotoğraf
        istemiyoruz. Beyandan önceki hareketler puana dönüşmez; lig beyansız da devam eder.
      </p>
      <form action={declareAdultAction}>
        <label className={styles.status}>
          <input type="checkbox" name="adult" required /> 18 yaşından büyük olduğumu beyan ederim.
        </label>
        <div className={styles.cardFoot}>
          <button type="button" className={styles.dismiss} onClick={() => setOpen(false)}>
            Şimdi değil
          </button>
          <button type="submit" className={styles.cta}>
            ManiPuan'a katıl
          </button>
        </div>
      </form>
    </section>
  );
}
