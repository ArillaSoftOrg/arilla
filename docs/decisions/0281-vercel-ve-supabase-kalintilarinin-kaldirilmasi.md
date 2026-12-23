# 0281 — Vercel ve Supabase kalıntılarının kaldırılması

## Karar

Üretim kendi sunucumuzda (Hostinger VPS, Docker Compose) çalışır; veritabanı yerel
PostgreSQL, kuyruk Redis, dosya depolama Cloudflare R2'dir. Vercel ve Supabase'e
bağlı kalan kod, paket, yapılandırma ve belgeler kaldırıldı:

- `vercel.json` (kök ve `apps/web`), `@vercel/queue`, `@vercel/oidc`, Python
  `vercel-queue` ve `[[tool.vercel.subscribers]]`.
- Link kuyruğunun `vercel` arka ucu: kuyruk yalnızca Redis listesidir
  (`LINK_QUEUE_BACKEND` artık okunmaz). Python `subscriber.py` ve
  `queue_handler.py` ile testleri silindi; çözümleme mantığı `worker.py`'de kalır.
- `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`
  okumaları. Üretim kapıları yalnızca `DEPLOY_ENV=production` ile açılır
  (`config/deploy-env.ts`); üretim zaten bu değişkenle çalışıyordu.
- İstemci IP'si: yalnızca `x-forwarded-for` zincirinin son elemanı.
- GA4 federe kimliğin Vercel OIDC sağlayıcısı. Çekirdekteki federe kip kodu
  (`GA4_WIF_AUDIENCE`) sağlayıcısız kaldı; kullanılmıyor, ayrıca temizlenebilir.
- Cron tablosunun tek kaynağı `infra/vps/cron/crontab`; duman testi ve kapsam
  testi buna bakar.
- Gizlilik ve KVKK metinleri gerçek altyapıyı gösterir (0273, 0275 ile birlikte).

Tarihsel karar dosyaları (0057, 0107, 0109) olduğu gibi kalır.

## Gerekçe

Kullanılmayan bir dağıtım hedefinin kodu, yanlış güven verir (ör. ortam
değişkeni okuyan ama hiç tetiklenmeyen yollar) ve her değişiklikte iki ortamı
düşündürür. Üretim ortam değişkenleri Vercel'e bakmadığı için davranış değişmez.

## Geri alma

Tek PR'dır; `git revert` kuyruk arka ucunu, `vercel.json` dosyalarını ve
paketleri geri getirir. Sunucu ortam dosyalarına dokunulmadı.

## Reddedilen

- Federe GA4 kipini de silmek: sağlayıcıdan bağımsız bir kip olduğu ve
  yönetim ayarlarına, hata etiketlerine ve testlere yayıldığı için ayrı iş.
- `x-vercel-ip-country` ülke başlığını silmek: etkinlik kaydı özelliğine bağlı;
  başlık üretimde gelmez (null), ayrıca karar gerekir.
