/**
 * Kontrol seti (karar 0225): kurallar bu sete bakilarak AYARLANMADI. Gelistirme setindeki (`cases.ts`)
 * %100 iyimserdir; genelleme bu setle olculur. Yeni kural/yuzey eklemek icin bu sete bakip duzeltme
 * yapilirsa set kontrol olmaktan cikar: yeni hatalar once `cases.ts`'e tasinir, buraya yeni ornek yazilir.
 */
import type { PairCase } from "./cases.ts";

type Row = [string, string, string, PairCase["lang"], PairCase["intent"], PairCase["expected"]];

const ROWS: readonly Row[] = [
  ["h-01", "cep telefonu", "Xiaomi Redmi Note 13 256 GB Cep Telefonu", "tr", "main", "main"],
  ["h-02", "cep telefonu", "Xiaomi Redmi Note 13 Uyumlu Darbe Emici Kılıf", "tr", "main", "demote"],
  ["h-03", "cep telefonu", "Redmi Note 13 Kamera Lens Koruyucu Cam", "tr", "main", "demote"],
  ["h-04", "iphone 16 pro", "iPhone 16 Pro MagSafe Şarj Aleti 15W", "tr", "main", "demote"],
  ["h-05", "iphone 16 pro", "Apple iPhone 16 Pro 256GB Natural Titanium", "en", "main", "main"],
  ["h-06", "dikey süpürge", "Karcher VC 4 Dikey Şarjlı Süpürge", "tr", "main", "main"],
  ["h-07", "dikey süpürge", "Dikey Süpürge İçin Yedek Hepa Filtre 2 Adet", "tr", "main", "demote"],
  ["h-08", "robot süpürge", "Roborock Q7 Max Robot Süpürge", "tr", "main", "main"],
  ["h-09", "robot süpürge", "Roborock Uyumlu Mop Bezi ve Yan Fırça Seti", "tr", "main", "demote"],
  ["h-10", "robot vacuum", "Side Brush Replacement for Roomba i7", "en", "main", "demote"],
  ["h-11", "saugroboter", "Ersatzteile Set für Roborock S7 Saugroboter", "de", "main", "demote"],
  ["h-12", "saugroboter", "Roborock S8 Saugroboter mit Wischfunktion", "de", "main", "main"],
  ["h-13", "kadın parfüm", "Lancome La Vie Est Belle EDP 75 ml Kadın Parfüm", "tr", "main", "main"],
  ["h-14", "kadın parfüm", "Parfüm Tester Kutusuz 100 ml", "tr", "main", "demote"],
  ["h-15", "parfum", "Parfümzerstäuber leer 5ml nachfüllbar", "de", "main", "demote"],
  ["h-16", "köşe koltuk", "Köşe Koltuk Takımı L Koltuk Antrasit", "tr", "main", "main"],
  ["h-17", "köşe koltuk", "Köşe Koltuk Örtüsü Su Geçirmez", "tr", "main", "demote"],
  ["h-18", "couch", "Couch Cover for 3 Cushion Couch", "en", "main", "demote"],
  ["h-19", "powerbank 10000", "Baseus 10000mAh Powerbank PD 20W", "tr", "main", "main"],
  ["h-20", "powerbank 10000", "Powerbank Kılıfı Koruma Çantası", "tr", "main", "demote"],
  ["h-21", "kablosuz kulaklık", "Kablosuz Kulaklık Şarj Kutusu Yedek", "tr", "main", "demote"],
  ["h-22", "kablosuz kulaklık", "Anker Soundcore Kablosuz Kulaklık", "tr", "main", "main"],
  ["h-23", "kulaklık süngeri", "Kulaklık Yedek Sünger Pedi", "tr", "accessory", "main"],
  ["h-24", "laptop", "Laptop Soğutucu Stand 5 Fanlı", "tr", "main", "demote"],
  ["h-25", "laptop sleeve 14", "Laptop Sleeve 14 inch Neopren", "en", "accessory", "main"],
  ["h-26", "smartwatch", "Samsung Galaxy Watch 6 Smartwatch 44mm", "en", "main", "main"],
  ["h-27", "akıllı saat", "Akıllı Saat Ekran Koruyucu 2 Adet", "tr", "main", "demote"],
  ["h-28", "drone kamera", "DJI Mini 3 Drone Kamera 4K", "tr", "main", "main"],
  ["h-29", "drone", "Drone Yedek Batarya 2000 mAh", "tr", "main", "demote"],
  ["h-30", "fotoğraf makinesi", "Sony Alpha a6400 Fotoğraf Makinesi", "tr", "main", "main"],
  ["h-31", "fotoğraf makinesi", "Fotoğraf Makinesi Çantası Su Geçirmez", "tr", "main", "demote"],
  ["h-32", "telefon kılıfı olmasın", "Samsung A54 Şeffaf Kılıf", "tr", "main", "exclude"],
  [
    "h-33",
    "staubsauger ohne beutel",
    "Staubsaugerbeutel für Miele 8 Stück",
    "de",
    "main",
    "exclude",
  ],
  ["h-34", "staubsauger ohne beutel", "Beutelloser Staubsauger 800W", "de", "main", "main"],
  ["h-35", "güneş gözlüğü", "Ray-Ban Aviator Güneş Gözlüğü", "tr", "main", "main"],
  ["h-36", "bebek arabası", "Chicco Bebek Arabası Travel Sistem", "tr", "main", "main"],
  ["h-37", "kahve makinesi", "Philips Espresso Kahve Makinesi", "tr", "main", "main"],
  ["h-38", "matkap", "Bosch Akülü Matkap 18V", "tr", "main", "main"],
];

export const HOLDOUT_CASES: readonly PairCase[] = ROWS.map(
  ([id, query, title, lang, intent, expected]) => ({
    id,
    query,
    title,
    lang,
    intent,
    expected,
    tags: [],
  }),
);
