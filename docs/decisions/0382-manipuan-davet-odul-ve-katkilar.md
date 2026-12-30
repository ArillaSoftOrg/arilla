# 0382 - ManiPuan: davet, satis ortakligi, odul talebi ve onayli katkilar

Durum: uygulandi, uretimde tum bayraklar kapali.

## Karar

- Dort modul bagimsiz bayraklidir: `INVITE_MP_ENABLED`, `PURCHASE_MP_ENABLED`, `REPORT_ENABLED`,
  `REWARD_ENABLED`. Hepsi ayrica ManiPuan'a (`MP_ENABLED`) baglidir.
- Haklar yine sunucu kayitlarindan turetilir: davet adimlari davetlinin arastirma gunlerinden, alisveris
  puani `conversion` + `click.user_id` ciftinden. Iptal ve iade karsi kayitla izlenir.
- Kazanim kapaliyken yapilan islem sonradan odenmez: sunucu acilisinda `mp_pause` araligi isaretlenir.
  Bayraklar yalniz yeniden baslatmayla degistigi icin acilis ani yeterlidir.
- Harcanmis puani eksiye dusurecek iade islenmez; yonetim raporunda incelemede sayilir. Kullanicidan
  borc ya da tahsilat uretilmez.
- Odul talebinin saglayicisi yoktur ve arayuzde talep dugmesi cizilmez. Yalniz ayirma/harcama/cozme
  mantigi ve testleri vardir.
- `seni-taniyalim` formu "alisveris tercihleri" tek seferlik gorevidir; anket odulu sayilmaz.

## Kapali kalanlar (kaynak ya da sunucu uygulamasi yok)

Mobil ilk kullanim (oturum kaydi mobil uygulamayi ayirt etmiyor), koleksiyon gorevleri, beta testi,
alisveris basarimlari (ek butce onayi yok), 250 MP rozeti disindaki ayricaliklar (alarm siniri, beta,
tema, erken kampanya sistemde yok).

## Reddedilen alternatif

Ayri bir olay kuyrugu ya da puan servisi: mevcut kayitlardan turetme kacan olayi kendiliginden
telafi ediyor.
