"use client";

import type { MatchEvidence } from "@arilla/core";
import { Badge, Button, Card } from "@arilla/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "../admin.module.css";
import {
  formatKurus,
  formatScore,
  identifierStateLabel,
  REVIEW_REASON_LABELS,
  scorePositionLabel,
  signalToneLabel,
} from "../format.ts";
import { TableScroll } from "../table-scroll-client.tsx";
import { approveMatchAction, rejectMatchAction } from "./actions.ts";
import {
  DecisionLock,
  dispatchQueueKey,
  QUEUE_REASONS,
  type QueueReason,
  runLockedDecision,
} from "./queue-keys.ts";

export interface MatchQueueClientItem {
  matchCandidateId: number;
  score: number;
  method: string;
  /** Kanıt (karar 0053): skor bandı, sinyaller, kimlik uyumu, kardeş teklifler. */
  evidence: MatchEvidence;
  /** Kuyrukta bekleme süresi, sunucuda hesaplanmış ("3 gün"). */
  waited: string;
  offer: {
    title: string;
    brand: string | null;
    imageUrl: string | null;
    attributes: Record<string, unknown>;
    merchantName: string;
    price: number | null;
    inStock: boolean;
    url: string | null;
    gtin: string | null;
    mpn: string | null;
    variants: {
      sizeLabel: string | null;
      sku: string | null;
      gtin: string | null;
      gtinSource: string | null;
      inStock: boolean;
    }[];
  };
  product: {
    id: number;
    slug: string;
    title: string;
    brand: string | null;
    imageUrl: string | null;
    attributes: Record<string, unknown>;
    gtin: string | null;
    mpn: string | null;
    minPrice: number | null;
    offerCount: number;
  };
}

/** 1–5 tuşlarının sırası; `superseded` insan seçimi değildir. */
const REASONS = QUEUE_REASONS;
type Reason = QueueReason;

/** Onay ürün özetini hemen değiştirmez (karar 0051). */
const APPROVED_NOTE =
  "Onaylandı. Ürünün teklif sayısı ve en düşük fiyatı, fiyat özeti işi (python -m similarity --prices) çalışınca güncellenir.";

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function attributesText(attributes: Record<string, unknown>): string {
  const entries = Object.entries(attributes).filter(([, value]) => valueText(value) !== "");
  if (entries.length === 0) return "—";
  return entries.map(([key, value]) => `${key}: ${valueText(value)}`).join(" · ");
}

/**
 * Gösterimdeki `?…` işareti sorgu dizisinin gizlendiğini anlatır; kopyalanan
 * adres onu taşımaz (yapıştırılınca açılabilir olmalı).
 */
function copyableUrl(url: string | null): string {
  return (url ?? "").replace(/\?…$/, "");
}

const muted = { margin: 0, fontSize: 13, color: "var(--ink-muted)" } as const;

function Side({
  eyebrow,
  title,
  brand,
  imageUrl,
  attributes,
  children,
}: {
  eyebrow: string;
  title: string;
  brand: string | null;
  imageUrl: string | null;
  attributes: Record<string, unknown>;
  children?: ReactNode;
}) {
  return (
    <Card style={{ display: "grid", gap: 8, padding: 16, alignContent: "start" }}>
      <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{eyebrow}</span>
      {imageUrl ? (
        // biome-ignore lint/performance/noImgElement: urun/[slug]/page.tsx ile ayni desen, keyfi merchant host'lari icin; adres sunucuda http(s) ile sinirli.
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          style={{
            width: "100%",
            aspectRatio: "1 / 1",
            objectFit: "cover",
            background: "var(--surface)",
          }}
        />
      ) : (
        <div
          style={{ width: "100%", aspectRatio: "1 / 1", background: "var(--surface)" }}
          aria-hidden="true"
        />
      )}
      <p style={{ margin: 0, fontWeight: 600 }}>{title}</p>
      {brand ? <p style={{ margin: 0, color: "var(--ink-muted)" }}>{brand}</p> : null}
      <p style={muted}>{attributesText(attributes)}</p>
      {children}
    </Card>
  );
}

const TONE_CLASS: Record<string, string | undefined> = {
  supports: styles.toneSupports,
  weakens: styles.toneWeakens,
  neutral: styles.toneNeutral,
};

function pct(value: number): string {
  return `${Math.min(100, Math.max(0, value * 100))}%`;
}

/** 0–1 skor ölçeği: kuyruk bandı ve otomatik kabul eşiği işaretli. Renk tek başına anlam taşımaz. */
function ScoreScale({ evidence }: { evidence: MatchEvidence }) {
  const { band } = evidence;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div
        className={styles.scoreScale}
        role="img"
        aria-label={`Skor ${formatScore(band.score)}; insan onayı bandı ${formatScore(
          band.queueThreshold,
        )}–${formatScore(band.autoAcceptThreshold)}; otomatik kabul ${formatScore(
          band.autoAcceptThreshold,
        )} ve üstü`}
      >
        <span
          className={styles.scoreBand}
          style={{
            left: pct(band.queueThreshold),
            width: pct(band.autoAcceptThreshold - band.queueThreshold),
          }}
        />
        <span className={styles.scoreAuto} style={{ left: pct(band.autoAcceptThreshold) }} />
        <span className={styles.scoreMarker} style={{ left: pct(band.score) }} />
      </div>
      <div className={styles.scoreLegend}>
        <span>0</span>
        <span>{`kuyruk ${formatScore(band.queueThreshold)}`}</span>
        <span>{`otomatik kabul ${formatScore(band.autoAcceptThreshold)}`}</span>
        <span>1</span>
      </div>
      <p style={muted}>
        {`Skor ${formatScore(band.score)}: ${scorePositionLabel(band.position)}.${
          band.thresholdsFrom === "default"
            ? " Eşikler satırda kayıtlı değil; bugünkü varsayılanlar gösteriliyor."
            : ""
        }`}
      </p>
    </div>
  );
}

function Siblings({ item }: { item: MatchQueueClientItem }) {
  const { evidence } = item;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <p style={{ margin: 0, fontWeight: 600 }}>
        {`Adaya bağlı aktif teklifler (${evidence.siblingTotal ?? 0})`}
      </p>
      <p style={muted}>
        {`Şu anki en düşük teklif fiyatı ${formatKurus(evidence.liveMinPrice)} · fiyat özetindeki ${formatKurus(
          item.product.minPrice,
        )}`}
      </p>
      {evidence.sameMerchantSibling ? (
        <p className={styles.toneWeakens} style={{ margin: 0, fontSize: 13 }}>
          Bu mağazanın bu ürüne bağlı başka bir teklifi var. Resolver bir mağazanın aynı ürünü iki
          kayıtla satmadığını varsayar; bu teklif renk ya da boyut kardeşi olabilir.
        </p>
      ) : null}
      {evidence.siblings.length === 0 ? (
        <p style={muted}>Adaya bağlı aktif teklif yok.</p>
      ) : (
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Aynı ürüne bağlı teklifler</caption>
            <thead>
              <tr>
                <th scope="col">Mağaza</th>
                <th scope="col" className={styles.num}>
                  Fiyat
                </th>
                <th scope="col">Stok</th>
                <th scope="col">GTIN / MPN</th>
                <th scope="col">Varyant barkodları</th>
              </tr>
            </thead>
            <tbody>
              {evidence.siblings.map((sibling) => (
                <tr key={sibling.offerId}>
                  <td>
                    {sibling.merchantName}
                    {sibling.merchantActive ? null : " (kapalı)"}
                  </td>
                  <td className={styles.num}>{formatKurus(sibling.price)}</td>
                  <td>{sibling.inStock ? "stokta" : "stokta yok"}</td>
                  <td
                    className={styles.mono}
                  >{`${sibling.gtin ?? "—"} / ${sibling.mpn ?? "—"}`}</td>
                  <td className={styles.mono}>
                    {sibling.variantGtins.length > 0 ? sibling.variantGtins.join(", ") : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {(evidence.siblingTotal ?? 0) > evidence.siblings.length ? (
        <p style={muted}>
          {`En düşük fiyatlı ${evidence.siblings.length} teklif gösteriliyor; tamamı katalog ayrıntısında.`}
        </p>
      ) : null}
    </div>
  );
}

function Evidence({ item }: { item: MatchQueueClientItem }) {
  const { evidence } = item;
  return (
    <section className={styles.evidence} aria-label="Eşleştirme kanıtı">
      <ScoreScale evidence={evidence} />
      <div className={styles.evidenceGrid}>
        <div>
          <p style={{ margin: 0, fontWeight: 600 }}>Neden insan bekliyor</p>
          <ul className={styles.evidenceList}>
            {evidence.humanReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p style={muted}>{`Kuyrukta bekleme: ${item.waited}`}</p>
        </div>
        <div>
          <p style={{ margin: 0, fontWeight: 600 }}>Skor bileşenleri</p>
          {evidence.signals.length === 0 ? (
            <p style={muted}>Bileşen kaydı yok; yalnızca skor ve yöntem biliniyor.</p>
          ) : (
            <ul className={styles.evidenceList}>
              {evidence.signals.map((signal) => (
                <li key={signal.key}>
                  <span
                    className={TONE_CLASS[signal.tone]}
                  >{`${signalToneLabel(signal.tone)}: `}</span>
                  {signal.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p style={{ margin: 0, fontWeight: 600 }}>Kimlik uyumu</p>
          {evidence.identifiers ? (
            <ul className={styles.evidenceList}>
              {(
                [
                  ["Barkod", evidence.identifiers.gtin],
                  ["MPN", evidence.identifiers.mpn],
                ] as const
              ).map(([label, check]) => (
                <li key={label}>
                  <span className={check.state === "conflict" ? styles.idConflict : undefined}>
                    {`${label}: ${identifierStateLabel(check.state)}. `}
                  </span>
                  {check.text}
                </li>
              ))}
            </ul>
          ) : (
            <p style={muted}>Kimlik ve kardeş teklif kanıtı okunamadı (zaman aşımı).</p>
          )}
        </div>
      </div>
      {evidence.evidenceAvailable ? <Siblings item={item} /> : null}
    </section>
  );
}

/** pages.md: "Klavye kısayolu şart: bu ekran günde yüzlerce kez kullanılacak." */
export function MatchQueueClient({ items }: { items: MatchQueueClientItem[] }) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  // Eşzamanlı kilit: React durumu bir sonraki çizime kadar güncellenmez (queue-keys.ts).
  const lockRef = useRef<DecisionLock | null>(null);
  if (lockRef.current === null) lockRef.current = new DecisionLock();
  const current = items[index];

  const advance = useCallback(() => {
    setRejecting(false);
    setCopied(false);
    setIndex((i) => i + 1);
  }, []);

  const decide = useCallback(
    (action: "approve" | "reject" | "skip", reason: Reason | null = null) => {
      const lock = lockRef.current;
      if (!current || !lock) return;
      // Kilit alınamazsa (istek sürüyor ya da az önce karar verildi) hiçbir şey olmaz.
      void runLockedDecision(lock, async () => {
        setMessage(null);
        if (action === "skip") {
          advance();
          return;
        }
        setPending(true);
        try {
          const result =
            action === "approve"
              ? await approveMatchAction(current.matchCandidateId)
              : await rejectMatchAction(current.matchCandidateId, reason);
          if (result.conflict) {
            // Hiçbir şey değişmedi: teklif başka bir ürüne bağlı. Satırda kal.
            setMessage({
              text: "Bu teklif bu arada başka bir ürüne bağlanmış. Reddedebilir ya da atlayabilirsin.",
              error: true,
            });
            return;
          }
          if (!result.found) {
            setMessage({ text: "Bu satır başka bir yerde zaten karara bağlanmış.", error: false });
          } else if (action === "approve") {
            setMessage({ text: APPROVED_NOTE, error: false });
          }
          advance();
        } catch {
          // Hata sessizce yutulup sonraki satıra geçilmez: karar kaydedilmedi.
          setMessage({ text: "Karar kaydedilemedi. Tekrar dene.", error: true });
        } finally {
          setPending(false);
        }
      });
    },
    [current, advance],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      // Otomatik tekrar, değiştirici tuş ve yazı alanı `keyToAction`'da elenir.
      dispatchQueueKey(
        {
          key: event.key,
          repeat: event.repeat,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          targetTag: target?.tagName ?? null,
        },
        rejecting,
        { decide, setRejecting },
      );
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [decide, rejecting]);

  if (!current) {
    return (
      <Card style={{ padding: 16 }}>
        <p style={{ margin: 0 }}>Bu grup bitti. Yeni bir grup için sayfayı yenile.</p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIndex(0);
            setMessage(null);
            router.refresh();
          }}
          style={{ marginTop: 12 }}
        >
          Yenile
        </Button>
      </Card>
    );
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p
        role="status"
        aria-live="polite"
        style={{
          margin: 0,
          minHeight: "1.5em",
          color: message?.error ? "var(--alert)" : "var(--ink-muted)",
        }}
      >
        {message?.text ?? ""}
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Badge>{`${index + 1} / ${items.length}`}</Badge>
        <Badge>{`skor ${current.score.toFixed(2)}`}</Badge>
        <Badge>{current.method}</Badge>
      </div>
      <Evidence item={current} />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 16,
        }}
      >
        <Side
          eyebrow="Mağaza teklifi"
          title={current.offer.title}
          brand={current.offer.brand}
          imageUrl={current.offer.imageUrl}
          attributes={current.offer.attributes}
        >
          <p style={muted}>
            {`${current.offer.merchantName} · ${formatKurus(current.offer.price)} · ${
              current.offer.inStock ? "stokta" : "stokta yok"
            }`}
          </p>
          <p
            style={muted}
          >{`GTIN ${current.offer.gtin ?? "—"} · MPN ${current.offer.mpn ?? "—"}`}</p>
          {current.offer.variants.length > 0 ? (
            <table style={{ fontSize: 12, borderCollapse: "collapse" }}>
              <caption className={styles.srOnly}>Teklif varyantları</caption>
              <thead>
                <tr style={{ textAlign: "left", color: "var(--ink-muted)" }}>
                  <th scope="col">Boyut</th>
                  <th scope="col">SKU</th>
                  <th scope="col">GTIN</th>
                </tr>
              </thead>
              <tbody>
                {current.offer.variants.map((variant, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: varyant listesi sabit, yeniden sıralanmaz.
                  <tr key={i}>
                    <td>{variant.sizeLabel ?? "—"}</td>
                    <td>{variant.sku ?? "—"}</td>
                    <td>{variant.gtin ? `${variant.gtin} (${variant.gtinSource ?? "?"})` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {current.offer.url ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{current.offer.url}</code>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(copyableUrl(current.offer.url))
                    .then(() => setCopied(true));
                }}
              >
                {copied ? "Kopyalandı" : "Adresi kopyala"}
              </Button>
            </div>
          ) : null}
        </Side>
        <Side
          eyebrow="Kayıtlı ürün"
          title={current.product.title}
          brand={current.product.brand}
          imageUrl={current.product.imageUrl}
          attributes={current.product.attributes}
        >
          <p style={muted}>
            {`${formatKurus(current.product.minPrice)}'den · ${current.product.offerCount} mağaza`}
          </p>
          <p style={muted}>(son fiyat özeti işine göre; onay bunu hemen değiştirmez)</p>
          <p style={muted}>
            {`GTIN ${current.product.gtin ?? "—"} · MPN ${current.product.mpn ?? "—"}`}
          </p>
          <p style={muted}>
            <Link href={`/yonetim/katalog/urunler/${current.product.id}`}>Katalog ayrıntısı</Link>
            {" · "}
            <Link href={`/urun/${current.product.slug}`}>Ürün sayfası</Link>
          </p>
        </Side>
      </div>

      {rejecting ? (
        <Card style={{ display: "grid", gap: 8, padding: 16 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>Red nedeni</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {REASONS.map((reason, i) => (
              <Button
                key={reason}
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => decide("reject", reason)}
              >
                {`${i + 1} ${REVIEW_REASON_LABELS[reason]}`}
              </Button>
            ))}
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => decide("reject", null)}
            >
              0 Belirtmeden reddet
            </Button>
            <Button type="button" variant="secondary" onClick={() => setRejecting(false)}>
              Vazgeç (Esc)
            </Button>
          </div>
        </Card>
      ) : (
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            type="button"
            variant="primary"
            disabled={pending}
            onClick={() => decide("approve")}
          >
            Onayla (A)
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => setRejecting(true)}
          >
            Reddet (R)
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => decide("skip")}
          >
            Atla (S)
          </Button>
        </div>
      )}
    </div>
  );
}
