# Ligler ve ManiPuan: isletim

Kararlar: 0381 (lig), 0375 (ManiPuan), 0382 (davet, odul, katkilar).

## Bayraklar (`web.env`; degisiklik yeniden baslatma ister)

| Degisken | Deger | Etki |
|---|---|---|
| `LEAGUE_ENABLED`, `LEAGUE_USERS` | `on`; kimlik listesi ya da `*` | Lig. Digerlerinin on kosulu |
| `LEAGUE_EXEMPT_WEEKS` | pazartesi tarihleri | Kapali kalinan haftalarda dusus yok |
| `MP_ENABLED`, `MP_USERS`, `MP_STARTED_AT` | `on` / `readonly` / bos | ManiPuan. `readonly`: bakiye gorunur, kazanim yok |
| `INVITE_MP_ENABLED` | `on` | Davet adimlari |
| `PURCHASE_MP_ENABLED` | `on` | Kesinlesen komisyon puani |
| `REPORT_ENABLED` | `on` | "Sorun bildir" ve onayli geri bildirim puani |
| `REWARD_ENABLED` | `on` | Yalniz sunucu mantigi; saglayici yok |

## Acma sirasi

1. Once tek hesap: `LEAGUE_ENABLED=on LEAGUE_USERS=<id>`, birkac gun izle.
2. `MP_ENABLED=on MP_USERS=<id>` ve `MP_STARTED_AT=<o gun>`.
3. `REPORT_ENABLED`, sonra `INVITE_MP_ENABLED`. Onaylar `/yonetim/lig` sayfasindan.
4. Herkese acmak icin listeler `*`.

## Acmadan once gerekenler

- Aydinlatma metnine lig, puan ve davet verilerinin islenmesi (hukuk onayi).
- Davet icin kotuye kullanim kurallari ve inceleme sorumlusu.
- Satis ortakligi: program kosullari izin vermeli; Admitad donusum akisi uretimde dogrulanmadi.
- Hediye ceki: saglayici sozlesmesi, butce, vergi ve kampanya izni, guvenli kod teslimi. Bunlar olmadan
  `REWARD_ENABLED` acilmaz.

## Kapatma ve geri alma

Bayragi kaldirip yeniden baslat; veri silinmez. Bakiyeyi gostermeye devam etmek icin `MP_ENABLED=readonly`.
Kod geri alinirken tablolar kalir (migration'lar yalnizca ekler).
