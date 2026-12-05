# 0249 — Sohbette önceki arama blokları ürünleriyle açık kalır

**Tarih:** 5 Aralık 2026 · **Durum:** kabul edildi · 0200 §4'ün ve 0090'daki "yalnız son link
bloğu" kuralının yerini alır.

## Karar

Konuşmadaki bütün arama ve link mesajları ürün kartlarıyla çizilir; yeni bir arama öncekini
kapatmaz. Önceki bloklarda sekme, sonuç oyu, takip önerisi, analiz ve **internet araması yoktur**
(ek model çağrısı yok; internet sonuçları saklanamaz, karar 0102). `?ac=` kullanılmaz.

## Gerekçe

Kullanıcı isteği: önceki sonuçlar kaybolmamalı.

## Reddedilen

- Eski blokları düğmeyle açmak (0200): kullanıcı kaybolmuş sanıyor.
- Eski blokta internet aramasını yinelemek: sayfa başına birden çok ücretli çağrı.

## Sınır

Sayfa yüklemesi arama bloğu sayısı kadar katalog okuması yapar (`CHAT_TURN_V3` açıkken turun
snapshot'ından). Önceki bloktaki internet kartları yeni mesajdan sonra görünmez.
