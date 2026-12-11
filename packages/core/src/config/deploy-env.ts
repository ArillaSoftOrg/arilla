/**
 * Dagitim ortami tespiti (docs/decisions/0109). Uretim kapilari (https zorunlu,
 * TLS Redis, pazarlama gonderimi, internet arama onayi, guvenlik basliklari)
 * ortamin acikca bildirilmesine baglidir; kapilar sessizce kapanmasin diye
 * ortam `DEPLOY_ENV` ile verilir (Vercel degiskenleri karar 0279 ile silindi).
 *
 * - `DEPLOY_ENV=production`: uretim.
 * - Digerleri (bos, `staging`, `development`, `preview`): uretim DEGIL.
 *
 * Saf fonksiyonlar; ortam testte parametre olarak verilir.
 */

export interface DeployEnv {
  readonly DEPLOY_ENV?: string | undefined;
  readonly [name: string]: string | undefined;
}

/** Uretim dagitimi mi: `DEPLOY_ENV=production`. */
export function isProductionDeploy(env: DeployEnv = process.env): boolean {
  return env.DEPLOY_ENV?.trim() === "production";
}

/**
 * HTTPS ile servis edilen uretim mi (HSTS, `upgrade-insecure-requests`).
 * `next start`'i yerelde http uzerinden calistirmak (NODE_ENV=production,
 * DEPLOY_ENV yok) bunu tetiklemez.
 */
export function isHttpsProductionDeploy(env: DeployEnv = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  return isProductionDeploy(env);
}
