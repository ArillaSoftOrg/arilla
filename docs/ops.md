# İşletim

## Ortamlar

| Ortam | Ne çalışır | Veri |
| --- | --- | --- |
| `local` | Docker Compose: Postgres, Redis, MinIO | Örnek feed, birkaç bin ürün |
| `staging` | Üretimin küçük kopyası (kalıcı ortam henüz YOK; migration için geçici yan instance, karar 0148) | Gerçek feed'lerin alt kümesi |
| `production` | Hostinger VPS: Caddy, web, Postgres, Redis, worker, cron (Docker Compose; karar 0109, 0281) | Tam katalog |

Migration'lar staging'de çalışmadan production'a gitmez. Kalıcı staging kurulana kadar bu,
üretimin en son yedeğinden açılan **geçici, ağsız yan instance**ta `pg-staging-verify` ile yapılır
(karar 0148, "Staging doğrulaması" bölümü). CI'daki migration işleri bunun yerine geçmez.

Karar 0109, 0281: uygulama kendi sunucumuzda çalışır; Vercel ve Supabase
bağlantıları kaldırıldı (kod, paketler, yapılandırma). Redis için Upstash
kullanılabilir (`REDIS_URL`, bağımlılık değil, bağlantı dizesidir). Ayrıntı:
aşağıda "VPS (Hostinger KVM 4)".

**Worker web'den ayrı bir süreçtir:** feed toplama saatler sürebilir; Python
worker Docker Compose'ta kendi servisidir.

### Link kuyruğu Redis'i (`LINK_REDIS_URL`, karar 0123)

Web `queue:link_resolution` listesine `LINK_REDIS_URL`'deki Redis'e yazar (boşsa
`REDIS_URL`); Python worker `worker.env`'deki `REDIS_URL`'i dinler. **İkisi aynı
sunucuyu göstermelidir**, aksi halde istekler `queued` kalır ve 60 sn sonra zaman
aşımı görünür (worker "healthy" olsa bile). VPS'te yerel Redis kullanılır;
`REDIS_URL` (oran sınırı, bütçe, önbellek) değişmez.

Üretimde etkinleştirme (kod dağıtıldıktan sonra, bakım penceresinde, parola ekrana
basılmadan; geri alınabilir):

```
sudo cp -p /opt/arilla/env/web.env /opt/arilla/env/web.env.bak
sudo sh -c "grep '^REDIS_URL=' /opt/arilla/env/worker.env | sed 's/^REDIS_URL=/LINK_REDIS_URL=/' >> /opt/arilla/env/web.env"
sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d web
```

Doğrulama (yalnız host/port/db yazar): web ve worker'da
`new URL(process.env.<DEĞİŞKEN>)` ile `hostname port pathname`; `redis-cli info
commandstats` içinde `cmdstat_lpush` ve `cmdstat_brpop` artışı; `llen
queue:link_resolution` işlendikten sonra 0. Geri alma: `web.env.bak`'ı geri kopyala ve
`up -d web`. Yönetim paneli kuyruk göstergesi de bu Redis'i okur.

### Link worker

`queue:link_resolution` tüketicisi (`python -m collect.link --worker`), Docker
ile paketlenir: `services/ingest/Dockerfile` (Python 3.12, bağımlılıklar
`pyproject.toml`'dan) ve `infra/docker-compose.worker.yml`. Compose dosyası
yerel geliştirme için DEĞİLDİR (yerelde worker doğrudan çalıştırılır).

```bash
docker compose -f infra/docker-compose.worker.yml up -d --build
```

- Gizli değerler `infra/.env.worker`'dan okunur; dosya depoya girmez
  (`.gitignore`: `.env.*`). Adlar: `DATABASE_URL`, `REDIS_URL`,
  `JINA_API_KEY`, `EMBEDDING_COST_MICROS_PER_1K_TOKENS` (isteğe bağlı:
  `JINA_TOKENS_PER_MINUTE`).
- **Kopan Postgres bağlantısı:** worker tek bağlantıyla çalışır; bağlantı
  koparsa süreç `1` ile çıkar, `restart: unless-stopped` yeniden başlatır ve
  yeni bağlantı kurulur. Yarım kalan istek web tarafında ölü sayılır
  (`packages/core/src/discovery/link-resolution.ts`).
- **SIGTERM** (`docker stop`, compose `stop`): süreç `0` ile temiz çıkar; açık
  işlem geri alınır, bağlantı kapanır. `stop_grace_period: 30s`.
- Geçici Redis hataları süreci düşürmez; worker bekleyip yeniden dener.
- **Boş kuyruk:** tek `BRPOP` en fazla 60 sn bekler (`POLL_TIMEOUT_SECONDS`).
  Gecikmeyi etkilemez (bekleme sırasında gelen iş anında döner); yalnızca boş
  kuyrukta Upstash'e giden komut sayısını belirler (~43 bin/ay; 5 sn'de ~520
  bin/ay idi).
- **Ortam dosyası:** `cp infra/.env.worker.example infra/.env.worker`, değerleri
  doldur. `REDIS_URL` üretimde `rediss://` olmalı ve web ile aynı Redis olmalı;
  yoksa/TLS değilse worker `2` koduyla, bağlanmadan çıkar. `JINA_API_KEY` boşsa
  worker metinle çalışır (`image_status=unavailable`); anahtar varken
  `EMBEDDING_COST_MICROS_PER_1K_TOKENS` de doldurulmalıdır (maliyet ölçümü).
- **Otomatik dağıtım (ayrı worker hostunda YOK):** `main`'e push web'i dağıtır, ayrı hostta çalışan worker'ı dağıtmaz.
  Worker kodu değişince worker hostunda elle: `git pull`, sonra
  `docker compose -f infra/docker-compose.worker.yml up -d --build`. Önce
  migration (şema değişikliği varsa) uygulanır, sonra worker yeniden kurulur.
- **Sağlık:** worker HTTP endpoint'i SUNMAZ. Kuyruk döngüsü her `BRPOP`
  dönüşünde `WORKER_HEARTBEAT_FILE` (varsayılan `/tmp/link-worker.heartbeat`)
  dosyasına dokunur; imajdaki `HEALTHCHECK` (`python -m collect.link
  --healthcheck`, DB/Redis'e bağlanmaz) dosya 180 sn'den eskiyse `unhealthy`
  yapar. Redis'e ulaşılamazsa dosya yenilenmez, yani takılan worker görünür olur.
  `docker ps` / `docker inspect --format '{{.State.Health.Status}}'` ile bakılır;
  compose `unhealthy` kapsayıcıyı kendiliğinden yeniden başlatmaz: izleme
  `unhealthy`yi uyarıya çevirmeli ya da elle `docker compose restart`.
- **Fiyatsız referans görseli:** fiyatsız sayfanın görseli (varsa) aynı güvenli
  indirme ve `img512-v1` önişlemeyle embed edilir; `image_upload` (ham dosya
  saklanmaz) + `embedding(target_type='query')` yazılır, offer/fiyat/ürün
  yazılmaz. Aynı hash+model için vektör varsa Jina çağrılmaz (`cache_hit`).
  Hata/eksik görselde istek düşmez, arama metinle sürer.
  Saklama: `purge_after` (30 gün) geçince `cleanup-auth` cron'u bu çifti siler
  (`purgeExpiredLinkSourceEmbeddings`, karar 0090): önce
  `link_resolution_request.image_embedding_id` NULL'a çekilir, sonra
  `image_upload` + `embedding` silinir. Aktif sohbet (son mesajı 90 günden genç)
  `payload.link.requestId` ile anıyorsa ya da başka bir `image_upload.embedding_id`
  (hash önbelleğini paylaşan kullanıcı yüklemesi) kullanıyorsa dokunulmaz.
  Silinen kaynağın takip/iyileştirmede görsel sinyali yoktur, arama metne düşer
  (kabul edilen davranış). Cron yanıtı/`job_run` detayında `linkSources`
  (`embeddings`, `uploads`, `detached`, `truncated`, `failed`) yalnızca sayıdır;
  parti tavanı (500 x 20) dolarsa koşu `partial` olur, sonraki gün sürer.
- **Zaman aşımı/hata:** sayfa ve görsel isteklerinin zaman aşımı sabittir
  (`safe_http`: 10 sn, bağlantı 5 sn); bir istek hata verirse yalnızca o satır `failed` olur, worker
  sonraki mesaja geçer. Yalnızca kopan Postgres bağlantısı süreci `1` ile
  düşürür.

## VPS (Hostinger KVM 4) — karar 0109

Bu bölüm VPS yolunun işletim bilgisidir: faz 1 (imaj, sağlık, ortam) ve faz 2
(Compose yığını, Caddy, PostgreSQL/Redis ayarları, zamanlayıcı, gizli değer yapısı).
GHCR hattı, yedekleme ve otomatik dağıtım sonraki fazlardır (0109 "Fazlar").

### İmajlar

Bağlam her zaman repo kökü (pnpm workspace):

```bash
# Web (varsayılan hedef = runner). APP_URL ve GA4_MEASUREMENT_ID sır DEĞİLDİR,
# derlemeye gömülür (robots.txt/canonical ve CSP derlemede üretilir).
docker build -f apps/web/Dockerfile --build-arg APP_URL=https://<alan-adi> \
  [--build-arg GA4_MEASUREMENT_ID=G-XXXXXXXXXX] -t arilla-web .

# Migration/rol/bölüm betikleri (yalnızca packages/db; dağıtımda bir kez çalışır)
docker build -f apps/web/Dockerfile --target migrate -t arilla-migrate .
```

- `APP_URL` olmadan derleme durur. `DEPLOY_ENV=production` derlemede de üretim
  kapılarını açar: `APP_URL` https ve localhost dışı olmak zorundadır.
- Gizli değer imaja girmez: kök `.dockerignore` `.env*`, anahtar
  dosyalarını (`*.pem`, `*.p8`), `.git` ve `node_modules`'u dışarıda tutar;
  `next.config.ts` kök `.env`'i derleme sırasında kendisi okuduğu için bu kural
  kritiktir. Çalışma zamanı değerleri konteynere `env_file` ile verilir.
- Çalışma imajı non-root (`node`, uid 1000) çalışır. Next önbelleği
  `/app/apps/web/.next/cache` yazılabilir olmalıdır (kök dosya sistemi
  salt-okunur çalıştırılırsa bu yol volume/tmpfs olur).
- Yeni bir workspace paketi eklenirse `apps/web/Dockerfile` içindeki manifest
  `COPY` satırları güncellenir (bağımlılık katmanı yalnızca manifestlere bağlıdır).
- Python imajı değişmez: `services/ingest/Dockerfile`.

### Migration job (temiz veritabanı)

`migrate` imajı sahip kimliğini yalnızca çalışma anında alır; web konteynerinde
`DATABASE_URL_OWNER` **yoktur**. Betikler yerel olmayan hedefe yazmayı reddeder
(`lib.ts`); Compose ağındaki host adı (`postgres`) komutla **aynı satırda**
onaylanır (`.env`'den okunmaz):

```bash
docker run --rm --network <data-agi> \
  -e DATABASE_URL_OWNER=... -e APP_DB_PASSWORD=... -e ARILLA_CONFIRM_REMOTE_DB=postgres \
  arilla-migrate node scripts/migrate.ts            # 0001'den itibaren, sıralı
# ardından aynı bayraklarla:
#   node scripts/bootstrap-app-role.ts   (arilla_app LOGIN + parola)
#   node scripts/partitions.ts           (price_point: bu ay + 3 ay)
#   node scripts/verify-schema.ts        (append-only ve yetki sınaması)
```

- Sıra: `migrate` → `bootstrap-app-role` → `partitions` → `verify-schema`. `seed`
  ÇALIŞTIRILMAZ (katalogu siler). Katalog `services/ingest` ile toplanır.
- PostgreSQL sahip rolü (`POSTGRES_USER`) superuser olmalıdır (0010: append-only
  kuralı `arilla_app`'in superuser olmamasına dayanır).
- Temiz zincir doğrulandı (58 dosya, `pgvector/pgvector:pg16`; CI integration
  işi aynı sırayı koşar).
- `price_point_default` doluluğu izlenir: `partitions.ts --check` günlük çalışmalıdır
  (VPS'te zamanlayıcı konteynerine eklenecek; şu an hiçbir zamanlayıcı bunu çağırmıyor).

### Ortam değişkenleri (VPS)

| Değişken | Anlamı |
| --- | --- |
| `DEPLOY_ENV` | `production`: üretim kapıları (https zorunlu, TLS Redis, HSTS, pazarlama toplu gönderimi, internet arama hukuki onayı). `staging`/boş: açılmaz. Çalışma imajının varsayılanı `production`'dır. |
| `REDIS_PLAINTEXT_HOSTS` | Virgülle ayrılmış, tam host adı. Üretimde yalnızca bu host'lara düz `redis://` serbesttir (Docker iç ağı, ör. `redis`). Boş = istisna yok. Web (`redis/client.ts`) ve Python worker (`worker_config.py`) aynı değişkeni okur. |
| `DATABASE_POOL_MAX` | VPS'te uzun ömürlü süreç: 10–15 (varsayılan 3 serverless içindir). |
| `APP_URL` | Üretimde zorunlu, https; derleme ve çalışma zamanında. |

`VERCEL*` değişkenleri okunmaz (karar 0281). `DATABASE_URL` doğrudan PostgreSQL
adresidir (`sslmode` gerekmez, iç ağ); pooler (PgBouncer) şimdilik yok.

### Sağlık uçları

| Uç | Ne sorar | Kim çağırır |
| --- | --- | --- |
| `GET /api/health` | Süreç istek alıyor mu (bağımlılığa dokunmaz) | Docker `HEALTHCHECK`, dış izleme |
| `GET /api/health/ready` | Veritabanı `SELECT 1` + Redis `PING`; 200 / 503 | Dağıtım betiği (iç ağdan) |

- Yanıt yalnızca `{"status":..,"checks":{"database":"ok|fail","redis":"ok|fail"}}`;
  hata metni, adres, sürüm yok. Sonuç 2 sn önbelleklenir, eşzamanlı çağrılar tek
  denetimi paylaşır.
- **Caddy `/api/health/ready`'yi dışarıya açmaz** (veritabanı yükü ve bileşen
  durumu bilgisi). Dış izleme yalnızca `/api/health` kullanır.
- Redis düşerse `ready` 503 olur ama `/api/health` 200 kalır ve konteyner yeniden
  başlatılmaz (doğrulandı).

### Üretim yığını (faz 2): `infra/compose.prod.yml`

`infra/` içeriği VPS'te **`/opt/arilla/`** altına kopyalanır (`compose.prod.yml` ve
`vps/`); dağıtım betiği (faz 6) bunu her sürümde günceller. Hiçbir komut yerelden
VPS'e bağlanmaz; aşağıdakiler VPS'te `deploy` kullanıcısıyla çalıştırılır.

| Servis | İmaj | Ağlar | Not |
| --- | --- | --- | --- |
| `caddy` | `caddy:2.10-alpine` | public, edge | Tek açık kapı (80/443/udp 443). Let's Encrypt otomatik. |
| `web` | `arilla-web:<tag>` | edge, data, egress | salt-okunur kök FS, `cap_drop ALL`, 3 GB, 2 CPU |
| `worker` | `arilla-ingest:<tag>` | data, egress | `LINK_QUEUE_BACKEND=redis` kuyruğunu tüketir, 1 GB, 1.5 CPU |
| `cron` | `arilla-cron:<tag>` | data | supercronic; yalnız HTTP + `CRON_SECRET`, DB kimliği yok |
| `postgres` | `pgvector/pgvector:0.8.1-pg16` | data | 6 GB, `infra/vps/postgres/postgresql.conf` |
| `redis` | `redis:7.4-alpine` | data | AOF + parola + `noeviction`, 768 MB |
| `migrate` | `arilla-migrate:<tag>` | data | `profiles: ["ops"]`; `up -d` BAŞLATMAZ; sahip kimliği yalnız burada |

**Ağlar.** `data` ve `edge` `internal: true` (internete çıkış yok). Yalnız `caddy`
`public` ağındadır ve port yayınlar; `web` ve `worker` dışarı çıkış için `egress`
ağındadır (Gemini, Jina, R2, SMTP, hedef siteler) ama port yayınlamaz. `postgres`
ve `redis` yalnız `data` ağındadır, **`ports:` yoktur** ve olmayacak; yerel erişim
gerekirse `docker compose exec postgres psql -U arilla arilla`. Duman testi bunu
(`docker inspect` ile HostPort, internete çıkış, host portları) her çalıştırmada
doğrular.

**Kalıcı volume'lar:** `postgres_data`, `redis_data`, `caddy_data` (TLS sertifikaları —
silinirse Let's Encrypt sınırına dikkat), `caddy_config`, `web_next_cache`, `pg_run` (postgres
unix soketi, `backup` ile paylaşılır), `backup_spool`. PostgreSQL yedeği: "Yedekleme ve geri
yükleme (karar 0110)". `redis_data` (kuyruk/kota sayaçları) VPS dışına yedeklenmez; kaybı
tolere edilir.

**Healthcheck / yeniden başlatma / günlük / kaynak.** Her servisin healthcheck'i, `restart:
unless-stopped` politikası, `json-file` günlük dönüşümü (10 MB × 3), bellek (`mem_limit` =
`memswap_limit`, swap yok), `pids_limit` ve gerektiğinde `cpus` sınırı vardır. Toplam
bellek sınırı ≈ 11 GB; ~5 GB işletim sistemi, disk önbelleği ve yedek için kalır. Değerler
başlangıçtır; gerçek yük altında `docker stats` ile ayarlanır.

**PostgreSQL** (`vps/postgres/postgresql.conf`): `shared_buffers=2GB`,
`effective_cache_size=7GB`, `work_mem=16MB`, `maintenance_work_mem=512MB`,
`max_connections=60`, `wal_compression=zstd`, `max_wal_size=16GB` (karar 0134), `random_page_cost=1.1`,
`wal_level=replica` (faz 5 WAL arşivi için hazır), saat dilimi UTC, `scram-sha-256`,
`idle_in_transaction_session_timeout=60s`. İlk kurulumda veri sağlama toplamları açılır
(`--data-checksums`, sonradan eklenemez). Hata günlüklerine sorgu metni yazılmaz
(`log_min_error_statement=panic`; yavaş sorgu günlüğü 500 ms).

**PostgreSQL istemci kimlik doğrulaması (`vps/postgres/pg_hba.conf`).** Kurallar repoda
sürümlenir ve `hba_file` ile `/etc/postgresql/pg_hba.conf` (salt-okunur bağ) olarak yüklenir;
`initdb`'nin veri dizinine yazdığı `pg_hba.conf` **kullanılmaz**. (Bu, ilk kurulumda
yalnızca-localhost kalan VPS hatasının kalıcı çözümüdür: sonuç artık entrypoint'in dosyaya ne
eklediğine bağlı değildir ve mevcut volume'larda da aynı davranır.) Kurallar: konteyner içi
unix soketi `trust` (yalnız `docker exec`), loopback `scram-sha-256`, ve `arilla` veritabanına
yalnızca `arilla`/`arilla_app` rolleri için **özel (RFC 1918) adres blokları** (`10.0.0.0/8`,
`172.16.0.0/12`, `192.168.0.0/16`) üzerinden `scram-sha-256`. Eşleşmeyen her bağlantı reddedilir.
Docker alt ağı **sabitlenmez**: Docker `data` ağına varsayılan havuzdan alt ağ verir ve daemon
ayarı ya da ağın yeniden oluşturulması bunu değiştirebilir; bloklar bu yüzden alt ağın kendisini
değil özel adres uzayını kapsar. Güvence üç yerdedir: (1) `infra/vps/bin/check-pg-hba.py` gerçek
`data` alt ağının kuralca kapsandığını doğrular (`db-bootstrap.sh` ön kontrolü ve duman testi);
(2) postgres healthcheck'i konteynerin kendi ağ adresine TCP + SCRAM ile bağlanır, yani alt ağ
kapsanmazsa `healthy` olmaz; (3) `/api/health/ready` veritabanı bağlantısı koparsa 503 verir.
Daemon `default-address-pools` özel blokların DIŞINA ayarlanırsa `pg_hba.conf`'a ilgili blok
eklenir ve `docker compose restart postgres` yapılır. Port yayını hâlâ yoktur; `pg_hba`
ikinci katmandır, birincisi ağ yalıtımıdır.

**Redis** (`vps/redis/redis.conf`): `appendonly yes` (`everysec`), `maxmemory 512mb`,
`noeviction`, `FLUSHALL/FLUSHDB/DEBUG/KEYS` kapalı. Konteyner **root olmadan** doğrudan
`redis` kullanıcısıyla (`user: "999:1000"`, resmî imajla aynı uid/gid) başlar; ek yetki (`cap_add`)
yoktur. Resmî entrypoint root olarak başlayıp `chown`/`gosu` yaptığı için `cap_drop: ALL`
altında (root'un `DAC_OVERRIDE`'ı yok) ilk başlatmadan sonra 0700 `appendonlydir`'i gezemiyor ve
`find: ./appendonlydir: Permission denied` ile yeniden başlatma döngüsüne giriyordu; doğrudan
`redis-server` bunu ortadan kaldırır. Parola `redis.conf`'ta ve komut satırında YOKTUR:
başlarken `REDIS_PASSWORD`'dan tmpfs'teki 0600 dosyaya yazılır, `redis.conf` bunu `include`
eder, sonra `exec` ile `redis-server` PID 1 olur (`ps`/`docker top` çıktısında görünmez).

**Mevcut bir VPS kurulumunu güncelleme** (Redis restart döngüsü / yalnızca-localhost
`pg_hba.conf` düzeltmesi; veri ve volume'lar silinmez):

1. Güncel `infra/` içeriğini `/opt/arilla/` altına kopyala (`compose.prod.yml`, `vps/`).
2. Geçici Redis override'ını (`user: "999:1000"`) kaldır; artık temel dosyadadır.
3. `docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d postgres redis`
   (konfigürasyon değiştiği için ikisi yeniden oluşturulur; `redis_data` ve `postgres_data`
   volume'ları aynen kalır, AOF/RDB ve veritabanı korunur).
4. Elle eklenmiş `PGDATA/pg_hba.conf` satırları artık kullanılmaz; silmek isteğe bağlıdır.
5. Doğrula: `docker compose ... ps` (ikisi `healthy`), ve
   `python3 infra/vps/bin/check-pg-hba.py /opt/arilla/vps/postgres/pg_hba.conf
   $(docker network inspect arilla_data --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}')`.

**Caddy** (`vps/Caddyfile`): `request_body max_size 6MB` + `Content-Length` > 6 MB ise
yukarı akışa gitmeden 413 (parçalı gönderimde gövde okunurken kesilir, istemci 400 görür).
`/api/health/ready` ve `/api/cron/*` **dışarıya 404** (büyük/küçük harf, çift slash,
yüzde kodu, sondaki slash, sorgu dizesi denendi). Erişim günlüğünde sorgu dizesi, çerez,
başlıklar ve istemci adresi **yoktur** (yalnız yöntem, host, yol, durum, boyut, süre).
**www → apex:** `www.<alan-adı>` kalıcı (301) `https://<alan-adı>`'a yönlenir, yol ve sorgu korunur
(`ARILLA_WWW_ADDRESS` / `ARILLA_CANONICAL_ORIGIN`, varsayılan `ARILLA_SITE_ADDRESS`'ten türetilir; mevcut
`compose.env`'e ekleme gerekmez). Yönlendirme dışında içerik sunmaz (`/api/health/ready` ve `/api/cron/*`
www üzerinden de önce apex'e gider, orada 404). `www` için ACME sertifikası ayrıca otomatik alınır;
DNS'te `www` kaydı VPS'e çözümlenmelidir. Erişim günlüğü filtresi iki sitede de ortaktır (`privacy_log`).
VPS'te Caddyfile'a elle eklenmiş aynı blok bu sürümle değiştirilir (davranış aynı).
Guvenilmeyen `X-Forwarded-For` ezilir (tek eleman = bağlanan adres; `client-ip.ts`
doğru çalışır); `X-Real-IP` yukarı akışa iletilmez. Güvenlik başlıkları uygulamadan gelir.

**Zamanlayıcı (`cron` + systemd).** HTTP işleri `cron` konteynerindedir
(`vps/cron/crontab`, UTC; tek kaynak bu dosyadır, duman testi beklenen işleri denetler):

| Zaman | İş |
| --- | --- |
| `0 0 * * *` | `generate-discovery-slots` |
| `30 0 * * *` | `interpret-queries` |
| `45 23 * * *` | `refresh-product-aggregates` |
| `30 3 * * *` | `cleanup-auth` |
| `*/15 * * * *` | `trigger-alerts`, `marketing-campaigns` (eski GitHub Actions iş akışı kaldırıldı) |

`price_point` bölüm üretimi ve `price_point_default` kontrolü **systemd zamanlayıcıları**ndadır
(`vps/systemd/arilla-partitions{,-check}.{service,timer}`): sahip kimliği gerektiren tek iş
bu olduğu için uzun ömürlü `cron` konteynerine DB sahibi parolası VERİLMEZ; işler gecici
`migrate` konteynerini çalıştırır.

**Durum (12 Kasım 2026):** İki zamanlayıcı da üretimde **kurulu değildir**. Mevcut bölümler
2026_09–2027_01; politika (bu ay + 3) 2027_02'yi de ister. 2027_02 bölümü 1 Şubat 2027'den
önce açılmazsa satırlar `price_point_default`'a düşer. O andan sonra Şubat bölümü,
aşağıdaki runbook uygulanmadan açılamaz.

**Kontrol ile şema değişikliği ayrıdır (karar 0188):**

| Birim | Ne yapar | Yetki ve etki |
| --- | --- | --- |
| `arilla-partitions-check` (her gün 06:00 UTC) | `partitions.ts --check`. Oturum `READ ONLY`, sahip kimliğiyle bile yazamaz. | Çıkış 1 (KRİTİK): default dolu, ya da bu ayın veya gelecek ayın bölümü yok. Bu durumda birim `failed` olur ve alarm üretilir. Ufuk politikanın gerisinde ama en az bir aylık pay varsa yalnızca UYARI verir (çıkış 0). |
| `arilla-partitions` (ayın 1'i 02:10 UTC) | Bölüm üretir (DDL), ardından `--check` çalıştırır. | Sahip kimliği yalnızca geçici `migrate` konteynerinde bulunur. Uzak yazma onayı `migrate.env` içindeki `ARILLA_CONFIRM_REMOTE_DB` ile verilir. Üretim idempotenttir: var olan ay atlanır. Ayrıca `OnFailure` alarmı vardır. |

**Güvenli kurulum sırası.** Her adım insan onaylıdır.
1. Yalnızca kontrolü kurun: unit'leri kopyalayın ve
   `systemctl enable --now arilla-partitions-check.timer` komutunu çalıştırın. İlk koşuda beklenen
   sonuç UYARI'dır (eksik: 2027-02), KRİTİK değil.
2. Elle tek seferlik üretim. Besleme, yedek ve gece hattı dışında, `price_point` yazarı yokken
   yapılır; örneğin 09:00–12:00 UTC:
   `systemctl start arilla-partitions.service`.
   - Beklenen çıktı: `Olusturulan: price_point_2027_02`.
   - `--check` sonucu "ufku tamam" olmalı.
   - İkinci bir çalıştırma "Yeni partition gerekmedi" demeli.
3. Ardından `systemctl enable --now arilla-partitions.timer`. Ayın 1'inde `Persistent=true`
   kaçan koşuyu yakalar. Bu takvim değişikliği yakalama koşusu başlatmaz; başlatsa bile üretim
   idempotenttir.

**Başarısızlık senaryoları.**
- Default dolu: o ayın bölümü açılamaz. Aşağıdaki runbook uygulanır.
- Bağlantı kopması: tek bir `CREATE TABLE` atomiktir. Önceki aylar oluşmuş olarak kalır, sonraki
  koşu kaldığı yerden sürer.
- Uzak yazma onayı yok: betik yazmadan durur ve birim `failed` olur.
- Kontrol başarısız olursa yalnızca alarm üretilir; hiçbir şey yazılmaz.

**Toplu Python işleri** de systemd zamanlayıcılarındadır (`vps/systemd/arilla-catalog-pipeline`,
`arilla-pricing-{fx,enqueue,verify}`). Her biri `feeds` servisini geçici çalıştırır
(`--profile feeds run --rm -e JOB_RUN_TRIGGER=cron feeds python -m ...`; `worker.env`, ingest
rolü, sahip kimliği yok). Yalnızca ücretsiz işler; `enrich` (Jina) ve `feeds sync-due` (büyük
indirme, disk/WAL yükü) bilerek elle kalır.

| Zaman (UTC) | Unit | İş |
| --- | --- | --- |
| Her gün 02:30 | `arilla-catalog-pipeline` | `resolve --limit 5000`, ardından `similarity --edges` |
| ~~Her gün 04:00~~ | `arilla-pricing-enqueue` | **Duraklatıldı (karar 0223)** — `pricing enqueue --older-than-hours 24` |
| ~~Saatlik~~ | `arilla-pricing-verify` | **Duraklatıldı (karar 0223)** — `pricing verify --limit 50` |
| Her gün 13:30 | `arilla-pricing-fx` | `pricing fx` (TCMB, 16:30 TR) |
| 30 dakikada bir | `arilla-pricing-fx-live` | `pricing fx-live` (exchangerate.dev, karar 0255; piyasa kapalıyken istek atmaz) |
| Her gün 05:00 | `arilla-affiliate-conversions` | `affiliate conversions` (Admitad, son 90 gün) |
| Her gün 03:15 | `arilla-facet-profile` | `facet_profile build --confirm` (kategori özeti, netleştirme politikası) |
| Her gün 05:30 | `arilla-trend-curate` | `curate --apply --allow-remote` (trend-ürün bağları, yalnız `curation=auto`; karar 0258) |
| Her gün 04:15 | `arilla-head-pool` | web imajı `node /app/tools/head-pool.mjs` (baş isim havuzu, karar 0236; `SEARCH_HEAD_POOL=on` iken okunur, 72 saatten eskisi kullanılmaz) |
| Her gün 15:05 (onayla) | `arilla-admin-stats` | web imajı `node /app/tools/admin-stats.mjs` (yönetim özet istatistikleri, karar 0368; `batch-timers install` kurmaz) |

Fiyat doğrulama zamanlayıcıları karar 0223 ile kapalıdır: unit dosyaları durur, `batch-timers install`
onları kurmaz (ve açıksa kapatır). Geri açmak yeni karar gerektirir.

Kurulum (root, tek satır): `sudo /opt/arilla/vps/bin/batch-timers install`. Durum:
`batch-timers status`; durdurma: `batch-timers disable`. Başarısız koşu `arilla-alert@` ile
bildirilir ve `/yonetim/islemler` "zamanında çalışmadı" uyarısı üretir. Elle tek koşu:
`sudo systemctl start arilla-catalog-pipeline.service`.

**Gizli değerler** yalnızca VPS'te, `/opt/arilla/env/*.env` (`0640`, `root:deploy`). Her servis
yalnızca kendi dosyasını alır: `web.env` (uygulama), `worker.env`, `cron.env` (yalnız
`CRON_SECRET`), `migrate.env` (**sahip kimliği yalnız burada**), `postgres.env`, `redis.env`;
`compose.env` sır içermez. İlk kurulum:

```bash
sudo infra/vps/bin/init-secrets.sh --domain alan-adi.com   # rastgele sırlar; ekrana yazmaz
sudoedit /opt/arilla/env/web.env                           # elle: OAuth, SMTP, Jina, Gemini, R2...
infra/vps/bin/db-bootstrap.sh                              # migrate, rol, bölümler, verify-schema
docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d
```

`init-secrets.sh` var olan dosyanın üstüne yazmaz ve altı dosyanın kısmen var olmasına izin
vermez (tutarsız parola). Parola döndürmek veri kaybettirmesin diye elle ve planlı yapılır.

**Yerel doğrulama.** `infra/vps/bin/smoke-local.sh` yığını atılabilir sırlarla (`arilla-smoke`
projesi, yalnız `127.0.0.1`) ayağa kaldırır: temiz DB'de migration zinciri, servisler arası
bağlantı, ağ yalıtımı, Caddy kapıları, gövde limiti, cron işleri, Postgres/Redis ayarları ve
sızıntı kontrolleri. CI'da `compose-stack` işi aynısını koşar.

### Imaj yayını (faz 3): `.github/workflows/build-push.yml`

| İmaj | Kaynak | Hedef |
| --- | --- | --- |
| `ghcr.io/arillasoftorg/arilla-web` | `apps/web/Dockerfile` | `runner` |
| `ghcr.io/arillasoftorg/arilla-migrate` | `apps/web/Dockerfile` | `migrate` |
| `ghcr.io/arillasoftorg/arilla-ingest` | `services/ingest/Dockerfile` | — |
| `ghcr.io/arillasoftorg/arilla-cron` | `infra/vps/cron/Dockerfile` | — |

- **Tetikleyiciler:** `pull_request` (yalnız derle + tara + doğrula, **yayınlamaz**, `packages`
  izni yok); `workflow_run` (`ci` main'de **başarılı** bitince yayınlar); `workflow_dispatch`
  (yalnız main, aynı commit'i yeniden yayınlar).
- **Kapı (`gate`):** yayın yalnız main'e push'un başarılı `ci` koşusu için yapılır ve commit
  üzerinde `private-keys`, `compose stack`, `docker images`, `web build` kontrolleri başarılı
  olmalıdır (biri başarısızsa yayın yok).
- **Etiket:** `sha-<40 haneli commit>`. **Değişmezdir:** etiket GHCR'da zaten varsa üstüne
  yazılmaz, mevcut digest kullanılır. `latest`/`main` gibi hareketli etiket yoktur.
- **Tarama (iki kez):** (1) yayından ÖNCE yerelde yüklenen imaj; (2) yayından SONRA GHCR'daki
  digest. İkisi de `verify-image.sh` (kimlik/anahtar dosyası, PEM özel anahtar içeriği, dolu
  sır ENV'i, root değil) ve **Trivy** (`vuln,secret`, HIGH/CRITICAL, düzeltmesi olanlar,
  `exit-code 1`) çalıştırır. Başarısız kontrol yayını durdurur; atlanmaz. İstisna yalnızca
  `.trivyignore` içinde gerekçe + sahip + bitiş tarihiyle yazılır (şu an boş).
- **İzinler:** workflow düzeyinde `permissions: {}`; `gate` `contents:read` + `checks:read`;
  `scan`/`manifest` `contents:read`; yalnız `publish` `packages:write`. Üçüncü taraf action'lar
  tam commit sha'sıyla sabitli. Üretim sırrı kullanılmaz; VPS'e bağlanılmaz.
- **Önbellek:** `type=gha` katman önbelleği (imaj başına kapsam); PR'lar main'in önbelleğini
  okur, yalnız main yazar. BuildKit `--mount=type=cache` (pnpm deposu) koşular arası taşınmaz.
- **`ARILLA_APP_URL` (depo DEĞİŞKENİ, sır değil):** `web` imajı bu adresi derlemeye gömer
  (robots/canonical). **Tanımlı değilse `web` imajı yayınlanmaz** (yer tutucu adresle yalnızca
  doğrulanır, uyarı verir), manifest `complete: false` olur ve dağıtım onu reddeder.
  Tanımlamak: GitHub → Settings → Secrets and variables → Actions → Variables
  → `ARILLA_APP_URL=https://<alan-adı>` (isteğe bağlı `GA4_MEASUREMENT_ID`).
- **Çıktı:** her yayında `release-manifest.json` (artifact, 90 gün + iş özeti):
  `{sha, tag, images: {web|migrate|ingest|cron: {image, tag, digest}}, complete}`.

**Sürüm sabitleme ve geri alma (`infra/vps/bin/release.py`, VPS'te):**

```bash
infra/vps/bin/release.py apply release-manifest.json --dir /opt/arilla   # ARILLA_TAG + digest'ler compose.env'e
infra/vps/bin/release.py rollback --dir /opt/arilla                       # bir önceki sürüme dön
infra/vps/bin/release.py current|list --dir /opt/arilla
```

`apply` önce manifesti doğrular (`complete`, 40 haneli sha, `tag == sha-<sha>`, dört imaj,
`sha256:` digest'leri, `ghcr.io/<sahip>/arilla-<ad>`); geçersizse HİÇBİR dosya değişmez. Uygulanan
her manifest `releases/<sha>.json` olarak saklanır ve **değişmezdir**. Compose imajı
`ad:sha-…@sha256:…` olarak çözer; digest etiketten önceliklidir, yani etiket sonradan başka bir
imajı gösterse bile çalışan şey sabittir. Geri alma, önceki manifestin digest'lerini yeniden
yazar (docker çağırmaz; çekme/yeniden başlatma dağıtım betiğinin işidir, faz 6).

**Boyut/süre notları.** Çalışma ve migrate imajları `debian:bookworm-slim` + yalnız `node`
ikilisi üzerindedir (resmî `node` imajındaki npm/yarn/corepack ve bunların bağımlılık zafiyetleri
yok; ~40 MB küçük). Yerel ölçüm (açılmış): web ≈ 460 MB, migrate ≈ 318 MB, ingest ≈ 257 MB,
cron ≈ 45 MB; web'in `next` + sharp/libvips'i ≈ 35 MB, Node ≈ 120 MB, taban ≈ 75 MB'tır.
Taban imajlara `apt-get/apk upgrade` uygulanır (yayınlanmış güvenlik yamaları). `supercronic`
hazır ikili yerine güncel Go ile kaynaktan derlenir (hazır ikili eski Go standart
kütüphanesiyle HIGH Trivy bulgusu veriyordu).

### Dağıtım akışı (karar 0198; 0137'nin PR kapısı kaldırıldı)

```
main'e doğrudan push → ci → build-push → deploy → commit durumu `deploy/vps-production`
```

- main kural seti yalnız silmeyi ve force-push'u (`non_fast_forward`) yasaklar; PR, merge queue,
  zorunlu kontrol ve `pr policy` yoktur. CI kırmızıysa `ci → build-push → deploy` zinciri dağıtımı
  durdurur ama commit main'de kalır: düzeltme için yeni commit atılır.
- Kural setini yeniden uygulamak: `bash scripts/github-settings.sh --apply`.


### Otomatik dağıtım (faz 6): `.github/workflows/deploy.yml` + `infra/vps/bin/arilla-deploy`

```
push main → ci ✔ → build-push ✔ (imajlar + release-manifest) → deploy.yml
   plan  (salt okunur): manifest + sha main'in ucu mu + zorunlu kontroller + imajlar GHCR'da digest ile var mı
   deploy (environment vps-production): ssh deploy@VPS "deploy <sha>" < release-manifest.json
        └─ VPS: deploy-gate (izin listesi) → sudo → arilla-deploy (root)
```

**Güvenlik modeli.**
- GitHub Actions yalnızca **kısıtlı bir SSH anahtarı** taşır: `authorized_keys` satırı
  `restrict,command="/opt/arilla/bin/deploy-gate"`. Anahtar kabuk, port yönlendirme, pty ya da başka komut
  açamaz; `deploy-gate` yalnızca `deploy <40 haneli sha>` (manifest stdin), `rollback`, `status` kabul eder.
- `deploy` kullanıcısı **docker grubunda değildir** ve genel sudo'su yoktur. `/etc/sudoers.d/arilla-deploy`
  yalnızca `/opt/arilla/bin/arilla-deploy {deploy <sha>|rollback|status}` komutuna parolasız izin verir.
  `arilla-deploy` ve `deploy-gate` **root'a aittir**, deploy kullanıcısı yazamaz.
- Altyapı dosyaları (`compose.prod.yml`, `Caddyfile`, ...) istemciden **gelmez**: motor GitHub'dan `<sha>`
  için alır ve commit'in **main'de olmasını** şart koşar. İmajlar manifestteki digest ile çekilir;
  `org.opencontainers.image.revision` etiketi sha ile eşleşmezse reddedilir. Yani anahtarı ele geçiren biri
  en fazla main'deki bir commit'i yeniden dağıtabilir, rastgele konteyner/yapılandırma çalıştıramaz.
- Production sırları GitHub'a girmez (`/opt/arilla/env/*.env` yalnızca VPS'te). Dağıtım çıktısı ve günlükler
  (`/opt/arilla/logs/deploy-*.log`, `0600`, root) sır içermez.

**Ne yapar (sırayla).** Kilit (aynı anda tek dağıtım) → manifest doğrulama (`release.py validate`: `complete`,
sha, `ghcr.io/arillasoftorg/` öneki) → kaynak getir (sha main'de mi) → **ön kontroller** (yeni compose
geçerli mi, yeni Caddyfile `caddy validate` ile, `pg_hba.conf` Docker ağını kapsıyor mu) → imajları digest ile
çek + sha etiketini doğrula → **bekleyen migration varsa disk denetimi** (karar 0187; yetmezse burada,
hiçbir şey değişmeden çıkış 2) → **yedek** (`backups/deploy-*`) → dosyaları kur + `release.py apply` →
**bekleyen migration varsa** önce `pg_dump` (`backups/pre-migrate-*.dump` + `.meta.json`; SHA-256 ve
içindekiler doğrulanır, başarısızsa migration BAŞLAMAZ), sonra
`migrate` + `verify-schema` → değişen servisleri sırayla yeniden oluştur (`web` → `worker` → `cron` →
`caddy`; her biri `healthy`, web ayrıca `/api/health/ready` 200) → tüm servisler healthy + internetten
`/api/health` 200 ve `/api/health/ready` 404.

**Geri alma.** Yedek noktasından sonra herhangi bir adım başarısızsa motor **otomatik** geri alır: `compose.prod.yml`,
`vps/`, `compose.env`, `releases/` işaretçileri geri yüklenir, yeniden oluşturulan servisler eski yapılandırmayla
tekrar başlatılır ve doğrulanır (çıkış kodu 1, `DEPLOY_RESULT=failed rollback=ok`). Geri alma da başarısız olursa
çıkış kodu 3 ve `rollback=FAILED`: elle müdahale gerekir (yedek yolu çıktıda). **Veritabanı migration'ları geri
alınmaz** (CLAUDE.md #14 gereği geriye uyumludur; eski kod yeni şemayla çalışır); gerekirse `pre-migrate-*.dump`
ile elle dönülür. Elle geri alma: `ssh ... rollback` (bir önceki sürüm; manifest + altyapı paketi `releases/`
altında saklanır) ya da `workflow_dispatch` (`build_run_id` + `allow_older`).

**Migration öncesi dökümler (karar 0187).** Araç: `sudo python3 /opt/arilla/vps/bin/pre_migrate_dumps.py`.
Kuralların özeti:
- **Saklama:** Başarılı deploy'ların doğrulanmış en yeni **2** dökümü korunur.
- **Korunanlar:** Başarısız, yarım kalmış ya da metadatası olmayan döküm asla aday olmaz; insan kararı gerekir.
- **Otomatik temizlik (karar 0194):** Yalnızca başarılı migration deploy'unun sonunda, deploy kilidi altında
  `auto-prune` çalışır. Önce yeni döküm tam okunur; okunamazsa hiçbir şey silinmez. Ardından en yeni 2 doğrulanmış
  döküm dışındaki başarılı dökümler silinir. Sonuç deploy günlüğünde `dokum: otomatik temizlik: ...` satırıdır.
  Hata deploy'u bozmaz, `UYARI` yazar. Kapatmak için: `sudo touch /opt/arilla/state/dump-auto-prune.off`.
- **Disk denetimi:** Bekleyen migration varsa, dosyalar kurulmadan önce boş disk denetlenir:
  `son döküm × 1,15 + 30 GiB taban` (`ARILLA_DUMP_RESERVE_BYTES`). Yetmezse deploy çıkış 2 ile durur ve
  hiçbir şey değişmez.
- **Katalog eşiği (karar 0188):** Dökümden sonra boş alan otomatik katalog hattının başlangıç eşiğinin
  (70 GiB) altına düşecekse deploy yine çıkış 2 ile durur (`KATALOG ESIGI`). Aksi halde yayın sessizce
  dururdu. Önce yer açılır (`report` → `verify --full` → `prune --confirm`). Yayının duracağını bilerek
  devam etmek için deploy'a `ARILLA_DEPLOY_ALLOW_BELOW_CATALOG_GATE=1` verilir.
- **Doğrulama sınırı:** "Tam veri okuması" (`pg_restore -f /dev/null`) arşivin her veri bloğunu açar. Gerçek bir
  PostgreSQL'e geri yükleme **kanıtı değildir**.

| İş | Komut |
| --- | --- |
| Rapor (koru / aday, neden) | `pre_migrate_dumps.py report` |
| Eski dökümlere metadata (deploy günlüğünden) | `pre_migrate_dumps.py adopt` (önizleme) → `adopt --confirm` |
| Doğrulama | `pre_migrate_dumps.py verify --file <ad> --full` (SHA-256 + tam veri okuması) |
| Silme | `pre_migrate_dumps.py prune` (önizleme) → `prune --confirm [--only <ad> ...]` |

`prune --confirm` adımları:
1. Deploy kilidini (`.deploy.lock`) alır.
2. Korunan iki dökümün ve her adayın SHA-256'sını ve tam veri okumasını yeniden yapar; biri bile tutmazsa hiçbir
   şey silmeden durur.
3. Yalnızca `backups/` altındaki, sembolik bağlantı olmayan düzenli dosyaları siler.
4. Her silmeyi `state/pre-migrate-prune.log`'a yazar (kim, ne zaman, SHA-256, korunanlar).

Haftalık doğrulama: `arilla-dump-verify.timer` (Pazartesi 11:30 UTC). Sağlık kontrolündeki `backup:pre-migrate`
satırının anlamı:
- en yeni dökümün tam okuması başarısız → **kritik**;
- 8 günden eski ve hâlâ tam okunmamış → **uyarı**;
- bekleyen ya da metadatasız döküm var → **uyarı**.

**Dokunulmayanlar.** `postgres` ve `redis` otomatik yeniden başlatılmaz ve volume'ları asla silinmez; yapılandırmaları
değişirse uyarı verilir ("uygun bir anda elle `up -d --no-deps postgres`"). Env dosyaları (`/opt/arilla/env`) ve
`compose.env`'in `release.py`'nin yönettiği satırlar dışındaki içeriği korunur.

**Kesinti.** Tek `web` kopyası olduğu için her dağıtımda `web` yeniden oluşturulur: birkaç ila onlarca saniye Caddy
502 verir (sıfır kesinti için ikinci kopya + sıralı güncelleme gerekir; kapsam dışı). `worker` kuyruğu Redis'te
beklediği için iş kaybolmaz.

**Elle kurulum (bir kez) — VPS (root):**

```bash
# 1) Gerekli araçlar: git python3 curl tar (apt install) ve docker compose
# 2) Motoru kur (depo herkese açık; kurulum kopyası geçicidir)
git clone --depth 1 https://github.com/ArillaSoftOrg/arilla.git /tmp/arilla-src
sudo /tmp/arilla-src/infra/vps/bin/install-deploy.sh            # /opt/arilla/bin + /etc/sudoers.d/arilla-deploy (visudo ile doğrulanır)
# 3) GitHub Actions için ANAHTAR (çalışma bilgisayarınızda): ssh-keygen -t ed25519 -N "" -f arilla-actions
#    Genel anahtarı deploy kullanıcısına KISITLI olarak ekleyin (/home/deploy/.ssh/authorized_keys, tek satır):
#    restrict,command="/opt/arilla/bin/deploy-gate" ssh-ed25519 AAAA... github-actions
# 4) GHCR girişi (paketler private): PAT (read:packages) ile ROOT için
echo "<PAT>" | sudo docker login ghcr.io -u <kullanıcı> --password-stdin
# 5) Dağıtım çalıştığını doğruladıktan SONRA deploy'u docker grubundan çıkar (artık gerekmez)
sudo gpasswd -d deploy docker
```

**Elle kurulum — GitHub** (Settings → Environments → **New environment** `vps-production`; *Deployment branches*:
yalnızca `main`; isteğe bağlı *Required reviewers* = elle onay):
- Secret `VPS_SSH_PRIVATE_KEY` = adım 3'te üretilen özel anahtar (dosyanın tamamı).
- Secret `VPS_SSH_KNOWN_HOSTS` = sunucu anahtarı satırı. Çalışma bilgisayarında `ssh-keyscan -t ed25519 187.7.77.163`
  çıktısı **sunucuda** `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` parmak iziyle karşılaştırılarak alınır
  (ilk bağlantıda kör güven yok: `StrictHostKeyChecking=yes`).
- Variable `VPS_HOST` = `187.7.77.163`, Variable `VPS_USER` = `deploy` (yazılmazsa `deploy`).
- Repo variable `ARILLA_APP_URL` zaten tanımlı (dış doğrulama için de kullanılır).
Bu üçü eksikse `deploy` işi **yeşil kalır ve "Dağıtım atlandı" uyarısı verir**. Kurulum doğrulaması (yerel
bilgisayardan): `ssh -i arilla-actions deploy@187.7.77.163 status` çalışır; `ssh ... bash` ve benzerleri
`izin verilmeyen komut` (126) ile reddedilir.

**Yerel test.** `infra/vps/bin/test-deploy.sh` (CI `compose-stack` işinde de koşar): yerel registry, sentetik
depo, iyi/kötü sürümler; güvenlik kapıları, başarılı dağıtım, **sağlık geçmeyen sürümde otomatik geri alma**,
bekleyen migration + `pg_dump`, Caddyfile değişimi, idempotent tekrar, es zamanlı dağıtım kilidi, elle geri
alma, `deploy-gate` izin listesi ve günlükte sır yokluğu. `infra/vps/bin/test-ssh-gate.sh` (CI `deploy ssh gate`
işi) **gerçek `sshd` + `sudo`** ile VPS yetki zincirini sınar (tek kullanımlık Ubuntu 24.04 konteyneri):
`install-deploy.sh` → sudoers (`visudo`) → `restrict,command=` → `deploy-gate` → `sudo` → motor; izin verilen 3
komut kök olarak ve doğru argümanla ulaşır, 15 izin dışı komut/pty/port yönlendirme reddedilir, `deploy` motoru,
kapıyı ve sudoers'i değiştiremez, docker grubunda değildir.

**VPS'e geçmeden önce** (hâlâ yapılmadı): bkz. PR açıklaması / `docs/decisions/0109`
"Faz 2 sonrası kontrol listesi".

## Yönetim özet istatistikleri (karar 0368)

Mağazalar, Beslemeler, Katalog kalitesi ve SEO tanısı sayılarını `admin_stat_snapshot` tablosundan
okur. Tablo boşken sayfalar açılır ve "henüz hesaplanmadı" der.

**Uyarı:** hesaplama `offer`, `product` ve `feed_source_offer` üzerinde tam tarama yapar. Üretimde
ilk koşu onayla ve yoğun olmayan saatte başlatılır. Toplama koşusu sürerken başlatma.

Sırayla, sunucuda:

```bash
C="sudo docker compose -f /opt/arilla/compose.prod.yml --project-directory /opt/arilla --env-file /opt/arilla/compose.env"
# 1) Ucuz iki bölümle dene (offer_merchant_state_idx ve feed_source_offer birincil anahtarı).
$C run --rm -T --no-deps -e ADMIN_STATS_SECTIONS=merchant_offers,feed_members --entrypoint node web /app/tools/admin-stats.mjs
# 2) Kalan bölümler; her biri süresini yazdırır.
$C run --rm -T --no-deps -e ADMIN_STATS_SECTIONS=seo,catalog_freshness,catalog_quality --entrypoint node web /app/tools/admin-stats.mjs
# 3) Süreler kabul edilebilirse günlük zamanlayıcı.
sudo /opt/arilla/vps/bin/batch-timers admin-stats --confirm
```

**Zamanlama planı (UTC).** Günlük saat 15:05. Kaçınılan pencereler: yedek 01:20–02:05, gece hattı
02:30 (en çok 3 sa), `catalog-auto` 03:00 ve 12:15 (en çok 2,5 sa; 14:45'te biter), bakım 04:00–05:30,
kürasyon 05:30 (en çok 30 dk), `feeds-daily` 06:30 (en çok 6 sa) ve 21:30. Kalan örtüşme: 16:00'daki
`collection-import` (iki saatte bir; aktarılacak koşu yoksa kısa). İlk koşu 55 dakikayı aşarsa ya da
işler uzuyorsa saat yeniden seçilir. Zamanlama örtüşmeyi garanti etmez: başka işleri denetleyen bir
kapı yoktur; yalnız iki istatistik koşusunun aynı anda çalışması engellidir (veritabanı danışma
kilidi, `skipped_locked`).

**İzleme** (salt okunur):

```bash
$C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' <<'SQL'
select pid, now() - query_start as sure, wait_event_type, wait_event, left(query, 80)
  from pg_stat_activity where application_name = 'arilla-admin-stats';
select key, computed_at, duration_ms from admin_stat_snapshot order by key;
SQL
sudo docker stats --no-stream; df -h
```

**Durdurma.** Önce aracın konteyneri, sonra veritabanında kalan sorgu (istemci ölse de sorgu sürebilir):

```bash
sudo docker ps --no-trunc --filter label=com.docker.compose.service=web --format '{{.ID}} {{.Command}}' | grep admin-stats
sudo docker kill <yukarıdaki kimlik>
$C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' <<'SQL'
select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'arilla-admin-stats';
SQL
```

Kesilen koşu `job_run`'da `running` kalır; önceki sonuçlar değişmez.

Ortam: `ADMIN_STATS_SECTIONS` (virgülle bölüm adları), `ADMIN_STATS_TIMEOUT_MIN` (sorgu başına,
varsayılan 15, en çok 30). Başarısız bölüm önceki sonucunu korur; sonuç `/yonetim/islemler/isler`
altında `admin_stats` işinde görünür. Durdurma: `sudo systemctl disable --now arilla-admin-stats.timer`.

## Sağlayıcı bağımsızlığı

Platforma özgü hiçbir hizmete kilitlenilmez. Taşınabilir muadiller kullanılır:
Redis için standart Redis (yönetilen örnek de olur), obje deposu için S3 uyumlu
servis (Cloudflare R2), veritabanı için standart Postgres. Başka bir sunucuya
geçiş bir bağlantı dizesi değişikliğine inmelidir.

## Gizli anahtarlar

- Depoya asla anahtar yazılmaz. `.env.example` yalnızca anahtar adlarını içerir.
- Üretim anahtarları barındırma sağlayıcısının gizli anahtar deposunda durur.
- Model sağlayıcı anahtarları yalnızca sunucu tarafında kullanılır, istemciye
  hiçbir koşulda gönderilmez.
- Anahtar sızarsa: iptal, yenile, `api_usage` tablosundan anormal kullanım
  kontrolü.
- Özel anahtar dosyaları (Apple `.p8`, `.pem`, `.p12`, SSH anahtarı) depo
  klasöründe TUTULMAZ; depo dışında (ör. `~/.secrets/`) durur, değer ortam
  değişkenine yapıştırılır. `.gitignore` bu adları yok sayar ve
  `pnpm check:secrets` (CI: `security-checks`) izlenen ya da sahnelenmiş bir
  anahtar dosyası/PEM başlığı görürse başarısız olur (karar 0050). Anahtar bir
  kez bile commit'lenip push'landıysa geçmişten silmek yetmez: döndürülür.

## Ortam değişkenleri

Sözleşmenin tek kaynağı `.env.example`; her anahtar orada dört gruptan
birindedir ve okuyan dosya yanında yazar:

| Grup | Anlamı | Anahtarlar |
| --- | --- | --- |
| `REQUIRED_PRODUCTION` | Üretimde tanımlı olmalı | `APP_URL`*, `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `JINA_API_KEY`, `CRON_SECRET` |
| `OPTIONAL_PRODUCTION` | Boşsa kod varsayılanı | `DEPLOY_ENV` (VPS'te `production`, karar 0109), `REDIS_PLAINTEXT_HOSTS` (karar 0109), `SMTP_SECURE`, `DATABASE_POOL_MAX`, `AUTH_TOKEN_TTL_MINUTES`, `SESSION_TTL_DAYS`, `FREE_SEARCHES_BEFORE_LOGIN`, `AI_SEARCH_DAILY_LIMIT`, `EMBEDDING_COST_MICROS_PER_1K_TOKENS`, `MATCH_AUTO_ACCEPT_THRESHOLD`, `MATCH_QUEUE_THRESHOLD` (yalnızca Python), `HOMEPAGE_DEMO_CONTENT`, `MARKETING_EMAIL_FROM` (pazarlama gönderimi için üretimde zorunlu), `MARKETING_EMAIL_ENABLED`, `MARKETING_EMAIL_REPLY_TO`, `MARKETING_EMAIL_BATCH_SIZE`, `MARKETING_EMAIL_SEND_INTERVAL_MS`, `MARKETING_EMAIL_TIME_BUDGET_MS`, `MARKETING_EMAIL_MAX_ATTEMPTS` (karar 0048), `GEMINI_REALTIME_ENABLED` (karar 0062; boş = kapalı), `LLM_COST_TRY_PER_USD` (karar 0082; boş = Gemini maliyeti fiyatlanmaz) |
| `DEVELOPMENT_ONLY` | Üretimde tanımlanmaz | `EMBEDDING_FAKE_CLIENT` (production'da reddedilir) |
| `TOOLING_ONLY` | Uygulama okumaz | `DATABASE_URL_OWNER` (üretim web ortamında **tanımlanmaz**), `APP_DB_PASSWORD`, `SEED_IMAGE_BASE_URL` |

\* `APP_URL` üretimde zorunludur: `DEPLOY_ENV=production` iken sonuç https ve
localhost dışı olmak zorundadır; çözülmezse hata fırlatılır. Yerel
`next build` / `next start` (`DEPLOY_ENV` yok) `http://localhost` kabul eder.
Kodda hiçbir alan adı gömülü değildir. `NODE_ENV` sistem değişkenidir; elle
ayarlanmaz.

## Veritabanı erişim yüzeyi (tarihsel: Supabase)

> Karar 0281: Supabase bağlantısı kaldırıldı; veritabanı kendi sunucumuzdaki
> PostgreSQL'dir ve `anon`/`authenticated` rolleri yoktur (Data API yoktur). Bu
> bölüm eski Supabase kontrolünün kaydıdır; 0042 migration'ı rolleri olmayan
> veritabanlarında bir şey yapmaz.

Supabase yalnızca Postgres barındırıyordu. **Supabase Auth, Data API
(PostgREST), Realtime ve Storage kullanılmıyordu.** Uygulama veritabanına
yalnızca sunucudan, `arilla_app` rolüyle bağlanır. Yetki
`requireCapability` ve `assertCapability` ile uygulanır; RLS bu modelin
parçası değildir (0049).

Risk şurada: Supabase projesinde Data API açıksa, `public` şemadaki
tablolar `anon` ve `authenticated` rolleriyle HTTP üzerinden erişilebilir
olabilir. Bunu engelleyen RLS de yoktur. Her ortam için bir kez kontrol
edilir; şema veya Supabase ayarı değişince tekrarlanır.

1. **Panel:** Project Settings → Data API. Data API kapalı olmalı ya da
   açık şemalar listesinde `public` bulunmamalı.
2. **Yetki sorgusu** (salt okunur, sahip rolüyle):
   ```sql
   SELECT grantee, table_name, privilege_type
     FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee IN ('anon', 'authenticated');
   ```
   Sonuç boş olmalı. **0042 (karar 0057) ile bu adım migration'a taşındı:**
   `pnpm db:migrate` yetkileri geri alır ve migration rolünün varsayılan
   yetkilerini kapatır; roller olmayan yerel/CI veritabanlarında hiçbir şey
   yapmaz. Aşağıdaki SQL yalnızca referanstır (migration'ın eşdeğeri):
   ```sql
   REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
   REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
   REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public
       REVOKE ALL ON TABLES FROM anon, authenticated;
   ```
   Yapılan işlem tarihiyle bu bölüme not edilir.
3. **İstemciye sızma kontrolü:** `NEXT_PUBLIC_` önekli hiçbir değişken
   veritabanı adresi, Supabase anahtarı (`anon` / `service_role`) ya da
   başka bir gizli değer taşımaz. Kod tabanında Supabase istemci
   kütüphanesi ve service role anahtarı yoktur; yeni bir bağımlılık bunu
   değiştiriyorsa önce karar dosyası yazılır.

Son kontrol:
- **Kod tarafı (madde 3, 2026-10-03):** `@supabase/*` bağımlılığı yok,
  `service_role` anahtarı yok, `NEXT_PUBLIC_` önekli değişken yok; veritabanı
  adresi yalnızca sunucu kodunda okunuyor.
- **Panel ve yetki sorgusu (1-2, 2026-10-03):** Data API production'da
  **açık** ve `public` şemasını sunuyordu; 58 tablonun hepsinde `anon` /
  `authenticated` tam yetkiliydi (publishable anahtarla `/rest/v1/feedback`
  200 döndü). 0042 production'a uygulandı; yetki sorgusu boş, aynı probe
  yetki reddi döner. Data API açık kalır (kullanılmıyor, erişimi yok).
- **Kalan:** `supabase_admin`'in `public` için varsayılan yetkileri hâlâ
  `anon`/`authenticated`'e verir; `postgres` bu role üye olmadığı için
  migration düzeltemez. Bu yalnızca panelden eklenti/obje oluşturulursa
  etkilidir — panelden `public`'e obje eklendiyse yetki sorgusu (madde 2)
  tekrar çalıştırılır. `service_role` yetkileri bilerek korunur (gizli
  anahtar, kodda yok).

## Kullanıcı aktivitesi migration'ları (0036, 0037, 0038) — production

Karar 0049. Üçü de yalnızca ekleme yapar (yeni tablo, nullable kolon,
CHECK genişletme, indeks) ve mevcut satırları yeniden yazmaz. Backfill
yoktur: eski hesaplar için özet satırı ilk olayda açılır.

1. Production'ın migration seviyesini doğrula:
   `SELECT filename FROM schema_migration ORDER BY filename DESC LIMIT 5;`
   0034 ve 0035 uygulanmış olmalı. Değilse önce onlar.
2. Önce staging'de: `pnpm db:migrate && pnpm db:verify`. `db:verify`
   `auth_event`/`user_activity_event` UPDATE'inin engellendiğini ve
   `query_norm` güncellemesinin izinli olduğunu sınar.
3. Production'da aynı iki komut, onaylı bir pencerede. `DATABASE_URL_OWNER`
   yerel değilse `db:migrate` (ve `db:bootstrap-role`, `db:partitions`)
   hedefin makine adını ister: komutun başına
   `ARILLA_CONFIRM_REMOTE_DB=<hedef makine adı>` yazılır (aynı komutta, yalnızca
   gerçek ortamdan okunur, `.env`'den okunmaz; yanlış ya da genel değer
   kabul edilmez). `db:verify` ve `db:partitions --check` salt okunurdur,
   onay istemez. Tablolar küçük;
   0036'nın `app_user_created_idx` ve 0038'in trigram indeksleri tablo büyükse önce elle
   `CREATE INDEX CONCURRENTLY` ile açılır (migration `IF NOT EXISTS` ile
   boş geçer, 0030 deseni).
4. Kod dağıtımı migration'dan **sonra** yapılır: yeni kod yeni tablolara
   yazar.
5. Geri alma: kod geri alınır. Yeni tablolar boşta kalır, eski kod onları
   okumaz. DROP gerekiyorsa ayrı bir migration ile yapılır (CLAUDE.md
   kural 14).

**Yerel test uyarısı:** kök `.env` uzak veritabanını gösterebilir.
Entegrasyon testleri, `db:migrate`, `db:verify` ve `seed` komutları
`DATABASE_URL` ve `DATABASE_URL_OWNER` açıkça yerel Docker Postgres'e
verilerek çalıştırılır. Testler arasında yerel Redis'teki `ratelimit:*`
anahtarları birikirse giriş testleri oran sınırına takılır; yalnızca yerel
Redis'te temizlenir.

## Staging doğrulaması (geçici yan instance, karar 0148)

**Ne zaman:** migration içeren her PR, birleşmeden önce. `main`e birleşme migration'ı doğrudan
production'da çalıştırır; bu adım "staging'de çalışmadan production'a gitmez" kuralının karşılığıdır.

**Ne yapar** (`/opt/arilla/vps/bin/pg-staging-verify`, root, elle):

1. **restore** — en son yedek, boş geçici dizine (`/opt/arilla/restore-test/staging-<zaman>`) geri
   yüklenir. Mevcut `restore` servisi + `restore-inner.sh` kullanılır (`pg-restore-test` ile aynı,
   CI'da sınanan yol: yalnız egress ağı, arşiv kapalı, `pg_amcheck`). **Üretim veritabanına
   bağlanılmaz**; disk ön kontrolü bile yedek bilgisinden (`pgbackrest info`) yapılır.
2. **start** — kopya ayrı bir PostgreSQL'de açılır: `--network none`, yalnız geçici dizindeki
   unix soketi (`listen_addresses=''`), `pg_hba` yalnız `local all all trust`, `archive_mode=off`
   (kopya depoya ASLA WAL göndermez), `--log-driver none` (sunucu kaydı geçici dizinde kalır).
3. **migrate** — test edilen migrate imajı yine `--network none` ile, yalnız o sokete
   `scripts/migrate.ts` ve `scripts/verify-schema.ts` çalıştırır. Konteynere üretim env dosyası
   ya da sırrı **verilmez**; adres betikte sabittir (`localhost` + soket). Ağ olmadığı için yanlış
   bir adres bile üretime değil hiçbir yere gitmez.
4. **report** — `/opt/arilla/state/staging-verify.json` (0640) ve `staging-verify.schema.diff`
   (yalnız DDL farkı). Rapor yalnız özettir: bekleyen/uygulanan dosya adları, çalıştırıcının
   `tamam/HATA` satırları, verify sonucu ve hata **sayısı**, yalıtım kanıtı, şema özetleri,
   iddia sonucu. Ham migrate/verify çıktısı ve PostgreSQL kaydı rapora girmez (hata ayrıntısında
   satır değeri olabilir).
5. **cleanup** — konteyner ve geçici dizin her durumda silinir (`trap`; yalnız
   `restore-test/staging-NNNNNNNN-NNNNNN` kalıbındaki dizin).

**Migration'dan önce zorunlu yalıtım denetimleri** (biri tutmazsa durur): konteyner ağı `none`,
`data_directory=/restore/data`, `listen_addresses` boş, `archive_mode=off`, kurtarma bitmiş,
`pg_hba_file_rules` içinde `local` dışı kural yok. Ayrıca: yedekte uygulanmış olup imajda olmayan
migration varsa (imaj üretimden eski) ve bekleyen migration yoksa durur; `--expect` ile verilen
dosya bekleyenler arasında olmalıdır.

**Ön koşullar (her biri elle onaylanır):**

- Bu betik main'de ve dağıtılmış (`/opt/arilla/vps/bin/pg-staging-verify` var).
- Yedekleme etkin ve son yedek sağlıklı (`pg-backup check`, `restore-test.json` → `ok=true`).
- Diskte `2 × veritabanı + 2 GiB` boş yer (betik denetler, yoksa durur).
- Düşük trafik penceresi: geri yükleme + `pg_amcheck` CPU/disk/R2 okuması kullanır
  (`restore` 1 CPU / 2 GiB, yan instance 1 CPU / 2 GiB sınırlı).
- Test edilen PR'ın migrate imajı VPS'te yerel olarak var (betik imaj **çekmez**).

**Adımlar** (PR #N, başı `<sha>`):

```bash
# Geliştirici makinesi: PR başından migrate imajı (yalnız kod; sır içermediği doğrulanır)
git fetch origin pull/<N>/head && git archive <sha> | tar -x -C /tmp/pr-<N>
docker build -f /tmp/pr-<N>/apps/web/Dockerfile --target migrate -t arilla-migrate:pr<N>-<sha7> /tmp/pr-<N>
bash infra/vps/bin/verify-image.sh arilla-migrate:pr<N>-<sha7>
docker save arilla-migrate:pr<N>-<sha7> | ssh <yonetici>@<vps> 'sudo docker load'

# VPS (root, onaylı pencere)
sudo /opt/arilla/vps/bin/pg-staging-verify --image arilla-migrate:pr<N>-<sha7> \
  --expect <NNNN_ad.sql> --assert-sql "<1 döndürmesi gereken sorgu>"
sudo cat /opt/arilla/state/staging-verify.json
sudo cat /opt/arilla/state/staging-verify.schema.diff
sudo docker image rm arilla-migrate:pr<N>-<sha7>
```

**Trend eşdeğerlik doğrulaması (karar 0317, `--trend-audit`):** 0149–0155 zincirinde (ve sonrasında
`TRENDS_TERM_READ` açılmadan önce) komuta `--trend-audit` eklenir. Migrate + verify-schema geçtikten sonra,
AYNI ağsız kopyada, migrate imajındaki `scripts/trend-term-audit.ts` çalışır: çekirdeğin mevcut
`auditTrendClassificationEquivalence` mantığını (tek kaynak; imaja yalnız `trend-term-equivalence.ts` ve
`trend-term-projection.ts` girer) SALT OKUNUR oturumda çağırır (`default_transaction_read_only=on`).
Çıkış: 0 temiz; 1 gerçek sapma ya da ilişki bütünlüğü ihlali (rapor `ok=false`, betik durur); 2 bağlantı/şema/
beklenmeyen hata (başarı sayılmaz). Rapora `trend_audit.summary` olarak YALNIZ toplulaştırılmış alanlar girer:
koleksiyon sayısı (toplam/sahipli/sahipsiz), gerçek sapma sayısı ve kod dağılımı (+ en çok 50 sayısal kimlik),
beklenen temsil kaybı sayısı, bütünlük ihlali sayıları (rol/tür uyumsuzluğu, çoklu ana kategori, koleksiyonsuz
sahiplik), bilgi sayıları (bilinçli kategorisiz, gizli terime bağ). Başlık, slug, açıklama, URL, kişisel veri
YOKTUR; hata ayrıntısı yalnız sınıf + kod. Elle (kopya içinde, sunucuda) çalıştırmak için gerekmez; betik
kendisi çağırır.

PR'a **yalnız** rapordaki özet alanlar yazılır (`ok`, `image.id`, `migrations.pending/applied/results`,
`verify`, `isolation`, `assert`, `trend_audit`, `schema.*_sha256`, fark satır sayıları). Geri yüklenen kopyada
gerçek kişisel veri vardır: kopya, dökümü ve ham kayıtlar **sunucudan çıkmaz**, ekran görüntüsü
ya da log olarak paylaşılmaz.

**Başarısızlık:** rapordaki `errors` ve `migrations.results` hangi adımın düştüğünü söyler. Ayrıntı
gerekirse `--keep` ile yeniden çalıştırılır; geçici dizin sunucuda kalır (0700, root/999), yalnız
sunucuda incelenir ve iş bitince `sudo rm -rf /opt/arilla/restore-test/staging-<zaman>` ile silinir.
Üretim veritabanı ve yedek deposu hiçbir durumda değişmez.

**Prova:** `MIGRATE_IMAGE=<imaj> infra/vps/bin/test-staging-verify.sh` (root gerekmez; CI işi
"staging verify rehearsal"). Sentetik "üretim" veri dizini (imajdaki migration'lar eksi sonuncusu)
kurulur; başarılı yol, yalıtım, veri sızıntısı (sentetik gizli işaret), izinler, temizlik, kaynağın
değişmediği ve hata yolları sınanır. `ARILLA_STAGING_TEST_DATADIR` prova kipi root ile ya da
`/opt/arilla` altında reddedilir.

**Sınırlar:** "en son durum" son arşivlenmiş WAL'e kadardır (RPO ≤ ~5 dk). Kopya verify'ın TRUNCATE
probunu da çalıştırır (`localhost`: yerel sayılır); bu yalnız kopyayı etkiler. Migration süresi
üretimde kilit beklemeleri yüzünden farklı olabilir; `lock_timeout` her iki yerde 5 sn'dir.

## Yedekleme ve geri yükleme (karar 0110)

**Fiyat geçmişi geriye dönük üretilemez.** Kaybedilirse savunulabilirliğin
tamamı kaybedilir. Bu yüzden yedekleme isteğe bağlı bir konu değildir.
**Test edilmemiş yedek yedek değildir.**

**Durum:** Kod hazır, CI'da uçtan uca sınanıyor (`backup + PITR restore` işi).
**Üretimde ETKİN DEĞİL.** Aşağıdaki aktivasyon yapılana kadar VPS dışında yedek yoktur.

### Politika

| | |
| --- | --- |
| Araç | pgBackRest 2.59 (`infra/vps/postgres/Dockerfile`), depo Cloudflare R2, istemci tarafı AES-256 |
| Tam yedek | Haftalık, Pazar 01:30 UTC (`arilla-backup-full.timer`) |
| Fark yedeği | Pazartesi–Cumartesi 01:30 UTC (`arilla-backup-diff.timer`) |
| WAL arşivi | Sürekli; `archive_timeout=300` sn (düşük trafikte RPO ≤ ~5 dk) |
| Saklama | 2 tam yedek (~2 hafta PITR penceresi) + aradaki fark yedekleri ve WAL (karar 0253; 6 Ara 2026'ya kadar 4'tü) |
| Blok tabanlı yedek | `PGBACKREST_REPO_BLOCK=y` ile (varsayılan kapalı; karar 0183) |
| Depo doğrulaması | Haftalık son setler (Salı 10:30 UTC, `pg-backup verify`) + aylık tüm depo (ayın 2. Çarşambası 09:30 UTC, `pg-backup verify --all`); ayrı `verify` konteyneri |
| Geri yükleme provası | Aylık, ayın ilk Pazar'ı 03:30 UTC (`pg-restore-test --auto`: kapasite yetiyorsa TAM, yetmiyorsa KISMİ) |
| Alarm | `arilla-healthcheck.timer` (5 dk) + yedek/prova birimlerinde `OnFailure` |
| Ürün görselleri | R2 medya bucket'ı; ayrı yedek kapsamı (bu bölüm değil) |

### Mimari (kısa)

`postgres` → (WAL, karşılıklı TLS, `data` ağı) → `backup` (pgBackRest TLS sunucusu) → R2.

- postgres konteyneri internete çıkmaz ve R2 anahtarlarını görmez.
- `backup` konteyneri veri dizinini salt-okunur bağlar ve unix soketini paylaşır.
- `restore` konteyneri yalnız `egress` ağındadır: üretim veritabanına erişemez.
- `verify` konteyneri (karar 0183) yalnız `egress` ağındadır, yalnız depo yapılandırmasını salt
  okunur bağlar (veri dizini yok), 1 CPU / 512 MB. WAL'i R2'ye iten `backup` sunucusuyla CPU paylaşmaz.

Yapılandırma `/opt/arilla/backup/{pg,repo}` altındadır. Dağıtım bu dizine dokunmaz.

### Cloudflare R2 kurulumu (bir kez, panelden)

1. **Bucket oluştur.** R2 → *Create bucket*:
   - Ad önerisi: `manicepte-pg-backup`.
   - **Yalnız yedek için**; medya bucket'ı kullanılmaz.
   - Konum: *Automatic* ya da AB yurisdiksiyonu. AB seçilirse `backup.env`'de `R2_JURISDICTION=eu`
     yapılır. Yurisdiksiyon sonradan değiştirilemez; KVKK değerlendirmesine göre seçin.
   - Public access: **kapalı** (varsayılan). Custom domain bağlanmaz.
2. **API token.** R2 → *Manage R2 API Tokens* → *Create API token*:
   - Permission: **Object Read & Write**.
   - Specify bucket(s): **yalnız** bu bucket.
   - TTL: tercihe göre. Süreli seçilirse yenileme takvime yazılır.
   - Çıkan **Access Key ID** ve **Secret Access Key** yalnız bir kez gösterilir: doğrudan
     `backup.env`'e yazın.
   - Not: R2'de "silmesiz yazma" izni yok. Token sızarsa yedekler silinebilir.
   - Admin token **kullanmayın.**
3. **Hesap kimliği.** R2 → Overview → *Account ID* (32 hane).
4. **Şifreleme parolası.**
   - Üretin: `openssl rand -base64 48`.
   - **Önce parola yöneticisine kaydedin.** Kaybolursa yedekler açılamaz.
5. **İsteğe bağlı, sonra:** Bucket lock (silme koruması).
   - pgBackRest `backup.info`/`archive.info` dosyalarını yerinde yeniden yazdığı için bucket'ın
     tamamına uygulanmaz.
   - Prefix'e göre kural, gerçek R2'de test edilmeden açılmaz (karar 0110).

### Aktivasyon (VPS, root, PLANLI PENCERE — postgres ~10–60 sn yeniden başlar)

0. **Ön koşul:** Bu değişiklik main'de ve dağıtılmış olmalı. `/opt/arilla/vps/bin/pg-backup*`
   dosyaları var. Dağıtım günlüğünde beklenen uyarı: "postgres yapılandırması değişti ama
   OTOMATİK yeniden başlatılmaz".
1. **İmajı al.**
   - `build-postgres` iş akışı main'de çalışınca iş özetinde
     `ghcr.io/arillasoftorg/arilla-postgres@sha256:...` görünür.
   - Gerekirse Actions → build-postgres → *Run workflow* (main).
2. **Değerleri doldur.**
   ```bash
   sudo install -m 0640 -o root -g deploy /opt/arilla/vps/env/backup.env.example /opt/arilla/env/backup.env
   sudoedit /opt/arilla/env/backup.env        # R2_ACCOUNT_ID, R2_BACKUP_BUCKET, anahtarlar, PGBACKREST_REPO_CIPHER_PASS
   ```
3. **Ön kontrol.** Servislere dokunmaz:
   - imaj ve PostgreSQL ana sürümü;
   - yapılandırma üretimi;
   - **R2 erişim testi** (`repo-ls`);
   - disk.
   ```bash
   sudo /opt/arilla/vps/bin/pg-backup-activate preflight --image ghcr.io/arillasoftorg/arilla-postgres@sha256:<digest>
   ```
4. **Etkinleştirme.** Onaylı pencerede yapılır.
   - Adımlar: `archive.conf` → postgres yeni imajla yeniden oluşturulur → `backup` başlar →
     `stanza-create` → `check` → **ilk TAM yedek**.
   ```bash
   sudo /opt/arilla/vps/bin/pg-backup-activate activate --image <aynı-digest> --confirm-restart
   ```
5. **Zamanlayıcılar ve alarm.**
   ```bash
   sudo install -m 0640 -o root -g deploy /opt/arilla/vps/env/alert.env.example /opt/arilla/env/alert.env
   sudoedit /opt/arilla/env/alert.env         # HEALTHCHECK_PING_URL (önerilir), ALERT_WEBHOOK_URL
   sudo /opt/arilla/vps/bin/pg-backup-activate install-timers
   ```
6. **İlk geri yükleme provası** (aktivasyonun parçası):
   ```bash
   sudo /opt/arilla/vps/bin/pg-restore-test
   cat /opt/arilla/state/restore-test.json     # ok=true, schema_match=true, rto_s
   ```
7. **Kontrol:** `sudo python3 /opt/arilla/vps/bin/arilla_healthcheck.py` (GENEL: OK).

**Aktivasyonu geri alma** (arşivi kapatır; yedekler ve depo SİLİNMEZ; postgres yeniden başlar):
`sudo /opt/arilla/vps/bin/pg-backup-activate deactivate --confirm-restart`, ardından
`systemctl disable --now 'arilla-backup-*.timer' arilla-restore-test.timer`.

### Günlük işletim

| İş | Komut |
| --- | --- |
| Durum | `sudo /opt/arilla/vps/bin/pg-backup info` |
| Elle yedek | `sudo /opt/arilla/vps/bin/pg-backup full` (ya da `diff`) |
| Arşiv zinciri testi | `sudo /opt/arilla/vps/bin/pg-backup check` |
| Son setleri doğrula | `sudo /opt/arilla/vps/bin/pg-backup verify` → `state/verify-latest.json` |
| Tüm depoyu doğrula | `sudo /opt/arilla/vps/bin/pg-backup verify --all` → `state/verify-all.json` (saatler sürer) |
| Geri yükleme provası | `sudo /opt/arilla/vps/bin/pg-restore-test --auto` (ya da `--partial`) |
| Sağlık | `sudo python3 /opt/arilla/vps/bin/arilla_healthcheck.py` |
| Günlükler | `journalctl -u arilla-backup-full -u arilla-backup-diff -u arilla-backup-verify -u arilla-backup-verify-all -u arilla-restore-test` |

Durum dosyaları `/opt/arilla/state/*.json`'dadır; sağlık kontrolü bunları okur.

### WAL kaynağı ölçümü (karar 0185)

WAL, R2 deposunun en büyük kalemidir. `wal_report.py` salt okunurdur ve hiçbir sayacı sıfırlamaz.

| İş | Komut |
| --- | --- |
| Anlık görüntü | `sudo python3 /opt/arilla/vps/bin/wal_report.py snapshot --label once-b1` |
| Son iki görüntünün farkı | `sudo python3 /opt/arilla/vps/bin/wal_report.py diff` |
| Belirli iki görüntü | `sudo python3 /opt/arilla/vps/bin/wal_report.py diff <A.json> <B.json>` |
| Liste | `sudo python3 /opt/arilla/vps/bin/wal_report.py list` |

Her gün 00:05 UTC'de `arilla-wal-report.timer` bir görüntü alır (`pg-backup-activate
install-timers` ile kurulur). Görüntüler `/opt/arilla/state/wal/` altındadır; son 400 tanesi tutulur.

Farkta şunlar görünür:
- gün başına WAL ve tam sayfa görüntüsü (FPI) payı;
- checkpoint sayıları;
- tablo başına güncelleme ve HOT oranı;
- en çok WAL üreten ifadeler: `pg_stat_statements`'tan, parametreleri ayıklanmış biçimde, 200 karaktere kırpılmış.

Bir değişikliğin etkisi değişiklikten önce ve sonra alınan iki görüntüyle ölçülür. Yerel karşılık:
`services/ingest/scripts/bench_feed_wal.py` (izole veritabanı, gerçek besleme yolu).

### Doğrulama ve geri yükleme provası (karar 0183)

**İki doğrulama kapsamı.** `pgbackrest verify --set` yalnız o setin dosyalarını ve setin
tutarlılığı için gereken WAL'i doğrular. Setler arasındaki PITR WAL'ini kapsamaz.
- **Haftalık:** son tam yedek + en son yedek, `verify --set` ile. Birkaç on GB okur.
- **Aylık:** tüm depo, yani her set ve saklanan WAL arşivinin tamamı (karar 0253'ten sonra ~2 hafta). 11 Kasım ölçümüyle
  depo ~597 GB; ~41 MB/sn hızla ~4 saat sürer.

**Ölçüm ve koruma.** `backup_monitor.py` her 15 saniyede şunları ölçer:
- `verify` konteynerinin CPU ve bellek kullanımı;
- ağdan okunan bayt (R2 okuması; alt sınır);
- `/opt/arilla` boş disk;
- WAL arşiv kuyruğu (bekleyen `.ready` sayısı ve en eskinin yaşı).

Doğrulama şu durumlarda **durdurulur**:
- bekleyen WAL ≥ `ARILLA_VERIFY_ABORT_READY` (64 dosya ≈ 1 GB);
- en eski bekleyen ≥ `ARILLA_VERIFY_ABORT_OLDEST_S` (600 sn);
- süre `ARILLA_VERIFY_DEADLINE_S` aşıldı (haftalık 2 sa, aylık 9,5 sa).

Durdurulan doğrulama "tamamlanamadı" olarak kaydedilir. Bozulma değildir; sağlık kontrolü UYARI
verir, çıkış kodu 0'dır. Gerçek doğrulama hatası çıkış 1'dir ve `OnFailure` alarmı gönderir.

**Geri yükleme kapasitesi.** TAM prova yalnızca şu koşulda yapılır:
`boş disk ≥ küme boyutu + 16 GiB WAL payı + 30 GiB taban`.

Taban, üretimin çalışmaya devam etmesi içindir; günlük besleme indirmesi 20 GiB ister. Koşul
sağlanmıyorsa TAM prova **yapılmaz** ve `state/restore-capacity.json` yazılır. Sağlık kontrolü
bunu `restore-capacity` UYARISI olarak açıkça gösterir. 11 Kasım: boş 59 GB, gerekli ~121 GB, yani
TAM prova bu makinede yapılamaz.

**KISMİ prova** (`--partial`; `--auto` kapasite yetmezse bunu seçer):
- **Yöntem:** Ana veritabanı (`arilla`) ve 1 GiB'tan büyük her veritabanı `--db-exclude` ile
  seyrek, sıfır dosyalar olarak geri yüklenir. `--type=immediate` ile yalnızca yedek süresince
  üretilen WAL oynatılır; WAL sonuna kadar oynatmak seyrek dosyaları doldururdu.
- **Kanıtladıkları:** depo okunuyor ve şifre çözülüyor; manifest, global katalog ve küçük
  veritabanları sağlam (`pg_amcheck`); WAL arşivinden kurtarma çalışıyor; PostgreSQL açılıyor;
  hariç veritabanı beklendiği gibi kullanılamıyor.
- **KANITLAMADIĞI: `arilla` verisinin geri yüklenebildiği.** Bu yüzden sonuç ayrı bir dosyaya
  yazılır (`restore-test-partial.json`, `"proof":"partial"`). `restore-test.json` yalnızca TAM
  provanın sonucudur; kısmi prova onun yerine geçmez. `arilla` dosyalarının sağlama toplamı
  aylık tüm depo doğrulamasıyla denetlenir; bu da geri yükleme kanıtı değildir.

**Bekçi (her iki kip).** Restore konteyneri şu durumlarda `docker kill` ile durdurulur:
- boş disk tabanın altına iner;
- prova dizini bütçesini aşar (gerçek ayrılmış bloklar; kısmi: 8 GiB);
- WAL kuyruğu büyür.

**Yalıtım.** Prova dizini `/opt/arilla/restore-test/run-*` olmalıdır: sembolik bağlantı olamaz,
canlı veri dizinini içeremez ve onun içinde olamaz. PostgreSQL yalnızca sokette açılır (TCP yok)
ve arşivleme kapalıdır. Konteyner sınırları 1 CPU / 2 GB.

**Kapasite ileride nasıl sağlanır (ek sunucu olmadan).**
- **Ek disk:** mevcut Hostinger planının disk yükseltmesi ya da ek blok depolama; plan
  seçeneklerine bakılmalı.
- **Aşama B:** veritabanını ve WAL'ı küçültmek; gereksiz yazmalar, `offer`/`product` dizinleri,
  `search_outbox` yaşam döngüsü.
- Hiçbiri tek başına ~62 GB açığı kapatmayabilir. Ölçüm sonrası yeniden değerlendirilir (Aşama C).
- Disk kazanmak için silme, `VACUUM FULL` ya da veriyi yeniden oluşturan işlem yapılmaz.

**Blok tabanlı yedek** (`PGBACKREST_REPO_BLOCK=y` → `pg-backup-configure`):
- Değişen dosyanın yalnızca değişen blokları saklanır.
- Haritalar tam yedekte oluşur; etkisi, açıldıktan sonraki ilk **tam** yedekten sonra görünür.
  Ek elle tam yedek gerekmez.
- Konteyner yeniden başlatılmaz; pgBackRest yapılandırmayı her komutta okur.
- **Geri alma:** `PGBACKREST_REPO_BLOCK=n` → `pg-backup-configure`. Var olan blok yedekleri
  saklama süresince geri yüklenebilir kalır. Hiçbir şey silinmez; saklama değişmez.

### Geri yükleme runbook'u

**Kural (V4.1 §6.2):** Üretime yerinde PITR, hedef zamandan sonraki **tüm** yazmaları siler.
Varsayılan yol **yan instance**'tır: veri oradan çıkarılır, üretime ileri-düzeltme ile yazılır.

**A) Yanlış silme / bozuk veri** (üretim çalışıyor). Varsayılan yol budur.
1. Olay zamanını belirleyin (UTC).
2. Yan instance'a, olaydan hemen önceki ana geri yükleyin. Prova betiği dizini sildiği için bu
   adım elle yapılır. Aşağıdaki **şablon prova edilmedi**; aynı restore ve başlatma mantığı
   `pg-restore-test` içinde CI'da sınanıyor:
   ```bash
   sudo mkdir -p /opt/arilla/restore-test/manual && sudo chown 999:999 /opt/arilla/restore-test/manual
   sudo ARILLA_RESTORE_DIR=/opt/arilla/restore-test/manual docker compose --env-file /opt/arilla/compose.env \
     -f /opt/arilla/compose.prod.yml --profile restore run --rm --no-deps --entrypoint bash restore -c '
       pgbackrest --stanza=arilla --pg1-path=/restore/data --archive-mode=off \
         --type=time "--target=2026-10-14 03:00:00+00" --target-action=promote restore &&
       pg_ctl -D /restore/data -l /restore/pg.log -o "-c listen_addresses= -c archive_mode=off -c max_connections=200" start -w &&
       psql -h /var/run/postgresql -U arilla -d arilla -c "\copy (SELECT ...) TO /restore/kurtarilan.csv csv header"; 
       pg_ctl -D /restore/data stop -m fast'
   ```
3. `kurtarilan.csv` incelenir. Üretime yeniden yazma, ileri-düzeltme olarak yapılır (migration ya da
   onaylı tek seferlik betik).
4. Dizini silin: `sudo rm -rf /opt/arilla/restore-test/manual`.

**B) VPS tamamen kayboldu** (felaket). Hedef RTO ilk provada ölçülür (`restore-test.json` → `rto_s`).
1. Yeni VPS → karar 0109 kurulumu (Docker, `install-deploy.sh`, `init-secrets.sh`).
   - **Postgres'i başlatmayın.**
2. `/opt/arilla/env/backup.env`'i aynı değerlerle yazın: R2 bilgileri ve **şifreleme parolası**
   (parola yöneticisinden).
3. `pg-backup-configure` → `compose.env`'e `ARILLA_POSTGRES_IMAGE=<digest>`.
4. **[HENÜZ PROVA EDİLMEDİ — ilk felaket tatbikatında betiğe dönüştürülecek]**
   - Boş `postgres_data` volume'una (sahibi uid 999) `pgbackrest --stanza=arilla --archive-mode=off restore`
     çalıştırılır. Kullanılan imaj ve yapılandırma `restore` servisiyle aynıdır; pg1-path volume köküdür.
   - Önceki sunucu kesin kapalı değilse **arşivi açmayın** (iki sunucu aynı depoya WAL yazmasın).
     Kapalıysa `archive.conf.pending` → `archive.conf`.
5. `up -d postgres` → kurtarma biter → `up -d` → `pg-backup check` → **yeni tam yedek** → DNS.
6. `postgres.env`/`migrate.env` parolaları yeni sunucuda yeniden üretildiyse:
   - `bootstrap-app-role` ile `arilla_app` parolası güncellenir.
   - Geri yüklenen veritabanındaki rol parolaları eski sunucudakiyle aynıdır; env dosyalarını eski
     değerlerle doldurmak en kısa yoldur (parola yöneticisi).

**C) Üretime yerinde zaman noktasına dönüş.**
- Yalnız A yolu mümkün değilse, kayıp penceresi yazılı olarak ve **açık onayla** yapılır.
- Adımlar B.4–B.5 ile aynıdır, ama önce mevcut `postgres_data`'nın bir kopyası alınır (silinmez).

### Alarmlar

| Kontrol | Uyarı | Kritik |
| --- | --- | --- |
| Disk (`/opt/arilla`, `/var/lib/docker`) | ≥ %70 | ≥ %80 |
| Bekleyen WAL (`pg_ls_archive_statusdir`) | ≥ 4 dosya | ≥ 16 dosya ya da 15 dk bekleyen (toplu yayın penceresinde kritik = bekçi sınırı, karar 0134) |
| Son yedek | — | > 30 sa |
| Son tam yedek | — | > 8 gün |
| Geri yükleme provası (TAM) | yok ya da > 35 gün | son prova başarısız |
| Geri yükleme kapasitesi (`restore-capacity`) | TAM prova bu makinede güvenli değil | — |
| Kısmi prova (`restore-test:partial`, tam kanıt değil) | > 35 gün; kapasite yetmezken hiç yok | son kısmi prova başarısız / bekçi durdurdu |
| Son-set doğrulaması (`backup:verify`) | yok, > 8 gün ya da tamamlanamadı | doğrulama hatası |
| Tüm depo doğrulaması (`backup:verify-all`) | yok, > 35 gün ya da tamamlanamadı | doğrulama hatası |
| PG bağlantı | ≥ %80 | ≥ %90 |
| Konteyner / systemd | — | sağlıksız konteyner, başarısız `arilla-*` birimi |

`HEALTHCHECK_PING_URL` tanımlıysa her turda ping atılır (kritikte `/fail`). VPS düşerse ping
kesilir ve dış servis alarm verir. İkisi de boşsa alarmlar yalnız journald'dadır. **Bu yetersizdir.**

`web:query-timeouts` (WARN): `/teklifler` liste sorgusu veritabanı süre sınırını aştığında
sayfa 200 döner; kontrol son 60 dk'nın web günlüğünü sayar. WARN yalnız `ALERT_WEBHOOK_URL`
ya da elle çalıştırmada görünür (ölü adam ping'i yalnız kritikte `/fail` olur).

## İzleme

Veritabanından okunabilen eşikler `/yonetim/islemler` ekranındadır (yalnızca
yönetici; docs/decisions/0041). Harici uyarı üretmez; ekran bakıldığında
durumu gösterir.

`/yonetim/islemler` (Sistem sağlığı) her denetimi bir bulgu olarak gösterir:
önem (kritik / uyarı / bilinmiyor / bilgi / sağlıklı), kanıt zamanı, anlamı,
ne yapılacağı ve teşhis sayfası (karar 0055). Denetim çalışmazsa durum
"Bilinmiyor"dur, sağlıklı sayılmaz. Genel bakıştaki "Şimdi dikkat
isteyenler" aynı bulguların kritik/uyarı/bilinmiyor olanlarıdır (moderatör
yalnızca mağaza, boru hattı ve eşleştirme kuyruğu bulgularını görür).

İş koşuları `job_run`'a yazılır (karar 0052/0055) ve `/yonetim/islemler/isler`
sayfasında listelenir: Python işleri (`collect`, `collect_bootstrap`,
`resolve`, `enrich`, `similarity*`, `link_refresh`; dry-run ve sahte istemci
yazmaz) ve cron uçları (`discovery_slots`, `cleanup_auth`, `trigger_alerts`,
`marketing_campaigns`). 2 saatten uzun "sürüyor" kalan koşu takılıdır (süreç
öldü); günlük cron 30 saat, 15 dakikalık cron 2 saat koşu bırakmazsa
"zamanında çalışmadı" uyarısı çıkar. Koşular 180 gün saklanır
(`cleanup-auth` içinde silinir). Çalıştır/yeniden dene düğmesi yoktur.

"Veri boru hattı" bölümü her aşamanın (toplama, eşleştirme, fiyat özeti,
zenginleştirme, benzerlik kenarları, link çözümleme) durumunu ve elle
çalıştırma komutunu gösterir. Aşamanın iş koşusu varsa "son çalıştı" oradan,
yoksa üretilen verinin zamanından ("son kanıt", karar 0051) okunur. Eşleştirme
ve benzerlik kenarları her gece VPS'te zamanlanmıştır (`arilla-catalog-pipeline`,
yukarıda); toplama ve zenginleştirme elle kalır. "Geride olabilir" (bilgi) görünen
aşama sırayla çalıştırılır. Worker hostunda ücretsiz aşamalar (fiyat özeti, eşleştirme,
benzerlik kenarları) `infra/docker-compose.worker.yml` içindeki `batch`
servisiyle elle çalıştırılır (`docker compose ... run --rm batch ...`);
`up -d` bu servisi başlatmaz, ücretli Jina ve model çağrıları kapalıdır,
üretim veritabanı bilgisi GitHub'a taşınmaz.

#### İş sonucu (`job_run.detail.outcome`, karar 0174) — geçiş notları

`resolve` ve `similarity*` koşuları `status`'un yanında `detail.outcome`/`reason` yazar
(PR1a); panel bunu okur (PR1b). Diğer işler ve cron uçları sonuç yazmaz; panelde
"Sonuç kaydı yok" görünür ve eski `status` mantığıyla yorumlanır — arıza değildir.

| outcome | status | çıkış | anlamı |
| --- | --- | --- | --- |
| `completed` | success | 0 | akış bitti; çıktı garantisi yok (sayaçlara bakın) |
| `no_input` | success | 0 | işlenecek uygun girdi yok; arıza değil |
| `skipped_locked` | partial | 75 | aynı işin başka koşusu kilidi tutuyordu; hiçbir şeye dokunmadı |
| `partial` | partial | 1 | öğe bazlı hatalar (resolve) |
| `failed` | failed | 1 | istisna ya da geçersiz sonuç adı |
| `blocked_upstream` | partial | 0 | girdi var, önceki aşamanın çıktısı (embedding) yok |

- **Kilit meşgul (75).** `resolve` (PR1a) ve `similarity --edges` (PR1a.1; önceden
  `failed`/1 yazıyordu) kilit meşgulken `skipped_locked` yazar ve 75 ile çıkar.
  `arilla-catalog-pipeline` için davranış değişmez: sıfırdan farklı çıkış birimi başarısız
  sayar, sonraki `ExecStart` çalışmaz, `arilla-alert@` tetiklenir. Kenar kilidi iki tür
  (görsel + metin) için koşunun başında bir kez alınır; birleşik `python -m similarity`
  kilit meşgulken fiyat adımını da atlar. `--prices` tek başına kenar kilidine bağlı değildir.
- **Embedding yok.** Üretimde offer embedding'i olmadığı sürece `similarity --edges` her gece
  `partial`/`blocked_upstream` yazar, çıkış 0 (alarm yok). Panel bu koşuyu "son başarılı"
  saymaz ve kenar aşamasında uyarı gösterir; bu beklenen, doğru sinyaldir.
- **Panel (PR1b).** "Son başarılı" yalnızca `completed`/`no_input`/`partial` (eski kayıtta
  success/partial); "Son çıktı" yalnızca doğrulanmış sayaçlardan (`auto_accepted`,
  `products_created`, `visual_edges`, `semantic_edges`, `price_products`). Gecikme
  (`zamanında çalışmadı`) atlanan koşuyla sıfırlanmaz.
- **Birleşik koşu.** `python -m similarity` tek sonuç yazar ve sonuç kenar adımındandır;
  kenar engellenirse koşu `partial` olur, fiyat adımının çalıştığı `price_*` sayaçlarından
  okunur. Panel fiyat aşamasını bu koşudan bayat saymaz.
- **`--limit`.** `similarity --limit N`'de N ≥ 1 olmalıdır; 0/negatif değer argüman hatasıdır
  (çıkış 2, koşu kaydı yok). Önceden `--limit 0` hiçbir ürünü işlemeden
  `blocked_upstream` yazıyordu.
- **Alarm (PR1c).** `arilla-catalog-pipeline` başarısız olunca alarm, çıkış kodunu ve o
  koşunun `outcome`'unu birlikte okur:
  - **"BILGI" mesajı** = tek seferlik kilit beklemesi (75 + `skipped_locked`). Başka bir koşu
    (genellikle elle başlatılmış `resolve`/`similarity`) kilidi tutuyordu; bu koşu hiçbir şeye
    dokunmadı, sonraki gece tekrar dener. Müdahale gerekmez; elle koşu hâlâ sürüyorsa
    `docker ps` ile bakın. Birim ertesi geceye kadar `failed` görünür, sağlık kontrolü bunu
    kritik saymaz.
  - **"SORUN"** = art arda ikinci atlama, `partial`/`failed`, kayıt yok ya da durum okunamadı:
    `journalctl -u arilla-catalog-pipeline` ve paneldeki son koşu.
  - **`pipeline:freshness` kritik** = `resolve` ya da `similarity_edges` 50 saattir
    "çalıştı" sonucu üretmedi (takılı kilit, kapalı zamanlayıcı, tekrarlayan hata).
  - `blocked_upstream` (embedding yok) alarm üretmez; panelde görünür.
  - Salt okunur teşhis (bildirim göndermez):
    `sudo python3 /opt/arilla/vps/bin/arilla_healthcheck.py --unit-failed arilla-catalog-pipeline.service --no-send`.
    Birim `failed` değilse yalnız "TESHIS … basarisiz degil" yazar (alarm gitmezdi); `failed`
    ise OnFailure'ın göndereceği BILGI/SORUN mesajını gösterir.
  - `SuccessExitStatus=75` birime eklenmez: kilitte similarity başlar ve atlama görünmez olur
    (karar 0174). Davranış CI'da gerçek systemd ile sınanır (`test-pipeline-units.sh`).

Başarısız toplama koşusu (`ingest_run.status = 'failed'`) işlemi geri alır;
0055'ten beri kayıt da oluşturulan/güncellenen/fiyat noktası sayılarını 0
yazar, geri alınan miktar `error_text`'te not olarak durur.

Model maliyeti `api_usage.cost_micros`'tan okunur ve oran
(`EMBEDDING_COST_MICROS_PER_1K_TOKENS`) tanımsızken 0 yazılır. Ekran bu
çağrıları "fiyatlanmamış" sayar ve tutar yerine "Hesaplanmadı" gösterir.
Gerçek maliyet için oran hem web hem Python işlerinin ortamında
tanımlanmalı; oran geriye dönük uygulanmaz.

Gemini çağrıları (sohbet, toplu ve anlık sorgu yorumu) karar 0082 ile
`packages/core/src/llm/pricing.ts`'teki sürümlü resmi liste fiyatından
(girdi + çıktı + düşünme token'ı) ve `LLM_COST_TRY_PER_USD` kuruyla
tahmin edilir. Kur tanımsızken, model için fiyat kuralı yokken ya da
sağlayıcı kullanım bilgisi döndürmediğinde (zaman aşımı, ağ hatası) satır 0
yazılır ve "fiyatlanmamış" sayılır. Tutar fatura değildir: gerçek tutar
Google Cloud faturalama dökümündedir. Fiyat değişince eski kurala bitiş
tarihi verilir, yeni kimlikle yeni kural eklenir (resmi sayfa ve doğrulama
günüyle); kural değişikliği geçmiş satırları yeniden fiyatlamaz.

| Ne | Eşik | Aksiyon |
| --- | --- | --- |
| `ingest_run` başarısızlığı | Aynı merchant 2 kez üst üste (tek başarısızlık: bilgi) | Uyarı |
| İş koşusu takılı | 2 saat "sürüyor" | Uyarı |
| Zamanlanmış iş gecikti | Günlük 30 saat, saatlik 3 saat, 15 dk'lık 2 saat | Uyarı |
| Model çağrısı sapması | Son 24 saat > önceki 7 günün günlük ortalaması × 3 (en az 50 çağrı) | Uyarı |
| Link çözümleme kuyruğu (Redis) | 100 üzeri | Uyarı |
| Feed'siz geçen süre | 24 saat | Uyarı |
| Oturum başına AI maliyeti | Belirlenen üst sınır | Acil inceleme |
| Kademe 3'e düşen sorgu oranı | %20 üzeri | Sözlük genişletme işi aç |
| `match_candidate` bekleyen sayısı | 500 üzeri | Kuyruk incelemesi |
| Yanıt süresi (p95) | 1,5 sn | İnceleme |
| Hata oranı | %1 | Uyarı |
| `price_point_default` satır sayısı | 0'dan büyük | **Kritik** — aşağıdaki runbook |
| `embedding` / `generated_content` yetim satırı | 0'dan büyük | **Kritik** — aşağıdaki runbook |

Maliyet uyarısı diğerleri kadar önemlidir. `api_usage` tablosundan günlük
oturum başına maliyet raporu üretilir ve eşiği aşınca bildirim gider.

### Üretimde salt okunur arama ve sohbet doğrulaması (karar 0136)

Hiçbiri veri yazmaz; sırayla ve **elle** çalıştırılır (zamanlayıcı yok, kendiliğinden koşmaz).
Bulunabilirlik SQL'leri `psql` ile salt okunur oturumda çalışır:

```sql
SET default_transaction_read_only = on;
SET statement_timeout = '60s';
-- 1) Yayındaki ürünlerin aranabilirlik bölümleri (TRY / yalnız yurt dışı / teklifsiz)
SELECT count(*) FILTER (WHERE offer_count > 0) AS try_bolumu,
       count(*) FILTER (WHERE offer_count = 0 AND foreign_offer_count > 0) AS yurt_disi,
       count(*) FILTER (WHERE offer_count = 0 AND foreign_offer_count = 0) AS teklifsiz
  FROM product WHERE publication_state = 'published';
-- 2) AliExpress yayındaki üründe etkin, fiyatlı teklif bağı olmayanlar (kartta fiyat/çıkış olmaz)
SELECT count(*) FROM product p
 WHERE p.source_merchant_id = (SELECT id FROM merchant WHERE slug = 'aliexpress')
   AND p.publication_state = 'published'
   AND NOT EXISTS (SELECT 1 FROM offer o WHERE o.product_id = p.id AND o.is_active
                    AND o.current_price > 0);
-- 3) Takip bağlantısız AliExpress teklifi (çıkış kanonik adrese düşer; click yine yazılır)
SELECT count(*) FROM offer
 WHERE merchant_id = (SELECT id FROM merchant WHERE slug = 'aliexpress')
   AND product_id IS NOT NULL AND is_active AND affiliate_url IS NULL;
-- 4) Görsel arama kapsamı: görsel embedding'i olan AliExpress teklifi
SELECT count(*) FROM embedding e JOIN offer o ON o.id = e.target_id
 WHERE e.target_type = 'offer' AND e.kind = 'image'
   AND o.merchant_id = (SELECT id FROM merchant WHERE slug = 'aliexpress');
```

Gecikme ölçümü, gerçek kullanıcı yolundan ve sınırlı sayıda:

1. `pg_stat_statements_reset()` ÇAĞRILMAZ (veri değiştirir). Önce `pnpm db:health` "En pahalı
   sorgular" çıktısı kaydedilir (taban).
2. Oturum açılmış tarayıcıda `/ara` için 10 sorgu (Türkçe: "kablosuz kulaklık", "omuz çantası",
   "telefon kılıfı", "termos", "akıllı saat"; İngilizce: "wireless earbuds", "phone case", "smart
   watch"; seyrek: "airpdos pro", "xqzvbn") ve `/sohbet`'te 5 mesaj, aralarında ≥ 5 sn.
3. Süreler Caddy erişim kaydından (`/ara`, `/api/chat*` istek süreleri) ve tekrar `pnpm db:health`
   çıktısındaki `cand_raw` sorgularının ortalamasından okunur. Beklenen (yerel 1,04 M ölçümüyle
   ölçeklenmiş tahmin): metin araması p95 ≤ 2–3 sn, sohbet ifade başına 15 sn sınırının (karar 0226) belirgin altında.
4. Sonuç kartlarından 3'ü açılır: `/urun/<slug>` doğru ürün, "Mağazaya git" `/git/<offerId>` →
   AliExpress (Admitad) adresine gider. Kendi tıklaman da gerçek bir `click` kaydı üretir;
   tıklama raporunda bu birkaç kaydı hesaba kat (otomatik ayıklama yok).

Yük testi aracı, paralel istek ya da perf düzeneği (`scale.perf.integration.test.ts`) üretimde
ÇALIŞTIRILMAZ; düzenek yalnız yalıtılmış, önceden doldurulmuş veritabanı içindir.

### Veritabanı sağlık raporu ve sorgu istatistikleri

`pnpm db:health` (sahip rol, salt okunur oturum, uzak veritabanında onaysız çalışır)
altı bölüm raporlar: indekssiz foreign key'ler, başka bir indeksin baş kolonlarıyla
aynı olan gereksiz indeksler, istatistik sıfırlanmasından beri hiç taranmamış
indeksler, ölü satır birikimi, arama olay kuyruğu (`search_outbox`) birikimi ve
**en pahalı 20 sorgu** (`pg_stat_statements`). Olay kuyruğunun tüketicisi YOKTUR
(karar 0136): arama ve sohbet PostgreSQL'i doğrudan okur, "%100 işlenmemiş" beklenen
durumdur; kayıtlar silinmez ve işlenmiş işaretlenmez.
Sorgu metni normalize biçimdedir (`$1`, `$2`); parametre değeri (arama metni, kimlik)
içermez. Optimizasyon önce ve sonra bu raporla karşılaştırılır. VPS'te migrate
imajıyla: `docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml run --rm migrate node scripts/db-health.ts`.

`pg_stat_statements` iki adımda etkinleşir:

1. Migration `0081` eklentiyi ayrı `monitoring` şemasına kurar (uygulama rolü
   okuyamaz). Normal dağıtımla gelir; ön yükleme olmadan da hata vermez.
2. `infra/vps/postgres/postgresql.conf` içindeki `shared_preload_libraries` ancak
   Postgres **yeniden başlatılınca** etkinleşir. Dağıtım dosyayı `/opt/arilla/vps/postgres`
   altına koyar ama Postgres'i yeniden başlatmaz. **Dikkat:** dosya sunucuya ulaştıktan
   sonra plansız her yeniden başlatma (VPS reboot, Docker güncellemesi) yeni ayarı
   yükler; kütüphane yoksa Postgres AÇILMAZ. Bu yüzden merge'den önce 0. adım yapılır.

Aynı yeniden başlatmayla `log_parameter_max_length = 0` de etkinleşir: 500 ms üstü
yavaş sorgu günlüğüne bağlı parametre değerleri yazılmaz (KVKK).

#### Yeniden başlatma prosedürü (planlı pencere, root/deploy kullanıcısı)

`C="docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml"`

0. **Ön kontrol (merge'den ÖNCE, kesintisiz):** çalışan imajda kütüphane var mı:
   `$C exec -T postgres ls /usr/lib/postgresql/16/lib/pg_stat_statements.so` (yoksa
   merge etme). Yedekleme etkinse çalışan imaj `arilla-postgres`'tir (aynı taban +
   pgBackRest); kütüphane PostgreSQL paketinin parçasıdır, taban
   `pgvector/pgvector:0.8.1-pg16`'da (16.12) doğrulandı. Kontrol yine çalışan konteynerde yapılır.
1. **Pencere:** 04:00–05:30 UTC. Yedek (01:30), aylık bölüm (02:00), haftalık iş
   (02:30), geri yükleme tatbikatı (03:30, ayın ilk pazarı), aggregate onarımı (23:45)
   ve sorgu yorumu (00:30) bunun dışında. `*/15` cron uçları bir turu kaçırır, sorun değil.
   Elle çalışan ingest işi yok: `$C ps` ve `docker ps --filter name=ingest`.
2. **Dağıtım geldi mi:** `grep pg_stat_statements /opt/arilla/vps/postgres/postgresql.conf`
   ve 0081 uygulandı mı:
   `$C exec -T postgres psql -U arilla -d arilla -Atc "select 1 from schema_migration where filename like '0081%'"`.
3. **Yeniden başlat:** `$C restart postgres`. (`up -d` YETMEZ: bağlanan dosya
   değişince Compose konteyneri yeniden oluşturmaz.) Durdurma sinyali SIGINT (hızlı
   kapanış: açık işlemler geri alınır), `stop_grace_period` sınırı içinde kapanır.
4. **Beklenen kesinti:** kapanış denetim noktası + açılış genelde 5–30 sn, üst sınır
   ~60 sn. Bu sürede web isteklerinin bir kısmı 5xx/zaman aşımı alır, havuz yeniden
   bağlanır; worker/cron yeniden dener. WAL arşivi kesintisiz devam eder.
5. **Doğrulama:**
   - `$C exec -T postgres pg_isready -U arilla` ve `$C ps postgres` → healthy
   - `$C exec -T postgres psql -U arilla -d arilla -Atc "show shared_preload_libraries; show log_parameter_max_length"`
     → `pg_stat_statements`, `0`
   - İç ağdan hazırlık (dışarı kapalı): `$C exec -T web node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>console.log(r.status))"` → 200
   - Birkaç dakika sonra `$C run --rm migrate node scripts/db-health.ts`: "En pahalı
     sorgular" bölümü dolu.
   - `$C logs --since 10m postgres 2>&1 | grep -iE "fatal|error"` boş.
6. **Geri dönüş:** Postgres açılmazsa (`could not access file "pg_stat_statements"`):
   `/opt/arilla/vps/postgres/postgresql.conf` içinde `shared_preload_libraries` ve
   `pg_stat_statements.*` satırlarını `#` ile kapat, `$C up -d --no-deps postgres`
   (konteyner durmuşsa başlatır) ve 5. adımı tekrarla. Sonra depoda aynı geri alma
   commit'i yapılır; aksi halde sonraki dağıtım dosyayı yeniden getirir. Ayar geri
   alınırsa veri kaybı yok; eklenti nesneleri (0081) zararsız kalır.

Sayaçları sıfırlamak (ör. büyük bir değişiklik sonrası temiz ölçüm):
`SELECT monitoring.pg_stat_statements_reset();` (sahip rol).

### Arama ve bulunabilirlik ölçümü (salt okunur)

Elle yapılan karşılığı: "Üretimde salt okunur arama ve sohbet doğrulaması (karar 0136)". Bu araç oradaki kart/bağlantı adımını ve bulunabilirlik sorgularının bir kısmını otomatikleştirir. Oturumlu tarayıcı ve sohbetin model yorumu adımları orada kalır.

`/app/tools/search-probe.mjs` (`packages/core/scripts/search-probe.ts`, web imajına derlenir).
Çalıştığı yollar:

- `/ara` ile aynı arama yolu: `peekQuery` + `searchWithFallback`, 24 kart, 15 sn sınırı (karar 0226; önce 5 sn).
- Sohbetin katalog yolu: `searchByIntent`, 6 ürün, ifade başına 15 sn sınırı (karar 0226; önce 4 sn). Model çağrısı **yok**; sohbetin
  Gemini yorumu ölçülmez.

Her sorgu için raporlananlar:

- Süre, sonuç modu ve `1000+` sınırı.
- Kartlarda fiyat dağılımı: TL / kurla çevrilmiş / yalnız USD / fiyatsız.
- Marka ve kategori dolu oranı.
- İlk 3 kart için iki kontrol:
  - `/urun/<slug>` gerçekten çözülüyor mu.
  - Ürün sayfasındaki `/git/<teklif>` çıkışının gideceği adres (affiliate şablonu, https, host).
    Bu adres `buildDeeplink` ile sahte bir click kimliğiyle hesaplanır.

Sonda verilenler:

- En yavaş 5 sorgu (`/ara` / sohbet ms).
- Mağazanın affiliate durumu ve şablon host'u. Durum `active` değilse çıkışlar düz adrese gider:
  gelir yok, sorun olarak işaretlenir.
- Katalog özeti: yayın durumları, %1 örneklemde eksik marka/kategori/görsel/TL fiyat, USD/TRY kur yaşı.
- **Bulunabilirlik (recall):** yayındaki 20 ürün örneklenir, her biri başlığının ilk 5 kelimesiyle
  `/ara` yolunda aranır. İlk 24 kartta çıkmayanlar `gorunmeyen` satırında (slug, sorgu, sonuç
  modu) listelenir.

Çıkış kodu: 0 = temiz; 1 = hata, zaman aşımı ya da bağlantı sorunu; 2 = oturum salt okunur değil.

Güvenlik:

- Oturum `default_transaction_read_only=on` ile açılır ve doğrulanır; her yazım veritabanında
  reddedilir. `query_resolution` okunur, sayacı artmaz.
- `/git` çağrılmaz, `click` yazılmaz.
- Tek bağlantı, sorgular arasında 1 sn.
- Varsayılan 32 sorgu × 2 tur + 20 bulunabilirlik araması ≈ 5 dk (`PROBE_RECALL_N=0` kapatır).

```bash
P="docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml"
$P exec -T web node /app/tools/search-probe.mjs | tee /root/search-probe-$(date -u +%F).txt
# kendi sorgularin / tek tur / JSON:
$P exec -T -e PROBE_QUERIES="kulaklık|çanta" -e PROBE_ROUNDS=1 -e PROBE_JSON=1 web node /app/tools/search-probe.mjs
```

Yorum:

- p95 15 sn'ye (karar 0226) yaklaşıyorsa `timeout` görülür; 0226 öncesi koşularda sınır 5 sn idi.
- `sonucsuz sorgu` listesi bulunabilirlik açığıdır (kontrol sorgusu `qzxwvkj` dışında).
- `cikis invalid/no_offer`: kart açılır ama satın alma yönlendirmesi kırık.

Ölçmediği şeyler: tarayıcıda kartın görünümü, oturumlu sayfa süresi (Caddy kaydı:
`catalog-publish measure`) ve sohbetin model yorumu.
Bunlar oturumlu bir tarayıcıda elle denetlenir: birkaç `/ara` sorgusu, 3 kart, birkaç sohbet
mesajı. Her sohbet mesajı bir Gemini çağrısı ve bir `api_usage` satırıdır. Çıkış bağlantısına
tıklamak gerçek bir `click` yazar.

### Arama benchmark'ı (salt okunur)

`/app/tools/search-benchmark.mjs` (`packages/core/scripts/search-benchmark.ts`, web imajına
derlenir). Ayrıntı ve metrikler: `docs/eval.md` "Arama benchmark'ı".

Güvenlik kalıbı `search-probe` ile aynıdır:
- Oturum salt okunur açılır ve doğrulanır.
- Tek bağlantı kullanılır, sorgular ardışık çalışır, aralarında `BENCH_DELAY_MS` (500) bekleme vardır.
- Ücretli model çağrısı yoktur.

Tam koşu ~180 sorgu × 2 yol × 2 turdur ve on dakikalar sürer; yoğun saatte çalıştırılmaz.

```sh
C="sudo -n docker compose -f /opt/arilla/compose.prod.yml --project-directory /opt/arilla --env-file /opt/arilla/compose.env"
$C run --rm -T --no-deps -v /tmp/bench:/out -e BENCH_OUT=/out/run.json -e BENCH_CODE_REF=<sha> \
  --entrypoint node web /app/tools/search-benchmark.mjs
```

- Web konteynerinin kök dosya sistemi salt okunurdur. Çıktı bu yüzden bağlanan dizine yazılır.
- Kısmi koşu için `BENCH_IDS` ya da `BENCH_SPLIT` kullanılır.
- İki koşuyu karşılaştırmak için `BENCH_COMPARE=a.json,b.json` verilir (veritabanı gerekmez).
  Gerileme varsa çıkış kodu 1 olur.
- Aşama kırılımı: `-e BENCH_STAGES=1` (ek sorgu yok). Plan payı: `-e BENCH_EXPLAIN=1`; her ana ifade
  aynı salt okunur işlemde bir kez daha `EXPLAIN ANALYZE` ile koşar ve yükü yaklaşık ikiye katlar.
  Üretimde yalnız kısmi koşuyla (`BENCH_IDS`) ve onayla çalıştırılır. Gecikme tabanı EXPLAIN'siz
  koşudan okunur.

### Gece toplu işleri: parti ve işlem süresi (Faz 3)

- `python -m similarity`: kenarlar (ürün vektörü SQL'de, 500 ürünlük `LATERAL` kNN
  partileri), fiyat istatistikleri ve özet onarımı (1 000 ürünlük partiler) **parti
  başına commit** eder; uzun işlem, xmin tutma ve geniş satır kilidi yoktur. Aynı anda
  tek kenar koşusu (advisory kilit; ikincisi hata verir). `--dry-run` tek işlemdir,
  sonunda geri alır.
- `--prune` (isteğe bağlı, varsayılan KAPALI): tam koşuda üretilmeyen eski kenarları
  siler. `--limit` ile birlikte etkisizdir.
- Model sürümleri karışmaz: her `model_version` ayrı ortalanır ve karşılaştırılır;
  birden fazla sürüm varsa uyarı yazılır, baskın sürüm en son işlenir.
- Kenar koşusu geçici tabloda ürün başına bir vektör tutar (768 boyut ≈ 3 KB): 1 milyon
  üründe kenar türü başına ~3 GB geçici disk.
- `collect`: kaynak taraması veritabanı işlemi AÇMADAN yapılır (teklifler geçici
  dosyada), yazım tek işlemde 500'lük partilerle. Koşu yine "ya hepsi ya hiç".
- `enrich`: görsel indirmesi ve sağlayıcı çağrısı açık işlem içinde yapılmaz.

### Runbook — `price_point_default` doldu

`price_point_default` **normal durumda boştur.** Dolu olması aylık partition
üretiminin çalışmadığı anlamına gelir; satırlar orada bırakılmaz, doğru
partition'a taşınır. Kontrol: `pnpm db:partitions --check` (dolu ise sıfırdan
farklı çıkış kodu döner, izleme bunu kullanır).

Sıra önemlidir: dolu default varken o ayın partition'ı **oluşturulamaz**,
Postgres "default partition kısıtı ihlal edilirdi" hatası verir.

1. `BEGIN;`
2. `ALTER TABLE price_point DETACH PARTITION price_point_default;`
3. Eksik ayın partition'ını aç: `pnpm db:partitions` (uzak veritabanında
   `ARILLA_CONFIRM_REMOTE_DB=<hedef makine adı>` ile)
4. Satırları geri taşı ve ayrılmış tablodan sil:
   `INSERT INTO price_point SELECT * FROM price_point_default;`
   `DELETE FROM price_point_default;`
5. `ALTER TABLE price_point ATTACH PARTITION price_point_default DEFAULT;`
6. `COMMIT;`

Sonra cron'un neden çalışmadığını bul. Fiyat geçmişi geriye dönük
üretilemez — bu uyarı ertelenmez.

### Runbook — yetim `embedding` / `generated_content` satırı

Bu iki tabloda `target_id` bir foreign key **değildir**: `target_type`'a göre
`offer`, `product` ya da `query` gösterir, bir kolon üç tabloya birden
referans veremez. Yani referans bütünlüğünü Postgres sağlamıyor.

Migration `0014` **silme** yönünü trigger'a bağladı: `offer` veya `product`
satırı silindiğinde ya da tablo `TRUNCATE` edildiğinde bağlı satırlar
temizlenir. Geriye üç yol kalıyor ve bu uyarı onları ölçüyor:

1. **Yazma yönü** — var olmayan bir `target_id` ile INSERT.
2. `ALTER TABLE ... DISABLE TRIGGER` veya `session_replication_role = replica`.
3. `generated_content.target_type` **serbest TEXT**'tir (`embedding`'in aksine
   CHECK kısıtı yok): `'ofer'` yazımı hem trigger'dan hem de naif bir yetim
   sorgusundan kaçar.

Kontrol: `pnpm db:orphans --check` (yetim varsa sıfırdan farklı çıkış kodu
döner, izleme bunu kullanır). `pnpm db:verify` de aynı sorguyu koşar.

1. `pnpm db:orphans` — kaç satır, hangi tabloda, hangi `target_type`.
2. **Satırlar silinir, bırakılmaz.** `price_point_default`'ta satırların
   taşınacağı doğru bir partition vardı; burada taşınacak yer yok — satırın
   işaret ettiği hedef artık mevcut değil.
   `DELETE FROM embedding WHERE target_type = 'offer' AND NOT EXISTS
   (SELECT 1 FROM offer o WHERE o.id = target_id);`
3. Trigger'lar yerinde ve etkin mi:
   `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname LIKE '%_polymorphic_%';`
   `tgenabled` **`O`** olmalı; `D` ise devre dışıdır ve sebebi bulunur.
4. Trigger'lar etkinse arıza **yazma** yönündedir: son `enrich` ya da
   `similarity` koşusunda hangi kodun var olmayan bir `target_id` yazdığını
   bul. `tanimsiz_tur` raporlanıyorsa `target_type` yazımı bozuk demektir.

`target_type = 'query'` yetim **sayılmaz**: şema kullanıcı sorgusu
embedding'ine izin veriyor, karşılık gelen bir tablo yok.

`price_point` uyarısı gibi ertelenmez ve daha sinsidir: kimlikler yeniden
kullanıldığında yetim vektör sessizce **yanlış ürüne** bağlanır. Eksik veri
değil, yanlış veri üretir — B3'te tam olarak bu oldu.

## Hata takibi

Sunucu ve istemci hataları tek bir hata takip servisinde toplanır. Kişisel veri
hata kayıtlarına yazılmaz — özellikle giriş bağlantısı token'ları ve e-posta
adresleri maskelenir.

## Kişisel veri saklama işleri

Süre dolumu elle yapılmaz; günlük cron'larla yürür (`/api/cron/*`,
`CRON_SECRET`). 0036 tablolarında (`auth_event`, `user_activity_event`)
uygulama rolünün UPDATE yetkisi yoktur (tek istisna `query_norm` kolonu),
DELETE yetkisi vardır: temizlik uygulama rolüyle yapılır, SECURITY DEFINER
istisnası (0021) açılmaz. Cron yanıtındaki `retention` alanı silinen ya da
NULL'a çekilen satır sayılarını verir (kişisel veri yok).

| İş | Kapsam | Durum |
| --- | --- | --- |
| `cleanup-auth` | `auth_token`, `phone_login_code`, `session` süresi dolanlar | çalışıyor |
| `snapshotReportMetrics` | silmez: silme adımlarından önce toplu sayıları `report_metric_snapshot`'a yazar (0380); koşu ayrıntısı `reportSnapshot` | `cleanup-auth` içinde, yalıtılmış adım |
| `purgeExpiredActivity` | `user_activity_event` 180 gün, `query_norm` 90 gün, `auth_event` 1 yıl, `user_consent.ip` 1 yıl | çalışıyor: `cleanup-auth` içinde, ayrı cron yok (0049) |
| `purgeExpiredLinkSourceEmbeddings` | süresi dolmuş, aktif sohbetle ilişkisiz fiyatsız link kaynağı `image_upload` + `query` embedding (30 gün) | çalışıyor: `cleanup-auth` içinde, yalıtılmış adım (0079) |

İşin son koşusu `/yonetim/islemler/isler`'de (`cleanup_auth`) görünür;
süresi geçmiş giriş kaydı birikirse işletim ekranı uyarır (0055). En eski satır süreyi aşmışsa iş çalışmıyor demektir.
Ertelenmez: süresi geçmiş kişisel veri tutmak aydınlatma metnine aykırıdır.

Analitik rızası geri alındığında kullanıcının olaylarının silinmesi cron'a
bırakılmaz; rıza satırıyla aynı işlemde yapılır (0049 §8).

## Sorgu yorumlama (Gemini, çevrimdışı) — hukuken onaylı, anahtar eklenince etkin

**Durum:** kod, 0044 ve 0046 üretimde. Hukuk danışmanı üretimde etkinleştirmeyi
onayladı (m.5/2-f; KVKK m.9 aktarım sözleşmesi imzalandı). `GEMINI_API_KEY`
sunucu ortamına eklenene kadar Google'a hiçbir metin gitmez (günlük cron koşar ama atlanır).
Anahtar, `/gizlilik` ve `/kvkk-aydinlatma` güncel metinle (6 Ekim 2026)
yayına alındıktan ve docs/kvkk.md "Etkinleştirme kontrol listesi"ndeki açık
kalemler teyit edildikten sonra eklenir. `store: false` aktarımı ya da işlemeyi kaldırmaz;
Google kötüye kullanım tespiti için sınırlı süre kayıt tutabilir.

**Etkinleştirme sırası (birleştirme sonrası):**
1. 6 Ekim 2026 tarihli güncel metin üretimde
   (`/gizlilik`, `/kvkk-aydinlatma`) görülür. İşlemeden ÖNCE.
2. Google projesinde bütçe uyarısı ve kota tanımlanır.
3. Yetki denetimi SQL'i (aşağıda) yeniden çalıştırılır.
4. Üretim web ortamına `GEMINI_API_KEY` eklenir
   ve web yeniden oluşturulur; tek başına hiçbir şey tetiklemez.
5. Toplu iş bir kez elle tetiklenir; `job_run`, `api_usage` (en fazla 40),
   `query_interpretation` ve `/yonetim/arama/tani` ("Saklanmış model yorumu")
   kontrol edilir.
6. Birkaç gün elle izleme; zamanlama ayrı bir PR/karardır.
Geri alma: anahtar ortamdan kaldırılır (toplu iş atlanır); mevcut yorumlar
en fazla 90 günde silinir.

Karar 0059. Uç: `GET /api/cron/interpret-queries`, `Authorization: Bearer
${CRON_SECRET}`. **Günlük cron:** `infra/vps/cron/crontab`, `30 0 * * *` (00:30 UTC, Türkiye
saatiyle yaklaşık 03:30); cron konteyneri `Authorization: Bearer ${CRON_SECRET}`
başlığını ekler, uç diğer cron'larla aynı kontrolü kullanır. Koşu başına en fazla 20 sorgu, gün
başına en fazla 100 sağlayıcı denemesi (Europe/Istanbul günü) değişmedi; elle
tetikleme de aynı günlük tavana sayılır. Yanıttaki `providerCallsToday` bu
koşunun denemeleri DAHİL günün toplamıdır. Gecikme: `/yonetim/islemler`
`query_interpretation` için 30 saat (diğer günlük cron'larla aynı).
Durdurma: girişi `crontab`'tan kaldırıp dağıtmak ya da anahtarı
kaldırmak (koşu atlanır). `/ara` bu ucu çağırmaz.

**`/ara` okuma yolu ve dağıtım sırası.** `/ara`, deterministik netleştirme
ilk turda domain bulamadığında `query_interpretation`'dan (normalize sorgu +
bugünkü taksonomi özeti + bugünkü model sürümü, yalnızca `accepted`) OKUR;
model çağrısı, ağ isteği ya da yazma yoktur. Bu yüzden üretimde sıra:

1. `0044_query_interpretation.sql` uygulanır ve doğrulanır
   (`SELECT count(*) FROM schema_migration` / `to_regclass('public.query_interpretation')`).
2. Kod dağıtılır.

Okuma, tablo yoksa (`42P01`) ya da sorgu hata verirse sessizce deterministik
yola düşer (yalnızca sınıf + SQL kodu loglanır, sorgu metni yok); bu bir
emniyet ağıdır, migration'ın yerine geçmez — tablo yokken her
domain'siz `/ara` isteği bir hata satırı loglar. Okuma yolu için
`GEMINI_API_KEY` GEREKMEZ: anahtar yoksa uç "atlandı" döner, yeni yorum
üretilmez, `/ara` yalnızca tabloda zaten olan (bugün: hiç) satırları kullanır.

- `GEMINI_API_KEY` yoksa sağlayıcı çağrılmaz; yanıt `status: "skipped"`,
  `skippedReason: "missing_api_key"`. Üretimde anahtar yukarıdaki kontrol
  listesi tamamlanmadan tanımlanmaz.
- Koşu başına en fazla 20 sorgu; 35 sn'den sonra yeni sorguya başlanmaz.
  İstemci 10 sn zaman aşımı, en fazla 2 deneme. Aynı anda ikinci koşu
  (`already_running`) atlanır.
- **Günlük maliyet tavanı:** Europe/Istanbul günü başına en fazla 100 sağlayıcı
  HTTP denemesi (`QUERY_INTERPRETATION_DAILY_CALL_CAP`, yeniden denemeler
  dahil; elle tekrarlanan koşuların toplamı). Sayım `api_usage`'tan
  (`operation = 'query_interpretation'`), migration yok. Tavan doluysa koşu
  `skipped` / `daily_cap`; koşu ortasında dolarsa `stopCode = daily_cap`, kalan
  sorgular ertelenir. Google projesindeki bütçe/kota sınırı ayrıca önerilir.
- **Bağlantı dumanı (yalnızca sabit sentetik sorgu):** `GEMINI_SMOKE=1 pnpm
  gemini:smoke`. Gerçek `GeminiClient` ile tam bir HTTP denemesi; veritabanına
  dokunmaz, `search_query_day` ya da kullanıcı sorgusu okumaz, dışarıdan metin
  almaz (argüman verilirse reddeder), `api_usage`'a yazmaz (günlük tavana
  sayılmaz). Üretim ortamı işaretliyse (`DEPLOY_ENV`/`NODE_ENV=production`)
  ayrıca `GEMINI_SMOKE_ALLOW_PRODUCTION=1` ister. Çıktı yalnızca durum ve token
  sayısıdır. Çıkış kodu 0/1/2 (geçti/başarısız/reddedildi).
- `/yonetim/arama/tani` "Yorum kaynağı" satırı: kural sözlüğü (deterministik),
  saklanmış model yorumu ya da yok - `/ara` ile aynı salt okunur yol.
- Aday: `search_query_day` son 30 gün, en az 3 arama VE en az 3 farklı gün,
  kişisel veri/kimlik/sır ve özel nitelikli veri bağlamı süzgecinden geçmiş,
  deterministik netleştirmenin domain bulamadığı normalize sorgu.
  Kullanıcı/oturum verisi okunmaz. Gönderilen metin anonim değildir:
  süzgeçler riski azaltır, garanti etmez; 3 farklı gün 3 farklı kişi demek
  değildir.
- Saklama: `query_interpretation` 90 gün (`created_at`). Günlük `cleanup-auth`
  cron'u siler; adım diğer saklama işlerinden yalıtılmıştır (tablo yoksa ya da
  `arilla_app`'in DELETE yetkisi yoksa diğer temizlik sürer, koşu `partial`,
  `detail.queryInterpretations_failed` SQL kodunu taşır).
- **Etkinleştirme ön koşulu (salt okunur, şimdi değil):** üretim çalışma
  rolünün okuma ve 90 günlük temizlik yetkisi doğrulanır; hiçbir yetki bu
  adımda verilmez ya da geri alınmaz, eksikse ayrı ve onaylı bir adımda
  düzeltilir:
  ```sql
  SELECT
    has_table_privilege('arilla_app', 'public.query_interpretation', 'SELECT') AS can_select,
    has_table_privilege('arilla_app', 'public.query_interpretation', 'DELETE') AS can_delete;
  ```
  İkisi de `true` olmalı (toplu iş ayrıca INSERT ister:
  `has_table_privilege('arilla_app', 'public.query_interpretation', 'INSERT')`).
- Sonuç `query_interpretation`'a yazılır (`accepted` / `empty` / `invalid`);
  sağlayıcı hatası satır yazmaz, sonraki koşu yeniden dener. 401/403/4xx ya da
  429'da koşu durur (`stopCode`).
- Her HTTP denemesi `api_usage`'a bir satır (`operation =
  'query_interpretation'`, `units` = toplam token, kimlik NULL, `cost_micros`
  0 — fiyat oranı henüz tanımlı değil, ekran "fiyatlanmamış" sayar).
- Koşu `job_run`'a `query_interpretation` adıyla yazılır; `/yonetim/islemler/isler`
  listesinde görünür. `job_run`'da `skipped` durumu yoktur: atlanan koşu
  `success` + `detail.skipped = true` ve `skippedReason` ile yazılır.
  Ayrıntı yalnızca sayılardır.

### Anlık sorgu yorumu (karar 0062) — bayrak arkasında, kapalı

`GEMINI_REALTIME_ENABLED=true` (ve `GEMINI_API_KEY`) iken `/ara` isteği
içinde Gemini çağrılır: metin süzgeci → saklanan yorum varsa yeniden kullanım
→ günlük anlık tavan (2.000 deneme, Europe/Istanbul günü) → Gemini (2,5 sn,
tek deneme) → doğrulama → `query_interpretation` + `api_usage`
(`operation = 'query_interpretation_realtime'`). Hata ya da tavan aramayı
durdurmaz; plan deterministik yola düşer. Toplu iş ve 100'lük tavanı
değişmez; anlık yol açıkken ikincil öğrenme/kurtarma yoludur.
Kişi başına ek limit (karar 0063): saatte 30 anlık model çağrısı (girişli
hesap ya da IP'nin SHA-256 özeti, Redis `rti:*` anahtarları); önbellek
isabeti sayılmaz, Redis yoksa model çağrılmaz. Ürünlerin üstündeki
"Yapay zekâ yorumu" özeti ikinci çağrı yapmaz; yorum yoksa gösterilmez.

**Açmadan önce:** hukuki yeniden değerlendirme ve `/gizlilik` güncellemesi
(`docs/legal-review/gemini-anlik-yorum-taslak.md`). **Kapatma:** bayrağı
silip yeniden dağıtmak; saklanan yorumlar okunmaya devam eder (0059 yolu).
Bayrak `web.env` dosyasındadır; `docker restart` env_file'ı yeniden okumaz,
konteyner yeniden oluşturulmalıdır (`docker compose ... up -d web`).

**Kapsam sınırı:** model yalnızca taksonomideki (`clarification/rules.ts`,
`product-types.ts`) domain/nitelik kimliklerini ve metindeki bütçeyi seçer;
renk, marka, kategori ya da ürün üretemez. Taksonomide olmayan bir tür ("şort")
için yorum boş döner ve arama bugünkü gibi sürer. Katalogdaki eksik `color`/
`category_id` ve boş `lexicon` renk/marka girdileri bu bayrakla GİDERİLMEZ.
Zinciri ağsız doğrulayan test: `search/realtime-examples.test.ts`.
**İzleme:** günlük anlık deneme sayısı

```sql
SELECT count(*) FROM api_usage
 WHERE operation = 'query_interpretation_realtime'
   AND created_at >= (now() AT TIME ZONE 'Europe/Istanbul')::date AT TIME ZONE 'Europe/Istanbul';
```

## Oran sınırlama ve kazımaya karşı koruma

Siz feed'lerden veri topluyorsunuz; rakip de sizden toplamaya çalışacak.

- Görsel arama: kullanıcı ve IP başına günlük limit. Hem maliyet hem kötüye
  kullanım koruması.
- Ürün API'si: oturum başına oran sınırı
- Fiyat geçmişi: tam seri hiçbir genel uçtan dışarı verilmez, yalnızca
  grafikte gösterilecek örneklenmiş hali döner
- Sıradışı gezinme örüntüsü tespitinde yavaşlatma
- `robots.txt` ve arama motoru botları için ayrı kural

## Besleme keşfi ve senkronizasyonu (karar 0111, 0112)

**Durum:** Kod ve testler hazır. Üretimde zamanlanmış çalışma **yok**; günlük çalışma için
bkz. "Günlük AliExpress fiyat tazeleme (karar 0145)" (etkinleştirme ayrı onaylı adım).

**Ortam:**
- `ADMITAD_CLIENT_ID` ve `ADMITAD_CLIENT_SECRET`: `worker.env`'e eklenir.
- İsteğe bağlı: `ADMITAD_PROGRAMS` (program filtresi).
- `FEED_STAGING_DIR`: hazırlık dizini.
- `FEED_MAX_BYTES`: disk tavanı, varsayılan 4 GiB.
- `FEED_MIN_FREE_BYTES`: bu sınırın altında indirme durur. Varsayılan 15 GiB;
  PostgreSQL, WAL ve yedek diski korunur.
- `FEED_SAMPLE_BYTES`: örnek kipinde okunan miktar, varsayılan 64 MiB.

| İş | Komut |
| --- | --- |
| Keşif (yeni ya da kaybolan besleme) | `python -m feeds discover` |
| Liste | `python -m feeds list` |
| Bağlama / etkinleştirme | `python -m feeds bind --feed ID --merchant SLUG --activate` |
| Küçük doğrulama (pasifleştirmez) | `python -m feeds sync --feed ID --max-records 2000` |
| Tam senkronizasyon | `python -m feeds sync --feed ID` |
| Etkin ve değişmiş beslemeler | `python -m feeds sync-due` |

**Kurallar:**
- Yeni besleme `discovered` olarak kalır; yönetici bağlamadan senkronize edilmez.
- TRY dışı besleme (AliExpress USD) yalnızca **etkin olmayan** merchant'a bağlanır.
  Yaklaşık TRY gösterimi gelene kadar USD fiyat TL gibi görünemez.
- Kesik, kısmi ya da hatalı besleme (tamlık kapısı) hiçbir offer'ı pasifleştirmez.
- Bir offer şu üç şart birlikte sağlanınca pasifleşir:
  - hiçbir etkin ya da duraklatılmış beslemede kalmamış;
  - 48 saatlik bekleme süresi dolmuş;
  - tavan (%10) aşılmamış.
- Silme yok.

**Ölçüm (14 Ekim 2026, yerel):** AliExpress "10-25$" beslemesi gzip'li hâliyle
yüzlerce MB. İndirme ~0,7–1,1 MB/sn. Tam aktarım öncesi V4.1 §20 aşama kapıları
uygulanır: önce 10 bin, sonra 100 bin kayıt, her aşamada disk, WAL ve yedek ölçümü.

## Production besleme komutları (karar 0114)

Bir kez, root ile: `install -d -o 10001 -g 10001 -m 0750 /opt/arilla/feed-staging`.

Çalıştırma: `cd /opt/arilla && docker compose --env-file compose.env -f compose.prod.yml --profile feeds run --rm feeds python -m feeds <komut>`.

- Besleme dosyası diskteki `/opt/arilla/feed-staging`'e iner; RAM tabanlı `/tmp`'ye inmez.
- Diskte en az 20 GiB boş alan korunur.
- Kaynaklar: 1,5 GB bellek, 1 CPU.

**Ölçümler ve davranış (karar 0114):**
- Darboğaz Admitad dışa aktarma sunucusu.
  - Bağlantı başına ~0,25–0,5 MB/s sıkıştırılmış; ~292 bayt/kayıt.
  - CSV sıkıştırılmadan geliyor (~797 bayt/kayıt); XML gzip daha hızlı.
  - 3 paralel bağlantı toplamda ~2,2 kat hız veriyor.
- `feeds sync-due --parallel-downloads N` (varsayılan 2, en fazla 4).
  - İndirmeler paralel, işleme sırayla yapılır.
  - Her indirme `(boş alan − FEED_MIN_FREE_BYTES) / N` ile sınırlıdır.
- Kesinti ya da çökme sonrası, 24 saat içinde ve kaynak güncellenmemişse inmiş dosya yeniden indirilmez; birleştirilmiş parçalar atlanır.
  - Örnek kipindeki (eksik) dosya tam koşuda kullanılmaz.
- Değişmeyen teklif upsert'e girmez.
  - `ON CONFLICT` koşulu tutmasa da satırı kilitler ve WAL üretir.
  - Satıcı satırı günde en fazla bir kez güncellenir.
  - Üyelik tablosu `fillfactor=70` (0068) ile HOT güncellenir.

## Fiyat doğrulama ve döviz kuru (karar 0113)

**Durum:** VPS'te systemd zamanlayıcılarıyla zamanlanır (`batch-timers install`, yukarıda
"Toplu Python işleri").

| İş | Komut | Sıklık |
| --- | --- | --- |
| TCMB kuru | `python -m pricing fx` | Her gün 13:30 UTC (16:30 TR) |
| Canlı kur | `python -m pricing fx-live` | 30 dakikada bir (karar 0255) |
| Doğrulama isteği ekle | `python -m pricing enqueue --older-than-hours 24` | Her gün 04:00 UTC |
| Doğrula | `python -m pricing verify --limit 50` | Saatlik, düşük hacim |

- Yaklaşık TRY yalnızca kur 4 günden yeniyse gösterilir; kur yoksa dönüşüm yapılmaz.
- İzinli canlı kaynağı olmayan offer'lar (AliExpress) `unsupported` olur; sonuç yazılmaz.
- Admitad tıklaması için `merchant.deeplink_template`'e Admitad hesabında doğrulanan
  biçim girilir (örn. `{affiliate_url}&subid={click_id}`).
- Yönetim: `/yonetim/ingest/beslemeler` (salt okunur).

## Günlük AliExpress fiyat tazeleme (karar 0145)

**Durum:** Kod ve testler hazır. Zamanlayıcı üretimde **kurulu değil**; kurulumu ayrı ve
onaylı bir adımdır (`feeds-timers install --confirm`). `batch-timers` bu birimi **kurmaz**.

AliExpress fiyatı tek yerden gelir: Admitad beslemesi (karar 0112). Yeni bir veri kaynağı,
kazıma ya da canlı fiyat çağrısı yoktur. Günlük iş mevcut besleme motorunu sırayla çağırır:

1. **Kilit:** `(4302, merchant_id)` advisory kilidi. Aynı anda ikinci günlük koşu hata vermeden
   `skipped=already_running` ile çıkar. Besleme başına kilit (4301) `FeedSync`'tedir.
2. **Uygunluk (aşama kapıları atlanmaz):** yalnız **etkin** ve en az bir kez **tam** (`complete`)
   sürümü olan besleme. Tam sürümü olmayan besleme indirilmez; yalnız `feeds_initial_load_required`
   olarak sayılır ve koşuyu **başarısız/kısmi yapmaz** (karar 0162). Yüklü besleme hiç yoksa koşu
   `failed` + `initial_load_required` olur. İlk yükleme 10 bin → 100 bin → tam aşama kapılarıyla
   elle ve onayla yapılır (0114).
3. **Keşif:** `feeds discover` ile kaynağın `source_updated_at` imleci tazelenir. Keşifsiz
   `sync-due` yeni sürümü hiç görmez. Keşif hatası: yeniden dene, olmazsa koşu `partial`.
4. **Senkronizasyon:** `sync-due` ile aynı döngü (`feeds/runner.py`). Kaynak değişmediyse indirme
   yok. Değiştiyse parça parça, kontrol noktalı, tamlık kapılı yazım; `price_point` yalnız yeni ya
   da değişen fiyat/stok için INSERT. Geçici ağ/indirme hatasında koşu içinde en fazla 2 ek tur
   (10 dk, 20 dk bekleyerek); ek olarak günde ikinci tetik (18:30) vardır.
   Kaynak dosya yarım üretilmişse (tamlık kapısı `truncated`) de aynı tur/bekleme sınırıyla
   yeniden denenir; diğer kapılar (`error_rate` vb.) içerik sorunu olduğundan denenmez.
5. **Tazelik ölçümü:** koşu sonunda besleme ve offer tazeliği `job_run.detail`'e yazılır.

**Eksik/anormal dosya yazmadan reddedilir (karar 0152).** Dosya veritabanına yazılmadan önce taranır:
kapanış etiketi, her `<offer>` için `</offer>`, son 3 tam sürümün medyanına göre kayıt sayısı
(`< %85` ise karantina). Reddedilen sürüm hiçbir teklif/fiyat/ürün satırı yazmaz; `last_success_at`
ilerlemez. Teşhis (salt okunur):

- `source_snapshot` `status='rejected'`, `reject_reason`: `truncated` (kesik dosya; koşu içinde 10 ve
  20 dk arayla yeniden indirilir), `too_few_records` (anormal düşüş; **kendiliğinden kalkmaz**, insan onayı
  ister), `empty`, `unreadable`.
- `ingest_run.checkpoint`: `integrity` (tarama özeti) ve `http` (durum, izin listeli başlıklar, host,
  bayt, gzip tamlığı; adres/sorgu/kimlik yok).
- `job_run.detail` (`feed_daily`): `feeds_rejected`, `rejected_reasons`, `offers_in_rejected`,
  `offers_missing_from_latest` (son tam sürümde olmayan, pasifleştirilmeyen teklifler).
- `FeedSync` ayarı (besleme `config`): `min_ratio_vs_median` (0,85). Kapatma ayarı yoktur.

**Karantinadaki küçülmeyi onaylama (meşru katalog küçülmesi).** Önce nedenini doğrula (kaynak
gerçekten mi küçüldü, dosya kesik mi: `feeds quarantine`, `ingest_run.checkpoint -> http/integrity`,
`offers_missing_from_latest`). Sonra:

```
python -m feeds quarantine --feed 7
python -m feeds approve-drop --feed 7 --snapshot <surum> --by <ad> --reason "<gerekce>" --confirm
```

`--confirm` olmadan yazmaz. Onay yalnız o içerik (sha256) için, 7 gün (`--ttl-days`, en çok 30) ve
tek kullanımlıktır; kesik/boş dosya onaylanamaz. Denetim izi: `job_run` `feed_drop_approval` ve
`feed_drop_accepted` satırları (kim, neden, sürüm, kayıt, medyan; 180 gün). Sonraki günlük koşu aynı
içeriği kabul eder; `no_deactivate`, hata oranı ve deaktivasyon tavanı aynen geçerlidir.

**İçeriği her dışa aktarımda değişen kaynak (seviye onayı, karar 0175).** Admitad AliExpress
beslemeleri her indirmede farklı içerik verir (aynı kayıt ve bayt sayısında farklı sha256); içerik
onayı bir daha hiç eşleşmez. Küçülmenin meşru olduğu doğrulandıysa boyut SEVİYESİ onaylanır:

```
python -m feeds approve-drop --feed 14 --snapshot <surum> --by <ad> --reason "<gerekce>"   --level --ttl-days 3 --confirm
```

Süre boyunca bu beslemenin, onaylanan kayıt sayısının %85'inden az olmayan her dosyası kayıt
sayısı kapısını geçer (her kabul ayrı `feed_drop_accepted`). Daha da düşen dosya yine karantinaya
girer. Son 3 tam sürüm yeni seviyeye gelince medyan kendiliğinden güncellenir; onaya gerek kalmaz.

**Fiyat sıfırlanmaz, offer silinmez.** Kaynakta olmayan offer yalnız 48 saatlik bekleme ve %10
tavan koşuluyla pasifleşir (0112). Bozuk fiyat (boş, sayı değil, ≤ 0, aralık dışı) kayıt bazında
reddedilir; red oranı %2'yi aşarsa sürüm reddedilir (`error_rate`) ve hiçbir offer pasifleşmez.

**Kur.** USD fiyat olduğu gibi (orijinal para birimiyle) saklanır; TRY **yazılmaz**. TL karşılığı
okuma yolunda son TCMB kuruyla hesaplanır ve kur 4 günden eskiyse **gösterilmez** (0113, 0124).
Kur zamanlayıcısı `arilla-pricing-fx` (13:30 UTC, `batch-timers`). Günlük iş kuru çekmez (çoğaltma
yok), yalnız yaşını ölçer; kur kullanılamıyorsa koşu `partial` biter (`fx_stale`), fiyat yazımı durmaz.

| Komut | Ne yapar |
| --- | --- |
| `python -m feeds daily --merchant aliexpress` | Günlük tazeleme (zamanlayıcı bunu çağırır) |
| `python -m feeds freshness --merchant aliexpress` | **Yalnız okur.** Besleme ve offer tazeliği |
| `feeds-timers preflight` | Aynı okuma, VPS'te `feeds` servisiyle |

Seçenekler (`daily`): `--retries N` (varsayılan 2), `--retry-wait-seconds` (600),
`--parallel-downloads` (2), `--max-source-age-hours` (168), `--skip-discovery`,
`--budget-hours` (4; ortam `FEED_DAILY_BUDGET_HOURS`; karar 0162). Örnek kip
(`--max-records`) ve `--force` bilerek yok.

**Etkinleştirme kontrol listesi (hepsi tamamlanmadan `install --confirm` çalıştırılmaz):**

1. Karar 0145'nin migration'ı yoktur; üretimde şema değişikliği gerekmez.
2. `worker.env` içinde `ADMITAD_CLIENT_ID/SECRET` tanımlı; AliExpress beslemesi `active` ve
   `aliexpress` merchant'ına bağlı (`feeds list`).
3. İlk yükleme aşama kapıları geçilmiş: besleme için en az bir `complete` sürüm var
   (`feeds freshness --merchant aliexpress` çıktısında `never_synced` yok).
4. Disk ve WAL payı: `FEED_MIN_FREE_BYTES` (20 GiB) korunuyor; son yedek ve WAL arşivi sağlıklı.
5. `batch-timers status` içinde `arilla-pricing-fx.timer` var (aksi halde TL karşılığı çıkmaz).
6. `feeds-timers preflight` sorunsuz; sonra `sudo /opt/arilla/vps/bin/feeds-timers install --confirm`.
7. İlk iki koşu izlenir: `/yonetim/islemler/isler?is=feed_daily`, `journalctl -u arilla-feeds-daily`.

Durdurma: `feeds-timers disable`. Birim dosyaları kalır, veri değişmez.

**İzleme (`job_run.job = feed_daily`, `/yonetim/islemler/isler`).** `detail` alanları:

| Alan | Anlam |
| --- | --- |
| `last_success_at`, `source_updated_at` | Son tam yazım zamanı / kaynağın bildirdiği güncelleme (**ayrı iki tarih**) |
| `source_age_hours`, `oldest_source_age_hours` | Kaynağın yaşı (en yeni / en eski besleme) |
| `feeds_synced`, `feeds_unchanged`, `feeds_failed`, `feeds_gate_rejected` | Besleme sonuçları |
| `records`, `created`, `changed`, `unchanged`, `price_points`, `rejected`, `deactivated` | Kayıt sayaçları; `price_points` = yeni fiyat/stok noktası |
| `offers_active`, `offers_fresh`, `offers_stale` | Eski fiyat taşıyan offer = etkin − güncel bir beslemede olan |
| `fx_ok`, `fx_date`, `fx_age_days` | Kur kullanılabilirliği (4 gün kuralı) |
| `duration_s`, `attempts`, `discovery` | Süre, tur sayısı, keşif durumu |
| `budget_s`, `feeds_deferred`, `feeds_deferred_ids` | Süre bütçesi; bütçe dolunca BAŞLANMAYAN besleme sayısı/kimlikleri (hata değil, sonraki koşu önce alır) |
| `feeds_initial_load_required`, `feeds_initial_load_ids` | Etkin ama ilk yüklemesi bitmemiş besleme (günlük iş indirmez; hata değil) |

`error_summary` ilk birkaç sorun kodunu taşır: `initial_load_required` (yalnız hiç yüklü besleme
yoksa), `no_active_feeds`,
`feed_<id>:<neden>` (indirme/kapı hatası ya da `behind`, `source_stale`, `never_synced`),
`discovery_failed:<ağ>`, `fx_stale`, `feeds_gone`. Başarısız ya da `partial` koşu çıkış kodu 1
verir (OnSuccess → katalog hattı tetiklenmez, 12:15/21:15 güvenlik ağı alır); systemd
`arilla-alert@` çalışır ve seviyeyi `job_run` kaydından belirler (karar 0184):

- **"BILGI"** = `partial`, sorunların hepsi besleme düzeyinde (`feed_<id>:…`: kesik dosya, boyut
  kapısı, `behind`), en yeni besleme yazımı 36 saatten yeni ve taze teklif oranı
  (`offers_fresh / offers_active`) en az %25. Kaynak tarafı geçici red; müdahale gerekmez, sonraki
  koşu yeni sürümü dener. Aynı sorun listesi art arda gelirse BILGI tekrar gönderilmez; liste
  değişince yine gönderilir. Birim bir sonraki koşuya kadar `failed` görünür, sağlık kontrolü
  bunu kritik saymaz (`systemd:arilla-feeds-daily.service` INFO).
- **"SORUN"** = `failed`, `fx_stale`, keşif hatası, `feeds_gone`, bayat fiyat (oran < %25 ya da
  son yazım > 36 sa), kayıt yok ya da durum okunamadı. `journalctl -u arilla-feeds-daily` ve
  `/yonetim/islemler/isler?is=feed_daily`.
- **`feeds:freshness` kritik** = son günlük koşu kaydı 30 saatten eski (zamanlayıcı durdu).
- Salt okunur teşhis:
  `sudo python3 /opt/arilla/vps/bin/arilla_healthcheck.py --unit-failed arilla-feeds-daily.service --no-send`.
- Eşikler `infra/vps/bin/arilla_healthcheck.py` `THRESHOLDS` içinde (`feeds_*`).

**Sınırlar.** Kaynak günde bir kez güncellenmeyebilir: fiyat taze demek kaynak kadar taze demektir.
`--max-source-age-hours` (varsayılan 168) Admitad'in gerçek güncelleme sıklığı ölçülmeden
kesinleşmez; ilk haftanın `source_age_hours` değerleriyle ayarlanır. Eski fiyatı **gizleyen** okuma
yolu koruması bu işin kapsamında değildir; karar 0156 ile ayrı ve besleme başına açık bir
politikadır (aşağıdaki bölüm).

### Çok bantlı AliExpress beslemeleri: ilk yükleme sırası ve günlük bütçe (karar 0162)

Admitad AliExpress programı fiyat bandı başına ayrı besleme sunar (`feeds list`: 10–25$ = besleme 7;
diğerleri `discovered`). Bir bandı eklemek:

1. `feed_source.config` besleme 7'ninkiyle aynı olmalı (özellikle `no_deactivate: true`, URL çözme
   ve `required_fields`); `freshness` anahtarı koyma.
2. `python -m feeds bind --feed <id> --merchant aliexpress --activate`
3. **İlk yükleme elle ve sırayla, tek besleme tek seferde:**
   `python -m feeds sync --feed <id>` (örnek kip `--max-records` isteğe bağlı). Admitad toplam 3
   bağlantıya izin verir; günlük iş ile elle yükleme birlikte bunu aşmamalı. Büyük yazımlar
   (`catalog_build`, kategori, yayın) ve yedek pencereleriyle çakıştırılmaz.
4. Yükleme bitip bir `complete` sürüm oluşunca besleme günlük işe kendiliğinden girer. Yüklenmeyi
   beklerken günlük koşu başarısız olmaz (`feeds_initial_load_required` yalnız bilgidir).

Günlük koşu, birden çok bantta bulunan ürünün sahte fiyat oynaması yaşamaması için beslemeleri
**kaynağı en eski önce, en taze son** işler. `--budget-hours` (4) dolunca yeni besleme başlamaz;
kalanlar `feeds_deferred_ids` olarak kaydedilir ve **sonraki koşuda ilk** işlenir. Koşu
öldürülürse (6 saat sınırı, yeniden başlatma) parça kontrol noktaları ve 24 saatlik indirme yeniden
kullanımı aynı komutla devam ettirir: `python -m feeds daily --merchant aliexpress`. Her gün
`feeds_deferred` > 0 çıkıyorsa bütçe/paralellik yetmiyor demektir: `--parallel-downloads` (en fazla
3 toplam bağlantı için 2 kalmalı) yerine önce kaynağın güncelleme saatleri ve disk/WAL ölçülür.

**Yedek penceresi kesmesi (karar 0188).** Zamanlayıcının çağırdığı `feeds daily`, yedek penceresinin
başlangıcından (01:20 UTC) 90 dk önce, yani 23:50 UTC'de, yeni besleme başlatmaz.
- Bütçe yalnızca kısalır. Başlamış birleştirme bitirilir.
- Kesme ile 02:05 UTC arasında başlayan gecikmiş ya da yakalama koşusu hiçbir besleme açmaz
  (`budget_s = 0`, `backup_cutoff = true`). Bu bir hata değildir; ertelenen besleme sonraki koşuda
  önce alınır.
- Kesmeden önce başlamış bir birleştirme uzarsa 01:15 UTC'de parça sınırında durur (`SyncPaused`,
  `feeds_paused_ids`). Hata ve alarm değildir; sonraki koşu aynı sürümü kaldığı parçadan sürdürür.
- Ayar: `--backup-margin-minutes` (ortam değişkeni: `FEED_DAILY_BACKUP_MARGIN_MINUTES`).
- Bilinçli elle koşu için kapatma: `--ignore-backup-window`.

## Teklif tazeliği politikası (karar 0156)

**Durum:** Kod ve testler hazır; üretimde HİÇBİR beslemede politika **tanımlı değil**, yani dağıtım
davranışı değiştirmez. Etkinleştirme ayrı ve onaylı bir adımdır. Migration yok; teklif, ürün bağı ve
`price_point` değişmez, kural yalnızca okuma anında değerlendirilir.

Politika, beslemenin `feed_source.config` alanındaki `freshness` nesnesidir:

| Alan | Anlam |
| --- | --- |
| `unverified_after_days` | **Zorunlu** (1-365; yoksa ya da bozuksa politika yoktur). Teklifin üyeliğinin son görülmesi bu günden eskiyse "yaşlı" |
| `min_absent_days` | Varsayılan 2. Teklifin son görüldüğü sürümden SONRA, onu içermeyen tamamlanmış (`complete`) sürümlerin yayıldığı en az farklı UTC günü |
| `source_stale_after_days` | İsteğe bağlı. Beslemenin bu günden uzun süredir başarılı sürümü yoksa beslemenin tüm teklifleri doğrulanamaz. Tanımsızsa kaynak kesintisi teklifleri gizlemez |

Teklif doğrulanamaz sayılır: (yaş **ve** en az `min_absent_days` farklı başarılı gün) **ya da**
kaynak sağlığı sınırı **ya da** politikalı beslemenin durumu `disabled`/`gone` (fiyat artık
doğrulanamaz). Kaynağın başarısız olduğu günlerde sürüm oluşmaz, o günler "teklif kayboldu"
diye sayılmaz. Birden çok beslemede üyeliği olan teklif, herhangi biri tazeyse doğrulanmıştır.
Politikası olmayan besleme (ör. Hepsiburada toplayıcısı) ve beslemesiz mağaza hiç etkilenmez.

**Önerilen ilk ayar (AliExpress, besleme 7):** `{"unverified_after_days": 10}`. Gerekçe ve eşik
ölçümleri: karar 0156.

```sql
-- ETKİNLEŞTİR (onaylı üretim adımı; idempotent, anında etkili, veri değişmez):
UPDATE feed_source
   SET config = jsonb_set(config, '{freshness}', '{"unverified_after_days": 10}'::jsonb, true)
 WHERE id = 7 AND network = 'admitad';
-- GERİ AL:
UPDATE feed_source SET config = config - 'freshness' WHERE id = 7;
```

**Ön hesap (karar 0227).** Kural okuma anında değil, gece hesaplanır: `feeds daily` her koşunun
sonunda `price_unverified` işini çalıştırır (kendi `job_run` kaydı, WAL geri basıncıyla, yalnız fark
yazılır). Politikayı yazdıktan hemen sonra elle bir kez çalıştırın; önce kuru çalıştırma ile sayılara bakın:

```bash
P="docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml"
$P --profile feeds run --rm -T feeds python -m feeds unverified-refresh --dry-run
$P --profile feeds run --rm -T feeds python -m feeds unverified-refresh
```

Politika kaldırılınca okuma yolu süzmeyi anında bırakır; tablolar sonraki koşuda boşalır.

**İzleme (salt okunur).** Politikalı beslemede kaç üyelik hangi grupta ve kaçı doğrulanamaz:

```sql
WITH grp AS (
  SELECT m.feed_source_id, m.last_snapshot_id, count(*) AS n, max(m.last_seen_at) AS last_seen
    FROM feed_source_offer m GROUP BY 1, 2)
SELECT g.feed_source_id AS besleme, g.last_snapshot_id AS son_surum, g.n AS uyelik,
       round(extract(epoch FROM now() - g.last_seen) / 86400, 1) AS yas_gun,
       (SELECT count(DISTINCT (s.completed_at AT TIME ZONE 'UTC')::date) FROM source_snapshot s
         WHERE s.feed_source_id = g.feed_source_id AND s.status = 'complete'
           AND s.id > g.last_snapshot_id) AS teklifsiz_basarili_gun
  FROM grp g ORDER BY 1, 2 DESC;
```

`yas_gun` politika eşiğini ve `teklifsiz_basarili_gun` en az `min_absent_days` değerini aşan gruplar
doğrulanamaz. Arama ve ürün sayfası sonuçları kural okuma anında hesapladığı için politika değişince
bir sonraki istekte geçerli olur.

**Sınırlar.** `product.offer_count`/`foreign_offer_count` depolanan özetleri doğrulanamayan teklifi hâlâ
sayar; arama uygunluğu bunlara da baktığı için aday penceresi ürün düzeyinde ayrıca süzülür (karar 0156
§8.1). Kural teklif fiyatı gösteren tüm yüzeylere uygulanır; bilerek dışarıda bırakılanlar (geçmiş
fiyat grafiği, galeri, sitemap, depolanan özetler, görsel arama komşu sınırı) karar 0156 §8.2'dedir.
Etkinleştirme öncesi ve sonrası denetim: yukarıdaki izleme sorgusu; tam tablo taraması ~60 sn sürer,
istek yolunda çalıştırılmaz.

## Affiliate dönüşümleri (karar 0128)

**Durum:** Kod ve testler hazır; Admitad `statistics/actions` ucu gerçek hesapta henüz
doğrulanmadı. VPS'te `arilla-affiliate-conversions` (günlük 05:00 UTC) ile zamanlanır.

- Ortam: `worker.env` içinde `ADMITAD_CLIENT_ID` / `ADMITAD_CLIENT_SECRET`. Admitad
  uygulamasına `statistics` kapsamı verilmiş olmalı.
- Elle: `python -m affiliate conversions --dry-run` (yazmaz, sayıları basar), sonra
  `python -m affiliate conversions [--days 90]`.
- Program → merchant: `feed_source.program_external_id`. Bağlı merchant yoksa eylem
  `skipped_unknown_program` olur; önce `feeds bind` ile beslemeyi merchant'a bağla.
- TRY dışı tutar TCMB alış kuruyla çevrilir; kur yoksa `skipped_fx_missing` olur ve koşu
  `partial` biter (önce `pricing fx`).
- Tıklama bağı yalnızca deeplink'te `subid={click_id}` varsa kurulur (`click_linked`).
- Yönetim: `/yonetim/affiliate` "Dönüşüm" kartı; koşular `/yonetim/islemler/isler`.

## Kaynak ilanından katalog (karar 0121)

AliExpress gibi kesin kimliği (GTIN/marka) olmayan kaynakların teklifleri **taslak ürün** olur;
yayın ayrı ve açık bir karardır. Hiçbir adım `offer` fiyatına/para birimine yazmaz, hiçbiri
zamanlanmış değildir (yalnızca elle). `python -m resolve` AliExpress'e dokunmaz (TRY dışı
teklifleri atlar, 0112) ve taslakları aday saymaz.

```bash
cd services/ingest
# 0. YALNIZCA OKUR. Kaç teklif ürün olmaya uygun, neden elenenler? (uretimde guvenli)
python -m catalog_build audit  --merchant aliexpress
# 1. Aktarım: taslak ürün. Parti + kontrol noktası tek işlemde; Ctrl+C / kill sonrası aynı komut sürer.
python -m catalog_build build  --merchant aliexpress --batch 5000 --sleep-ms 100
python -m catalog_build status --merchant aliexpress
# 2. Kalite kapısı: draft/held/ready. Yurt dışı teklif karar bekler (draft kalır, satır yazılmaz).
python -m catalog_build gate    # varsayılan --stale-days 2 (karar 0160)
# 3. Yayın (AÇIK onay): ready -> published, offer.product_id bağlanır, özet yenilenir.
python -m catalog_build publish --limit 500 --merchant aliexpress --confirm
#    TRY dışı ürün için ayrıca: CATALOG_PUBLISH_FOREIGN_APPROVED=true ve --allow-foreign
# Geri alma (bağ + durum; teklif/fiyat verisine dokunmaz):
python -m catalog_build unpublish --product-id 123 --confirm
```

Üretimde ilk koşu için öneri: `audit` -> `build --max-batches 20` (yaklaşık 100 bin teklif) ->
`status` -> sorun yoksa `build`. İlk koşu sonrası `VACUUM (ANALYZE) product`. Yazma yükü
(2,5 milyon ürün): yaklaşık 1,5 GB tablo+indeks, benzer büyüklükte WAL (`pg_wal` ve
pgBackRest arşivini izle). Feed senkronizasyonu çalışırken de çalışabilir (offer'a yazmaz);
yine de yoğun saatte `--sleep-ms` kullan. Yönetimde: `/yonetim/katalog/urunler?durum=draft`
(kimlik/slug/kaynak kimliğiyle ara) ve `/yonetim/katalog/kalite` "Yayın bekleyen kaynak
ilanları".

### Tazelik eşiği: eski beslemedeki teklif yayınlanmaz (karar 0160)

`gate` ve `publish` aynı eşiği (`--stale-days`, varsayılan **2 gün**) uygular: kaynakta (offer ya da
besleme üyeliği) bu süredir görülmeyen teklifin ürünü `held` + `stale_source_offer` olur, `offer.product_id`
bağlanmaz. `publish` eşiği kapıdan sonra YENİDEN uygular (kapı ile yayın arasında kaynaktan düşen teklif
yayına girmez). Teklif beslemeye dönerse `gate` yeniden `ready` yapar. Bekçi `STALE_DAYS` (varsayılan 2)
ortam değişkenini gate'e, publish'e ve `dryrun` SQL'ine aktarır; pozitif tam sayı değilse başlamaz.
Gate, son başarılı senkronizasyondan en geç 2 gün sonra çalışmalıdır; aksi hâlde güncel teklifler de
takılır (geri alınabilir: senkronizasyondan sonra gate'i yeniden çalıştır). Bu yalnız YENİ yayını sınırlar;
yayındaki ürünleri gizlemez (`config.freshness` ayrı ve kapalı). Yönetim panelindeki 7 günlük
`STALE_OFFER_DAYS` bir göstergedir, yayın eşiği değildir.

### Toplu yayın ve WAL geri basıncı (karar 0134)

Milyonluk `gate`/`publish` koşusu bekçi betiğiyle yapılır: `infra/vps/bin/catalog-publish`
(eski `/opt/arilla/ali-publish.sh`'in yerine geçer). ROOT ile, tmux içinde:

```bash
tmux new -s ali
EXPECT_SHA=<prod main sha> bash /opt/arilla/vps/bin/catalog-publish run      # gate + publish
EXPECT_SHA=<prod main sha> bash /opt/arilla/vps/bin/catalog-publish publish  # gate bittiyse: yalnız publish
bash /opt/arilla/vps/bin/catalog-publish walstat   # YALNIZ OKUR: pg_wal sınıfları + 30 sn hız
bash /opt/arilla/vps/bin/catalog-publish status | stop | pause | resume | report | measure
```

**Çalışan bekçi dosyasını yerinde düzenleme.** Bash betiği çalışırken dosyadan okur. Yeni sürüm
ayrı yola kopyalanır, eskisi `stop` ile durdurulur, yenisi başlatılır.

**İki katman.** Hız denetimi işin içindedir: `catalog_build` her partiden önce arşivlenmemiş WAL'i
ölçer, hedefin üstünde partiler arasında uyur, duraklama sınırında bekler, arşiv hatasında yazmaz.
Bekçi yalnızca emniyet ağıdır. İş WAL sınırında durursa 3 koduyla çıkar; bekçi bunu çökme
saymaz, sağlık dönünce kaldığı yerden başlatır.

**`pg_wal` dizin boyutu arşiv borcu değildir.** `walstat` dizini dört sınıfa ayırır:

| Sınıf | Anlamı | Borç mu? |
| --- | --- | --- |
| `recycled` | Yeniden kullanılacak, önceden ayrılmış segment (≤ `max_wal_size`) | Hayır |
| `removable` | Arşivlendi; bir sonraki checkpoint siler (≤ ~28 dk) | Hayır |
| `redo sonrası` | Çökme kurtarması için gerekli; checkpoint'le düşer | Yalnız patolojide |
| `arşivlenmemiş` | `.ready`; pgBackRest kuyruğu | **Evet** — kuyruk sınırı aşılırsa WAL bırakılır, PITR kopar |

Elle `CHECKPOINT` gerekmez ve önerilmez. Yayılmayan checkpoint `shared_buffers`'ı tam hızla
yazar ve site gecikmesini sıçratır.

**Eşikler** (hepsi `archive-push-queue-max`'tan türetilir; 4 GiB için):

| Katman | Eşik | Değer | Davranış |
| --- | --- | --- | --- |
| İş içi | hedef (%25) | 1024 MB | üstünde partiler arası uyku (≤ 30 sn), üretim → arşiv hızı |
| İş içi | duraklama / devam (%37,5 / %12,5) | 1536 / 512 MB | duraklama ≤ 1 sa, sonra kod 3 |
| İş içi | arşiv hatası | 900 sn | yazmaz; aşılırsa kod 3 |
| Bekçi | arşivlenmemiş duraklama / devam (%50 / %12,5) | 2048 / 512 MB | iş SIGTERM, parti biter |
| Bekçi | tutulan WAL (redo sonrası + arşivlenmemiş) | 2 × `max_wal_size` + 2048 MB | checkpoint yetişmiyor: bekle |
| Bekçi | `pg_wal` toplamı | 4 × `max_wal_size` + kuyruk | **yalnız uyarı** (eşik değil) |
| Bekçi | disk rezervi | 40 GB | KESİN DUR |
| Bekçi | arşiv hatası | 900 sn | KESİN DUR |
| Bekçi | `dropped WAL file` günlükte | > 0 | KESİN DUR (yeni tam yedek gerekir) |
| Bekçi | değişmez doğrulaması | ihlal | KESİN DUR |

Bekçi duraklaması kuyruk sınırının %75'ini aşarsa (örneğin eski `READY_PAUSE=256` = %100) bekçi
başlamaz. Eski değişkenler okunur: `READY_PAUSE`/`READY_RESUME` dosya sayısıdır;
`WAL_PAUSE_GB` artık tutulan WAL sınırıdır, dizin toplamı değil. `RESUME_HEALTHY_S`
varsayılanı 60 sn.

**Web yoklaması.** Erken erişim modunda `/urun/*` 307 döner; bu normaldir. Yoklama 2xx/3xx'i
yalnız "sunucu yanıt veriyor" sinyali olarak sayar; ürün sayfası performansı **değildir**.
`measure` 200 ile 3xx'i ayrı raporlar. Gerçek sayfa süresi Caddy kaydındaki 200 yanıtlardan ve
`pg_stat_statements`'tan okunur.

**İzleme.** `/opt/arilla/state/ali-publish/`:

| Dosya | İçerik |
| --- | --- |
| `wal-metrics.csv` | her denetimde: dizin/recycled/removable/redo sonrası/arşivlenmemiş/lag (MB), üretim ve arşiv MB/sn, FPI oranı, checkpoint sayaçları, boş disk |
| `health.log` | aynı değerler + bekleme nedeni, ~5 dk'da bir `docker stats` |
| `run.log` | aşamalar, ~5 dk'da bir `wal:` özeti ve iş içi son geri basınç satırı, doğrulamalar |
| `job-<aşama>-<n>.log` | işin kendi çıktısı (`wal yavaslatma/duraklama/devam/arsiv-hatasi`) |

`job_run.detail` her koşu için `wal_paced_s`, `wal_pauses`, `wal_paused_s`,
`wal_archive_failing_s`, `wal_max_lag_mb` tutar. Yorum:

- Arşiv hızı ≈ üretim hızı ve `wal_pauses = 0`: denetim sağlıklı (verim = arşiv kapasitesi).
- `ckpt_req` hızla artıyor, `ckpt_timed` artmıyor: `max_wal_size` küçük. Checkpoint'ler WAL ile
  tetikleniyor ve FPI WAL'i şişiriyor (aşağıdaki ayar önerisi).
- Arşiv hızı düşük ve sabit: darboğaz R2 gidiş-dönüşü (`archive-push` `process-max`).

**Kurtarma prosedürleri**

| Durum | Belirti | Yapılacak |
| --- | --- | --- |
| Arşiv geride | `bekliyor: arsivlenmemis WAL ...` | Bekleme beklenen davranıştır. `walstat` ile arşiv hızını gör; `backup` konteyneri ve R2 erişimini kontrol et (`pg-backup check`). WAL dosyası **silinmez**. |
| Arşiv başarısız | `WAL arsivi basarisiz`, sonra KESİN DUR | `docker compose logs postgres backup` → `archive-push` hatası. Düzelt; `pg-backup check` geçsin; `catalog-publish publish` kaldığı yerden sürer. |
| WAL bırakıldı | KESİN DUR: `pgBackRest ... BIRAKTI` | PITR zincirinde boşluk var. `pg-backup full` → `pg-backup check` → `ACK_WAL_DROP=1 ... catalog-publish publish`. |
| Disk rezervi | KESİN DUR: `disk bos ... < rezerv` | Yer aç (eski imajlar/günlükler). **`pg_wal` elle silinmez.** Arşiv geride ise önce arşivi düzelt. |
| Tutulan WAL yüksek | `checkpoint yetismiyor` | Disk G/Ç'si ve `log_checkpoints` satırlarına bak. Kendiliğinden düşer; elle `CHECKPOINT` yerine beklemek tercih edilir. |
| İş kod 3 | `WAL geri basinci nedeniyle durdu` | Kendiliğinden sürer. Tekrarlıyorsa arşiv kapasitesi yük için yetersiz: `process-max`, kuyruk sınırı. |
| Bekçi öldü / tmux kapandı | `bekci sinyal aldi` | İş güvenle durmuştur. Aynı komutla yeniden başlat (gate `--after-id`, publish `ready`'den). |
| Değişmez ihlali | KESİN DUR: `degismez ihlali` | Yayını sürdürme. `run.log`'daki kimlik aralığını incele; `unpublish` yalnız insan kararıyla. |

**Önerilen PostgreSQL / pgBackRest ayarları.** Hiçbiri yeniden başlatma istemez.

| Ayar | Eski | Yeni | Gerekçe |
| --- | --- | --- | --- |
| `max_wal_size` | 4GB | 16GB | Yoğun yazımda checkpoint WAL ile tetikleniyor; her checkpoint sonrası FPI. Laboratuvarda 8× pay WAL'i −%34 düşürdü. Bedeli ≤ 16 GB yeniden kullanılacak segment + daha uzun çökme kurtarması. |
| `min_wal_size` | 1GB | 2GB | Boşta da ön ayrılmış segment kalır (yeniden oluşturma maliyeti yok). |
| `wal_compression` | `on` (pglz) | `zstd` | Aynı yükte WAL −%35 (pglz'ye göre); yazma süresi ~%10 daha uzun (CPU). |
| `checkpoint_timeout` / `_completion_target` | 15min / 0.9 | **30min** / 0.9 (karar 0185, B2) | 16GB ile checkpoint'ler zamanlı ve yayılmış olur; 30 dk zamanlı checkpoint'leri seyreltir (daha az FPI). Etki üretimde `wal_report.py diff` ile ölçülür. |
| `archive_timeout` | 300 | aynı | RPO; yayınla ilgisi yok. |
| pgBackRest `archive-push` `process-max` | 1 | 2 (`PGBACKREST_ARCHIVE_PUSH_PROCESS_MAX`) | Asenkron arşivde segmentler paralel gönderilir; R2 gidiş-dönüşü baskın. Her `archive-push` çağrısında okunur. |
| pgBackRest `archive-push-queue-max` | 4GiB | aynı (isteğe bağlı 8GiB) | Tüm WAL eşikleri bundan türer. Büyütmek bekleme payını büyütür, diski kullanır. |

Laboratuvar ölçümü (aynı başlangıç, 150 bin ürün, 300 parti × 500; `shared_buffers` 256MB):

| `max_wal_size` | `wal_compression` | WAL | ürün başı | checkpoint |
| --- | --- | --- | --- | --- |
| 256MB | pglz | 1108 MB | 7,7 KB | 8 |
| 2GB | pglz | 728 MB | 5,1 KB | 0 |
| 256MB | lz4 | 786 MB | 5,5 KB | 6 |
| 256MB | zstd | 721 MB | 5,0 KB | 5 |
| 2GB | zstd | 678 MB | 4,7 KB | 0 |

Oranlar yön gösterir; üretimdeki gerçek kazanç `walstat`'ın FPI oranı ve `ckpt_req`/`ckpt_timed`
farkıyla doğrulanır (ayar öncesi ve sonrası birer `walstat` çıktısı saklanır).

**Üretime uygulama** (sırayla; her adım ayrı onay, çalışan yayın DURDURULMAZ):

1. **Salt okunur ölçüm (yayın çalışırken):** yeni betiği çalışanın yanına ayrı yola kopyala
   (örneğin `/opt/arilla/catalog-publish.new`) ve yalnız `walstat` çalıştır. Arşiv/üretim hızı,
   sınıflar ve checkpoint sayaçları kök nedeni üretimde doğrular. Son 7 günde WAL bırakılmış mı:
   `docker compose ... logs --since 168h postgres | grep -ciE 'dropped WAL file|archive queue exceeded'`.
   0 değilse `pg-backup full` gerekir.
2. **Merge + dağıtım:** yayın deploy kilidini tuttuğu için otomatik dağıtım "başka bir dağıtım
   çalışıyor" ile durur. Yayın bitene kadar beklenir ya da güvenli geçişte (adım 4) dağıtım
   yeniden çalıştırılır. Dağıtım `postgresql.conf`'u yazar ama **yüklemez**.
3. **Ayarlar (planlı, yük düşükken):** `pg-backup-configure` yeniden çalıştırılır
   (`process-max=2` yazar; yeniden başlatma yok). Sonra
   `docker compose ... exec postgres psql -U arilla -c "SELECT pg_reload_conf()"` ve
   `SHOW max_wal_size; SHOW wal_compression;` ile doğrulanır. Şu sorgu boş dönmeli:
   `SELECT name FROM pg_settings WHERE pending_restart`.
4. **Bekçi geçişi:** `bash /opt/arilla/ali-publish.sh stop` (mevcut parti biter, iş durur, eski
   bekçi çıkar) → iş konteyneri yokken `bash /opt/arilla/vps/bin/catalog-publish publish`.
   Kaldığı `ready`'den sürer; eski `READY_PAUSE`/`WAL_*_GB` ortam değişkenleri **verilmez**.
   Yeni bekçi, iş içi geri basıncı içeren ingest imajı dağıtılmadan başlamaz (preflight
   `catalog_build publish --help`'te `--wal-target-mb` arar); yani adım 2 bundan önce gelir.
5. **İzleme:** ilk 30 dk `wal-metrics.csv`: arşiv hızı ≈ üretim, `wal_pauses` 0, FPI oranı
   düşüyor. Elle CHECKPOINT yok.

**Riskler ve geri alma**

| Risk | Önlem | Geri alma |
| --- | --- | --- |
| Yeni bekçi/iş hatası | Kabuk ve Python testleri gerçek arşivleyen PG16 ile; KESİN DUR kuralları korunur | `catalog-publish stop`; eski `/opt/arilla/ali-publish.sh` ile devam (iş idempotent, `ready`'den sürer) |
| İş içi denetim fazla yavaşlatır | Uyku ≤ 30 sn; simülasyonda verim = arşiv hızı | `JOB_WAL_TARGET_MB` büyüt (bekçi sınırının altında kalmalı) |
| `max_wal_size=16GB` disk kullanır | 150 GB boş, rezerv 40 GB; recycled ≤ 16 GB | `max_wal_size = 4GB` geri yaz + `pg_reload_conf()` (fazla segmentler sonraki checkpoint'lerde silinir) |
| zstd CPU | ~%10 daha uzun yazma | `wal_compression = on` + `pg_reload_conf()` |
| Çökme kurtarması uzar | ≤ 16 GB WAL tekrarı | `max_wal_size` düşür |
| `process-max=2` R2'yi zorlar | Asenkron + 2 süreç; hata `pg_stat_archiver`'da görünür | `PGBACKREST_ARCHIVE_PUSH_PROCESS_MAX=1` + `pg-backup-configure` |
| Sağlık alarmı gürültüsü | Bekçi kalp atışıyla bekleyen WAL eşiği bekçi sınırına çıkar; 10 dk bayatlarsa normale döner; "en eski dosya 15 dk" kritik kuralı aynen kalır | `bulk-window.json` silinir |

## Otomatik katalog hattı (karar 0164)

Her besleme senkronizasyonundan sonra, **yeni bir AliExpress teklifi kendiliğinden bir ManiCepte
ürününe dönüşür**: `build` (taslak) → `classify parents` (güvenilir üst kategori) → `gate`
(`--stale-days 2`, `--allow-foreign`) → `publish` (tazelik yayın anında yeniden kontrol edilir).
Yeni mimari değildir; elle çalışan dört adımın tek kilit altında, süre bütçeli ve kaldığı yerden
süren birleşimidir. Site herkese açılmaz: `PRODUCT_ACCESS` kapısı bu hattın dışındadır.

```bash
cd services/ingest
# YALNIZCA OKUR. Bekleyen işler, held nedenleri, kategorili/kategorisiz, en eski bekleyen ürün:
python -m catalog_build backlog --merchant aliexpress          # --deep: ürün satırı olmayan teklifleri de sayar (yavaş)
# Elle tek koşu (zamanlayıcı aynı komutu çalıştırır):
python -m catalog_build auto --merchant aliexpress --confirm --allow-foreign \
  --publish-limit 300000 --max-seconds 8400
```

**Yayın kotası (karar 0231).** Koşu başına en fazla kaç ürünün yayına gireceği mağaza başına
`/yonetim/katalog/yayin` sayfasından (`catalog_publish_setting`) ayarlanır. Öncelik: yönetim ayarı >
`--publish-limit` > varsayılan 1.000.000. Zamanlayıcı birimindeki `--publish-limit 300000` yalnızca
ayar satırı yoksa geçerlidir. Koşunun kullandığı kota `job_run.detail.publish_limit` ve
`publish_limit_source` (`admin`/`cli`/`default`) alanlarındadır. Ayar okunamazsa (tablo yok, geçici
hata) koşu durmaz, komut satırı değeriyle sürer. Geri alma: satırı silmek komut satırına döndürür.

`auto` yalnızca `--confirm` ile yazar. Yurt dışı (USD) ürünün yayını `--allow-foreign` **ve**
`CATALOG_PUBLISH_FOREIGN_APPROVED=true` ister (zamanlayıcı birimi ikisini de verir; sahibin açık
kararı, karar 0164). `--require-category` açılırsa kategorisiz ürün `held` (`category_missing`)
kalır; varsayılan kapalıdır (var olan yayındaki ürünlerin çoğu da kategorisizdir).

**Çalışma kuralları**

- Tek kilit: `pg_advisory_lock(4133201)`. Başka bir `catalog_build`/`classify` oturumu, besleme
  senkronizasyonu (4301), günlük besleme işi (4302) ya da benzerlik kenarı kilidi varsa hat
  **başlamaz** (`catalog_auto` kaydı: `skipped=<neden>`, çıkış 4); çalışırken de her 15 sn'de
  bakılır ve **üretim senkronizasyonu başlarsa parti sonunda durur** (aynı komut sürer).
- Yedek penceresi 01:20–02:05 UTC ve boş disk < 70 GB (çalışırken < 40 GB) iken çalışmaz.
- Süre bütçesi `--max-seconds`: build %35, kategori %20, kapı %15, yayın %30; erken biten adımın
  payı sonrakilere kayar. WAL geri basıncı (karar 0134) her adımda geçerlidir; sınır aşılırsa
  hat durur (çıkış 3, `partial`) ve sonraki koşu sürer.
- Bir adım hata verirse sonrakiler yine denenir (`catalog_auto.status = failed`, nedeni
  `error_summary`); bağlantı kopması ve WAL durması hepsini durdurur.
- Haftalık tam yeniden tarama (`--rescan-days 7`): önceden atlanmış ama sonradan geçerli olan
  teklifler (başlığı düzelen, yeniden etkinleşen) ürün olur. İmleç sıfırlanır, ürünler tekrar
  oluşmaz (`ON CONFLICT DO NOTHING`).
- Kapı iki geçiştir: `draft` (hiç bakılmamış, durumsuz) ve `held`/`ready` yeniden bakış (imleç
  önceki `catalog_auto` kaydının `gate_cursor` alanında). Kaynakta geri dönen teklifin `held` ürünü
  kendiliğinden `ready` → `published` olur.

**Kurulum ve geri alma** (root, elle; hiçbir şey kendiliğinden kurulmaz)

```bash
sudo /opt/arilla/vps/bin/catalog-auto-timers preflight           # backlog (salt okunur)
sudo /opt/arilla/vps/bin/catalog-auto-timers install --confirm   # birimler + feeds-daily OnSuccess drop-in
sudo /opt/arilla/vps/bin/catalog-auto-timers status
sudo /opt/arilla/vps/bin/catalog-auto-timers disable             # timer + drop-in kalkar; birim dosyaları kalır
sudo systemctl stop arilla-catalog-auto.service                  # çalışan koşuyu parti sonunda bitirir
```

Tetik: `arilla-feeds-daily.service` **başarıyla** bitince `OnSuccess=` (drop-in
`/etc/systemd/system/arilla-feeds-daily.service.d/catalog-auto.conf`); güvenlik ağı olarak
12:15 ve 21:15 UTC zamanlayıcısı (günlük iş `partial` bitip OnSuccess tetiklenmediyse, ya da hat o
sırada meşguldü). `TimeoutStartSec=2h30min` > `--max-seconds 8400`; en geç koşu 21:15 + 2,5 sa
ile yedek penceresinden önce biter. Beslemenin `feeds-timers` birimi **değiştirilmez**.

**Başarısız ve bekleyen kayıtlar nerede?**

| Soru | Nereye bak |
| --- | --- |
| Hat koştu mu, ne kadar iş yaptı? | `/yonetim/islemler` → "Otomatik katalog hattı"; `job_run.job = 'catalog_auto'` `detail`: `<adım>_status`, `<adım>_<sayaç>`, `rescan`, `gate_cursor`, `skipped`, `stopped` |
| Adımın ayrıntısı | `job_run` kayıtları `catalog_build`, `classify_parent`, `catalog_gate`, `catalog_publish` (`detail.via = 'catalog_auto'`; held nedenleri `held_<neden>`) |
| Bekleyen iş | `python -m catalog_build backlog --merchant aliexpress` |
| Neden yayınlanmadı? | `product.hold_reason` (aşağıdaki tablo) |

`held` nedenleri: `stale_source_offer` (kaynakta 2 gündür görülmedi; geri dönerse kendiliğinden
düzelir), `source_offer_inactive` / `source_offer_missing`, `no_price`, `no_image`,
`title_missing`, `offer_linked_elsewhere`, `offer_not_linkable` (yayın anında bağ kurulamadı),
`category_missing` (yalnızca `--require-category`). `draft` = henüz kapıya girmedi; `ready` = kapıdan
geçti, yayını bekliyor (ör. `foreign_not_approved`: ortam onayı yok, `held` DEĞİL).

**Başarısız adımı yeniden çalıştırma:** aynı `auto` komutu kaldığı yerden sürer (build/kategori
imleci, kapı durumu, yayın `ready`'den). Tek adım için eski komutlar geçerlidir
(`catalog_build build|gate|publish`, `classify parents`). Hatalı yayını geri almak:
`catalog_build unpublish --product-id N --confirm`; kategori yazımını geri almak:
`classify parents-undo --confirm`.

**Önkoşul (aramada görünürlük):** yayınlanan ürün metin aramasında yalnızca `merchant.is_active =
true` iken bulunur (en iyi teklif seçimi etkin mağaza ister). Hattı kurmadan önce
`SELECT slug, is_active FROM merchant WHERE slug = 'aliexpress'` doğrulanmalıdır (salt okunur).

### Runbook — Otomatik yayın disk eşiğinde durdu

**Belirti.** Sağlık kontrolünde `catalog-auto:freshness` önce UYARI verir ("bos disk N GiB < 70 GiB"),
36 saat sonra KRİTİK olur. `journalctl -u arilla-catalog-auto` her tetikte
`Skipped due to 'exec-condition'` ve `catalog-auto-guard: atlandi: bos disk N GB < 70 GB` gösterir.
ExecCondition atlaması hata sayılmaz, `job_run` yazmaz ve `OnFailure` alarmı üretmez. Bu yüzden
hattın durduğunu yalnızca bu kural gösterir.

**70 GiB eşiği düşürülmez.** Başlangıç eşiği 70 GiB, çalışma rezervi 40 GiB'tir (karar 0164;
`catalog-publish` ile aynı). Yayın WAL ve disk üretir (yaklaşık 8,5 KB/ürün). Eşik, besleme indirmesi
(20 GiB) ve yedek payıyla birlikte hesaplanmıştır. Çözüm diski boşaltmaktır.

**12 Kasım 2026 olayı.**
- Hat 10 Kasım 21:18 UTC'den sonra hiç çalışmadı. Boş disk 55–64 GiB arasındaydı.
- Nedeni: `backups/` altında 5 migration öncesi döküm vardı (45,5 GB). Hiçbirinin metadatası
  yoktu, bu yüzden 0187 politikası hiçbirini aday görmüyordu.
- Sabah beslemesi başarılı olsa bile (`OnSuccess`) guard atlıyordu. Akşam beslemesi `partial`
  bittiği için zaten tetiklemiyordu (karar 0184).

**Düzeltme.** Sıra önemlidir; her adım insan onaylıdır.
- Zamanlama: Besleme (06:30/18:30 UTC), yedek (01:20–02:05 UTC), gece hattı (02:30 UTC) ve
  doğrulama pencerelerinin dışında çalıştırın. Örneğin Pazartesi ve Salı dışındaki bir gün,
  09:30–12:00 UTC.
- Yük: Adımlar toplam yaklaşık 90 GB okur. SHA-256 hesapları ve tam veri okumaları 1 CPU'luk,
  ağsız konteynerde çalışır.

1. `pre_migrate_dumps.py report` ve `adopt` (önizleme; yazmaz). Her döküm için deploy günlüğü
   bulunmalı ve sonuç `success` olmalı.
2. `adopt --confirm`: metadata yazar (SHA-256 ve içindekiler). Dosya silmez.
3. Her döküm için `verify --file <ad> --full`. Silinecek her aday ve korunacak iki döküm tam
   okumadan geçmelidir.
4. `report`: beklenen sonuç, 3 ADAY ve 2 KORU.
5. `prune` (önizleme), ardından `prune --confirm`. Kilit alınır, her şey yeniden doğrulanır, silme
   kaydı `state/pre-migrate-prune.log`'a yazılır.

**Kanıt.** Hiçbir işi elle başlatmayın; hattın kendi tetiğini bekleyin.
1. `pre_migrate_dumps.py report`: 2 KORU, 0 ADAY. `state/pre-migrate-prune.log` dosyasında 3 silme
   satırı bulunmalı.
2. `df -BG --output=avail /opt/arilla`: değer 70G'den büyük olmalı. Guard ile aynı birimdir (GiB).
3. `sudo /opt/arilla/vps/bin/catalog-auto-guard; echo $?` komutu `0` döndürmeli. Bu betik yalnızca
   okur.
4. Bir sonraki tetikte `journalctl -u arilla-catalog-auto -n 20` çıktısında
   `Skipped due to 'exec-condition'` görünmemeli. Tetik, sabah beslemesi başarılıysa `OnSuccess`,
   değilse 12:15 UTC güvenlik ağıdır.
5. `job_run` tablosunda `job='catalog_auto'` için yeni bir kayıt oluşmalı ve `detail ? 'skipped'`
   false olmalı. `catalog_publish` sayaçları artmalı.
6. Sağlık kontrolünde `catalog-auto:freshness` OK olmalı. `catalog_build backlog` sonucunda `ready`
   ve `draft` sayıları azalmalı.

**Kalıcı risk.**
- 12 Kasım hesabı: üç eski döküm silinirse (26,1 GB = 24,4 GiB) boş alan yaklaşık 79 GiB olur.
  Bir sonraki migration'lı deploy ise yaklaşık 10 GB'lık yeni bir döküm bırakır ve boş alanı
  yeniden 70 GiB'in altına indirir.
- Sonuç: Her migration'lı deploy'dan sonra `report` → doğrulama → `prune --confirm` turu aynı gün
  yapılmalıdır. Aksi halde otomatik yayın yeniden durur ve bu kural UYARI verir.
- 14 Kasım güncellemesi (karar 0194): Bu tur artık başarılı migration deploy'unun sonunda otomatik
  yapılıyor. Elle tur yalnızca otomatik temizlik `UYARI` verdiğinde gerekir.

## Toplama koşusu otomatik aktarımı (karar 0228)

Yönetim panelinde kapanan Hepsiburada / Trendyol koşusu en geç ~2 dk içinde şu sırayla işlenir:
1. `feeds collect-merge`;
2. `catalog_build identity`;
3. `catalog_build auto` (TRY);
4. yeni ürünlerin BGE-M3 vektörü (`enrich.products`).

Vektörü üretimdeki `embed-query` servisi üretir.

```sh
sudo /opt/arilla/vps/bin/collection-import-timers preflight           # YALNIZ OKUR: ne yapılacak
sudo /opt/arilla/vps/bin/collection-import-timers install --confirm   # etkinleştir
sudo /opt/arilla/vps/bin/collection-import-timers status
sudo /opt/arilla/vps/bin/collection-import-timers disable             # durdur
```

İzleme:
- `job_run`'da `job = 'collection_import'` satırı tutulur; ayrıntı alanları `merged`,
  `published`, `publish_pending`, `embedded`, `embed_failed`. Her adımın kendi satırı da vardır
  (`hb_merge`, `catalog_auto`, ürün embedding).
- Birleştirme ya da yayın hatası `arilla-alert@` alarmı üretir. Vektör hatası alarm üretmez;
  30 dk sonra yeniden denenir.
- İlk vektör turunda canlı arama gecikmesi izlenir: web günlüğündeki `semantic_serving` olayında
  `embedMs` alanı ve ana sayfa p95. Bozulursa ortama `AUTO_IMPORT_EMBED_MODEL=` (boş) verilerek
  vektör adımı kapatılır.

## Bootstrap kataloğu (geçici, yalnızca yerel)

`docs/decisions/0027`. Admitad öncesi test kataloğu; Shopify `/products.json`
üzerinden, **yalnızca yerel veritabanına**. `collect.bootstrap` localhost
dışındaki bir `DATABASE_URL`'e yazmayı reddeder.

```bash
cd services/ingest
.venv/Scripts/python -m collect.bootstrap --manifest bootstrap/shopify_merchants.json --report rapor.json
.venv/Scripts/python -m resolve --limit 5000        # offer -> product
.venv/Scripts/python -m similarity --prices          # fiyat istatistikleri + özet onarımı (özet artık yazarken yenilenir, 0072)
.venv/Scripts/python -m enrich --kind image --limit 50   # JINA_API_KEY gerekir; küçük parti
.venv/Scripts/python -m similarity --edges
```

Rapor dosyası kaynak başına başlangıç, keşfedilen kayıt, yeni/güncellenen
offer, reddedilen kayıt, hata ve süreyi içerir. Tekrar çalıştırmak
idempotenttir (`(merchant_id, external_id)` upsert).

**Para birimi (0029, 0031).** `currency_verified = true` ve `currency = "TRY"`
taşımayan Shopify merchant'ı mağazaya istek atılmadan reddedilir
(`ingest_run`: `refused:currency_unverified`). Kanıt manifestin yanındaki `currency_provenance.json`
dosyasından okunur; dosyada olmayan mağaza reddedilir. Mağaza çekmeden yalnızca
merchant ayarını güncellemek: `--register-only`.

**Aktivasyon yok (0042).** Bootstrap yeni merchant'ı `is_active = false`
ekler, mevcut merchant'ın `is_active`'ine dokunmaz ve pasif merchant için
mağazaya istek atmaz (rapor: `inactive`). Aktivasyon ayrı, onaylı bir adımdır.
Para birimi doğrulanmış bir merchant'ın ayarı manifestten farklıysa kayıt
reddedilir (`refused`), satır değişmez. Toplama, ilk katalog isteğinden önce
robots.txt'i katı biçimde denetler.

**Barkod zenginleştirmesi (0034, 0036).** `collect.bootstrap` her mağazanın
toplamasından hemen sonra otomatik çalıştırır (`--skip-identifiers` ile kapanır;
hata toplamayı düşürmez, rapora yazılır). Bağımsız çalıştırma:
`python -m collect.identifiers --merchant <slug> [--force]`. Kapsam: yalnızca
birden fazla mağazada görülen markaların offer'ları. Kaynak: herkese açık
`/products/<handle>.js`, robots.txt'e tabi, sıralı, ≤ 0,5 istek/sn, yeniden deneme
yok, 401/403/429'da mağaza durur. Barkod varyant satırına (`offer_variant.gtin`)
yazılır; offer düzeyinde yalnızca tek ticari varyantsa. 7 gün içinde kontrol
edilen offer yeniden istenmez. Sonra `resolve`.

**Çakışma corpus'u (0029).** `bootstrap/overlap_merchants.json`: eşleştirmenin
doğru-pozitif tarafını ölçmek için 3 mağaza. Ölçüm: `python -m resolve.overlap_eval`.

**Tohum verisinden ayırma.** Geliştirme tohumu (`pnpm seed`) yalnızca yerel
veritabanına yazar. Merchant'ları `.example` alan adlıdır (RFC 2606, gerçek
mağaza olamaz). Bootstrap QA sırasında aramayı kirletmesin diye yerelde:
`UPDATE merchant SET is_active = FALSE WHERE domain LIKE '%.example';`
(geri almak: `TRUE`). Metin arama ölçümü (`node packages/core/scripts/search-eval.ts`)
kapsamı zaten bootstrap merchant'larıyla sınırlar.

**Nasıl ayırt edilir.** Şema değişmedi; işaret merchant üzerindedir:

```sql
-- bootstrap merchant'lari
SELECT id, slug, domain FROM merchant
 WHERE feed_config->>'bootstrap_source' = 'bootstrap_shopify';
-- bootstrap offer'lari
SELECT o.* FROM offer o JOIN merchant m ON m.id = o.merchant_id
 WHERE m.feed_config->>'bootstrap_source' = 'bootstrap_shopify';
-- YALNIZCA bootstrap offer'larina bagli urunler (baska kaynaktan offer'i
-- olan urun bootstrap sayilmaz)
SELECT p.id FROM product p
 WHERE EXISTS (SELECT 1 FROM offer o JOIN merchant m ON m.id = o.merchant_id
                WHERE o.product_id = p.id
                  AND m.feed_config->>'bootstrap_source' = 'bootstrap_shopify')
   AND NOT EXISTS (SELECT 1 FROM offer o JOIN merchant m ON m.id = o.merchant_id
                    WHERE o.product_id = p.id
                      AND m.feed_config->>'bootstrap_source' IS DISTINCT FROM 'bootstrap_shopify');
```

**Temizlik — hiçbir betik bunu otomatik çalıştırmaz.** İki yol:

1. **Yumuşak emeklilik (her ortamda geçerli).** `price_point` ve `click`
   append-only olduğu için (CLAUDE.md kural 4 ve 8) önce bu tercih edilir:
   `UPDATE merchant SET is_active = FALSE` ve bu merchant'ların offer'larında
   `is_active = FALSE`; ardından `public_find` / `discovery_slot` satırlarından
   bootstrap ürünleri çıkarılır. Yönetimden mağaza kapatmak özetleri aynı
   işlemde sıfırlar; elle SQL ile kapatıldıysa günlük onarım cron'u ya da
   `python -m similarity --prices` sıfırlar (karar 0072). Arama `m.is_active`
   ile zaten dışarıda bırakır.
2. **Tam silme (yalnızca hiçbir yere taşınmamış yerel veritabanı).** En temizi
   yerel veritabanını sıfırlamaktır: `docker compose -f infra/docker-compose.yml
   down -v`, ardından `pnpm db:migrate`, `pnpm db:bootstrap-role`, `pnpm seed`.
   Satır satır silmek gerekirse sahip rolüyle, tek transaction'da, şu sırayla
   (yukarıdaki kimlik sorgularıyla daraltılarak): `similarity_edge`,
   `product_price_stats`, `match_candidate`, `public_find`, `discovery_slot`,
   `click`, `product_view`, `saved_item`, `collection_item`, `alert`,
   `product_slug_history`, `price_point`, `offer` (varyant ve stok olayları
   cascade), `product`, `ingest_run`, `merchant`. `embedding` satırları
   `0014` trigger'ı ile düşer; sonra `pnpm db:orphans --check`.

## Rol değiştirme (yönetici / moderatör)

Karar 0039: rol arayüzden atanmaz; `app_user.role` tek kaynaktır ve yetenekler
koddaki sabit haritadan gelir (`packages/core/src/admin/capabilities.ts`).
Hesap önce normal girişle (Google/Apple) bir kez açılmış olmalıdır.

**Yerel geliştirme** - denetlenen, idempotent, geri alınabilir betik:

```bash
pnpm db:set-role -- --email kisi@ornek.com --role admin --reason "yerel test yöneticisi"
pnpm db:set-role -- --email kisi@ornek.com --role user  --reason "yetki geri alındı"
# e-posta yerine: --public-id <uuid>; başka bir yönetici adına: --actor-email <yönetici>
```

- Yalnızca yerel veritabanında çalışır (`DATABASE_URL_OWNER` localhost değilse durur).
- Rol zaten istenen değerse hiçbir şey yazmaz.
- `users.role_change` denetim satırını veritabanı tetikleyicisi
  (`app_user_role_change_audit`, 0039) aynı işlemde yazar; betik yalnızca aktörü
  ve gerekçeyi verir (`actor_role = 'cli'`). `/yonetim/denetim`'de "Rol
  değiştirildi" olarak görünür. Tetikleyici yoksa betik durur.
- Rol her istekte veritabanından okunur: açık oturum bir sonraki istekte yeni
  rolle değerlendirilir. Yönetim alanı ayrıca 7 gün / 24 saat yönetim
  oturumu kuralını uygular (karar 0361); süre dolunca site oturumu silinmez.

**Üretim** - betik bilerek çalışmaz. Onaylı bir işlemde, sahip rolüyle, tek
transaction'da elle. Denetim satırını tetikleyici yazar (karar 0050); elle
INSERT YAZILMAZ, yalnızca aktör ve gerekçe işleme verilir:

```sql
BEGIN;
SELECT set_config('arilla.audit_actor_user_id', '<işlemi yapan yöneticinin id''si ya da boş>', true),
       set_config('arilla.audit_actor_role', 'cli', true),
       set_config('arilla.audit_reason', '<gerekçe>', true);
UPDATE app_user SET role = 'admin'
 WHERE public_id = '<hesap kimliği>' AND role <> 'admin'
RETURNING id;                       -- tam olarak 1 satır dönmeli; dönmezse ROLLBACK
COMMIT;
```

Geri almak için aynı işlem `role = 'user'` ile. Ayar verilmeden yapılan rol
değişikliği de denetlenir (aktör boş, `actor_role = 'db'`, `after.dbRole` bağlanan
veritabanı rolü): `dbRole = 'arilla_app'` olan bir rol satırı uygulama rolünün
kötüye kullanıldığını gösterir, olay olarak ele alınır.

Yetkili hesap kendi hesabını `/hesap`'tan silemez; önce rolü bu yolla düşürülür.
Rolü düşürülmüş hesap silinince denetim satırları kalır, aktör bağlantısı boşalır.

## Yönetim ana makinesi (`ADMIN_HOST`, karar 0056)

`ADMIN_HOST` tanımsızken konsol bugünkü gibi `/yonetim`'dedir. Tanımlıyken
(ör. `admin.manicepte.com`) konsol, `/api/yonetim/*` ve yönetim yetenekleri
YALNIZCA o ana makinede çalışır; public sitedeki `/yonetim*` oraya 308 ile
gider, oradaki public yollar public siteye döner. Yönetim girişi orada yalnızca
Google'dır. Oturum çerezi host-only olduğu için yönetim oturumu public
oturumdan ayrıdır: geçişten sonra yöneticiler admin alan adında bir kez daha
giriş yapar.

Kod değişkensiz dağıtılabilir (etkisizdir). Açma sırası — sıra bozulursa
yönetim girişi kırılır, public site etkilenmez:

1. DNS: `admin` kaydı web'i gösterir (A kaydı + Caddyfile'a `admin.<alan>` site
   bloğu, aynı `reverse_proxy`).
2. Caddy `admin.<alan>` için sertifikayı almış olsun. `https://admin.<alan>/yonetim/giris` açılmalı (henüz yönlendirme yok).
3. Google Cloud Console → OAuth istemcisi → Authorized redirect URIs'e
   `https://admin.<alan>/giris/google/callback` ekle (eskisi KALIR).
4. Ortam: `ADMIN_HOST=admin.<alan>` yalnızca Production'a (preview'a değil),
   yeniden dağıt. Üretimde değer port/localhost içerirse ya da biçim bozuksa
   konsol hiçbir yerde açılmaz (fail-closed), public site çalışır.
5. Doğrula:
   - `curl -sI https://<alan>/yonetim` → `308`, `location: https://admin.<alan>/yonetim`
   - `curl -sI https://admin.<alan>/` → `307` → `/yonetim`
   - `curl -sI https://admin.<alan>/hakkinda` → `308` → `https://<alan>/hakkinda`
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://<alan>/api/yonetim/katalog-toplama` → `404`
   - Tarayıcıda admin alan adında Google ile giriş, bir konsol sayfası ve bir
     işlem (ör. kullanıcı arama).

Geri alma: `ADMIN_HOST`'u sil ve yeniden dağıt; konsol `/yonetim`'e döner.

## Acil oturum kapatma (ele geçirilmiş hesap)

Karar 0050. Üç yol, en hızlısından:

1. Yönetim paneli: `/yonetim/kullanicilar/<hesap>` → "Tüm oturumları kapat"
   (yalnızca yönetici, son 1 saatte giriş, gerekçe zorunlu, denetlenir).
2. Kullanıcının kendisi: `/hesap` → "Tüm cihazlardan çıkış yap".
3. Panel erişilemiyorsa ya da ele geçirilen bir YÖNETİCİ ise, sahip rolüyle:

```bash
pnpm db:revoke-sessions -- --public-id <uuid> --reason "<gerekçe>" --demote --confirm-remote
# --demote: rolü 'user'a düşürür (tetikleyiciyle denetlenir); --actor-email <yönetici> isteğe bağlı
```

Oturum silme, `sessions.revoke_all` satırı ve rol düşürme tek işlemdir. Ardından:
`/yonetim/denetim`'de son `users.role_change`, `security.access_denied` ve
`sessions.revoke_all` satırlarını incele; hesabın Google/Apple tarafında da
oturumlarının kapatılmasını iste. `SESSION_SECRET` döndürmek BÜTÜN kullanıcıları
çıkışa zorlar; yalnızca sır sızıntısında yapılır.

## Pazarlama e-postası kampanyaları

Karar 0048. Yönetim: `/yonetim/kampanyalar` (yalnızca yönetici).

**Açma (üretim).** Gerçek gönderim varsayılan olarak kapalıdır. Açmadan önce:
İYS kaydı ve rıza metninin hukuk onayı (`docs/kvkk.md`), sağlayıcıda gönderen
alan adı doğrulaması (SPF/DKIM/DMARC). Sonra üretim web ortamında
`MARKETING_EMAIL_FROM` ve `MARKETING_EMAIL_ENABLED=true` (teslim ucu VPS cron'unda
15 dakikada bir zaten çağrılır). Kapatmak için `MARKETING_EMAIL_ENABLED`
boşaltılır: sürmekte olan kampanya `sending`te bekler, ileti gitmez,
yönetim ekranı "gerçek gönderim kapalı" der.

**Test gönderimi.** Yalnızca gönderen yöneticinin kendi adresine (hesap
e-postası ya da doğrulanmış Google/Apple e-postası) veya
`MARKETING_TEST_RECIPIENTS` (virgülle ayrılmış) listesindeki adreslere gider;
saatte en fazla 10 (karar 0050). Başka adres reddedilir ve sayılmaz.

**İlerleme.** Gönderim partiler hâlinde: başlatma anında bir parti, sonra
VPS cron'u (`infra/vps/cron/crontab`) ile 15 dakikada bir parti (varsayılan 40 ileti).
Büyük liste için `MARKETING_EMAIL_BATCH_SIZE` artırılır (süre bütçesine
dikkat) ya da kampanya sayfasındaki "sonraki partiyi şimdi işle" kullanılır.
Yerelde cron yok; düğme ya da `curl -H "Authorization: Bearer $CRON_SECRET"
http://localhost:3000/api/cron/marketing-campaigns`.

**Durumlar.** "Sağlayıcıya verildi" = SMTP kabul etti; teslim, bounce ve
şikâyet henüz izlenmiyor. `unknown_outcome` = ileti verilirken süreç durdu ya
da bağlantı veri aktarımında koptu; çift ileti riskine karşı yeniden
denenmez. Kampanya `sending`te takılı kaldıysa önce ekrandaki son hata
koduna bakılır (`configuration_error`: SMTP/gönderen; `bulk_send_disabled`:
ortam kapısı).

## GA4: rızaya bağlı trafik ölçümü (karar 0087)

Kod hazır; üretimde etkinleştirme bu adımlarla ELLE yapılır. Kimlik veya
anahtar uydurulmaz, depoya yazılmaz.

**1. GA4 mülkü (analytics.google.com, Yönetici):**
- Mülk saat dilimi **Europe/Istanbul**, para birimi TRY.
- Web veri akışı → Measurement ID'yi (`G-…`) not et.
- Veri akışı → **Gelişmiş ölçüm KAPALI** (en azından: sayfa görüntüleme
  altındaki "tarayıcı geçmişi olaylarına göre sayfa değişiklikleri", kaydırma,
  giden tıklamalar, site içi arama, form etkileşimleri, video, dosya
  indirme). Kod yalnızca elle `page_view` gönderir; açık kalan otomatik olay
  arındırılmamış veri toplayabilir.
- Veri saklama: **2 ay**; Google sinyalleri: **kapalı**; reklam ürünü
  bağlantısı yok.

**2. Raporlama erişimi — servis hesabı anahtarı (karar 0088, 0281):**

Federe kimlik (Vercel OIDC → Google STS) kaldırıldı: bu ortamda OIDC belirteci
sağlayıcısı yoktur. Servis hesabı JSON anahtarı kullanılır (aşağıda 2b).
`GA4_WIF_AUDIENCE` tanımlanmaz; tanımlanırsa istek `identity_unavailable` ile
kapanır.

**2b. Özel anahtar kipi.**
Servis hesabı → JSON anahtar → `GA4_PRIVATE_KEY`. Yerel kopya silinir, yılda
bir döndürülür. `GA4_WIF_AUDIENCE` ile **birlikte tanımlanamaz** (ikisi de
"Geçersiz" görünür, istek atılmaz).

**3. Üretim web ortamı:**
- `GA4_MEASUREMENT_ID` = `G-…`
- `GA4_PROPERTY_ID` = mülk kimliği (yalnızca rakam)
- `GA4_CLIENT_EMAIL` = `manicepte-ga4-reporting@manicepte.iam.gserviceaccount.com`
- `GA4_PRIVATE_KEY` = servis hesabı özel anahtarı (gizli).
- `GA4_TEST_API_BASE_URL` **tanımlanmaz**.
- **Yeniden dağıt:** CSP ve yasal metinler derlemede üretilir.

**4. Doğrulama (dağıtım sonrası):**
- `/yonetim/ayarlar` → "Trafik ölçümü (GA4)": hepsi "Tanımlı", servis hesabı
  notunda "Kip: federe (anahtarsız)".
- Gizli pencerede site: banner yeniden çıkar; reddedince ağ sekmesinde
  `googletagmanager` isteği OLMAMALI. Yalnızca "Analitik"i açınca
  `gtag/js` yüklenir; GA4 DebugView'da `page_view` adresinde `?q=` yok.
- `/yonetim/trafik` 24–48 saat içinde veri gösterir. Hata kodları:

| Kod | Anlamı | Bakılacak yer |
|---|---|---|
| `identity_unavailable` | Federe kip seçilmiş ama OIDC sağlayıcısı yok | `GA4_WIF_AUDIENCE` tanımlıysa kaldırın, `GA4_PRIVATE_KEY` kullanın |
| `permission` | GA4 mülkü reddetti | Servis hesabı mülkte Görüntüleyici mi |

**Geri alma:** `GA4_MEASUREMENT_ID`'yi sil ve yeniden dağıt → betik, CSP
genişlemesi ve yasal metinlerdeki GA4 anışları birlikte kalkar. Raporlama
değişkenleri ayrı silinebilir. (belirteçler en geç 1 saatte düşer).

**Kota:** standart mülk; tam görünüm ~10 rapor (2 toplu istek), önbellek
6 saat/15 dk. Kalan saatlik/günlük token eşiğin altındaysa istek atılmaz
(`TRAFFIC_QUOTA_FLOOR`).

## Takip bağlantıları ve Umami (karar 0115)

**Takip bağlantıları** (`/yonetim/takip-baglantilari`) deploy gerektirmez: kayıt
veritabanında, yönlendirme Next.js'te, Redis önbelleği 60 sn (düzenleme ve kapatma
önbelleği hemen siler). Umami veya Redis kapalıyken de çalışır (Redis yoksa
veritabanından çözülür, sayaç yine artar).

- Env: `APP_URL` (zorunlu; hedefler yalnızca bu alan adı ve `www` eşi), isteğe bağlı
  `TRACKING_LINK_EXTRA_HOSTS` (yalnızca ManiCepte'nin kendi alan adları).
- İzleme: sayaç yazılamazsa günlükte `[takip-baglantisi] sayac yazilamadi <hata adı>`;
  yönlendirme etkilenmez.
- Geri alma: migration `0080` yalnızca ekler. Özelliği kapatmak için ilgili bağlantılar
  yönetimden kapatılır (404); kod geri alınırsa `/<slug>` yolları eski link-öneki
  davranışına (404) döner, tablolar kalır.

**Umami** (karar 0116, ziyaretçi analitiği). `analytics.manicepte.com` üzerinde çalışan Umami
v3.4.0 konteyneri depo dışıdır (`/opt/umami/compose.yml`); ona giden Caddy bloğu ve
`pg_hba.conf` kuralı ise depodadır. Dağıtım `infra/vps/Caddyfile` ve
`infra/vps/postgres/pg_hba.conf` dosyalarını VPS'e kopyalar; VPS'te elle yapılan değişiklik
ezilir, bu yüzden ikisi de yalnız depodan değiştirilir.

1. Caddy: `{$ARILLA_ANALYTICS_ADDRESS}` bloğu (varsayılan `analytics.<ARILLA_SITE_ADDRESS>`,
   `compose.env`'de ezilebilir) `umami:3000`'e gider. Umami konteyneri `arilla_public`
   ağına `umami` adıyla bağlı olmalıdır (Caddy de o ağdadır). Konteyner yoksa yalnız bu alan
   502 verir. Caddyfile değişince dağıtım caddy'yi kendisi yeniden oluşturur.
2. `pg_hba.conf`: Umami kuralı (`umami` veritabanı, yalnız `umami_app` rolü, özel adres
   blokları) artık depodadır (`infra/vps/postgres/pg_hba.conf`). Dağıtım dosyayı kopyalar
   ama postgres'i yeniden başlatmaz; kural değişikliğinden sonra bir kez elle yeniden yükle:
   `docker compose ... exec postgres psql -U arilla -d arilla -c 'select pg_reload_conf()'`.
   Doğrulama: `infra/vps/bin/check-pg-hba.py <pg_hba.conf> <data-alt-ağı> --database umami --users umami_app`.
3. Umami veritabanı Arilla'nın PostgreSQL kümesindeyse pgBackRest/WAL (karar 0110) onu da
   kapsar; ayrı bir Postgres kapsayıcısındaysa kapsam DIŞIDIR (ayrı `pg_dump` işi gerekir).
   `infra/vps/backup` yapılandırması ve `pg-restore-test` ile doğrula.
4. Umami `web` ağında değildir: `web` → Umami çağrısı (2. aşama) için ağ kuralı ve
   `UMAMI_API_KEY` (yalnızca `web.env`) gerekir.

## Umami analitiğini etkinleştirme (karar 0116)

Kod hazır; üretimde etkinleştirme bu adımlarla ELLE yapılır. Hiçbir anahtar depoya yazılmaz.
Umami kapalıyken (değişkenler boş) site ve kısa bağlantılar aynen çalışır; izleyici yüklenmez,
CSP genişlemez, `/yonetim/analitik` "yapılandırılmamış" der.

1. **Umami tarafı (arayüz):** web sitesi `manicepte.com` için ayrı bir kullanıcıyla API anahtarı
   üret (Settings > API keys; yalnız bir kez görünür). Anahtar kapsamı belgelenmediği için o
   kullanıcının yetkisini taşıdığı varsayılır: en az yetkili kullanıcı kullan. Web sitesi
   kimliğini (UUID) kopyala. Umami örneğinde `DISABLE_TELEMETRY=1` olduğunu doğrula
   (aksi halde Umami kendi anonim telemetri çağrısını yapar; yasal metindeki "başka kuruluşlara
   aktarılmaz" cümlesi buna bağlıdır).
2. **Derleme değişkenleri (GitHub depo değişkenleri, sır DEĞİL):** `UMAMI_BASE_URL`
   (`https://analytics.manicepte.com`), `UMAMI_WEBSITE_ID`, isteğe bağlı
   `UMAMI_TRACKER_SCRIPT_NAME`. CSP derlemede üretildiği için değişince yeniden derleme/dağıtım
   gerekir.
3. **Çalışma değişkenleri (`/opt/arilla/env/web.env`):** aynı üç değer + `UMAMI_API_KEY` (SIR;
   yalnızca bu dosyada, 0600). `web` konteyneri `analytics.manicepte.com`'a `egress` ağı
   üzerinden herkese açık adresiyle ulaşır; ek ağ kuralı gerekmez. İç ağdan ulaşım için Umami
   konteynerini `edge`'e bağlamak CANLI yapılandırmaya dokunur: ayrı, elle onaylı bir iş.
4. **Doğrulama (yayından sonra, test tarayıcısı, analitik rızası VER):**
   - Ağ sekmesinde `…/script.js` yüklenir ve yalnız `analytics.manicepte.com`'a istek gider;
     tarayıcıda yeni çerez / `localStorage` anahtarı oluşuyorsa `/cerez` ve `/gizlilik`
     metinleri güncellenmeden bırakılmaz (Umami belgesinde çerez davranışı doğrulanamadı).
   - Rızayı geri çek: yeni istek gitmez.
   - `/yonetim` sayfalarında betik yüklenmez (CSP ve yol süzgeci).
   - `?utm_source=test&utm_campaign=kontrol` ile gel: `/yonetim/analitik` "Kampanyalar"
     tablosunda `kontrol` görünmeli. Görünmüyorsa Umami `url`'deki `utm_*` değerlerini ayrı
     kaydetmiyor demektir (belgede doğrulanmadı); kampanya ekranları o zaman boş kalır ve
     bu bir hatadır, açıklama gerektirir.
   - `/yonetim/takip-baglantilari/<id>` kampanya paneli o bağlantının `campaign` değeriyle dolar.
5. **Hata izolasyonu denemesi:** Umami konteynerini durdurmadan `UMAMI_API_KEY`'i bozarak
   (yalnız staging) `/yonetim/analitik`'in "anahtar reddedildi" dediğini, ana sayfa ve
   `/<slug>` yönlendirmelerinin etkilenmediğini doğrula.
6. **Saklama:** Umami örneğinde veri saklama süresi sürüm belgesinde doğrulanamadı; hukukçu
   onayıyla süre belirlenip uygulanır (`docs/kvkk.md` satırı).

## Dağıtım

- `main` dalına birleşme **doğrudan VPS production'a** otomatik gider (ara staging aşaması yok).
  Bu yüzden migration içeren PR, birleşmeden ÖNCE "Staging doğrulaması" (karar 0148) ile
  doğrulanır; sonuç özeti PR'a yazılır.
- VPS yolu (karar 0109, faz 6): CI ✔ → GHCR imajı (`:<sha>`, digest ile) → `deploy.yml` → VPS'te
  `arilla-deploy` (migration yedeği + `migrate`, sağlık kapısı, **otomatik geri alma**). Aynı anda tek
  dağıtım. Elle onay isteniyorsa `vps-production` environment'ına *Required reviewers* eklenir; kod
  değişmez. Ayrıntı: "Otomatik dağıtım (faz 6)".
- Migration'lar geriye uyumlu yazılır: önce kolon eklenir, kod dağıtılır, sonra
  eski kolon kaldırılır. Tek adımda kolon silen migration reddedilir.
- Geri alma planı her dağıtımda hazır olur

## Olay yönetimi

Üretim kesintisinde: önce durumu kaydet, sonra düzelt, sonra `docs/decisions/`
altına ne olduğunu ve neyin değiştiğini yaz. Aynı hatanın ikinci kez olması
belge eksikliğidir.

## Maliyet takibi

Aylık gider kalemleri tek bir tabloda takip edilir: barındırma, veritabanı,
obje deposu, model çağrıları, e-posta, alan adı. Bu tablo proje belgesindeki
birim ekonomisi hesabını besler ve boş bırakılmaz.


## Konuşmalı keşif (`/sohbet`, karar 0074) — varsayılan kapalı

İstek yolunda Gemini çağırır (CLAUDE.md kural 1 istisna b). Ortam değişkenleri
(yalnızca sunucu): `CHAT_DISCOVERY_ENABLED=true` (yoksa özellik kapalı: ana sayfa
kutusu `/ara`ya gider, `/sohbet` 404), `CHAT_TURNS_PER_HOUR` (varsayılan 20, kullanıcı
başına), `GEMINI_API_KEY` (0059 ile ortak). Etkinleştirme sırası: 0054 migration
production'da uygulanır (`pnpm db:migrate`, `db:verify`) → kod dağıtılır → hukuk
onayı (docs/kvkk.md "Konuşmalı keşif") → bayrak açılır. Maliyet: `api_usage`
`operation = 'chat_turn'`. Saklama: 90 gün, `cleanup-auth` cron'u (`job_run.detail.conversations`).

**Görsel eki (karar 0078, 0091) — varsayılan kapalı.** `CHAT_IMAGE_ENABLED=true`
(`CHAT_DISCOVERY_ENABLED` de açık olmalı). Kapalıyken ana sayfa ve sohbet kutusunda
"+" görünmez, eski `/ara/gorsel` akışına düşülmez. Görselli mesaj metinle aynı
sohbet turu kotasından geçer (arama hakkı harcanmaz); ek migration yok (0057 yeter).
Etkinleştirme: hukuk onayı + aydınlatma/açık rıza metni (docs/kvkk.md "Yüklenen
görseller"), sonra bayrak. Production'da onay olmadan açılmaz.
Ön koşul (karar 0101): migration 0057 **ve 0063** production'da uygulanmış olmalı (0063 yoksa
rıza kaydı CHECK hatası verir ve görsel gönderimi `unavailable` döner); `/gizlilik` ve
`/kvkk-aydinlatma` sohbet eki için hukuk onaylı metinle güncellenmiş olmalı.

**Tanılama: "sohbet çalışmıyor" (salt okunur).** Sırayla bakılır:

1. Bayrak: `/sohbet` 404 ya da ana sayfa kutusu `/ara`ya gidiyorsa `CHAT_DISCOVERY_ENABLED`
   tam olarak `true` değildir (`GEMINI_API_KEY` tek başına sohbeti açmaz). Değer yazdırılmadan
   yalnızca varlığı: `docker compose exec web sh -c 'test "$CHAT_DISCOVERY_ENABLED" = true && echo on || echo off'`.
   Lansman kapısı (`PRODUCT_ACCESS`) de ayrıca denetlenir.
2. Konteyner günlüğü: sağlayıcı hatasında tek satır yazılır, ör.
   `[sohbet] model provider_error code=client_error http=400 model=gemini-3.1-flash-lite attempts=1 detail=INVALID_ARGUMENT ...`.
   `docker compose logs --since 30m web | grep '\[sohbet\]'`. Anahtar, istem ve kullanıcı metni asla yazılmaz.
3. Veritabanı: `SELECT occurred_at, error_class, http_status, model_version, error_summary FROM ai_error_event WHERE surface = 'chat' ORDER BY occurred_at DESC LIMIT 20;`
   ve `SELECT operation, model_version, count(*) FROM api_usage WHERE operation = 'chat_turn' AND created_at > now() - interval '1 day' GROUP BY 1, 2;`
   (satır yoksa model hiç çağrılmamıştır: bayrak, oturum, kota ya da günlük tavan).

### Sohbette ürün linki (karar 0090) — varsayılan kapalı

`CHAT_LINK_ENABLED=true` (ayrıca `CHAT_DISCOVERY_ENABLED=true` ister) sohbetteki linki mevcut link kuyruğuna verir; modele gitmez. Önkoşul: link worker'ı üretimde çalışıyor olmalı ("Link worker" bölümü; yoksa istekler 2 dk sonra 'worker yanıt vermedi' olur). `CHAT_LINK_INTERPRET_ENABLED=true` (ayrıca `CHAT_LINK_ENABLED`) deterministik ayrıştırmanın çözemediği tercih metni için tek Gemini çağrısı yapar; `api_usage` `chat_turn`, mevcut günlük/saatlik tavanlar. `/ara/link` ve `LINK_SEARCH_PUBLIC` bu bayraklardan bağımsızdır. Kademe: iç ekip → küçük kitle → herkes; izle: kuyruk uzunluğu, `error_code` dağılımı, Jina maliyeti. Geri alma: bayrakları kapat (migration yok).

## Veri zekâsı bayrakları (karar 0103)

Hepsi varsayılan **kapalı**; hukuki onay olmadan açılmaz.

| Değişken | Etki |
| --- | --- |
| `DATA_INTELLIGENCE_BUILD_ENABLED=true` | Rızalı olaylardan veri seti üretimi (`/yonetim/veri-zekasi`) |
| `DATA_INTELLIGENCE_EXPORT_ENABLED=true` | Dahili dışa aktarım (üretim bayrağı da açık olmalı) |
| `DATA_INTELLIGENCE_CLEARED_SOURCES=user_activity_event` | Hukuken onaylanmış kaynaklar; boş = hiçbiri |

### İnternet ürün araması (karar 0102) — varsayılan kapalı

`WEB_SEARCH_ENABLED=true` + `GEMINI_API_KEY` iken `/ara` (ve açıkken `/ara/link`) sonuç sayfası, katalog aramasıyla paralel olarak Gemini Google Search grounding + URL Context çağırır ve sonuçları katalog sonuçlarının altında akıtır. **Production'da ayrıca `WEB_SEARCH_LEGAL_APPROVED=true` gerekir**; ikisi de hukuki onaydan sonra üretim ortamında elle açılır. Migration gerekmez. Sonuçlar önbelleğe alınmaz ve izlenmez (Google şartları); bağlantılar doğrudan mağazaya gider.

Sınırlar: günlük 300 sağlayıcı denemesi (`web_search` bütçesi), kişi başına saatte 8 / günde 30, Redis yoksa model çağrılmaz. Sonuçlar kataloga yazılmaz. Geri alma: bayrakları kapat (migration gerekmez; `/git/web/*` 404 verir).

İzleme:

```sql
SELECT count(*), sum(cost_micros) FROM api_usage
 WHERE operation = 'web_search_grounded'
   AND created_at >= (now() AT TIME ZONE 'Europe/Istanbul')::date AT TIME ZONE 'Europe/Istanbul';
SELECT operation, count(*), sum(units) AS units, sum(cost_micros) FROM api_usage
 WHERE operation LIKE 'web_search%' AND created_at >= now() - interval '7 days' GROUP BY 1;
```

Maliyet: token satırı (`web_search_grounded`) ve Google arama sorgusu satırı (`web_search_grounding_queries`, liste fiyatı; ayda 5.000 ücretsiz kontenjan düşülmez) ayrıdır; `LLM_COST_TRY_PER_USD` tanımlı olmalı.

**Gerçek API dumanı (karar 0102):** `WEB_SEARCH_SMOKE=1 GEMINI_API_KEY=<anahtar> pnpm --filter @arilla/core web-search:smoke [1-3]` en fazla 3 sabit örnek sorgu çalıştırır (veritabanı/Redis yok, anahtar yazdırılmaz); atıf/URL Context/search_suggestions alanlarını, doğrulanan sonuçları ve tahmini maliyeti özetler. Anahtarı komut satırına yazmak yerine oturumda `read -s` ile ortama alın.

### Sorgu yazım düzeltme (karar 0172) — varsayılan `off`

`QUERY_NORMALIZATION_MODE` = `off` | `shadow` | `on`. Değer **`/opt/arilla/env/web.env`**
dosyasındadır (`compose.env` yalnız imaj etiketi ve digest taşır; web konteynerine geçmez). Model ya da dış
çağrı yoktur; üretim veritabanına yazmaz (yalnız `category`, `brand`, `lexicon` okur, 30 dk önbellek).

- **`shadow`:** arama sonucu ve gecikme değişmez; normalizasyon isteği beklemeden arka planda hesaplanır.
  Süreç başına her 200 aramada bir satır loglanır (sorgu metni yok):
  `[normalize] mode=shadow window=200 triggered=… corrections=… brand=… ambiguous=… applied=… errors=…
  timeouts=… p95ms=… version=…`. Tetiklenme oranı = `triggered / window`.
- **Açma (bakım penceresi, deploy kilidi ve katalog yayını yokken):**

  ```
  sudo cp -p /opt/arilla/env/web.env /opt/arilla/env/web.env.bak
  sudo sh -c 'grep -q "^QUERY_NORMALIZATION_MODE=" /opt/arilla/env/web.env     && sed -i "s/^QUERY_NORMALIZATION_MODE=.*/QUERY_NORMALIZATION_MODE=shadow/" /opt/arilla/env/web.env     || echo "QUERY_NORMALIZATION_MODE=shadow" >> /opt/arilla/env/web.env'
  sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d web
  ```

  Yalnız `web` yeniden oluşturulur; yeni imaj derlenmez, `worker`/`feeds`/`cron` etkilenmez.
- **Doğrulama:** `curl -fsS https://manicepte.com/api/health`; `docker compose … exec web printenv
  QUERY_NORMALIZATION_MODE` → `shadow`; yönetim > Ayarlar'da "Sorgu yazım düzeltme: shadow";
  `docker compose … logs web | grep "\[normalize\]"` (200 aramadan sonra ilk satır).
- **Geri alma:** `web.env.bak`'ı geri kopyala, `up -d web`, sağlık kontrolü. `on` ayrı onay gerektirir.

### Anlık IntentV2 niyeti (karar 0171 Faz 2) — varsayılan `off`

`QUERY_INTENT_V2` = `off` | `shadow` | `on`, **`/opt/arilla/env/web.env`**. Yalnızca `GEMINI_REALTIME_ENABLED=true`
(karar 0062; hukuki koşulları orada) ve `GEMINI_API_KEY` varken etkindir; etkinken v1 anlık yorum çağrısı
yapılmaz. Aynı günlük tavan (2.000), kişi başı kota, tek-uçuş kilidi ve `api_usage` operasyonu
(`query_interpretation_realtime`). Migration yok.

- **Açma:** `web.env` yedeği; iki satırı yaz (`GEMINI_REALTIME_ENABLED=true`, `QUERY_INTENT_V2=on`);
  `sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d web`.
- **Doğrulama:** `/api/health`; `exec web printenv QUERY_INTENT_V2`; `logs web | grep "\[intent-v2\]"` (yalnız hata kodları);
  `api_usage` içinde `operation = query_interpretation_realtime` günlük sayısı.
- **Geri alma:** `QUERY_INTENT_V2=off` (ya da yedeği geri kopyala) + `up -d web`. Arama bugünkü
  deterministik yola döner; saklanan yorumlar zararsızdır (farklı `taxonomy_hash`).

### AliExpress görsel varyantları (karar 0167) — varsayılan kapalı

`IMAGE_VARIANTS_ALIEXPRESS_ENABLED=true` (yalnızca sunucu; `compose.env`). Kapalıyken AliExpress
görselleri katalogdaki orijinal URL'den yüklenir (bugünkü davranış); Hepsiburada varyantları
(karar 0166) bu bayraktan bağımsızdır. Açıkken `/ara`, `/sohbet` kartları ve ürün galerisi AliExpress
CDN'inin küçültülmüş dosyalarını (`…_{N}x{N}.jpg`, N ∈ 220/300/350/480/640/720/960/1200) `srcset` ile kullanır.

- **Açma/kapama:** `compose.env` değişir, yalnızca `web` konteyneri yeniden oluşturulur
  (`docker compose … up -d web`); **yeni imaj derlenmez**. Değer süreç başında okunur; çalışan
  süreçte anlık geçiş yoktur. Doğrulama: yönetim > Ayarlar'da "AliExpress görsel varyantları: Açık".
- **Doğrulama (açtıktan sonra):** örnek bir `/ara` sonucunda `<img srcset>` `_480x480.jpg` benzeri
  adresler içerir; tarayıcı Network sekmesinde kart başına ~10–35 KB (önceden 40–250 KB). Fallback:
  Network'te varyant isteğini engelleyince görsel orijinal URL'den yüklenir.
- **Sorun halinde:** bayrağı boşalt + `web`'i yeniden oluştur. Veri ve URL değişmediği için başka
  geri alma adımı yoktur.
- Admitad/AliExpress program şartlarının görsel kullanımı hukuken gözden geçirilmeden üretimde
  açılmaz (karar 0167 "Riskler").

### Veritabanı bağlantısı: pooler modu (EMAXCONNSESSION)

Üretimde `DATABASE_URL` aynı sunucudaki PostgreSQL'e doğrudan bağlanır (uzun ömürlü süreç, `DATABASE_POOL_MAX`); pooler yoktur. Uygulama başına varsayılan havuz 3 bağlantıdır (`DATABASE_POOL_MAX`).

## E-posta + şifre girişi (karar 0150)

**İşlemsel e-posta şablonları (karar 0151):** altı şablon kodda durur; Resend panelinde ayrıca şablon
oluşturmak gerekmez (Resend yalnızca SMTP rölesi). Gönderen `EMAIL_FROM` (örn.
`ManiCepte <team@manicepte.com>`), yanıt adresi isteğe bağlı `EMAIL_REPLY_TO` (boşsa `EMAIL_FROM`
adresi). `team@manicepte.com`un Resend'te doğrulanmış alan adından gönderildiğini ve gelen kutusunun
izlendiğini doğrulayın: şifre değişikliği e-postası "yanıtlayarak bildir" der.

Google/Apple girişi aynen çalışır; e-posta + şifre üçüncü seçenektir ve yalnızca
yapılandırma hazırsa görünür (`authProviderAvailability().email`).

**Ön koşullar (üretim, elle):**

1. **Migration 0101** (`password_credential`, `email_credential_token`): önce staging, sonra
   üretimde `pnpm db:migrate`. Yalnızca ekleme; geri alma migration başlığında.
   main'e push otomatik dağıtır; `arilla-deploy` migration'ı kod dağıtımından ÖNCE uygular.
2. **Ortam:** yeni değişken yok. `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`+`SMTP_PASS`,
   `EMAIL_FROM`, `APP_URL`, `SESSION_SECRET`, `REDIS_URL` tanımlı olmalı (hepsi zaten
   `REQUIRED_PRODUCTION`). Çalışma ortamı Node ≥ 24.7 (imaj Node 24 kullanır).
3. **Gönderen alan adı DNS'i:** `EMAIL_FROM` alan adı için SPF + DKIM + DMARC. Bunlar yoksa
   doğrulama e-postaları gereksiz klasörüne düşer ya da reddedilir; kayıt akışı
   "çalışıyor ama kimse hesap açamıyor" gibi görünür. İşlemsel iletiler pazarlama
   gönderen adresinden (`MARKETING_EMAIL_FROM`) ayrı kalır.
4. **Doğrulama:** üretimde bir test adresiyle kayıt → e-posta gelişi → onay → giriş →
   şifre sıfırlama → eski oturumun kapanması elle denenir; ardından aynı adresle
   Google ile giriş yapılabildiği (hesap tekrarı olmadığı) kontrol edilir.

**Dağıtım sırası (merge sonrası).**

- **VPS (`deploy.yml`):** push main → ci → build-push → deploy. `arilla-deploy` bekleyen
  migration'ı (0101) `pg_dump` yedeğinden sonra, `web` yeniden oluşturulmadan ÖNCE uygular ve
  `verify-schema` çalıştırır; başarısızlıkta otomatik geri alır. Ek adım gerekmez.
E-posta seçeneği `SMTP_HOST`/`EMAIL_FROM` tanımlanana kadar görünmez; kod ve
şema canlıya çıksa bile özellik açılmaz. Node sürümü 24 olmalı; değilse
`crypto.argon2` yoktur ve seçenek kendiliğinden gizli kalır.

**Kapatma:** `SMTP_HOST` boşaltılırsa seçenek giriş ekranından kaybolur ve eylemler
"kullanılamıyor" döner; mevcut oturumlar ve Google/Apple etkilenmez. Tabloları silmek
gerekmez.

**İzleme:** başarısız teslimler `[giris] ... email delivery failed: <kod>` olarak loglanır
(adres ve bağlantı loglanmaz). `rate limit unavailable` Redis erişilemezliğini gösterir;
giriş/kayıt bu durumda KAPALI kalır (fail-closed).

## Dinamik kategori motoru (karar 0154) — varsayılan kapalı

Trendyol'dan eklenen kategorilerle AliExpress ürünlerini inceltir. Hiçbir kapsam etkin değildir.

```
python -m classify compare --n 5000 --mode random --seed 1 --tsv out.tsv   # salt okunur
python -m classify scope list
python -m classify scope set <kategori-yolu> apply --by <ad> --reason "<15-200 karakter>" --confirm
python -m classify products --dynamic ...      # yalnızca etkin kapsam varsa motor devreye girer
```

- Etkinleştirmeden önce kapsam başına ≥300 insan etiketi ve Wilson alt sınırı ≥0,80 gerekir.
- Geri alma: `scope set <yol> off ... --confirm`, ardından `--dynamic --owned-only` ile yeniden sınıflandır.
- Üretimde önce `compare` ile örnek incele; toplu çalıştırma ayrı onay gerektirir.

## Hibrit kategori önerisi (karar 0155) — yalnızca öneri, hiçbir şey yazmaz

`services/ingest/classify/suggest/`: V5 + dinamik motor + e5-small ONNX INT8. Ürün kategorisini,
`classifier_scope`'u ya da herhangi bir tabloyu **değiştirmez**; çıktı yerel dosyadır
(`suggestions.jsonl`, `run.json`, `state.sqlite`, `index.npz`).

```
pip install -e ".[suggest]"                        # numpy, onnxruntime, tokenizers, psutil
python -m classify suggest model build --out MODEL_DIR   # gelistirici: ek `.[model-build]`, ag ister
python -m classify suggest model verify --model-dir MODEL_DIR
python -m classify suggest run --out OUT --model-dir MODEL_DIR --merchant aliexpress \
    --threads 2 --max-rss-mb 1500 --max-seconds 3600 [--max-products N] [--sleep-ms 50]
python -m classify suggest run ... --tsv F.tsv --categories-csv C.csv --plan PLAN.csv   # veritabansiz
python -m classify suggest export --out OUT --dest oneriler.csv [--format json] [--top 3]
```

- Aynı komut kaldığı yerden sürer; model/ağaç/kural sürümü değişirse devam reddedilir (`--restart`).
- Veritabanı bağlantısı `read_only`; `DATABASE_URL` uygulama rolü yeterlidir.
- Çıktı durumları: `guclu` (kural + anlamsal aynı dalda), `orta`, `inceleme` (kanıt yetersiz).

Ölçüm (yerel geliştirme makinesi, 4 iş parçacığı; VPS'te ölçülmedi): 4.987 başlıkta 2 iş parçacığı
79,5 ürün/sn, 4 iş parçacığı 95,4 ürün/sn; tepe RSS ~650 MB; model süresi toplamın ~%99'u.
2,77 M ürün için: 2 iş parçacığında ~9,7 saat, 4 iş parçacığında ~8,1 saat (tekrar eden
başlıklar atlandığı için daha az olabilir).

Üretimde pilot öncesi kalanlar: (1) ingest imajına `.[suggest]` bağımlılıkları + doğrulanmış model
dizini (imaj içine ya da salt okunur bağlama; çalışma zamanında indirme yok) ve trivy; (2) VPS'te
pilot (50 k ürün, `--threads 2`, gece penceresi) ile süre/RAM ölçümü; (3) ürün başına öneriyi
saklayacak tablo ve yönetim inceleme kuyruğu (migration, ayrı karar); (4) AI etiketlerinden
bağımsız ≥300 insan etiketi ve Wilson ≥0,80 olmadan hiçbir otomatik atama yok (karar 0139 §7).

### İki aşamalı kategori sonucu (karar 0157) — yalnızca dosya, hiçbir şey yazmaz

Hibrit koşunun (`suggest run`) çıktısını kaynak üst eşlemesiyle (`classify/data/source_parent_map.tsv`)
birleştirip ürün başına tek karar üretir. Model yüklemez, veritabanına bağlanmaz; hibrit koşu sürerken
güvenle çalışır (kontrol noktasına kadar okur, aşan parçayı yazmaz). Tekrar çalıştırma biten parçaları atlar.

```
python -m classify suggest finalize --run RUN_DIR --tsv urunler.tsv --categories-csv cat.csv     --current mevcut.tsv --dest SONUC_DIR [--shard 100000]
```

- `urunler.tsv`: `id<TAB>baslik<TAB>kaynak_yolu`, kimlik sırasıyla (hibrit koşunun girdisi).
- `mevcut.tsv`: `id<TAB>category_id` (korunur).
- Çıktı: `parca_NNNNN.tsv` (ürün başına karar), `kaynak_eslesme.csv` (275 kaynak yolu: kimlik,
  tam yol, gerekçe, ürün sayısı), `state.json` (sürümler, parça sayaçları, özet).
- `seviye`: `alt` | `ust` | `belirsiz` | `korunan`. Yazmaya en yakın olan `kaynak_ust_yolu`dur.
  Alt kategori AI ölçümünde ~%56 yanlış (insan etiketi yok).

## Kaynak üst kategorisi yazımı (karar 0161) — açık onayla, yalnızca üst kategori

`source_parent_map.tsv` içindeki `yuksek` satırlar (202 / 275 kaynak yolu) kategorisiz ürünlere
**üst kategori** olarak yazılır. Alt kategori yazılmaz. `inceleme` (63), `eslesmedi` (10), haritada
olmayan ve kaynak yolu olmayan ürünler kategorisiz kalır (sayılır, yazılmaz). Yalnızca
`category_id IS NULL` olan ürüne yazılır; mevcut değer (insan, besleme, V5) ezilmez.

```
python -m classify parents-report --merchant aliexpress                  # YALNIZCA OKUR
python -m classify parents --confirm --merchant aliexpress --batch 2000 --max-batches 20
python -m classify parents --confirm --merchant aliexpress --sleep-ms 200 --max-seconds 5400
python -m classify parents-undo --confirm --max-batches 20               # yalnızca bu işin yazdığı
python -m classify status                                                # sürüm 50 / merchant:aliexpress
```

- `parents-report` salt okunur oturumda (`PGOPTIONS="-c default_transaction_read_only=on
  -c statement_timeout=120000"`) çalıştırılır; iki gruplama sorgusu, tablo taraması yok.
- Parti başına tek kısa işlem; WAL geri basıncı (karar 0134) `products` ile aynı bayraklarla
  (`--wal-target-mb` ...). Çıkış kodu 3 = WAL nedeniyle durdu, 4 = güvenlik kontrolü (catalog_build
  çalışıyor, zaten çalışıyor, kilit zaman aşımı); kontrol noktası korunur, aynı komut sürer.
- `catalog_build` oturumu varken başlamaz. FeedSync/yedekleme penceresiyle çakıştırma.
- Kural sürümü `50` (V5=5, dinamik=6'dan ayrı); iz: `product_classification` (`rule_version = 50`,
  `detail = 'source_parent'`, `wrote_category = TRUE`). Kontrol noktası ürün kimliğiyle olduğundan
  sonradan gelen ürünler **aynı komutla** kapsanır. Zamanlayıcıya eklenmedi (bilinçli, ayrı karar);
  inceleme yolundaki ürünler imlecin gerisinde kalır, `--rescan` yeniden tarar.
- `products` (V5) koşuları ve `--owned-only` bu işin yazdığı kategoriye dokunmaz.
- Geri alma: `parents-undo --confirm` (yalnızca bu işin yazdığı ve üründe hâlâ aynı değeri taşıyan
  satırlar; iz `source_parent_undone` olur). Elle: `UPDATE product p SET category_id = NULL FROM
  product_classification pc WHERE pc.product_id = p.id AND pc.rule_version = 50 AND pc.wrote_category
  AND p.category_id = pc.category_id`.
- Kapsam notu: hedef düğümlerin çoğu `is_discoverable = FALSE` (karar 0153): ürünler arama
  ve kategori süzgecinde görünür, sitemap/keşfet/trend yüzeylerine girmez. Açmak ayrı karar.
  `lexicon --apply` bu yazımdan sonra da ayrı karardır (sözlük V5 yollarına bakar).

### Yeni fiyat bantları (karar 0165): haritayı genişlettikten sonra `--rescan`

Harita 403 kaynak yoluna çıktı (304 `yuksek`, 83 `inceleme`, 16 `eslesmedi`). Dağıtımdan sonra, eski
haritayla taranıp `unknown` sayılan ürünler imlecin gerisinde kaldığı için **bir kez** yeniden taranır:

```
python -m classify parents-report --merchant aliexpress           # YALNIZCA OKUR; `unknown` ~0'a inmeli
python -m classify parents --confirm --merchant aliexpress --rescan --batch 2000 --max-batches 20
python -m classify parents --confirm --merchant aliexpress --sleep-ms 200 --max-seconds 5400
```

- `--rescan` imleci sıfırlar; yazma kuralı aynıdır (yalnızca `category_id IS NULL`, mevcut değer ezilmez),
  bu yüzden tekrar çalıştırmak güvenlidir. İlk komut 20 partilik pilottur; sonra imleç kaldığı yerden sürer.
- Büyük bir tarama olduğu için catalog_build/FeedSync/yedek pencereleriyle ve `catalog_build auto`
  koşusuyla (kilit 4133201) çakıştırma; WAL geri basıncı ve çıkış kodları yukarıdaki gibi.
- `suggest finalize` koşusu varsa harita sürümü değiştiği için yeni haritayla baştan başlatılır.

## Ürün metin embedding'i (karar 0177) — zamanlayıcısız, elle ve onayla

`python -m enrich.products` ürün başına tek `jina-embeddings-v3` vektörü yazar
(`product_text_embedding`, migration 0105, `halfvec(768)`). Arama henüz okumaz; bu adım yalnızca
veriyi hazırlar. systemd zamanlayıcısı **yoktur**; P1 pilotu ve sonraki kademeler elle açılır.

```bash
# 1) Kuru çalışma: API yok, yazım yok, iş kaydı yok. Token tahmini ve kopyalanacak metin sayısı.
python -m enrich.products --ids-file /tmp/p1_ids.txt
# 2) Gerçek koşu: --max-tokens ZORUNLU (sınırsız ücretli çağrı yok).
python -m enrich.products --ids-file /tmp/p1_ids.txt --execute --max-tokens 1000000
# Tüm katalog kademesi (kimlik aralığı + tavan); yarıda kalırsa aynı komut kaldığı yerden sürer.
python -m enrich.products --after-id 0 --until-id 2000000 --execute --max-tokens 50000000
```

- **Ön koşullar:** migration 0105 uygulanmış; `JINA_API_KEY` ve
  `EMBEDDING_COST_MICROS_PER_1K_TOKENS` (TRY mikro / 1 bin token; $0,050 / 1 M token için kur × 50)
  tanımlı. `JINA_TOKENS_PER_MINUTE` varsayılanı 80.000; ücretli katman 2 M TPM'ye izin verir.
- **Ne işlenir:** yayındaki (`published`) ve teklifi olan (`offer_count + foreign_offer_count > 0`)
  ürünlerden vektörü olmayan, başlığı/markası değişen ya da eski `text_version`'lı olanlar.
  `--include-offerless` teklifsizleri de alır. Değişmeyen ürün okunmaz ve yazılmaz.
- **Maliyeti azaltanlar:** kanonik metin aynı kalan kaynak değişikliği yalnız `source_hash`'i
  günceller; aynı metin başka üründe varsa vektör veritabanında kopyalanır (API yok).
- **Sonuç (karar 0174):** `job_run.job = enrich_products`, `detail.outcome`:
  `completed` (gerekçe `token_budget_reached` / `limit_reached` olabilir), `no_input`/`up_to_date`,
  `partial` (`item_errors`, `wal_backpressure`, `interrupted`, `provider_errors`),
  `failed`/`provider_errors` (hiçbir şey yazılmadan ardışık 3 sağlayıcı hatası), `skipped_locked`
  (danışma kilidi 177000001, çıkış 75). Devam noktası `detail.resume_after` ve çıktıda
  `--after-id` olarak yazılır.
- **WAL:** her yazım öncesi `WalGovernor` (karar 0134). Tüm katalog yüklemesini catalog_build,
  FeedSync ve yedek pencereleriyle çakıştırma.
- **Disk:** yerelde ölçülen satır başına ~2,2 KB (yığın + özet indeksi; HNSW hariç). 12,3 M ürün
  ≈ 27 GB + HNSW. HNSW indeksi yükleme bittikten sonra ayrı `kind: concurrent` migration ile kurulur.
- **P1 alt kümesi:** kimlik listesi salt okunur SQL ile hazırlanır (ör. bir kategoride başlık
  anahtar sözcüğü + katmanlı örnek); dosya satır başına bir kimliktir, `#` yorumdur.
- **Model seçimi (karar 0180):** `--model` ya da `ENRICH_PRODUCT_TEXT_MODEL`; boşsa kayıt
  defterinin varsayılanı (`jina-embeddings-v3`). Farklı boyutlu/`pilot`/`disabled` model çıkış 2
  ile reddedilir; programatik çağrıda `failed/incompatible_index`, hiçbir satır yazılmaz.
  `detail` artık `provider`, `embed_ms_p50/p95`, `items_per_s` taşır.

### Embedding kapsamı ve yerel model pilotu (karar 0180)

```bash
# Salt okunur: model başına kapsanan / uygun ürün (JSON, yalnız sayı).
python -m enrich.coverage
# Yerel CPU pilotu: hiçbir şey yazmaz, ağ çağrısı yok; --from-db yalnız YEREL veritabanı.
pip install -e ".[suggest]"
python -m enrich.pilot --model e5-small-int8-0bcc8ca76950 --model-dir DIR \
    --texts-file ornek.txt --threads 2 --batch-size 64
```

### Kendi çıkarım servisi ve etkinleştirme kapısı (karar 0182)

- `provider: remote_http` modeller OpenAI uyumlu `POST {EMBED_<AD>_URL}/v1/embeddings` çağırır
  (TEI/Infinity/vLLM). Adres ortam değişkeninden, isteğe bağlı anahtar `EMBED_<AD>_TOKEN`'dan.
  Düz HTTP yalnız Docker servis adı/loopback/özel IP'ye; diğerleri HTTPS. Bağlantı 5 sn, okuma
  60 sn, en fazla 4 deneme (429/5xx/ağ), bekleme ≤30 sn; diğer 4xx kalıcı.
- Sunucu farklı `model` bildirirse ya da boyut/norm tutmazsa parti yazılmaz.
- Bugün hiçbir `remote_http` model etkin değil (`qwen3-embedding-0.6b-97b0c614` `disabled`);
  üretimde servis yok, ortam değişkeni tanımlanmaz.
- `enrich.index activate`, kayıtta `online_query=false` olan modeli reddeder (TS o modelle sorgu
  vektörü üretemez; etkinleştirme anlamsal aramayı sessizce kapatırdı).

Model dizini `classify suggest model build` ile üretilir ve SHA-256 ile doğrulanır (karar 0155).
Yerel model `enrich.products --model <id> --model-dir DIR --execute` ile kendi tablosuna
(`product_text_embedding_d384`) yazar; `pilot` durumundaki model yalnız yerel veritabanında çalışır.

### BGE-M3 vektörlerini kalıcı tabloya alma (karar 0195) — insan onayı gerekir

Kapsam: `enrich.offline_embed` kontrol noktalarını `product_text_embedding_d1024` tablosuna alır.
Embedding üretmez, model çağırmaz, `embedding_index` satırı ya da HNSW kurmaz, anlamsal aramayı AÇMAZ.
Ön koşul: migration 0114 uygulanmış (deploy hattı). Üretimde ilk çalıştırma ayrı, insan onaylı bir
operasyondur; **onay olmadan `--allow-remote` kullanılmaz.**

1. **Kontrol (salt okunur, her yerde güvenli):**
   `python -m enrich.vector_import plan --ckpt <dizin> --model bge-m3-5617a9f6`
   Beklenen: `incompatible` yok; `stale`/`missing` sıfır ya da açıklanabilir. Veritabanına yazmaz.
2. **Ön denetim (elle):** KVM 4 disk tabanı (`df`, yedek/WAL arşiv gecikmesi; tahmini ek alan
   ≈2,7 KB/satır + WAL ≈3,1 KB/satır), sessiz pencere (yedek/gece besleme dışı), `STOP` dosyası yok.
3. **Çalıştırma (onaydan sonra):**
   `python -m enrich.vector_import run --ckpt <dizin> --model bge-m3-5617a9f6 --execute
   --allow-remote --batch 250 --sleep-ms 20` (gerekirse `--max-rows` ile önce küçük bir dilim).
   WAL geri basıncı koşuyu kendisi durdurur (`partial / wal_backpressure`); tekrar çalıştırmak
   kaldığı yerden devam eder. Durdurma: `<dizin>/STOP` dosyası ya da SIGTERM (dilim biter, çıkar).
4. **Sonuç:** `job_run.job = enrich_vector_import`, `detail.outcome`: `completed` / `no_input`
   (`up_to_date`) / `partial` (`wal_backpressure`, `interrupted`, `item_errors`,
   `consecutive_errors`) / `failed` (`incompatible_checkpoint`) / `skipped_locked`. Çıkış kodu 0174'e göre.
5. **Doğrulama (salt okunur):** `python -m enrich.vector_import verify --ckpt <dizin> --model
   bge-m3-5617a9f6 --sample 3000` — tablo ve kontrol noktası vektörleri eşit olmalı.
6. **Geri dönüş:** `DELETE FROM product_text_embedding_d1024 WHERE model_version =
   'bge-m3-5617a9f6'` (başka tablo buna bağlı değil); Jina verisi etkilenmez.

Yerel ölçüm (158.000 gerçek vektör): 120 sn, WAL 488 MB, tablo 429 MB, PostgreSQL CPU tepe %23, bellek
tepe 490 MiB; ikinci koşu 32 sn ve sıfır yazım. HNSW ayrı ve sonradan kurulur (karar 0195 §3).

### BGE-M3 sorgu servisi ve anlamsal sunum (karar 0196) — varsayılan KAPALI

Kod hazır, hiçbir şey kendiliğine açılmaz. Açılış sırası (her adım insan onaylı):

1. **Veri:** migration 0114 + `enrich.vector_import` (yukarıdaki bölüm); `verify` temiz.
2. **Sorgu servisi:** toplu iş servisinden AYRI bir TEI (`embed-query`, `infra/embed/bge-m3-5617a9f6.env`
   ile aynı model dizini ve `--pooling=cls`), web ile aynı Docker ağında. Web'e
   `EMBED_BGE_M3_QUERY_URL=http://embed-query:8080` (yerel/özel ağ ya da HTTPS). Servis, resmî
   referansın altın vektörleriyle kanaryadan geçmeden gerçek sorgu vektörü üretilmez: ilk istekler
   metin aramasıyla döner, kanarya arka planda geçince devreye girer. Durum: süreç içi `canaryStatus()`.
3. **HNSW:** ayrı `concurrent` migration PR'ı, `ef_construction = 200` (karar 0195/0196 ölçümü).
   Kurulumda `maintenance_work_mem` yüksek ve gerekirse `max_parallel_maintenance_workers=0`
   (paylaşımlı bellek /dev/shm küçükse paralel kurulum başarısız olur). Kurulumdan sonra ısıt:
   `SELECT pg_prewarm('<indeks adı>')` (soğuk indekste ilk sorgular 400 ms SQL süresini aşıp metin
   aramasına düşer; ölçüldü).
4. **Kayıt defteri ve etkinleştirme:** model durumu/`license_verified` insan-hukuk onayı; `enrich.index
   register/shadow/activate`.
5. **Mod:** `SEMANTIC_SEARCH_MODE=shadow` ile gözlem, sonra `on`. Geri alma: tek bayrak.

Sağlık: `GET {url}/health` (TEI). Devre kesici art arda hatada otomatik bekler; servis düşerse arama
metin sonucuyla (birebir aynı) devam eder (80/80 ölçüldü). Anahtar/adres/sorgu günlüğe yazılmaz.

#### BGE-M3 sorgu servisi — üretim kurulumu ve kalıcılık (karar 0207)

15 Kasım 2026'dan beri üretimde kurulu ve `SEMANTIC_SEARCH_MODE=on`. Deploy hattının DIŞINDADIR:

- **Servis:** `infra/compose.embed-query.yml` → VPS `/opt/arilla/compose.embed-query.yml` (elle kopya; depoda
  değişince kopyalanır). Proje adı `arilla-embed-query`: `arilla` projesinin deploy'u (`up -d`, orphan
  temizliği) ona dokunmaz. `restart: unless-stopped` → sunucu/Docker yeniden başlayınca kendiliğinden kalkar.
  Ağ: `arilla_data` (internal); `ports:` yok. Web `http://embed-query:8080` ile erişir.
- **Model:** `/opt/arilla/models/bge-m3-5617a9f6` (kalıcı disk, sahip 10001, salt okunur; ~2,2 GB). RAM diski
  (`/dev/shm`) KALICI DEĞİLDİR. Dizin, kaynak `pytorch_model.bin`den (pickle) TÜRETİLMİŞ `model.safetensors` içerir;
  türetme kaydı depoda: `infra/embed/bge-m3-5617a9f6.derived-manifest.json` (kaynak `BAAI/bge-m3` @
  `5617a9f61b028005a4858fdac845db406aefb181`, dönüştürücü `torch 2.8.0+cpu` `torch.load(weights_only=True)` +
  `safetensors 0.6.2`, eşitlik denetimi bit düzeyinde, her dosyanın SHA-256'sı).
  **Yeniden kurulum:** (1) tercih edilen: mevcut dizinin kopyası (`/opt/arilla/models/bge-m3-5617a9f6`; sunucu dışı
  yedek YOKTUR, bkz. aşağı); (2) yoksa: sabit revizyonu `hf download BAAI/bge-m3 --revision 5617a9f6…` ile yalıtılmış
  bir ortama indir, yukarıdaki sürümlerle `torch.load(weights_only=True)` → `safetensors.torch.save_file` ile
  `model.safetensors` üret, tüm dosyaları manifestteki SHA-256'larla karşılaştır (`model.safetensors` =
  `dfb18973…8602`); hash tutmazsa dizini KULLANMA. Bu dönüştürme betiği depoda DEĞİLDİR ve elle yeniden üretimi
  doğrulanmadı (yalnız manifest vardır); sahip 10001, salt okunur, ardından `compose.embed-query.yml` ile
  başlat. **Açık risk:** modelin sunucu dışı yedeği yoktur; disk kaybında yukarıdaki yol tek seçenektir.
- **Web ortamı** (`/opt/arilla/env/web.env`, depoda YOK; gizli değer içermez): `EMBED_BGE_M3_QUERY_URL=http://embed-query:8080`,
  `SEMANTIC_EMBEDDING_MODEL=bge-m3-5617a9f6`, `SEMANTIC_INDEX_VERSION=1`, `SEMANTIC_SEARCH_MODE=on`.
  `web.env` deploy'larda değişmez; web yeniden oluşturulunca (`up -d --no-deps web`) aynen okunur.
- **Doğrulama (kanarya):** servis açılışında/sonrasında web süreci altın vektörlerle kanaryayı kendisi geçirir;
  elle: altın metinleri `POST /v1/embeddings` ile gönder, kosinüs ≥ 0,9994 olmalı (15 Kas: min 0,999981).
- **Geri alma:** `web.env`'de `SEMANTIC_SEARCH_MODE=shadow` (ya da `off`) + `docker compose --env-file /opt/arilla/compose.env
  -f /opt/arilla/compose.prod.yml up -d --no-deps web`. Servisi durdurmak da güvenlidir: arama metin sonucuna
  birebir düşer. Bellek: ~2,8 GiB (tavan 4 GiB); Postgres ile birlikte host 16 GB içinde ~5 GB pay kalır.
- **Kayıt defteri ile ilişki:** `model_registry.json` `state`/`license_verified` alanlarını YALNIZ Python tarafı
  denetler (`registry.py`, `enrich.index`); TS sunumu `QUERYABLE_INDEXES` + ortam değişkenlerine bakar. Bu yüzden
  env ile açmak o kapıyı atlar (karar 0207 §Tutarsızlık). `enrich.index activate` yapılmadı; `embedding_index`
  aktif satırı hâlâ Jina'dır (env önceliklidir). Kayıt defterini değiştirmek insan/hukuk onayıdır.
- **Eski toplu iş servisi** (`e4-bge-tei`, E4 üretimi): iş bitti, durduruldu (silinmedi); checkpoint ve model
  dosyaları korunur.

### Embedding CPU servisi, havuzlama ve kanarya (karar 0186) — varsayılan KAPALI

Üretimde KURULU DEĞİL. KVM 4'te çalıştırılmaz (bellek bütçesi yok); hedef tek KVM 8 (embed.md
6.5). Kurmak hiçbir modeli etkinleştirmez.

1. **Model dizini (elle, bir kez, sabit revizyon):**
   `hf download <source.repo> --revision <source.revision> --local-dir /opt/arilla/models/<dizin>`
   (dizin adı `infra/embed/<model_id>.env` içindeki `EMBED_CPU_MODEL_DIR`). Sonra
   `python -m enrich.model_files --model <id> --dir /opt/arilla/models/<dizin>`: her dosyanın
   revizyonu ve ağırlıkların SHA-256'sı doğrulanır; hata varsa servisi başlatma.
   BGE-M3'ün sabit revizyonunda yalnız `pytorch_model.bin` (pickle) vardır; TEI bunu yükler, ama
   güvenilmeyen pickle'ı üretimde açmamak için önce yalıtılmış ortamda safetensors'a çevirip
   SHA-256'sını kayda geçirmek E3 işidir.
2. **Başlatma:** `docker compose --env-file infra/embed/<model_id>.env -f infra/compose.embed.yml
   --profile embed-cpu up -d embed-cpu`. `ports:` yok; `embed` ağı internal. İstemci (ingest
   toplu işi) aynı ağa katılıp `EMBED_<AD>_URL=http://embed-cpu:8080` kullanır.
   TEI dizini bulamazsa indirmeyi DENER; internal ağ ve `HF_ENDPOINT=http://127.0.0.1:9` bunu
   keser (cpu-1.9.4'te denendi).
3. **Kanarya (yazmadan önce zorunlu):** `python -m enrich.canary --model <id>`. Altın vektörler
   (`services/ingest/enrich/golden/<id>.json`) resmî sentence-transformers referansından,
   sabit revizyonla üretildi (`python -m enrich.golden_build --source-dir DIR`); eşik ölçümle
   konur (`--measure --record-tolerance "<sunucu/imaj>"`). `enrich.products --execute` kendi
   çalıştırılan modelde kanaryayı ÖNCE çalıştırır; geçmezse yazmaz (fail-closed).
   Sunucu, imaj, havuzlama ya da revizyon değişirse eşik yeniden ölçülür.
4. **Ölçüm (yazmaz):** `python -m enrich.pilot --model <id> --texts-file F --batch-size 32`;
   sonuç `canary_min_cosine` içerir. Sunucu belleği `docker stats` ile.

Yerelde ölçülen (2 vCPU, Docker; işlemci üretimle aynı DEĞİL, yalnız yön gösterir):

| Model | Hazır olma | Bellek tepesi | Metin/sn (32'lik parti) | Kanarya (resmî referans) | Yanlış havuzlama |
|---|---|---|---|---|---|
| Qwen3-0.6B (last-token) | ~140 sn | ~3,2 GiB yükleme; 3 GiB limitte OOM | 2,9 | 1,000000 | mean: 0,46–0,78 → reddedildi |
| BGE-M3 (cls) | ~130 sn | ~2,7 GiB | 6,5 | ≥ 0,99998 (TEI tanh-GeLU farkı) | mean: 0,77–0,84 → reddedildi |

TEI ayarı notları: `--max-concurrent-requests` GİRDİ sayar (istemci partisinden küçükse her
istek 429); `--auto-truncate=false` ancak `--max-batch-tokens` ≥ modelin azami girdisiyken
başlar; girdi sınırı bu yüzden istemcide (`max_input_tokens`, aşan parti reddedilir).

Veri kalitesi (salt okunur, örneklemeli): `python -m enrich.quality --out rapor.md` ya da
üretimde `--emit-sql` → `psql` (READ ONLY) → `--render`. Planı ornekleme dışı büyük Seq Scan
olan sorgu çalıştırılmaz.

### Embedding indeks geçişi (karar 0181) — kuru varsayılan, `--execute` ile

```bash
python -m enrich.index list                                    # durumlar (JSON)
python -m enrich.index register --model M --execute            # building
python -m enrich.products --model M --execute [...]            # gölge doldurma; aktif indekse dokunmaz
python -m enrich.index shadow   --model M --execute
python -m enrich.index compare  --model M --sample 50          # komşu örtüşmesi (salt okunur)
python -m enrich.index activate --model M --min-coverage 0.95  # önce kuru: planı ve kapsamı gör
python -m enrich.index activate --model M --min-coverage 0.95 --execute
python -m enrich.index rollback --execute                      # en son emekli indeks yeniden active
```

- Geçiş tek işlemdedir (danışma kilidi 181000001 + `FOR UPDATE`); `job_run.job = embedding_index`.
- `activate` yalnız `shadow` satırı, kayıt defterinde üretime hazır model (active/shadow + doğrulanmış
  lisans) ve kapsam eşiği sağlanınca kabul edilir. Vektörler hiçbir adımda silinmez.
- TS anlamsal gölge ölçümü aktif satırı 60 sn önbellekle okur: geçiş en geç 60 sn'de görünür.
  Aktif model TS'nin sorgulayamadığı bir modelse ölçüm `no_vector/unsupported_model` yazar.
- `compare` HNSW yokken örnek başına tam tarama yapar; üretimde küçük örneklem kullanın.
- **Bu adımlar üretimde ayrı onay ister** (aktif indeks değişimi arama ölçümünü etkiler).
Pilot çıktısı: parti gecikmesi p50/p95, metin/sn, tepe RSS, modelin token sınırını aşan metin oranı.
Üretim VPS'inde pilot çalıştırmak ayrı onay ister.

## Anlamsal arama gölge ölçümü (karar 0178) — varsayılan kapalı

`SEMANTIC_SEARCH_MODE=shadow` (web.env) `/sohbet` sonucunu **değiştirmez**; arama döndükten sonra
arka planda sorgu vektörü üretip ölçüyü `semantic_shadow_event`'e yazar. Kapatma: değeri `off`
yapıp `web`'i yeniden oluştur. Ön koşul: `JINA_API_KEY`, `EMBEDDING_COST_MICROS_PER_1K_TOKENS`,
`product_text_embedding` dolu (0177).

- Tavan: `SEMANTIC_SHADOW_DAILY_CAP` (varsayılan 2000 gerçek çağrı/gün), örneklem
  `SEMANTIC_SHADOW_SAMPLE_PERCENT` (0–100). Maliyet `api_usage.operation = semantic_query_embedding`.
- Saklama: 90 gün (`DELETE FROM semantic_shadow_event WHERE created_at < now() - interval '90 days'`).
- Günlük özet (salt okunur):

```sql
SELECT date_trunc('day', created_at) AS gun, outcome, count(*) AS n,
       round(avg((new_in_top_n > 0)::int) FILTER (WHERE outcome = 'measured'), 3) AS sonuc_degisirdi,
       round(avg((semantic_only > 0)::int) FILTER (WHERE outcome = 'measured' AND text_count = 0), 3) AS sifir_kurtarma,
       round(avg(text_with_vector::numeric / nullif(text_count, 0)) FILTER (WHERE outcome = 'measured'), 3) AS vektor_kapsami,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY embed_ms) AS embed_p95,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY knn_ms) AS knn_p95
  FROM semantic_shadow_event
 WHERE created_at > now() - interval '7 days'
 GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```

## Anlamsal sunum (karar 0190) — varsayılan kapalı

`SEMANTIC_SEARCH_MODE=on` (web.env) anlamsal adayları `/sohbet` sonuçlarına karıştırır. Yalnız şu
koşullar birlikte tutarsa çalışır; tutmayan her durumda sonuç metin aramasıyla **aynıdır**:

- Ön koşul ayrı onayla yapılır: üretimde kısmi HNSW kurulur.
  - Kurulum migration sürecinden geçer. Deploy/yedek kilidi boş olmalıdır.
  - Komut: `CREATE INDEX CONCURRENTLY pte_hnsw_<model>_v1 ON product_text_embedding USING hnsw
    (embedding halfvec_cosine_ops) WHERE model_version = '<model>'`.
  - İndeks adı `_v<N>` ile biter ve `SEMANTIC_INDEX_VERSION` ile eşleşmelidir.
- Sağlayıcı sağlıklı olmalıdır. 401/402/403 (örneğin Jina bakiyesi bitti) devreyi 15 dakika açar;
  bu sürede ücretli çağrı denenmez.
- Günlük tavan: `SEMANTIC_SERVING_DAILY_CAP` (varsayılan 5000). Gölgeyle aynı `api_usage` sayacı
  kullanılır.
- HNSW yoksa filtresiz sorguda anlamsal aday hiç çalışmaz (tam tarama istek yolunda yasak).
  Açık ve küçük kategoride (≤ 2.000 vektör) kategori içi kesin sıralama çalışabilir.

**İzleme.** Günlük satırları `{"event":"semantic_serving",...}` biçimindedir (`outcome`,
`reason`, `strategy`, `categoryMode`, sayılar). Sorgu metni yoktur. Gölge hataları
`{"event":"semantic_shadow_error",...}` satırına yazılır.

**Geri alma.** Değeri `shadow` ya da `off` yapıp `web`'i yeniden oluşturun.

## Kalıcı embedding veri seti (karar 0179)

`embedding_dataset` sağlayıcıdan alınan her (kanonik metin, vektör) çiftinin yalnız-ekleme
arşividir; ürün silinse de değişse de kalır. `enrich.products` her API sonucunu otomatik ekler.
0179'dan önce üretilmiş vektörler için bir kez (tekrar çalıştırmak güvenli, API yok):

```bash
python -m enrich.dataset             # kuru çalışma: kaç satır eklenecek
python -m enrich.dataset --execute   # metni hâlâ eşleşenleri arşive kopyalar
```

## Sohbet asistanı (plan rev3: kararlar 0233–0252) — bayraklar ve runbook

Prod durumu (6 Aralık 2026): aşağıdaki bayrakların hepsi `/opt/arilla/env/web.env`'de **açık**.
Her değişiklikten önce dosya yedeklenir (`web.env.bak-<özellik>-<UTC zaman>`), ardından:

```sh
sudo docker compose -f /opt/arilla/compose.prod.yml --project-directory /opt/arilla \
  --env-file /opt/arilla/compose.env up -d --no-deps web < /dev/null
sudo docker exec arilla-web-1 printenv | grep -E '^(CHAT_|SEARCH_HEAD_POOL)'
```

| Bayrak | Karar | Ne yapar | Kapatınca |
|---|---|---|---|
| `CHAT_TURN_V3=true` | 0233 | tur kaydı, snapshot, modelsiz aksiyon | eski tur akışı |
| `CHAT_SHARE_ENABLED=true` | 0256 | başlıkta Paylaş, salt okunur herkese açık sohbet bağlantısı (KVKK onayı sonrası) | düğme yok, bağlantılar 404 |
| `CHAT_CLARIFY_POLICY=on` | 0236 planı F2, 0245 | bütçe/öznitelik sorusu, gereksiz soruyu bastırma; misafir ilk sorusu | model sorusu aynen |
| `CHAT_CLARIFY_V2=shadow\|on` | 0283 | tek netleştirme karar noktası: tercih defteri, çok aşamalı soru, çoklu seçim, kompakt soru paneli; `shadow` yalnız `[sohbet] clarify_v2` izi bırakır (model şemasına v2 alanları ekler, davranış eski kapıdadır) | eski kapı (`CHAT_CLARIFY_POLICY`) ve eski soru düzeni |
| `CHAT_MODEL_QUESTION=on` | 0245 | modelin aynı çağrıda önerdiği kullanım/stil/tür sorusu | öneri istenmez |
| `CHAT_FOLLOWUPS=on` | 0246, 0252 | bütçe / daha uygun fiyatlı / karşılaştır / gevşet / facet çipleri | çip yok |
| `CHAT_ANALYSIS=on` | 0234 | snapshot üzerinde doğrulanmış analiz (turun 2. çağrısı) | yalnız modelsiz değerlendirme |
| `CHAT_SSE=on` | 0247 | tur olay akışı, tur içi ön arama (internet araması kapalıyken) | 700 ms yoklama |
| `CHAT_CONTEXT_V2=on` | 0248 | sıkıştırılmış model girdisi, saklı IntentV2 | son 12 mesaj |
| `SEARCH_HEAD_POOL=on` | 0236 | tek kelimelik baş isim sorgusunda gece havuzu | trigram aday yolu |

Hiçbir bayrağın migration'ı yoktur; kapatmak tam geri dönüştür.

**Zamanlayıcılar** (`batch-timers install`, kuruldu 5 Ara):
- `arilla-facet-profile` 03:15 UTC (`job_run.job = facet_profile`).
- `arilla-head-pool` 04:15 UTC (`head_pool`). Havuz 72 saatten eskiyse kullanılmaz; zamanlayıcı
  durursa arama kendiliğinden trigram yoluna döner. Bir terim hata verirse koşu `partial` olur.
  Hata satırı `[head-pool] term failed <sınıf> <SQLSTATE> <mesaj>` biçimindedir.

**SSE:** Caddy akış yolunu sıkıştırmaz ve `flush_interval -1` ile iletir. Caddyfile değişince:
`sudo docker exec arilla-caddy-1 caddy validate --config /etc/caddy/Caddyfile && sudo docker exec arilla-caddy-1 caddy reload --config /etc/caddy/Caddyfile`.

**Ölçüm** (`/yonetim/ai` "Sohbet gecikmesi" kartı; ham sorgu salt okunur):

```sql
SELECT kind, route, count(*) AS n,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY (stage_ms->>'total')::numeric) AS p95_total,
       avg(model_calls) AS calls, avg(input_tokens) AS tin
  FROM chat_turn_metric WHERE created_at > now() - interval '7 days' GROUP BY 1, 2;
```

Kabul eşikleri: çağrı/tur ≤ 1,0 (`kind = turn` + `route = analysis` satırları birlikte), analiz
doğrulayıcı ret oranı `[sohbet] analysis` izinden, giriş token'ı `CHAT_CONTEXT_V2` açık/kapalı
karşılaştırmasında ≥ %40 düşüş.

**Havuz ölçümü** (salt okunur benchmark; bayrak yalnız benchmark sürecinde):

```sh
sudo docker compose ... run --rm -T --no-deps -v /tmp/benchout:/out \
  -e SEARCH_HEAD_POOL=on -e BENCH_STAGES=1 -e BENCH_ROUNDS=2 -e BENCH_PATHS=home \
  -e BENCH_OUT=/out/pool-on.json --entrypoint node web /app/tools/search-benchmark.mjs < /dev/null
```

## Sohbet içi araştırma (karar 0273) — varsayılan KAPALI

Migration `0140` yalnız üç yeni tablo ekler ve dağıtımla uygulanır. Bayraklar boşken davranış
değişmez (ek sorgu, model ve arama çağrısı yok).

### Açma (insan onayı gerekir)

1. `docs/kvkk.md` "Sohbet içi araştırma" listesindeki hukuk sorularını yanıtlat.
2. Perplexity ve Linkup anahtarlarını al; Gemini projesinin aylık harcama tavanında pay olduğunu
   doğrula (tavan dolarsa tüm Gemini özellikleri 429 alır).
3. Kendi kullanıcı kimliğini bul:
   `sudo docker exec -it arilla-postgres-1 psql -U arilla -d arilla -c "select id from app_user where email = '<e-postan>'"`
4. ```sh
   sudo cp -p /opt/arilla/env/web.env /opt/arilla/env/web.env.bak-research
   sudoedit /opt/arilla/env/web.env
   #   CHAT_RESEARCH=true
   #   CHAT_RESEARCH_USERS=<kimlik>
   #   RESEARCH_LEGAL_APPROVED=true
   #   PERPLEXITY_API_KEY=...
   #   LINKUP_API_KEY=...
   sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d web
   ```
5. Doğrula: `/gizlilik` sayfasında "Sohbette ürün araştırması" başlığı görünür; izinli hesapta bir
   karşılaştırma sorusu canlı adımları gösterir; izinli olmayan hesapta hiçbir şey değişmez.

`CHAT_RESEARCH_USERS=*` herkese açar; kullanıcı başına ayrı kota yoktur, yalnız günlük tavan vardır.

### İzleme

```sql
select day, round(usd_micros / 1e6, 3) as usd from research_spend order by day desc limit 7;
select status, failure, count(*), round(avg(extract(epoch from finished_at - created_at))) as sn
  from research_run where created_at > now() - interval '1 day' group by 1, 2 order by 3 desc;
select operation, count(*), round(sum(cost_micros) / 1e6, 2) as tl from api_usage
 where operation like 'chat.research%' and created_at > now() - interval '1 day' group by 1;
```

Günlük tavan 5 USD'dir (kodda `RESEARCH_DAILY_CAP_USD_MICROS`); dolunca araştırma başlamaz, katalog
sonuçları sürer. Web günlüğünde `[arastirma]` satırları yalnız hata sınıfını taşır.

### Geri alma

1. `CHAT_RESEARCH=` (boş) yap ve `up -d web`: yeni araştırma başlamaz, eski raporlar gizlenir, sohbet
   eski davranışına döner. `web.env.bak-research` de geri kopyalanabilir.
2. Aydınlatma bölümünü de kaldırmak için `RESEARCH_LEGAL_APPROVED=` yap.
3. Kodu geri almak gerekirse PR'ı revert et; `0140` tabloları zararsızdır, düşürülmez.


## Medya kovası R2 token'ı ve kapak yükleme (karar 0318)

- **Ne:** `manicepte-media` kovasına sınırlı Account API Token (`Object Read & Write`), VPS IPv4 çıkışına IP kısıtlı. Yalnız `web.env`'de (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`); yedek anahtarları (`R2_BACKUP_*`) ve yedek kovası ayrıdır, asla paylaşılmaz.
- **Son geçerlilik: 19 Mart 2027.** Hatırlatma tarihi: **19 Şubat 2027** (yenilemeyi bu tarihte başlat; takvime işlenmesi sorumlunun işidir, sistem hatırlatmaz). Süresi dolarsa yükleme 502 `storage_unavailable` verir; public kapaklar etkilenmez (public okuma anahtarsız).
- **Yenileme:** Cloudflare'de aynı kapsamla yeni token oluştur (aynı IP kısıtı) → `sudo MODE=preflight bash r2-keys.sh` → `MODE=keys` (anahtarlar gizli girilir, yalnız `web` yeniden oluşturulur, `YETKI_TAMAM` beklenir) → bir test kapağı yükle → eski token'ı Cloudflare'de iptal et → `web.env.pre-r2-*` yedeğini sil. Doğrulama için `sudo bash r2-accept.sh <trend_id>` (salt okunur) yeniden kullanılır; aynı script'ler her yenilemede değişmeden çalışır.
- **Geri alma:** `sudo MODE=rollback bash r2-keys.sh`; yalnız bayrak: `MODE=flag-off`.
- **IP değişirse:** VPS çıkış IPv4'ü değişirse token kısıtı güncellenmeli; yoksa yükleme `HATA_403` verir. Egress ağında IPv6 kapalı kalmalıdır.
- **Elde kalan geçici dosyalar:** `/opt/arilla/env/web.env.pre-r2-*` (eski anahtarlar), `web.env.before-rollback-*` varsa; hepsi `600`. Doğrulama sonrası listelenip onayla silinir; kalıcı depoya taşınmaz.

## Canlı internet ürün araması (SerpApi, karar 0322-0324)

Sohbette YALNIZ kullanıcı açıkça "internette de ara" dediğinde SerpApi Google Shopping çalışır. Katalog araması, filtre, karşılaştırma ve
"alternatif modelleri göster" sağlayıcıya GİTMEZ (kredi harcamaz). Varsayılan KAPALI; açmak insan onayı ister.

### Kapılar (hepsi gerekir)

| Değişken (`/opt/arilla/env/web.env`) | Anlamı |
|---|---|
| `SERPAPI_API_KEY` | SIR. Yalnız `web.env`; günlüğe, `api_usage`'a, GitHub'a girmez. |
| `LIVE_SHOPPING_ENABLED=true` | Sağlayıcı kapısı. |
| `LIVE_SHOPPING_LEGAL_APPROVED=true` | Üretimde zorunlu; aydınlatma metnini de yayımlar. YALNIZ hukuk onayından sonra, proje sahibi açar (`docs/legal-review/serpapi-canli-alisveris-taslak.md`). |
| `CHAT_LIVE_SEARCH=on` | Sohbet yönlendirmesi. |
| `CHAT_LIVE_USERS=<kimlik,...>` | Kullanıcı izin listesi; boş = kimseye açık değil. `*` = herkes (yalnız ekip testi ve onaydan sonra, ayrı karar). |
| `CHAT_LIVE_OUTBOUND=on` | Mağaza bağlantısı (`external_click` + `/git/x`). |
| `CHAT_LIVE_IMAGES=on` | Ürün görseli (karar 0326): sunucu aktarımı; YALNIZ hukuk onayı bayrağıyla birlikte etkili, görsel hakkı ayrı onay ister. Varsayılan KAPALI. |
| `CHAT_LIVE_ADVISOR=on` + `CHAT_ADVISOR=on` + `CHAT_ADVISOR_USERS` | İsteğe bağlı AI değerlendirmesi ("hangisini almalıyım"); Gemini çağrısıdır, ayrı onay ve `api_usage` ister. |

Kredi tavanları (kod tavanını yalnız DÜŞÜRÜR): aylık 200, günlük 20, saatlik 40; kullanıcı başına arama 3/saat 8/gün, çözümleme 6/saat 16/gün.
Boş bırakılan değişken bu varsayılanları verir. SerpApi plan kapısı yalnız `Free Plan`'da izin verir; ücretli plana otomatik geçiş kodda YOKTUR.

Gemini maliyet kuru: `LLM_COST_TRY_PER_USD` tanımlıysa o kullanılır; boşsa veritabanındaki en güncel TCMB USD kuru (`fx_rate`, en çok 4 gün eski) otomatik
kullanılır (`llm/cost-fx.ts`, sunucu açılışında ve 30 dk'da bir yenilenir). Kontrol: `select effective_date, rate from fx_rate where base='USD' and quote='TRY' order by effective_date desc limit 1;`

### Açma (her adım ayrı onay)

1. Hukuk soruları yanıtlandı, SerpApi yazılı doğrulaması alındı, KVKK/aydınlatma metni onaylandı, SerpApi panelinde ödeme yöntemi ve "Automatic Early Renewal" KAPALI (elle teyit).
2. Anahtarı terminal geçmişine yazmadan ekle:
   ```sh
   sudo cp -p /opt/arilla/env/web.env /opt/arilla/env/web.env.bak-live
   read -rs K; printf 'SERPAPI_API_KEY=%s\n' "$K" | sudo tee -a /opt/arilla/env/web.env >/dev/null; unset K   # anahtar komut satirina/ps ciktisina girmez
   sudoedit /opt/arilla/env/web.env      # diger degiskenler (asagida), `SERPAPI_API_KEY` satirini ASLA yapistirma
   #   LIVE_SHOPPING_ENABLED=true
   #   LIVE_SHOPPING_LEGAL_APPROVED=true
   #   CHAT_LIVE_SEARCH=on
   #   CHAT_LIVE_USERS=<ekip kimlikleri>
   #   CHAT_LIVE_OUTBOUND=on
   sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d web
   ```
   Kendi kimliğin ve diğer komutlar: aşağıdaki "VPS komutları" bölümü (`$C`, `$PSQL`; kapsayıcı adı tahmin edilmez).
3. Ekip testi (yalnız listedeki hesaplar): gerçek sohbette "İnternette iPhone 15 ara", "ilk iki ürünü karşılaştır", "30 bin TL altında olanları göster",
   mağaza bağlantısını aç, aynı bağlantıya tekrar tıkla (kredi harcamaz), normal katalog araması. Her adımı CLAUDE.md "AI sohbet kabul testi" gibi raporla.
4. Listede olmayan bir hesapta hiçbir şeyin değişmediğini doğrula (arama katalogda kalır, `/git/x` 404).
5. Herkese açmak (`CHAT_LIVE_USERS=*`) ayrı, yazılı onay gerektirir; kredi tavanları (günlük 20) kullanıcı sayısı artınca hızlı dolar: dolunca özellik "kullanılamıyor" der, katalog sürer.

### VPS komutları (compose.prod.yml, arilla-deploy ve env örneklerinden doğrulandı)

Kaynaklar: servis adları `web`, `postgres`, `redis`, `cron`, `migrate` (`infra/compose.prod.yml`; kapsayıcı adı DEĞİL, servis adı kullanılır); proje adı `arilla`;
kök `/opt/arilla`, gizli dosyalar `/opt/arilla/env/*.env` (`web.env` uygulama, `redis.env` Redis parolası, `postgres.env` DB kullanıcı/adı), `compose.env` sır içermez;
veritabanı kullanıcısı ve adı `arilla-deploy`'daki gibi `postgres.env` içinden okunur (varsayılan `arilla`/`arilla`).

```sh
C="sudo -n docker compose -f /opt/arilla/compose.prod.yml --project-directory /opt/arilla --env-file /opt/arilla/compose.env"
PGU=$(sudo grep -E '^POSTGRES_USER=' /opt/arilla/env/postgres.env | cut -d= -f2-); PGU=${PGU:-arilla}
PGD=$(sudo grep -E '^POSTGRES_DB='   /opt/arilla/env/postgres.env | cut -d= -f2-); PGD=${PGD:-arilla}
PSQL="$C exec -T postgres psql -U $PGU -d $PGD -Atc"
$C ps                                   # servisler ve sağlık; web/postgres/redis healthy olmalı
```

**1. Dağıtım ve migration doğrulaması** (0157 ve 0158 uygulandı mı, işlev doğru mu):
```sh
$PSQL "select filename from schema_migration where filename like '0157%' or filename like '0158%' order by 1"
$PSQL "select to_regclass('public.external_click') is not null as tablo, (select count(*) from external_click) as satir"
$PSQL "select prosecdef as definer, proowner::regrole as sahip, proconfig from pg_proc where proname='purge_external_click'"
$PSQL "select has_function_privilege('public','purge_external_click(integer)','execute') as public_exec, has_function_privilege('arilla_app','purge_external_click(integer)','execute') as app_exec"
# beklenen: definer=t, sahip=arilla, search_path sabit; public_exec=f, app_exec=t
$PSQL "select has_table_privilege('arilla_app','external_click','DELETE') as app_delete"   # beklenen: f
```

**2. Bayraklar** (değerler basılmaz; SIR yalnız dolu/boş görünür):
```sh
sudo sed -nE 's/^(SERPAPI_API_KEY)=.+/\1=<dolu>/; /^(CHAT_LIVE_[A-Z_]+|LIVE_SHOPPING_[A-Z_]+|SERPAPI_API_KEY|LLM_COST_TRY_PER_USD)=/p' /opt/arilla/env/web.env
```
Çalışan kapsayıcının gerçekten gördüğü değerler (dosya değişip yeniden başlatılmadıysa fark edilir):
```sh
$C exec -T web node -e 'for (const k of Object.keys(process.env).filter(k=>/^(CHAT_LIVE_|LIVE_SHOPPING_)/.test(k)).sort()) console.log(k+"="+process.env[k]); console.log("SERPAPI_API_KEY="+(process.env.SERPAPI_API_KEY?"<dolu>":"<bos>"))'
```

**3. Bayrak değişikliği sonrası yeniden oluşturma** (`arilla-deploy` ortam dosyası değişikliğini OTOMATİK uygulamaz; elle):
```sh
sudo cp -p /opt/arilla/env/web.env /opt/arilla/env/web.env.bak-live-$(date +%Y%m%d%H%M)
$C up -d --no-deps --force-recreate web && $C ps web
```
Geri alma (anında): `CHAT_LIVE_SEARCH=` boşalt ve aynı komut. Görsel yalnız: `CHAT_LIVE_IMAGES=` boşalt.

**4. SerpApi kota/plan kontrolü** (hesap ucu arama SAYILMAZ; anahtar komut satırına girmez):
```sh
$C exec -T web node -e 'fetch("https://serpapi.com/account.json?api_key="+process.env.SERPAPI_API_KEY).then(r=>r.json()).then(a=>console.log(JSON.stringify({plan:a.plan_name,aylik:a.searches_per_month,kalan:a.total_searches_left,buAy:a.this_month_usage,buSaat:a.this_hour_searches,saatSiniri:a.account_rate_limit_per_hour})))'
```
Beklenen: `plan:"Free Plan"`, `aylik:250`. Plan başka ise kod çağrıyı zaten reddeder (`not_free_plan`); yine de ödeme yöntemi/"Automatic Early Renewal" panelden elle teyit edilir.

**5. Redis kredi sayaçları** (`redis.env` parolası kapsayıcıda `REDIS_PASSWORD` olarak vardır; değer basılmaz):
```sh
$C exec -T redis sh -c 'for k in $(redis-cli -a "$REDIS_PASSWORD" --no-auth-warning --scan --pattern "live-shopping:sys:*:total"); do echo "$k $(redis-cli -a "$REDIS_PASSWORD" --no-auth-warning get "$k")"; done'
```
Aylık `total` 200'e, günlük 20'ye (varsayılan) yaklaşıyorsa özellik kendiliğinden "sınır" der; katalog aramasına etkisi YOKTUR.

**6. Saklama işi** (`cleanup-auth` günlük 03:30 UTC; `external_click` 90 gün, karar 0325):
```sh
$PSQL "select started_at, status, detail->'externalClicks' from job_run where job='cleanup_auth' order by started_at desc limit 3"
$PSQL "select count(*) filter (where created_at < now() - interval '90 days') as suresi_dolmus, count(*) as toplam, min(created_at) as en_eski from external_click"
# beklenen: suresi_dolmus = 0 (ilk 90 gün boyunca zaten 0); status=success
```
Hemen tetiklemek gerekirse (CRON_SECRET'ı `cron` servisinin kendi ortamı kullanır; değer yazılmaz): `$C exec -T cron cron-call cleanup-auth`.

**7. İzleme sorguları** (aşağıdaki "İzleme" bölümü aynı `$PSQL` ile çalışır).

### İzleme

```sql
select operation, count(*) n, sum(units) units, round(avg(latency_ms)) ms from api_usage
 where operation like 'live_shopping%' and created_at > now() - interval '1 day' group by 1;
select link_kind, seller_host, count(*) from external_click where created_at > now() - interval '1 day' group by 1, 2 order by 3 desc limit 10;
select count(*) filter (where cost_micros = 0) as fiyatlanmamis, count(*) from api_usage
 where model_version like 'gemini%' and created_at > now() - interval '1 day';
```

SerpApi bakiyesi (ücretsiz, arama sayılmaz): `curl -s "https://serpapi.com/account.json?api_key=$KEY"` (anahtarı ortamdan oku, çıktıda `total_searches_left` ve `this_month_usage`).
Redis sayaçları: `live-shopping:sys:m:<YYYY-MM>:total`, `...:d:<tarih>:total`, `...:h:<tarih>T<saat>:total`. Bizim sayacımız SerpApi'den fazla sayabilir
(SerpApi 1 saat içindeki aynı aramayı önbellekten verir ve saymaz); bu kasıtlı ve güvenli taraftır.

### Geri alma (önce en hızlı)

1. `CHAT_LIVE_SEARCH=` (boş) yap ve `up -d web`: canlı arama, takip, bağlantı çözümleme anında kapanır; katalog sohbeti değişmez.
2. `CHAT_LIVE_USERS=` (boş): bayrak açık kalsa da kimseye açık değil. `CHAT_LIVE_OUTBOUND=` yalnız mağaza bağlantısını kapatır.
3. Aydınlatma bölümünü kaldırmak için `LIVE_SHOPPING_LEGAL_APPROVED=` yap (özellik de üretimde kapanır).
4. `web.env.bak-live` geri kopyalanabilir. Kodu geri almak gerekirse PR'ı revert et; `external_click` tablosu zararsızdır, düşürülmez.


### Merkezi dış keşif kararı: gölge mod (karar 0357)

Varsayılan kapalı. Hiçbir davranışı değiştirmez, sağlayıcı/model çağırmaz, DB'ye yazmaz; yalnız `[sohbet] external-shadow`
log satırı üretir (sorgu/başlık/kimlik yok).

```sh
# Açma (web.env): CHAT_EXTERNAL_SHADOW=on  CHAT_EXTERNAL_SHADOW_USERS=<kimlikler>   ( * = herkes )
# Geri alma: CHAT_EXTERNAL_SHADOW= (boş) ve $C up -d web
$C logs --since 24h web 2>&1 | grep 'external-shadow' | tail -20 | cut -c1-400
```

Okuma: `decision.trigger` (kimlik kaçırma / bütçe imkânsız / yok), `decision.candidateProvider` (shopping|grounding|none),
`delta.groundingReplacedByShopping`, `delta.groundingNotNeeded`, `delta.shoppingAdded`, `identity.kind`, `catalog.verdict`.
Kredi ve kota gölge modda değerlendirilmez (`guardsEvaluated:false`).

### Otomatik Google Shopping (karar 0357)

Varsayılan kapalı. Ön koşul: canlı alışveriş zaten açık ve hesap `CHAT_LIVE_USERS` içinde (yukarıdaki bölüm). Önce gölge mod
(`CHAT_EXTERNAL_SHADOW`) ile kararları izle; sonra yalnız test hesabında aç.

```sh
# web.env: CHAT_EXTERNAL_AUTO=on  CHAT_EXTERNAL_AUTO_USERS=<test hesabı kimliği>
# Alt kota (yalnız DÜŞÜRÜLÜR): CHAT_EXTERNAL_AUTO_SYSTEM_MONTH (<=60) _SYSTEM_DAY (<=6) _USER_DAY (<=2) _CONVERSATION (<=2)
# Geri alma: CHAT_EXTERNAL_AUTO= (boş) ve $C up -d web
$C logs --since 24h web 2>&1 | grep 'external-auto' | tail -20 | cut -c1-300
$PSQL "select operation, count(*), sum(units) from api_usage where operation like 'live_shopping%' and created_at > now() - interval '1 day' group by 1"
```

Hesapta açıkken ürün bulma için Gemini grounding bölümü başlatılmaz (tek sağlayıcı); yorum/inceleme/araştırma değişmez.

## Fiyatı Düşenler hesabı (karar 0379)

`sudo /opt/arilla/vps/bin/price-drops-timers preflight` (yalnız okur), sonra
`install --confirm`. `arilla-price-drops` saatlik (tarayıcı mağazaları), `arilla-price-drops-feed`
günde bir (besleme mağazaları; `price_point` tarar, ilk koşuda süre ve disk I/O izlenir).
Tablo türetilmiştir; boşaltılıp yeniden kurulabilir.
