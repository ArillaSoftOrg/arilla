# 0276: Tema ayarı hesap sayfasında; üst çubuk ve menü okunurluğu

Karar:

- `/hesap` altında "Görünüm" seçimi: Otomatik / Açık / Koyu. "Otomatik" tema çerezini siler.
  Karar 0060'ın "tema bu sayfada yoktur" maddesinin yerine geçer.
- Ana sayfanın fotoğraf hero'sunda tema düğmesi yoktur; diğer sayfalardaki düğme (karar 0092) kalır.
- Fotoğraf üstündeki üst çubuk daha koyu bir örtü kullanır (`--media-scrim-strong`).
- Yan menüde ana bağlantılar `--ink` rengindedir ve bulunulan sayfa işaretlenir.
- 360 px altında, Kütüphane düğmesi olan üst çubukta sürüm rozeti gizlenir (hesap simgesi taşıyordu).

Gerekçe: açık renkli hero görsellerinde yazılar okunmuyordu; soluk menü bağlantıları pasif
görünüyordu; hero sade kalırken tema seçimine kalıcı bir yer gerekiyordu.

Reddedilen: footer'a tema seçimi (her sayfada yinelenen ikinci bir kontrol olurdu).
