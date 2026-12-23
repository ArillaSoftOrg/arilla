# 0253 — Yedek saklama: 4 tam yedekten 2'ye (PITR ~2 hafta)

Durum: uygulandı (6 Aralık 2026, kullanıcı kararı). 0110, 0183 ve 0187'deki "4 haftalık PITR"
ifadelerini geçersiz kılar.

## Karar

`PGBACKREST_RETENTION_FULL=2`. Haftalık tam yedekle birlikte PITR penceresi yaklaşık 2 hafta olur.
pgBackRest, en eski saklanan tam yedekten önceki fark yedeklerini ve WAL'ı bir sonraki yedeğin
`expire` adımında kendisi siler. Hiçbir şey elle silinmez; R2'de yaşam döngüsü kuralı yoktur.

## Gerekçe

- Cloudflare faturası 9,77 $ (6 Kas–5 Ara); tamamı R2 depolama (651 GB-ay). İşlem ücreti ve başka
  ürün faturada yok.
- Depo büyüklüğünün çoğu WAL ve 4 tam yedek. 26 Kasım'dan beri toplu katalog yayını günde 44–166 GB
  ham WAL üretti (13 Kasım'da 19 GB); bu WAL 4 hafta saklanacaktı.
- Hata çoğunlukla günler içinde fark edilir; 2 hafta kullanıcı için yeterli bulundu.
- Beklenen kazanç ayda yaklaşık 5–7 $ (ölçülmedi; 6 Oca ve 6 Şub faturalarıyla doğrulanır).

## Etki

- 29 Kasım'dan eski bir noktaya (ve her hafta bir önceki tam yedek öncesine) geri dönülemez.
- Silinen yedekler geri gelmez. Geri alma: `backup.env` içinde değeri 4 yap, `pg-backup-configure`
  çalıştır; yeni yedekler yeniden 4'e doğru birikir.
- `verify`, aylık `verify --all` ve geri yükleme provası yeni, daha kısa WAL aralığını doğrular.
- `pg-backup-configure` varsayılanı 2 oldu; yeniden kurulumda sessizce 4'e dönmez.

## Reddedilen alternatifler

- **WAL'ı elle silmek / R2 yaşam döngüsü kuralı:** WAL zincirdir; ortadan silmek geri yüklemeyi bozar.
- **`repo1-retention-archive` ile yalnız WAL'ı kısaltmak:** tam yedek sayısı aynı kalır, kazanç az.
- **Infrequent Access depolama:** geri okuma ücreti var, WAL sürekli yazılıyor.
- **Fiyatsız eski ürünleri silmek:** silme de WAL üretir, veritabanı boyutu küçülmez; kazanç ayda 1 $'ın altı.
