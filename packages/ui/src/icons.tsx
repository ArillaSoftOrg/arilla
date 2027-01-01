import type { ReactNode } from "react";

export interface IconProps {
  className?: string;
  /** Piksel boyutu (genislik = yukseklik). Verilmezse ikonun varsayilani. */
  size?: number;
}

/**
 * CLAUDE.md: font/ikon ucuncu taraf CDN'den cekilmez - satir-ici SVG.
 * `currentColor` kullanir, tasiyici elementin `color`'undan miras alir.
 * Hepsi dekoratiftir (`aria-hidden`); erisilebilir isim tasiyici
 * dugmede/baglantida (`aria-label` veya gorunur metin) durur.
 */
function Svg({
  className,
  size,
  defaultSize,
  children,
}: IconProps & { defaultSize: number; children: ReactNode }) {
  const px = size ?? defaultSize;
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={px}
      height={px}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** Sohbet satiri yer tutucusu (karar 0284): temsili gorsel yokken notr simge. */
export function ChatBubbleIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H10l-4 3.5V16.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5Z" />
    </Svg>
  );
}

/** Yeni arama eylemi: kalem/arti motifi yerine buyutec + arti (karar 0284). */
export function NewSearchIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** Fotograf/gorsel yukleme aksiyonu icin - cok soyut bir "+" yerine
 * taninabilir bir resim cercevesi motifi. */
export function ImageIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m4 17 5-5 3 3 4-4 4 4" />
    </Svg>
  );
}

/** Karsilastirma: karsilikli iki ok (iki secenegi yan yana tartma). */
export function CompareIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M4 8h14" />
      <path d="m15 4.5 3.5 3.5-3.5 3.5" />
      <path d="M20 16H6" />
      <path d="m9 12.5-3.5 3.5 3.5 3.5" />
    </Svg>
  );
}

/** Gorselle benzerini bulma: resim cercevesi kosesinde buyutec. */
export function ImageSearchIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M20 11V5.5A1.5 1.5 0 0 0 18.5 4h-13A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H11" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 16 4-4 3 3" />
      <circle cx="16.5" cy="16.5" r="3" />
      <path d="m21 21-2.4-2.4" />
    </Svg>
  );
}

/** Gonder dugmesi: yukari ok (sohbet girisi). */
export function ArrowUpIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </Svg>
  );
}

/** Metni kopyala. */
export function CopyIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M9 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Svg>
  );
}

/** Geri bildirim: begendim (cizgili basparmak; dolgu yok, durum `aria-pressed` ile). */
export function ThumbUpIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3Zm0 0 4-8a2 2 0 0 1 2 2v4h5.2a2 2 0 0 1 2 2.3l-1.1 6.5A2 2 0 0 1 17.1 20H7" />
    </Svg>
  );
}

/** Geri bildirim: begenmedim. */
export function ThumbDownIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M17 13V4h3a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-3Zm0 0-4 8a2 2 0 0 1-2-2v-4H5.8a2 2 0 0 1-2-2.3l1.1-6.5A2 2 0 0 1 6.9 4H17" />
    </Svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  );
}

/** "Metinle ara" adimi icin - buyutec motifi. */
export function SearchIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={22}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.35-4.35" />
    </Svg>
  );
}

/** "Baglantiyla bul" adimi icin - zincir halkasi motifi. */
export function LinkIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={22}>
      <path d="M9.5 14.5 14.5 9.5" />
      <path d="M11 6.5 12.5 5a3.5 3.5 0 0 1 5 5L16 11.5" />
      <path d="M13 17.5 11.5 19a3.5 3.5 0 0 1-5-5L8 12.5" />
    </Svg>
  );
}

/** Paylaşım bağlantısını kapatma (karar 0397). */
export function LinkOffIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={22}>
      <path d="M9.5 14.5 14.5 9.5" />
      <path d="M11 6.5 12.5 5a3.5 3.5 0 0 1 5 5L16 11.5" />
      <path d="M13 17.5 11.5 19a3.5 3.5 0 0 1-5-5L8 12.5" />
      <path d="M4 4l16 16" />
    </Svg>
  );
}

/** Kapatma (modal, panel, temizle). */
export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

/** Satir sonu / "Tumunu gor" yonlendirmesi. */
export function ChevronRightIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  );
}

/** Acilir menu tetigi: kapali. */
export function ChevronDownIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

/** Acilir menu tetigi: acik. */
export function ChevronUpIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="m6 15 6-6 6 6" />
    </Svg>
  );
}

/** Onceki sayfa. */
export function ChevronLeftIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="m15 6-6 6 6 6" />
    </Svg>
  );
}

/** Paylas: kutudan yukari cikan ok. */
export function ShareIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M12 15V4M8 8l4-4 4 4" />
      <path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </Svg>
  );
}

/** Silme eylemi (cop kutusu). */
export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M10 11v5M14 11v5" />
    </Svg>
  );
}

/** Yeni sekmede/magazada acilan dis baglanti. */
export function ExternalLinkIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={16}>
      <path d="M14 4h6v6" />
      <path d="M20 4 11 13" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Svg>
  );
}

/** Tema kontrolu (karar 0092): acik temaya gecis isareti. */
export function SunIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </Svg>
  );
}

/** Tema kontrolu (karar 0092): koyu temaya gecis isareti. */
export function MoonIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </Svg>
  );
}

/** Kaydet/kaydedildi isareti. `filled`: kayitli durum (dolgu `currentColor`). */
export function HeartIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Svg {...props} defaultSize={20}>
      <path
        d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"
        fill={filled ? "currentColor" : "none"}
      />
    </Svg>
  );
}

/** Hesap alanindaki "Cikis" eylemi. */
export function LogoutIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 17l5-5-5-5M21 12H9" />
    </Svg>
  );
}

/** Resmi Instagram profil baglantisi. Erisilebilir ad tasiyici baglantidadir. */
export function InstagramIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={28}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.75" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** Resmi X (Twitter) profil baglantisi. */
export function XIcon(props: IconProps) {
  const px = props.size ?? 28;
  return (
    <svg
      className={props.className}
      viewBox="0 0 24 24"
      width={px}
      height={px}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
    </svg>
  );
}

/** Resmi TikTok profil baglantisi. */
export function TikTokIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={28}>
      <path d="M15 4v10.5a4.5 4.5 0 1 1-3.5-4.4" />
      <path d="M15 4c.8 2.4 2.5 3.8 5 4" />
    </Svg>
  );
}

/** Resmi LinkedIn profil baglantisi. */
export function LinkedInIcon(props: IconProps) {
  const px = props.size ?? 28;
  return (
    <svg
      className={props.className}
      viewBox="0 0 24 24"
      width={px}
      height={px}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5.34 3.5A2.34 2.34 0 1 1 5.34 8.18 2.34 2.34 0 0 1 5.34 3.5ZM3.32 9.82h4.04V22H3.32V9.82Zm6.36 0h3.87v1.67h.05c.54-1.02 1.86-2.1 3.82-2.1 4.08 0 4.84 2.69 4.84 6.18V22h-4.03v-5.7c0-1.36-.03-3.11-1.9-3.11-1.9 0-2.19 1.48-2.19 3.01V22H9.68V9.82Z" />
    </svg>
  );
}

/** Sifre gosterme dugmesi: sifre gizliyken "goster" eylemini anlatir. */
export function BellIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}

export function BookmarkIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M6 4h12v17l-6-4-6 4Z" />
    </Svg>
  );
}

/** Basarili islem isareti (karar 0376): renk kullanan yer verir. */
export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M20 12a8 8 0 1 1-2.5-5.8" />
      <path d="M20 4v5h-5" />
    </Svg>
  );
}

export function CapsLockIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M12 3 4 11h4v5h8v-5h4l-8-8Z" />
      <path d="M8 20h8" />
    </Svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

/** Sifre gosterme dugmesi: sifre gorunurken "gizle" eylemini anlatir. */
export function EyeOffIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={20}>
      <path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4.4-1" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      <path d="m3 3 18 18" />
    </Svg>
  );
}

/** Serbest cevap / duzenleme: kalem. */
export function PencilIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={16}>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" />
      <path d="m13.5 6.5 4 4" />
    </Svg>
  );
}

export function TrendingDownIcon(props: IconProps) {
  return (
    <Svg {...props} defaultSize={18}>
      <path d="M22 17l-8.5-8.5-5 5L2 7" />
      <path d="M16 17h6v-6" />
    </Svg>
  );
}

const CATEGORY_PATHS: Record<string, string> = {
  moda: "M9 3 4 6l2 4 2-1v12h8V9l2 1 2-4-5-3a3 3 0 0 1-6 0z",
  elektronik: "M4 5h16v11H4zM2 20h20",
  kozmetik: "M9 10h6v11H9zM10 10V6l4-3v7",
  "ev-yasam": "M3 11l9-8 9 8M5 10v11h14V10",
  "spor-outdoor": "M6 6v12M3 9v6M18 6v12M21 9v6M6 12h12",
  "anne-bebek": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 14c1.5 1.5 4.5 1.5 6 0M9 9h.01M15 9h.01",
  otomotiv: "M3 17v-5l2-5h14l2 5v5zM3 12h18M7 17v2M17 17v2",
  "yurt-disi":
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
};

/** Section mark; keys without a drawing get a tag. */
export function CategoryIcon({ name, ...props }: IconProps & { name: string }) {
  return (
    <Svg {...props} defaultSize={24}>
      <path d={CATEGORY_PATHS[name] ?? "M3 12V3h9l9 9-9 9zM7.5 7.5h.01"} />
    </Svg>
  );
}
