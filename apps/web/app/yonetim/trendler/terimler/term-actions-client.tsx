"use client";

import { Button } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import styles from "../../admin.module.css";
import { AdminDialog, DialogActions } from "../../admin-dialog-client.tsx";
import {
  createTrendTermAction,
  renameTrendTermAction,
  reorderTrendTermsAction,
  setTrendTermDescriptionAction,
  setTrendTermPriorityAction,
  setTrendTermVisibilityAction,
  type TrendActionResult,
} from "../actions.ts";

export interface TermRowControls {
  id: number;
  kind: "category" | "theme";
  label: string;
  isVisible: boolean;
  /** Tekilleştirme önceliği (yalnız temalar için düzenlenir). */
  dedupeRank: number;
  /** Tema açıklaması (yalnız temalar için düzenlenir); yok = null. */
  description: string | null;
  /** Türdeki tüm terim kimlikleri, mevcut sırayla (gizliler dahil): sıra işlemi tam listeyi yazar. */
  kindOrder: number[];
  index: number;
}

type Operation =
  | { kind: "rename" }
  | { kind: "visibility"; visible: boolean }
  | { kind: "priority" }
  | { kind: "description" }
  | { kind: "move"; direction: "up" | "down" };

function label(op: Operation): string {
  if (op.kind === "rename") return "Etiketi değiştir";
  if (op.kind === "priority") return "Tekilleştirme önceliğini değiştir";
  if (op.kind === "description") return "Açıklamayı değiştir";
  if (op.kind === "visibility") return op.visible ? "Göster" : "Gizle (atamalar korunur)";
  return op.direction === "up" ? "Sırada yukarı taşı" : "Sırada aşağı taşı";
}

function Failure({ result }: { result: TrendActionResult | null }) {
  return (
    <div aria-live="polite">
      {result && !result.ok ? (
        <p className={styles.statusBad} role="alert">
          {result.message}{" "}
          {result.reauthHref ? <a href={result.reauthHref}>Yeniden giriş yap</a> : null}
        </p>
      ) : null}
    </div>
  );
}

/** Terim satırı işlemleri: etiket, gizleme/gösterme, sıra. Her işlem gerekçe ister (5–500). */
export function TermActionsClient({ row }: { row: TermRowControls }) {
  const router = useRouter();
  const reasonId = useId();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TrendActionResult | null>(null);
  const operations: Operation[] = [
    { kind: "rename" },
    { kind: "visibility", visible: !row.isVisible },
    ...(row.index > 0 ? [{ kind: "move" as const, direction: "up" as const }] : []),
    ...(row.index < row.kindOrder.length - 1
      ? [{ kind: "move" as const, direction: "down" as const }]
      : []),
    ...(row.kind === "theme"
      ? [{ kind: "priority" as const }, { kind: "description" as const }]
      : []),
  ];
  const [selected, setSelected] = useState(0);
  const [newLabel, setNewLabel] = useState(row.label);
  const [newRank, setNewRank] = useState(String(row.dedupeRank));
  const [newDescription, setNewDescription] = useState(row.description ?? "");
  const [reason, setReason] = useState("");
  const op = operations[selected] ?? operations[0];

  function run(close: () => void) {
    if (!op) return;
    startTransition(async () => {
      let response: TrendActionResult;
      if (op.kind === "rename") {
        response = await renameTrendTermAction({
          termId: row.id,
          expectedLabel: row.label,
          label: newLabel,
          reason,
        });
      } else if (op.kind === "description") {
        response = await setTrendTermDescriptionAction({
          termId: row.id,
          expectedDescription: row.description,
          description: newDescription,
          reason,
        });
      } else if (op.kind === "priority") {
        response = await setTrendTermPriorityAction({
          termId: row.id,
          expectedRank: row.dedupeRank,
          rank: newRank.trim() === "" ? Number.NaN : Number(newRank),
          reason,
        });
      } else if (op.kind === "visibility") {
        response = await setTrendTermVisibilityAction({
          termId: row.id,
          expectedVisible: row.isVisible,
          visible: op.visible,
          reason,
        });
      } else {
        const next = [...row.kindOrder];
        const target = op.direction === "up" ? row.index - 1 : row.index + 1;
        [next[row.index], next[target]] = [next[target] as number, next[row.index] as number];
        response = await reorderTrendTermsAction({
          kind: row.kind,
          orderedIds: next,
          expectedIds: row.kindOrder,
          reason,
        });
      }
      setResult(response);
      if (response.ok) {
        setReason("");
        close();
        router.refresh();
      }
    });
  }

  return (
    <AdminDialog
      triggerLabel="Değiştir"
      title={`Terim: ${row.label}`}
      description="Terimler silinmez, gizlenir. Gizlenen terim yeni atanamaz; mevcut atamalar korunur. Her değişiklik denetim kaydına yazılır."
    >
      {(close) => (
        <form
          className={styles.formGrid}
          onSubmit={(event) => {
            event.preventDefault();
            run(close);
          }}
        >
          <fieldset className={styles.formGrid}>
            <legend className={styles.filterLabel}>İşlem</legend>
            {operations.map((candidate, index) => (
              <label key={label(candidate)}>
                <span className={styles.row}>
                  <input
                    type="radio"
                    name="islem"
                    checked={index === selected}
                    onChange={() => setSelected(index)}
                  />
                  {label(candidate)}
                </span>
              </label>
            ))}
          </fieldset>
          {op?.kind === "rename" ? (
            <label>
              <span className={styles.filterLabel}>Yeni etiket (1–60 karakter)</span>
              <input
                name="label"
                maxLength={60}
                value={newLabel}
                onChange={(event) => setNewLabel(event.target.value)}
              />
            </label>
          ) : null}
          {op?.kind === "description" ? (
            <DescriptionField value={newDescription} onChange={setNewDescription} />
          ) : null}
          {op?.kind === "priority" ? (
            <label>
              <span className={styles.filterLabel}>Tekilleştirme önceliği (0–9999)</span>
              <input
                name="rank"
                type="number"
                min={0}
                max={9999}
                step={1}
                value={newRank}
                onChange={(event) => setNewRank(event.target.value)}
              />
              <span className={styles.meta}>
                Düşük sayı yüksek öncelik demektir: birden çok temadaki koleksiyon, en düşük sayılı
                temanın şeridinde görünür. Eşitlikte sayfa sırası, sonra kimlik belirler. Sayfa
                sırasını (sıra) değiştirmez.
              </span>
            </label>
          ) : null}
          <label htmlFor={reasonId}>
            <span className={styles.filterLabel}>Gerekçe (zorunlu, 5–500 karakter)</span>
            <textarea
              id={reasonId}
              name="reason"
              className={styles.textArea}
              style={{ minHeight: "6rem" }}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={5}
              maxLength={500}
              required
            />
          </label>
          <Failure result={result} />
          <DialogActions>
            <Button type="button" variant="secondary" onClick={close}>
              Vazgeç
            </Button>
            <Button type="submit" variant="primary" disabled={pending || reason.trim().length < 5}>
              {pending ? "Uygulanıyor…" : "Uygula"}
            </Button>
          </DialogActions>
        </form>
      )}
    </AdminDialog>
  );
}

/** Yeni terim: slug oluştururken seçilir ve değişmez; kategori ve temalar ortak slug alanını paylaşır. */
const DESCRIPTION_MAX = 200;

/** Tema açıklaması: isteğe bağlı, en çok 200 karakter, karakter sayacı. Boş = açıklama yok. */
function DescriptionField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const counterId = useId();
  return (
    <label>
      <span className={styles.filterLabel}>Açıklama (isteğe bağlı, en çok 200 karakter)</span>
      <textarea
        name="description"
        className={styles.textArea}
        style={{ minHeight: "5rem" }}
        maxLength={DESCRIPTION_MAX}
        aria-describedby={counterId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={counterId} className={styles.meta} data-testid="description-counter">
        {[...value].length}/{DESCRIPTION_MAX}. Boş bırakılırsa tema şeridinde açıklama gösterilmez.
      </span>
    </label>
  );
}

export function TermCreateClient({ kind }: { kind: "category" | "theme" }) {
  const router = useRouter();
  const reasonId = useId();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TrendActionResult | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [reason, setReason] = useState("");
  return (
    <AdminDialog
      triggerLabel={kind === "category" ? "Yeni kategori" : "Yeni tema"}
      title={kind === "category" ? "Yeni kategori" : "Yeni tema"}
      description="Sıranın sonuna eklenir. Slug değişmez (sayfa adresleri ve bağlantılar bozulmasın)."
    >
      {(close) => (
        <form
          className={styles.formGrid}
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const response = await createTrendTermAction({
                kind,
                slug,
                label: name,
                description: kind === "theme" ? description : undefined,
                reason,
              });
              setResult(response);
              if (response.ok) {
                setSlug("");
                setName("");
                setDescription("");
                setReason("");
                close();
                router.refresh();
              }
            });
          }}
        >
          <label>
            <span className={styles.filterLabel}>Etiket (1–60 karakter)</span>
            <input
              name="label"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            <span className={styles.filterLabel}>Slug (küçük harf, rakam, tire)</span>
            <input
              name="slug"
              required
              maxLength={60}
              autoCapitalize="none"
              spellCheck={false}
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
            />
          </label>
          {kind === "theme" ? (
            <DescriptionField value={description} onChange={setDescription} />
          ) : null}
          <label htmlFor={reasonId}>
            <span className={styles.filterLabel}>Gerekçe (zorunlu, 5–500 karakter)</span>
            <textarea
              id={reasonId}
              name="reason"
              className={styles.textArea}
              style={{ minHeight: "6rem" }}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={5}
              maxLength={500}
              required
            />
          </label>
          <Failure result={result} />
          <DialogActions>
            <Button type="button" variant="secondary" onClick={close}>
              Vazgeç
            </Button>
            <Button type="submit" variant="primary" disabled={pending || reason.trim().length < 5}>
              {pending ? "Oluşturuluyor…" : "Oluştur"}
            </Button>
          </DialogActions>
        </form>
      )}
    </AdminDialog>
  );
}
