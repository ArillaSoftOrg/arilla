"use client";

import { Button } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState, useTransition } from "react";
import styles from "../../admin.module.css";
import { AdminDialog, DialogActions } from "../../admin-dialog-client.tsx";
import {
  renameTrendTermAction,
  reorderTrendTermsAction,
  setTrendTermDescriptionAction,
  type TrendActionResult,
} from "../actions.ts";
import {
  reorderShowcaseMembersAction,
  setShowcaseArchivedAction,
  setShowcaseLimitAction,
  setShowcaseMemberAction,
  setShowcasePublishedAction,
  setShowcaseScheduleAction,
} from "./actions.ts";

/** Her vitrin işlemi: küçük form + zorunlu gerekçe (5–500) + sonuç iletisi. */
function ReasonDialog({
  trigger,
  title,
  description,
  submit,
  disabled = false,
  triggerDisabled = false,
  action,
  children,
}: {
  trigger: string;
  title: string;
  description?: string;
  submit: string;
  disabled?: boolean;
  triggerDisabled?: boolean;
  action: (reason: string) => Promise<TrendActionResult>;
  children?: ReactNode;
}) {
  const router = useRouter();
  const reasonId = useId();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TrendActionResult | null>(null);
  const [reason, setReason] = useState("");
  return (
    <AdminDialog
      triggerLabel={trigger}
      triggerDisabled={triggerDisabled}
      title={title}
      description={description}
    >
      {(close) => (
        <form
          className={styles.formGrid}
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const response = await action(reason);
              setResult(response);
              if (response.ok) {
                setReason("");
                close();
                router.refresh();
              }
            });
          }}
        >
          {children}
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
          <div aria-live="polite">
            {result && !result.ok ? (
              <p className={styles.statusBad} role="alert">
                {result.message}{" "}
                {result.reauthHref ? <a href={result.reauthHref}>Yeniden giriş yap</a> : null}
              </p>
            ) : null}
          </div>
          <DialogActions>
            <Button type="button" variant="secondary" onClick={close}>
              Vazgeç
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={disabled || pending || reason.trim().length < 5}
            >
              {pending ? "Uygulanıyor…" : submit}
            </Button>
          </DialogActions>
        </form>
      )}
    </AdminDialog>
  );
}

export function TitleDialog({ termId, label }: { termId: number; label: string }) {
  const [value, setValue] = useState(label);
  return (
    <ReasonDialog
      trigger="Başlığı düzenle"
      title="Vitrin başlığı"
      submit="Kaydet"
      disabled={!value.trim()}
      action={(reason) =>
        renameTrendTermAction({ termId, expectedLabel: label, label: value, reason })
      }
    >
      <label>
        <span className={styles.filterLabel}>Başlık (1–60 karakter)</span>
        <input
          name="label"
          maxLength={60}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
    </ReasonDialog>
  );
}

export function DescriptionDialog({
  termId,
  description,
}: {
  termId: number;
  description: string | null;
}) {
  const [value, setValue] = useState(description ?? "");
  return (
    <ReasonDialog
      trigger="Açıklamayı düzenle"
      title="Vitrin açıklaması"
      submit="Kaydet"
      action={(reason) =>
        setTrendTermDescriptionAction({
          termId,
          expectedDescription: description,
          description: value,
          reason,
        })
      }
    >
      <label>
        <span className={styles.filterLabel}>Açıklama (isteğe bağlı, en çok 200 karakter)</span>
        <textarea
          name="description"
          className={styles.textArea}
          style={{ minHeight: "5rem" }}
          maxLength={200}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
    </ReasonDialog>
  );
}

export function PublishDialog({ termId, published }: { termId: number; published: boolean }) {
  return (
    <ReasonDialog
      trigger={published ? "Yayından kaldır" : "Yayınla"}
      title={published ? "Vitrini yayından kaldır" : "Vitrini yayınla"}
      description={
        published
          ? "Koleksiyonlar ve sıraları korunur; yalnız vitrin sayfadan kalkar."
          : "Yayın tarihleri içinde ve en az bir yayındaki koleksiyonu varsa sayfada görünür."
      }
      submit={published ? "Yayından kaldır" : "Yayınla"}
      action={(reason) => setShowcasePublishedAction({ termId, published: !published, reason })}
    />
  );
}

export function ScheduleDialog({
  termId,
  firstDay,
  lastDay,
}: {
  termId: number;
  firstDay: string | null;
  lastDay: string | null;
}) {
  const [first, setFirst] = useState(firstDay ?? "");
  const [last, setLast] = useState(lastDay ?? "");
  return (
    <ReasonDialog
      trigger="Tarihleri düzenle"
      title="Yayın tarihleri"
      description="Europe/Istanbul gün sınırları; bitiş günü dahil. Boş alan sınırsızdır."
      submit="Kaydet"
      action={(reason) =>
        setShowcaseScheduleAction({
          termId,
          expectedFirstDay: firstDay,
          expectedLastDay: lastDay,
          firstDay: first || null,
          lastDay: last || null,
          reason,
        })
      }
    >
      <label>
        <span className={styles.filterLabel}>Başlangıç günü</span>
        <input
          name="firstDay"
          type="date"
          value={first}
          onChange={(event) => setFirst(event.target.value)}
        />
      </label>
      <label>
        <span className={styles.filterLabel}>Bitiş günü (dahil)</span>
        <input
          name="lastDay"
          type="date"
          value={last}
          onChange={(event) => setLast(event.target.value)}
        />
      </label>
    </ReasonDialog>
  );
}

export function ArchiveDialog({ termId, archived }: { termId: number; archived: boolean }) {
  return (
    <ReasonDialog
      trigger={archived ? "Arşivden çıkar" : "Arşivle"}
      title={archived ? "Vitrini arşivden çıkar" : "Vitrini arşivle"}
      description={
        archived
          ? "Vitrin taslak olarak döner; yeniden yayınlaman gerekir."
          : "Vitrin yayından kalkar. Koleksiyonlar ve bağlantıları silinmez."
      }
      submit={archived ? "Arşivden çıkar" : "Arşivle"}
      action={(reason) => setShowcaseArchivedAction({ termId, archived: !archived, reason })}
    />
  );
}

export function AddMemberDialog({
  termId,
  candidates,
}: {
  termId: number;
  candidates: { trendId: number; title: string; status: string }[];
}) {
  const [picked, setTrendId] = useState(0);
  // Eklenen koleksiyon aday listesinden düşer: eski seçim taşınmaz.
  const trendId = candidates.some((c) => c.trendId === picked) ? picked : 0;
  return (
    <ReasonDialog
      trigger="Koleksiyon ekle"
      title="Vitrine koleksiyon ekle"
      description="Koleksiyon kopyalanmaz; ana kategorisinde ve diğer vitrinlerde kalmaya devam eder."
      submit="Ekle"
      triggerDisabled={candidates.length === 0}
      disabled={trendId === 0}
      action={(reason) => setShowcaseMemberAction({ termId, trendId, member: true, reason })}
    >
      <label>
        <span className={styles.filterLabel}>Koleksiyon</span>
        <select
          name="trendId"
          value={trendId}
          onChange={(event) => setTrendId(Number(event.target.value))}
        >
          <option value={0}>Seç</option>
          {candidates.map((c) => (
            <option key={c.trendId} value={c.trendId}>
              {c.title}
              {c.status === "published" ? "" : " (taslak)"}
            </option>
          ))}
        </select>
      </label>
    </ReasonDialog>
  );
}

export function RemoveMemberDialog({
  termId,
  trendId,
  title,
}: {
  termId: number;
  trendId: number;
  title: string;
}) {
  return (
    <ReasonDialog
      trigger="Çıkar"
      title={`Vitrinden çıkar: ${title}`}
      description="Yalnız bu vitrinle bağlantısı kaldırılır; koleksiyon silinmez."
      submit="Çıkar"
      action={(reason) => setShowcaseMemberAction({ termId, trendId, member: false, reason })}
    />
  );
}

/** `ids`: mevcut tam sıra; `index` konumundaki öğe bir yukarı ya da aşağı alınır. */
function swapped(ids: number[], index: number, step: -1 | 1): number[] {
  const next = [...ids];
  [next[index], next[index + step]] = [next[index + step] as number, next[index] as number];
  return next;
}

export function MoveMemberDialog({
  termId,
  ids,
  index,
  step,
}: {
  termId: number;
  ids: number[];
  index: number;
  step: -1 | 1;
}) {
  return (
    <ReasonDialog
      trigger={step === -1 ? "Yukarı" : "Aşağı"}
      title="Vitrin içi sırayı değiştir"
      description="Sıra kaydedilince vitrin bu sırayla gösterilir."
      submit="Taşı"
      triggerDisabled={index + step < 0 || index + step >= ids.length}
      action={(reason) =>
        reorderShowcaseMembersAction({
          termId,
          orderedIds: swapped(ids, index, step),
          expectedIds: ids,
          reason,
        })
      }
    />
  );
}

/** Vitrinlerin kendi aralarındaki sırası = tema sırası. */
export function MoveShowcaseDialog({
  ids,
  index,
  step,
}: {
  ids: number[];
  index: number;
  step: -1 | 1;
}) {
  return (
    <ReasonDialog
      trigger={step === -1 ? "Yukarı" : "Aşağı"}
      title="Vitrin sırasını değiştir"
      submit="Taşı"
      triggerDisabled={index + step < 0 || index + step >= ids.length}
      action={(reason) =>
        reorderTrendTermsAction({
          kind: "theme",
          orderedIds: swapped(ids, index, step),
          expectedIds: ids,
          reason,
        })
      }
    />
  );
}

export function LimitDialog({ limit }: { limit: number }) {
  const [value, setValue] = useState(String(limit));
  return (
    <ReasonDialog
      trigger="Sınırı değiştir"
      title="Aynı anda gösterilen vitrin sayısı"
      description="Sıradaki ilk uygun vitrinler gösterilir. 0 = hiçbiri."
      submit="Kaydet"
      disabled={value.trim() === ""}
      action={(reason) => setShowcaseLimitAction({ limit: Number(value), expected: limit, reason })}
    >
      <label>
        <span className={styles.filterLabel}>Sınır (0–10)</span>
        <input
          name="limit"
          type="number"
          min={0}
          max={10}
          step={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
    </ReasonDialog>
  );
}
