import styles from "./campaigns.module.css";

const STEPS = ["İçerik", "Test", "Alıcılar", "Gönderim"] as const;

/** Kampanyanın sıradaki adımı. Yalnız gösterim; kilitleri sunucu uygular. */
export function CampaignSteps({ current }: { current: (typeof STEPS)[number] }) {
  return (
    <ol className={styles.steps} aria-label="Kampanya adımları">
      {STEPS.map((step, index) => (
        <li key={step} className={styles.step} aria-current={step === current ? "step" : undefined}>
          {index + 1}. {step}
        </li>
      ))}
    </ol>
  );
}
