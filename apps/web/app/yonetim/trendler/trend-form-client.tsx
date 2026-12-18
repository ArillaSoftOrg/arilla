"use client";

import { Button } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import styles from "../admin.module.css";
import { trendCategoryLabel } from "../format.ts";
import { createTrendAction, saveTrendEditorAction } from "./actions.ts";
import {
  applySeasonalSuggestion,
  type ClassificationValue,
  type TermView,
} from "./classification-ui.ts";
import { useSaveNotice } from "./save-notice.tsx";
import { TrendClassificationPicker } from "./trend-classification-picker.tsx";

/** Sunucudan gelen ayrıntılar (tarih ISO metin). */
export interface TrendDetailsView {
  title: string;
  description: string;
  category: string;
  trendType: string;
  heroImageUrl: string | null;
  activeFrom: string | null;
  activeUntil: string | null;
}

const TYPE_OPTIONS = [
  ["evergreen", "Kalıcı"],
  ["seasonal", "Sezonluk"],
  ["campaign", "Kampanya"],
] as const;

/** Başlıktan adres önerisi; core `suggestTrendSlug` ile aynı kural (kayıtta core yeniden doğrular). */
const FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  İ: "i",
  I: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
};
function suggestSlug(title: string): string {
  return [...title]
    .map((ch) => FOLD[ch] ?? ch.toLowerCase())
    .join("")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** ISO → `datetime-local` değeri (tarayıcı saat diliminde). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Dokunulmamış alan özgün ISO değerini korur (milisaniye kaybı yanlış "değişti" üretmesin). */
function fromLocalInput(value: string, original: string | null): string | null {
  if (!value) return null;
  if (original && toLocalInput(original) === value) return original;
  return new Date(value).toISOString();
}

/**
 * Koleksiyon ayrıntıları: oluşturma ve düzenleme. Adres yalnızca oluştururken seçilir,
 * sonra değişmez. Asıl doğrulama core'da (`parseTrendDetails`); buradaki sınırlar erken
 * geri bildirimdir. Düzenlemede formun açıldığı andaki değerler `expected` olarak gider:
 * arada başka biri değiştirdiyse kayıt reddedilir.
 */
export function TrendFormClient(
  props: { terms: TermView[] } & (
    | { mode: "create" }
    | {
        mode: "edit";
        trendId: number;
        slug: string;
        initial: TrendDetailsView;
        initialClassification: ClassificationValue;
      }
  ),
) {
  const router = useRouter();
  const ids = { reason: useId(), description: useId() };
  const initial: TrendDetailsView =
    props.mode === "edit"
      ? props.initial
      : {
          title: "",
          description: "",
          category: "genel",
          trendType: "seasonal",
          heroImageUrl: null,
          activeFrom: null,
          activeUntil: null,
        };
  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(props.mode === "edit" ? props.slug : "");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState(initial.description);
  const seasonalId =
    props.terms.find((t) => t.kind === "theme" && t.slug === "sezonluk" && t.isVisible)?.id ?? null;
  const initialClassification: ClassificationValue =
    props.mode === "edit"
      ? props.initialClassification
      : {
          primaryTermId: null,
          secondaryTermIds: [],
          // Oluşturmada varsayılan tür sezonluk: Sezonluk teması düzenlenebilir öneri olarak gelir.
          themeTermIds: applySeasonalSuggestion({
            prevType: "evergreen",
            nextType: initial.trendType,
            themeIds: [],
            seasonalId,
            dismissed: false,
          }),
        };
  const [classification, setClassification] = useState(initialClassification);
  // Düzenlemede, sezonluk bir koleksiyonda Sezonluk teması yoksa bilinçli kaldırılmış sayılır.
  const [seasonalDismissed, setSeasonalDismissed] = useState(
    props.mode === "edit" &&
      initial.trendType !== "evergreen" &&
      seasonalId !== null &&
      !props.initialClassification.themeTermIds.includes(seasonalId),
  );
  const assignedIds = new Set([
    initialClassification.primaryTermId ?? 0,
    ...initialClassification.secondaryTermIds,
    ...initialClassification.themeTermIds,
  ]);
  const [trendType, setTrendType] = useState(initial.trendType);
  const [heroImageUrl, setHeroImageUrl] = useState(initial.heroImageUrl ?? "");
  const [activeFrom, setActiveFrom] = useState(toLocalInput(initial.activeFrom));
  const [activeUntil, setActiveUntil] = useState(toLocalInput(initial.activeUntil));
  const [curation, setCuration] = useState<"manual" | "auto">("manual");
  const [featured, setFeatured] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean; href?: string } | null>(
    null,
  );

  const saved = useSaveNotice();

  async function submit() {
    setPending(true);
    setMessage(null);
    saved?.setNotice(null);
    const next = {
      title,
      description,
      // Eski kolon sunucuda ilişkilerden türetilir; buradaki değer yok sayılır.
      category: initial.category,
      trendType,
      heroImageUrl: heroImageUrl.trim() || null,
      activeFrom: fromLocalInput(activeFrom, initial.activeFrom),
      activeUntil: fromLocalInput(activeUntil, initial.activeUntil),
    };
    try {
      if (props.mode === "create") {
        const result = await createTrendAction({
          slug,
          details: next,
          classification,
          curation,
          featured,
          reason,
        });
        if (!result.ok) {
          setMessage({ text: result.message, error: true, href: result.reauthHref });
          return;
        }
        if (result.trendId) router.push(`/yonetim/trendler/${result.trendId}`);
        return;
      }
      const result = await saveTrendEditorAction({
        trendId: props.trendId,
        expectedDetails: { ...initial },
        nextDetails: next,
        expectedClassification: initialClassification,
        nextClassification: classification,
        reason,
      });
      if (!result.ok) {
        setMessage({ text: result.message, error: true, href: result.reauthHref });
        return;
      }
      setReason("");
      const text = result.changed ? "Kaydedildi." : "Değişiklik yok.";
      // Yenileme formu yeniden kurar: ileti sınırda tutulur (sınır yoksa yerel).
      if (saved) saved.setNotice(text);
      else setMessage({ text, error: false });
      router.refresh();
    } catch {
      setMessage({ text: "Kaydedilemedi. Tekrar dene.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className={styles.formGrid}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      // Düzenleme başlayınca eski "Kaydedildi." iletisi yanıltmasın.
      onChange={() => saved?.setNotice(null)}
    >
      <label>
        <span className={styles.meta}>Başlık (en çok 120 karakter)</span>
        <input
          required
          maxLength={120}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (props.mode === "create" && !slugTouched) setSlug(suggestSlug(event.target.value));
          }}
        />
      </label>
      <label>
        <span className={styles.meta}>
          {props.mode === "create"
            ? "Adres (/trendler/…; küçük harf, rakam, tire; oluşturduktan sonra değişmez)"
            : "Adres (değişmez: yayınlanmış adres ölmesin)"}
        </span>
        <input
          required
          readOnly={props.mode === "edit"}
          maxLength={80}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={slug}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value.toLowerCase());
          }}
        />
      </label>
      <label htmlFor={ids.description}>
        <span className={styles.meta}>{`Kısa açıklama (${description.length}/280)`}</span>
        <textarea
          id={ids.description}
          className={styles.textArea}
          required
          maxLength={280}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <TrendClassificationPicker
        terms={props.terms}
        value={classification}
        assignedIds={assignedIds}
        onChange={setClassification}
        onThemeToggled={(termId, selected) => {
          if (termId === seasonalId) setSeasonalDismissed(!selected);
        }}
        legacyCategoryLabel={trendCategoryLabel}
      />
      <label>
        <span className={styles.meta}>Sezon / tür</span>
        <select
          value={trendType}
          onChange={(event) => {
            const nextType = event.target.value;
            setClassification((current) => ({
              ...current,
              themeTermIds: applySeasonalSuggestion({
                prevType: trendType,
                nextType,
                themeIds: current.themeTermIds,
                seasonalId,
                dismissed: seasonalDismissed,
              }),
            }));
            setTrendType(nextType);
          }}
        >
          {TYPE_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.row}>
        <label>
          <span className={styles.meta}>Yayın penceresi başlangıcı (isteğe bağlı)</span>
          <input
            type="datetime-local"
            value={activeFrom}
            onChange={(event) => setActiveFrom(event.target.value)}
          />
        </label>
        <label>
          <span className={styles.meta}>Yayın penceresi bitişi (isteğe bağlı)</span>
          <input
            type="datetime-local"
            value={activeUntil}
            onChange={(event) => setActiveUntil(event.target.value)}
          />
        </label>
      </div>
      <label>
        <span className={styles.meta}>
          Kapak dış adresi (isteğe bağlı https; dosya yüklemek için yukarıdaki Kapak görseli
          bölümünü kullan. Adres değişirse yüklenmiş kapağın kaynak kaydı ve odağı silinir)
        </span>
        <input
          inputMode="url"
          maxLength={2048}
          autoCapitalize="none"
          spellCheck={false}
          value={heroImageUrl}
          onChange={(event) => setHeroImageUrl(event.target.value)}
        />
      </label>
      {props.mode === "create" ? (
        <>
          <fieldset className={styles.formGrid}>
            <legend className={styles.filterLabel}>Koleksiyon türü</legend>
            <label className={styles.row}>
              <input
                type="radio"
                name="curation"
                checked={curation === "manual"}
                onChange={() => setCuration("manual")}
              />
              Elle seçilmiş: ürünleri editör seçer; otomatik küratör dokunmaz.
            </label>
            <label className={styles.row}>
              <input
                type="radio"
                name="curation"
                checked={curation === "auto"}
                onChange={() => setCuration("auto")}
              />
              Otomatik: ürünleri curate toplu işi profiline göre seçer.
            </label>
          </fieldset>
          <label className={styles.row}>
            <input
              type="checkbox"
              checked={featured}
              onChange={(event) => setFeatured(event.target.checked)}
            />
            Öne çıkar (yayınlandığında “Öne Çıkanlar” bölümünde)
          </label>
        </>
      ) : null}
      <label htmlFor={ids.reason}>
        <span className={styles.filterLabel}>Gerekçe (zorunlu, 5–500 karakter)</span>
        <textarea
          id={ids.reason}
          className={styles.textArea}
          required
          minLength={5}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {!message && saved?.notice ? (
        <p role="status" className={styles.muted}>
          {saved.notice}
        </p>
      ) : null}
      {message ? (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? styles.statusBad : styles.muted}
        >
          {message.text}
          {message.href ? (
            <>
              {" "}
              <a href={message.href}>Yeniden giriş yap</a>
            </>
          ) : null}
        </p>
      ) : null}
      <div className={styles.row}>
        <Button type="submit" variant="primary" disabled={pending || reason.trim().length < 5}>
          {pending ? "Kaydediliyor…" : props.mode === "create" ? "Taslak oluştur" : "Kaydet"}
        </Button>
      </div>
    </form>
  );
}
