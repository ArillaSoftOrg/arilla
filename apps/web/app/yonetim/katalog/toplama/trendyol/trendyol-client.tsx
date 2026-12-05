"use client";

import { siteAdapter } from "@arilla/core/catalog-collection-sites";
import {
  type CapturedPage,
  flushPendingListings,
  MAX_RECORDS_PER_BATCH,
  parseToPageMessage,
  planRelayBatch,
  RELAY_CHANNEL,
  type RelayState,
  type ToExtensionMessage,
} from "@arilla/core/catalog-collection-trendyol-relay";
import { useEffect, useRef, useState } from "react";
import { useScheduledExecutor } from "../auto-collect.tsx";
import { collectionApi as api } from "../collection-api.ts";

interface OpenRun {
  id: number;
  requestsMade: number;
  maxRequests: number;
  expiresAt: string;
}

/** Iki sayfa acilisi arasi en az bekleme; ustune %0-50 rastgele (nazik hiz). */
const PACE_MS = 30_000;
/** Son sayfanin yakalanip aktarilmasi icin bekleme (zamanlanmis kosu sonu). */
const SETTLE_MS = 20_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function send(message: ToExtensionMessage) {
  // Yalniz ayni pencere ve kendi kokenimiz; eklentinin icerik betigi bu pencerede dinler.
  window.postMessage(message, window.location.origin);
}

/**
 * Eklentinin yakaladigi site sayfalarini kosuya aktarir (karar 0118). Bu sayfa Trendyol'a
 * istek atmaz. Elle kullanımda "Siradakini ac" yalnizca yoneticinin tikladigi adresi acar.
 *
 * Zamanlanmis toplama (karar 0230 ortak zamanlayici; `CATALOG_AUTO_COLLECT_ENABLED`): sira
 * Trendyol'a gelince sunucunun sectigi sablonun adreslerini eklentiye birer birer, en az 30 sn +
 * rastgele arayla actirir; sonunda kosuyu kapatir. Engelde durur, yeniden denemez.
 */
export function ExtensionRelayClient({
  source,
  canStart,
  openRun,
}: {
  source: string;
  canStart: boolean;
  openRun: OpenRun | null;
}) {
  const site = siteAdapter(source);
  const label = site?.label ?? source;
  const [run, setRun] = useState<OpenRun | null>(openRun);
  const [extension, setExtension] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [urls, setUrls] = useState("");
  const [cursor, setCursor] = useState(0);
  const [stopped, setStopped] = useState<string | null>(null);
  const state = useRef<RelayState | null>(
    openRun
      ? {
          runId: openRun.id,
          source,
          requestsMade: openRun.requestsMade,
          maxRequests: openRun.maxRequests,
          processedCaptures: new Set(),
          sentProducts: new Set(),
        }
      : null,
  );
  const busy = useRef(false);
  const queue = useRef<CapturedPage[]>([]);
  /** Durma nedeni (zamanlanmis dongu de okur). */
  const stopRef = useRef<string | null>(null);
  const autoBusy = useRef(false);
  const extensionRef = useRef<string | null>(null);

  const append = (line: string) => setLog((prev) => [...prev.slice(-199), line]);

  async function flush() {
    if (busy.current || !state.current || stopRef.current) return;
    busy.current = true;
    try {
      while (queue.current.length > 0 && state.current) {
        const pages = queue.current.splice(0, queue.current.length);
        const plan = planRelayBatch(state.current, pages);
        if (plan.batch) {
          const res = await api(plan.batch as unknown as Record<string, unknown>);
          if (!res.ok) {
            stopRef.current = String(res.data?.error ?? res.status);
            setStopped(stopRef.current);
            append(`Durdu: sunucu ${res.status} ${res.data?.error ?? ""}`);
            send({ channel: RELAY_CHANNEL, type: "disarm" });
            return;
          }
          append(
            `Parti: ${plan.batch.units.length} sayfa, ${res.data.inserted} yeni, ${res.data.duplicates} tekrar, ${res.data.rejected} red; istek ${res.data.requestsMade}/${state.current.maxRequests}`,
          );
        }
        if (plan.captureIds.length > 0) {
          send({ channel: RELAY_CHANNEL, type: "ack", captureIds: plan.captureIds });
        }
        await sendPending(false);
        if (plan.stop) {
          stopRef.current = plan.stop;
          setStopped(plan.stop);
          append(
            plan.stop === "budget"
              ? "Durdu: koşu istek bütçesi doldu."
              : "Durdu: beklenen sayfa yapısı yok (engel ya da değişiklik). Yeniden deneme yok.",
          );
          send({ channel: RELAY_CHANNEL, type: "disarm" });
          return;
        }
      }
    } finally {
      busy.current = false;
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: dinleyici kosu degisince yeniden kurulur
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = parseToPageMessage(event.data);
      if (!msg) return;
      if (msg.type === "hello") {
        extensionRef.current = msg.version;
        setExtension(msg.version);
        if (state.current && !stopRef.current)
          send({ channel: RELAY_CHANNEL, type: "arm", runId: state.current.runId });
        return;
      }
      if (!state.current || stopRef.current) return;
      queue.current.push(...msg.pages);
      void flush();
    }
    window.addEventListener("message", onMessage);
    // Sayfa her kuruldugunda eklentiden `hello` iste: yumusak gezinme/form yonlendirmesinde eklenti
    // icerik betigi yeniden calismaz ve tek seferlik `hello` kacirilirdi (ders 13).
    send({ channel: RELAY_CHANNEL, type: "ping" });
    return () => window.removeEventListener("message", onMessage);
  }, [run, stopped]);

  function adopt(r: OpenRun) {
    state.current = {
      runId: r.id,
      source,
      requestsMade: r.requestsMade,
      maxRequests: r.maxRequests,
      processedCaptures: new Set(),
      sentProducts: new Set(),
    };
    stopRef.current = null;
    setRun(r);
    setStopped(null);
    send({ channel: RELAY_CHANNEL, type: "arm", runId: r.id });
  }

  async function start() {
    const res = await api({ op: "start", source });
    if (!res.ok) {
      append(`Başlatılamadı: ${res.data?.error ?? res.status} ${res.data?.detail ?? ""}`);
      return;
    }
    const r = res.data as OpenRun;
    adopt(r);
    append(`Koşu #${r.id} açıldı (kotadan 1 hak). ${label} sayfalarını aç; eklenti okur.`);
  }

  /** Zamanlanmis kosu: sunucunun verdigi adresleri eklentiye birer birer actirir. */
  async function runScheduled(r: OpenRun, urls: string[]) {
    adopt(r);
    append(`Zamanlanmış koşu #${r.id}: ${urls.length} adres, en az 30 sn arayla.`);
    for (const [i, url] of urls.entries()) {
      if (stopRef.current) break;
      send({ channel: RELAY_CHANNEL, type: "navigate", runId: r.id, url });
      setCursor(i + 1);
      await sleep(PACE_MS * (1 + Math.random() * 0.5));
    }
    if (!stopRef.current) await sleep(SETTLE_MS);
    await flush();
    const complete = !stopRef.current && (await sendPending(true));
    // Yarim tarama tam kapsam sayilmaz (karar 0140): yalniz eksiksiz koşu "completed" kapanir.
    send({ channel: RELAY_CHANNEL, type: "disarm" });
    const res = await api({
      op: "close",
      runId: r.id,
      outcome: complete ? "completed" : "aborted",
    });
    append(
      res.ok
        ? `Zamanlanmış koşu kapandı (${complete ? "tamamlandı" : "yarıda kaldı"}): ${res.data.uniqueRecords} benzersiz ürün (kategori yolu ${res.data.recordsWithCategoryPath}, özellik ${res.data.recordsWithAttributes}, barkod ${res.data.recordsWithGtin}; atlanan sayfa ${res.data.failedUnits}).`
        : `Kapatılamadı: ${res.data?.error ?? res.status}`,
    );
    if (res.ok) {
      setRun(null);
      state.current = null;
    }
    send({ channel: RELAY_CHANNEL, type: "finish" });
  }

  // Ortak zamanlayici (karar 0230): eklenti bagli ve acik kosu yokken hazir.
  useScheduledExecutor(source, {
    ready: () => Boolean(extensionRef.current) && !state.current,
    busy: () => autoBusy.current || Boolean(state.current),
    async run(start) {
      autoBusy.current = true;
      try {
        await runScheduled(
          {
            id: start.run.id,
            requestsMade: 0,
            maxRequests: start.run.maxRequests,
            expiresAt: start.run.expiresAt,
          },
          start.urls,
        );
      } finally {
        autoBusy.current = false;
      }
    },
  });

  /** Bekleyen liste kayitlarini gonderir; hata olursa false. */
  async function sendPending(all: boolean): Promise<boolean> {
    while (state.current) {
      const size = state.current.pendingListings?.size ?? 0;
      if (size === 0 || (!all && size < MAX_RECORDS_PER_BATCH)) return true;
      const body = flushPendingListings(state.current);
      if (!body) return true;
      const res = await api(body as unknown as Record<string, unknown>);
      if (!res.ok) {
        append(`Liste kayıtları gönderilemedi: ${res.data?.error ?? res.status}`);
        return false;
      }
      append(`Liste kayıtları: ${res.data.inserted} yeni, ${res.data.duplicates} tekrar.`);
    }
    return true;
  }

  async function close(outcome: "completed" | "aborted") {
    if (!run) return;
    await flush();
    if (outcome === "completed" && !(await sendPending(true))) return;
    send({ channel: RELAY_CHANNEL, type: "disarm" });
    const res = await api({ op: "close", runId: run.id, outcome });
    append(
      res.ok
        ? `Koşu kapandı: ${res.data.uniqueRecords} benzersiz ürün, ${res.data.productPages} ürün + ${res.data.listingPages} liste sayfası.`
        : `Kapatılamadı: ${res.data?.error ?? res.status}`,
    );
    if (res.ok) {
      setRun(null);
      state.current = null;
    }
  }

  const list = urls
    .split("\n")
    .map((u) => u.trim())
    .filter((u) => site != null && u.startsWith(`${site.origin}/`));

  function openNext() {
    const next = list[cursor];
    if (!next) return;
    // Yalniz yoneticinin tiklamasiyla tek sayfa acilir; otomatik gezinme yok.
    window.open(next, `${source}-toplama`, "noopener");
    setCursor((c) => c + 1);
  }

  return (
    <div>
      <p>
        Eklenti:{" "}
        <strong>
          {extension ? `bağlı (${extension})` : "bulunamadı (yüklü ve bu sayfaya izinli mi?)"}
        </strong>
      </p>
      <p>
        {run ? (
          <>
            Koşu #{run.id} açık, son geçerlilik {new Date(run.expiresAt).toLocaleString("tr-TR")}.{" "}
            <button type="button" onClick={() => close("completed")}>
              Koşuyu tamamla
            </button>{" "}
            <button type="button" onClick={() => close("aborted")}>
              İptal et
            </button>
          </>
        ) : (
          <button type="button" disabled={!canStart || !extension} onClick={start}>
            Yeni koşu başlat (kotadan 1 hak harcar)
          </button>
        )}
      </p>
      {stopped ? <p role="alert">Koşu durduruldu: {stopped}</p> : null}
      <label>
        İsteğe bağlı adres listesi (satır başına bir {label} ürün ya da liste adresi)
        <textarea
          rows={5}
          value={urls}
          onChange={(e) => {
            setUrls(e.target.value);
            setCursor(0);
          }}
          style={{ width: "100%", fontFamily: "inherit" }}
        />
      </label>
      <p>
        <button type="button" disabled={!run || cursor >= list.length} onClick={openNext}>
          Sıradakini aç ({cursor}/{list.length})
        </button>
      </p>
      <pre aria-live="polite" style={{ maxHeight: 280, overflow: "auto", whiteSpace: "pre-wrap" }}>
        {log.join("\n")}
      </pre>
    </div>
  );
}
