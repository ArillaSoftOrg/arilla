"""Cevrimdisi urun basligi turu denetimi (karar 0261).

Istek yolunda model cagrisi yoktur (CLAUDE.md kural 1): bu paket toplu is olarak basligi bir kez
Gemini'ye okutur, sonucu `product_title_type`'a yazar (kural 3) ve her cagriyi `api_usage`'a
kaydeder (kural 9). Arama yalnizca saklanan satiri okur.
"""
