"use client";

import { Button } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState } from "react";
import styles from "../admin.module.css";
import { ConfirmButton } from "../confirm-button-client.tsx";
import { clearTrendCoverAction, setTrendCoverSettingsAction } from "./actions.ts";
import {
  CENTER,
  COVER_KIND_LABELS,
  COVER_RATIOS,
  type CoverKind,
  checkFile,
  FIELD_LIMITS,
  type FileCheck,
  type Focal,
  fieldRules,
  focalFromPointer,
  focalPosition,
  moveFocal,
  type ProvenanceForm,
  percent,
  provenanceForSubmit,
  UPLOAD_KINDS,
  uploadErrorMessage,
  validateProvenance,
} from "./cover-ui.ts";
import { useSaveNotice } from "./save-notice.tsx";
import coverStyles from "./trend-cover.module.css";

/** Sunucudan gelen kapak kaydı (`TrendEditor.cover`). */
export interface CoverView {
  heroImageUrl: string;
  mediaKey: string | null;
  focal: Focal | null;
  sourceKind: string | null;
  note: string | null;
  licenseRef: string | null;
  aiProvider: string | null;
  aiModel: string | null;
}

interface Message {
  text: string;
  error: boolean;
  href?: string | undefined;
  refresh?: boolean;
}

interface XhrResult {
  status: number;
  body: { error?: string; message?: string } | null;
}

/** `fetch` yükleme ilerlemesi vermez; XHR verir. */
function xhrUpload(
  url: string,
  form: FormData,
  onProgress: (ratio: number) => void,
): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.responseType = "text";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("abort"));
    xhr.onload = () => {
      let body: XhrResult["body"] = null;
      try {
        body = JSON.parse(xhr.responseText) as XhrResult["body"];
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body });
    };
    xhr.send(form);
  });
}

function readDims(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const toForm = (cover: CoverView | null): ProvenanceForm => ({
  kind: (cover?.sourceKind as CoverKind | null) ?? "",
  note: cover?.note ?? "",
  licenseRef: cover?.licenseRef ?? "",
  aiProvider: cover?.aiProvider ?? "",
  aiModel: cover?.aiModel ?? "",
});

/**
 * Editoryal kapak yönetimi (karar 0318): dosya seçme/yükleme/değiştirme/kaldırma, kaynak ve hak kaydı,
 * odak noktası (işaretçi + klavye + sayı alanları) ve dört oranda canlı önizleme. Dosya
 * `POST /api/yonetim/trendler/[id]/kapak`'a gider (ilerleme için XHR); odak/kaynak ve kaldırma
 * server action'larıdır. `expected` formun açıldığı andaki kapaktır: arada değiştiyse conflict.
 */
export function TrendCoverClient({
  trendId,
  cover,
  uploadEnabled,
}: {
  trendId: number;
  cover: CoverView | null;
  uploadEnabled: boolean;
}) {
  const router = useRouter();
  const saved = useSaveNotice();
  const ids = {
    file: useId(),
    kind: useId(),
    reason: useId(),
    note: useId(),
    license: useId(),
    provider: useId(),
    model: useId(),
    fx: useId(),
    fy: useId(),
  };
  const expected = {
    heroImageUrl: cover?.heroImageUrl ?? null,
    heroMediaKey: cover?.mediaKey ?? null,
  };

  const [file, setFile] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [fileCheck, setFileCheck] = useState<FileCheck | null>(null);
  const [prov, setProv] = useState<ProvenanceForm>(toForm(cover));
  const [focal, setFocal] = useState<Focal>(cover?.focal ?? CENTER);
  const [focalSet, setFocalSet] = useState(cover?.focal != null);
  const [reason, setReason] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const dragging = useRef(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const previewUrl = localUrl ?? cover?.heroImageUrl ?? null;
  const imageBroken = previewUrl !== null && failedUrl === previewUrl;
  const isUpload = file !== null;
  const rules = fieldRules(prov.kind);
  const isLegacyKind = prov.kind === "legacy_url";
  const kindOptions: CoverKind[] = [
    ...UPLOAD_KINDS,
    ...(cover && cover.mediaKey === null ? (["legacy_url"] as CoverKind[]) : []),
  ];

  useEffect(() => {
    return () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [localUrl]);

  async function onPickFile(next: File | null) {
    setMessage(null);
    setProgress(null);
    if (localUrl) URL.revokeObjectURL(localUrl);
    if (!next) {
      setFile(null);
      setLocalUrl(null);
      setFileCheck(null);
      return;
    }
    const url = URL.createObjectURL(next);
    const dims = await readDims(url);
    const check = checkFile(next, dims);
    setFileCheck(check);
    setFile(check.error ? null : next);
    setLocalUrl(check.error ? null : url);
    if (check.error) URL.revokeObjectURL(url);
    if (!check.error) {
      // Yeni görselin odağı sıfırlanır (eski görselin konumu anlamsız).
      setFocal(CENTER);
      setFocalSet(false);
      if (prov.kind === "legacy_url") setProv((p) => ({ ...p, kind: "" }));
    }
  }

  function setFocalPoint(next: Focal) {
    setFocal(next);
    setFocalSet(true);
  }
  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setFocalPoint(focalFromPointer(rect, event.clientX, event.clientY));
  }
  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const { key, shiftKey } = event;
    if (!moveFocal(CENTER, key, shiftKey)) return;
    event.preventDefault();
    // Ardışık tuş vuruşları bayat durumdan hesaplanmasın: işlevsel güncelleme.
    setFocal((current) => moveFocal(current, key, shiftKey) ?? current);
    setFocalSet(true);
  }

  function fail(text: string, href?: string, refresh = false) {
    setMessage({ text, error: true, href, refresh });
  }
  function succeeded(text: string) {
    setMessage(null);
    saved?.setNotice(text);
    router.refresh();
  }

  const problems = validateProvenance(prov, { upload: isUpload });
  const reasonOk = reason.trim().length >= 5;
  const canSubmit = !busy && reasonOk && problems.length === 0 && (isUpload || cover !== null);

  async function submit() {
    setMessage(null);
    if (!canSubmit) return;
    setBusy(true);
    try {
      if (isUpload && file) {
        const form = new FormData();
        form.set("file", file);
        form.set("expectedHeroImageUrl", expected.heroImageUrl ?? "");
        form.set("expectedHeroMediaKey", expected.heroMediaKey ?? "");
        const p = provenanceForSubmit(prov);
        for (const [k, v] of Object.entries(p)) form.set(k, v);
        if (focalSet) {
          form.set("focalX", String(focal.x));
          form.set("focalY", String(focal.y));
        }
        form.set("reason", reason.trim());
        setProgress(0);
        const result = await xhrUpload(`/api/yonetim/trendler/${trendId}/kapak`, form, setProgress);
        if (result.status === 200) {
          succeeded("Kapak yüklendi ve kaydedildi.");
          return;
        }
        const text = uploadErrorMessage(result.status, result.body);
        fail(
          text,
          result.body?.error === "fresh_login_required" || result.body?.error === "session_expired"
            ? "/yonetim/giris"
            : undefined,
          result.body?.error === "conflict",
        );
        return;
      }
      const result = await setTrendCoverSettingsAction({
        trendId,
        expected,
        focal: focalSet ? focal : null,
        provenance: provenanceForSubmit(prov),
        reason: reason.trim(),
      });
      if (result.ok) succeeded(result.changed ? "Kapak ayarları kaydedildi." : "Değişiklik yok.");
      else fail(result.message, result.reauthHref, /değişti/.test(result.message));
    } catch {
      fail("Bağlantı kesildi; yükleme tamamlanmadı. İnternetini kontrol edip tekrar dene.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function remove() {
    setMessage(null);
    if (!reasonOk) {
      fail("Kaldırmak için önce en az 5 karakterlik bir gerekçe yaz.");
      return;
    }
    setBusy(true);
    try {
      const result = await clearTrendCoverAction({ trendId, expected, reason: reason.trim() });
      if (result.ok) succeeded("Kapak kaldırıldı; kartlar otomatik ürün kolajına döner.");
      else fail(result.message, result.reauthHref, /değişti/.test(result.message));
    } catch {
      fail("Bağlantı kesildi; kapak kaldırılamadı.");
    } finally {
      setBusy(false);
    }
  }

  const missingRecord = cover !== null && cover.sourceKind === null;
  const pos = focalPosition(focal);

  return (
    <div className={coverStyles.wrap} data-testid="cover-panel">
      <div className={coverStyles.status}>
        {cover ? (
          <>
            <strong>Mevcut kapak:</strong>{" "}
            {cover.sourceKind
              ? COVER_KIND_LABELS[cover.sourceKind as CoverKind]
              : "Kaynak kaydı yok"}
            {cover.mediaKey ? " · yüklenmiş dosya" : " · dış adres"}
            {missingRecord ? (
              <span className={coverStyles.badge} data-testid="cover-missing-record">
                Kaynak kaydı eksik
              </span>
            ) : null}
          </>
        ) : (
          <span className={styles.muted}>
            Özel kapak yok: kartlarda koleksiyonun ürünlerinden otomatik kolaj gösterilir.
          </span>
        )}
      </div>

      {!uploadEnabled ? (
        <p className={styles.statusWarn} role="note">
          Kapak yükleme bu ortamda kapalı. Mevcut kapağın odak noktası ve kaynak kaydı yine de
          düzenlenebilir.
        </p>
      ) : null}

      {/* Sürükle-bırak alanı: gerçek <input type=file> görsel olarak gizli ama odaklanabilir; klavye ve
          ekran okuyucu etiketi alanın kendisidir. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: bırakma alanı; klavye eşdeğeri içindeki dosya girdisidir. */}
      <div
        className={coverStyles.dropzone}
        data-active={dropActive || undefined}
        data-disabled={!uploadEnabled || busy || undefined}
        data-testid="cover-dropzone"
        onDragOver={(event) => {
          if (!uploadEnabled || busy) return;
          event.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDropActive(false);
          if (!uploadEnabled || busy) return;
          const dropped = event.dataTransfer.files;
          if (dropped.length > 1) {
            setFileCheck({ error: "Tek bir görsel bırak.", warning: null });
            return;
          }
          void onPickFile(dropped[0] ?? null);
        }}
      >
        <input
          id={ids.file}
          className={coverStyles.dropInput}
          data-testid="cover-file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          disabled={!uploadEnabled || busy}
          aria-describedby={`${ids.file}-hint`}
          onChange={(event) => void onPickFile(event.target.files?.[0] ?? null)}
        />
        <label htmlFor={ids.file} className={coverStyles.dropLabel}>
          <span className={coverStyles.dropTitle}>
            {file ? "Başka bir görsel seç" : cover ? "Kapağı değiştir" : "Kapak görseli yükle"}
          </span>
          <span className={styles.meta}>
            Görseli buraya sürükleyip bırak ya da <u>bilgisayarından seç</u>
          </span>
        </label>
        <ul className={coverStyles.dropHint} id={`${ids.file}-hint`}>
          <li>JPEG, PNG, WebP veya AVIF</li>
          <li>En çok 5 MB</li>
          <li>Önerilen 3:2, en az 1200×800 piksel</li>
        </ul>
        {file ? (
          <p className={coverStyles.fileName} data-testid="cover-file-name">
            Seçilen: {file.name} · {(file.size / 1_000_000).toFixed(2)} MB
          </p>
        ) : null}
      </div>
      {fileCheck?.error ? (
        <p role="alert" className={styles.statusBad} data-testid="cover-file-error">
          {fileCheck.error}
        </p>
      ) : null}
      {fileCheck?.warning ? (
        <p role="status" className={styles.statusWarn} data-testid="cover-file-warning">
          {fileCheck.warning}
        </p>
      ) : null}

      {previewUrl && imageBroken ? (
        <div className={coverStyles.broken} role="alert" data-testid="cover-broken">
          <span className={coverStyles.brokenMark} aria-hidden="true" />
          <div>
            <strong>Kapak görseli yüklenemedi.</strong>
            <p className={styles.meta}>
              Adres açılmıyor, dosya silinmiş ya da bozuk olabilir. Yeni bir görsel yükleyebilir ya
              da kapağı kaldırıp otomatik kolaja dönebilirsin.
            </p>
          </div>
        </div>
      ) : null}

      {previewUrl && !imageBroken ? (
        <div className={coverStyles.columns}>
          <div>
            <p className={styles.meta} id={`${ids.fx}-help`}>
              Odak noktası: görselin kartlarda hep görünmesi gereken yeri. Görsele tıkla ya da
              sürükle; klavyede odak düğmesini seçip ok tuşlarını (Shift ile 10 puan) kullan.
            </p>
            <div
              className={coverStyles.picker}
              data-testid="focal-picker"
              onPointerDown={(event) => {
                dragging.current = true;
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  // Sentetik/bitmiş işaretçi: yakalama olmadan da tıklama çalışır.
                }
                onPointer(event);
              }}
              onPointerMove={(event) => {
                if (dragging.current) onPointer(event);
              }}
              onPointerUp={() => {
                dragging.current = false;
              }}
              onPointerCancel={() => {
                dragging.current = false;
              }}
            >
              {/* biome-ignore lint/performance/noImgElement: yönetim önizlemesi, harici/blob adres. */}
              <img
                src={previewUrl}
                alt="Kapak önizlemesi"
                className={coverStyles.pickerImage}
                draggable={false}
                onError={() => setFailedUrl(previewUrl)}
              />
              <button
                type="button"
                className={coverStyles.handle}
                data-testid="focal-handle"
                style={{ left: `${focal.x * 100}%`, top: `${focal.y * 100}%` }}
                aria-label={`Odak noktası: yatay yüzde ${percent(focal.x)}, dikey yüzde ${percent(focal.y)}`}
                aria-describedby={`${ids.fx}-help`}
                onKeyDown={onHandleKey}
              />
            </div>
            <div className={coverStyles.numbers}>
              <label htmlFor={ids.fx}>
                <span className={styles.meta}>Yatay (%)</span>
                <input
                  id={ids.fx}
                  data-testid="focal-x"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={percent(focal.x)}
                  onChange={(event) =>
                    setFocalPoint({
                      x: Math.min(1, Math.max(0, Number(event.target.value) / 100)),
                      y: focal.y,
                    })
                  }
                />
              </label>
              <label htmlFor={ids.fy}>
                <span className={styles.meta}>Dikey (%)</span>
                <input
                  id={ids.fy}
                  data-testid="focal-y"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={percent(focal.y)}
                  onChange={(event) =>
                    setFocalPoint({
                      x: focal.x,
                      y: Math.min(1, Math.max(0, Number(event.target.value) / 100)),
                    })
                  }
                />
              </label>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setFocal(CENTER);
                  setFocalSet(false);
                }}
              >
                Merkeze al
              </Button>
            </div>
          </div>

          <ul className={coverStyles.previews} aria-label="Kart oranlarında canlı önizleme">
            {COVER_RATIOS.map((ratio) => (
              <li key={ratio.id}>
                <div
                  className={coverStyles.crop}
                  data-testid={`preview-${ratio.id}`}
                  style={{ aspectRatio: `${ratio.w} / ${ratio.h}` }}
                >
                  {/* biome-ignore lint/performance/noImgElement: yönetim önizlemesi. */}
                  <img
                    src={previewUrl}
                    alt=""
                    style={{ objectPosition: pos }}
                    data-position={pos}
                    draggable={false}
                  />
                </div>
                <span className={styles.meta}>
                  {ratio.label} · {ratio.where}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {previewUrl ? (
        <fieldset className={coverStyles.fieldset}>
          <legend className={styles.filterLabel}>Kaynak ve kullanım hakkı</legend>
          <label htmlFor={ids.kind}>
            <span className={styles.meta}>Kaynak türü</span>
            <select
              id={ids.kind}
              data-testid="cover-kind"
              value={prov.kind}
              onChange={(event) => setProv({ ...prov, kind: event.target.value as CoverKind | "" })}
            >
              <option value="">Seç…</option>
              {kindOptions.map((kind) => (
                <option key={kind} value={kind}>
                  {COVER_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
          </label>
          {rules.note !== "hidden" ? (
            <label htmlFor={ids.note}>
              <span className={styles.meta}>
                {rules.noteLabel}
                {rules.note === "required" ? " (zorunlu)" : ""}
              </span>
              <input
                id={ids.note}
                data-testid="cover-note"
                maxLength={FIELD_LIMITS.note}
                value={prov.note}
                onChange={(event) => setProv({ ...prov, note: event.target.value })}
              />
            </label>
          ) : null}
          {rules.licenseRef !== "hidden" ? (
            <label htmlFor={ids.license}>
              <span className={styles.meta}>
                {rules.licenseLabel}
                {rules.licenseRef === "required" ? " (zorunlu)" : ""}
              </span>
              <input
                id={ids.license}
                data-testid="cover-license"
                maxLength={FIELD_LIMITS.licenseRef}
                value={prov.licenseRef}
                onChange={(event) => setProv({ ...prov, licenseRef: event.target.value })}
              />
            </label>
          ) : null}
          {rules.aiProvider !== "hidden" ? (
            <div className={coverStyles.pair}>
              <label htmlFor={ids.provider}>
                <span className={styles.meta}>Yapay zekâ sağlayıcısı (zorunlu)</span>
                <input
                  id={ids.provider}
                  data-testid="cover-ai-provider"
                  maxLength={FIELD_LIMITS.aiProvider}
                  value={prov.aiProvider}
                  onChange={(event) => setProv({ ...prov, aiProvider: event.target.value })}
                />
              </label>
              <label htmlFor={ids.model}>
                <span className={styles.meta}>Model (zorunlu)</span>
                <input
                  id={ids.model}
                  data-testid="cover-ai-model"
                  maxLength={FIELD_LIMITS.aiModel}
                  value={prov.aiModel}
                  onChange={(event) => setProv({ ...prov, aiModel: event.target.value })}
                />
              </label>
            </div>
          ) : null}
          {isLegacyKind ? (
            <p className={styles.meta}>
              Eski adres: bu görselin kaynağı bilinmiyor. Gerçek kaynağı öğrenince türü güncelle.
            </p>
          ) : null}
          {prov.kind && problems.length > 0 ? (
            <ul className={styles.statusBad} data-testid="cover-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </fieldset>
      ) : null}

      {previewUrl ? (
        <label htmlFor={ids.reason}>
          <span className={styles.meta}>Gerekçe (denetim kaydına yazılır, 5–500 karakter)</span>
          <input
            id={ids.reason}
            data-testid="cover-reason"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      ) : null}

      {progress !== null ? (
        <div className={coverStyles.progress} data-testid="cover-progress">
          <progress max={100} value={Math.round(progress * 100)} aria-label="Yükleme ilerlemesi" />
          <span className={styles.meta}>
            {progress >= 1 ? "İşleniyor…" : `Yükleniyor… %${Math.round(progress * 100)}`}
          </span>
        </div>
      ) : null}

      {!message && saved?.notice ? (
        <p role="status" className={styles.muted} data-testid="cover-notice">
          {saved.notice}
        </p>
      ) : null}
      {message ? (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? styles.statusBad : styles.muted}
          data-testid="cover-message"
        >
          {message.text}
          {message.href ? (
            <>
              {" "}
              <a href={message.href}>Yeniden giriş yap</a>
            </>
          ) : null}
          {message.refresh ? (
            <>
              {" "}
              <button
                type="button"
                className={coverStyles.linkButton}
                onClick={() => router.refresh()}
              >
                Sayfayı yenile
              </button>
            </>
          ) : null}
        </p>
      ) : null}

      {previewUrl ? (
        <div className={styles.row}>
          <Button
            type="button"
            variant="primary"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {busy
              ? "İşleniyor…"
              : isUpload
                ? cover
                  ? "Yükle ve değiştir"
                  : "Yükle ve kaydet"
                : "Odak ve kaynak kaydını kaydet"}
          </Button>
          {isUpload ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void onPickFile(null)}
            >
              Seçimi bırak
            </Button>
          ) : null}
          {cover && !isUpload ? (
            <ConfirmButton
              label="Kapağı kaldır"
              title="Kapak kaldırılsın mı?"
              description="Özel kapak kaldırılır; kartlarda otomatik ürün kolajı gösterilir. Yüklenmiş dosya depoda kalır."
              confirmLabel="Kapağı kaldır"
              disabled={busy}
              onConfirm={() => void remove()}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
