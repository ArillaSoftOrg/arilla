"use client";

import { resolveAnalysisImageUrl } from "@arilla/ui";
import { type RefObject, useCallback, useEffect } from "react";
import {
  type Frame,
  type FrameOptions,
  fallbackFrame,
  frameImageStyle,
  planFrame,
} from "./smart-image-frame.ts";
import { freeBottomShare, planInfo } from "./smart-image-info.ts";
import { analyzeImage, getCachedEntry } from "./smart-image-probe.ts";

/**
 * Akıllı ürün görseli işleme hattı (karar 0254, 0262): Keşfet masonry'si, sohbet
 * sonuçları ve "Alışverişe devam et" şeridi AYNI mantığı kullanır (tekrar yok).
 * `data-smart-media` işaretli kutudaki `<img>` yüklenince doğal oran uygulanır,
 * ardından (CORS izin verirse) ürün sınırı analiz edilip kontrollü kırpma + bilgi
 * katmanı kipi seçilir. Analiz olmazsa orijinal görsel ve `separated` kalır.
 *
 * Karar 0388: boyut varyantı olan kaynakta analiz ve doğal oran ekranda seçilen adaydan değil
 * SABİT küçük dosyadan okunur; kart çerçevesi `sizes` ve DPR'ye bağlı değildir.
 */
export const MEDIA_SELECTOR = "[data-smart-media]";
const INFO_SELECTOR = "[data-smart-info]";
const IMG_PROPS = ["position", "width", "height", "left", "top", "maxWidth", "objectFit"] as const;

interface InfoState {
  /** Ürünün altında kalan boş alan payı; `null` = analiz yok / `contain`. */
  freeShare: number | null;
  luminance: number | undefined;
  /** Son değerlendirmedeki medya genişliği: yalnız genişlik değişince yeniden hesaplanır. */
  width: number;
}
const infoStates = new WeakMap<HTMLElement, InfoState>();

function applyFrame(media: HTMLElement, img: HTMLImageElement, frame: Frame) {
  media.style.aspectRatio = String(frame.ratio);
  media.dataset.fit = frame.fit;
  if (frame.box) {
    const s = frameImageStyle(frame.box);
    img.style.position = "absolute";
    img.style.maxWidth = "none";
    img.style.objectFit = "fill"; // kutu oranı = çerçeve oranı: esneme yok
    img.style.width = s.width;
    img.style.height = s.height;
    img.style.left = s.left;
    img.style.top = s.top;
    media.dataset.smart = "crop";
  } else {
    for (const prop of IMG_PROPS) img.style[prop] = "";
    media.dataset.smart = "natural";
  }
}

/** Medya genişliği değiştiyse (ya da `force`) bilgi katmanı kipini yeniden seçer. */
export function evaluateInfo(media: HTMLElement, force = false) {
  const card = media.parentElement;
  const info = card?.querySelector<HTMLElement>(INFO_SELECTOR);
  const state = infoStates.get(media);
  if (!card || !info || !state) return;
  const rect = media.getBoundingClientRect();
  if (!force && Math.abs(rect.width - state.width) < 0.5) return;
  state.width = rect.width;
  const plan = planInfo({
    freeShare: state.freeShare,
    mediaHeight: rect.height,
    infoHeight: info.offsetHeight,
    luminance: state.luminance,
  });
  card.dataset.info = plan.mode;
  if (plan.tone) card.dataset.tone = plan.tone;
  else delete card.dataset.tone;
  info.style.setProperty("--info-overlap", `${plan.overlapPx}px`);
}

export function isMediaSettled(li: Element): boolean {
  const media = li.querySelector<HTMLElement>(MEDIA_SELECTOR);
  if (!media) return true;
  const img = media.querySelector("img");
  if (!img) return true;
  return img.complete && media.dataset.pending !== "1";
}

/** Sabit analiz dosyası; yoksa `null` (ekrandaki dosya zaten her cihazda aynı). */
function probeOf(img: HTMLImageElement): string | null {
  return resolveAnalysisImageUrl(img.getAttribute("src"));
}

function cacheKeyOf(img: HTMLImageElement): string {
  return probeOf(img) ?? img.getAttribute("src") ?? img.currentSrc;
}

/**
 * `containerRef` içindeki akıllı medyayı işler. `onChange`: çerçeve/kip değişince
 * (yerleşimi yeniden ölçmek için). Dönen `onLoadCapture` kapsayıcıya bağlanır.
 */
export function useSmartMedia(
  containerRef: RefObject<HTMLElement | null>,
  frameOptions: FrameOptions,
  onChange: () => void,
) {
  const { minRatio, maxRatio, maxZoom, padding, reserveBottom } = frameOptions;

  const process = useCallback(
    (img: HTMLImageElement) => {
      const media = img.closest<HTMLElement>(MEDIA_SELECTOR);
      if (!media) return;
      const opts: FrameOptions = {
        ...(minRatio !== undefined ? { minRatio } : {}),
        ...(maxRatio !== undefined ? { maxRatio } : {}),
        ...(maxZoom !== undefined ? { maxZoom } : {}),
        ...(padding !== undefined ? { padding } : {}),
        ...(reserveBottom !== undefined ? { reserveBottom } : {}),
      };
      const probe = probeOf(img);
      const key = cacheKeyOf(img);
      const cached = key ? getCachedEntry(key) : undefined;
      // `srcset` adayında doğal boyut yoğunluğa göre yuvarlanır: sabit dosyanın oranı varsa o kullanılır.
      const shownRatio =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? img.naturalWidth / img.naturalHeight
          : undefined;
      const naturalRatio = (probe ? cached?.ratio : undefined) ?? shownRatio ?? cached?.ratio;
      if (!naturalRatio) return;

      const show = (entry: NonNullable<typeof cached> | undefined) => {
        const ratio = (probe ? entry?.ratio : undefined) ?? naturalRatio;
        const frame = entry
          ? planFrame(
              entry.box
                ? {
                    kind: "crop",
                    box: { x: entry.box[0], y: entry.box[1], w: entry.box[2], h: entry.box[3] },
                    foregroundShare: 1,
                    backgroundLuminance: entry.lum ?? 1,
                  }
                : null,
              ratio,
              opts,
            )
          : fallbackFrame(ratio, opts);
        applyFrame(media, img, frame);
        const product = entry?.box
          ? { x: entry.box[0], y: entry.box[1], w: entry.box[2], h: entry.box[3] }
          : null;
        infoStates.set(media, {
          freeShare: product && frame.fit === "cover" ? freeBottomShare(product, frame.box) : null,
          luminance: entry?.lum,
          width: -1,
        });
        evaluateInfo(media, true);
        onChange();
      };

      show(cached);
      if (cached || !img.complete || img.naturalWidth === 0) return;
      media.dataset.pending = "1";
      const shown = img.currentSrc || img.src;
      const analysis = probe
        ? // Sabit dosya okunamazsa ekrandaki dosyaya düşülür (bugünkü davranış).
          analyzeImage(key, probe).then((entry) => entry ?? analyzeImage(shown, shown))
        : analyzeImage(key, shown);
      void analysis.then((entry) => {
        delete media.dataset.pending;
        if (entry && img.isConnected) show(entry);
        else onChange();
      });
    },
    [minRatio, maxRatio, maxZoom, padding, reserveBottom, onChange],
  );

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    // Karar 0388: sabit dosya ekrandaki görseli beklemeden istenir; çerçeve (kart yüksekliği)
    // görsel boyanmadan uygulanır, yavaş ağda sonradan kayma olmaz.
    const frameEarly = (img: HTMLImageElement) => {
      const probe = probeOf(img);
      if (!probe) return;
      void analyzeImage(probe, probe).then((entry) => {
        if (entry && img.isConnected && img.dataset.smartSeen !== "1") process(img);
      });
    };
    const scan = () => {
      // Hidrasyondan önce yüklenmiş görseller `load` olayını kaçırmış olabilir; önbellekli olanlar hemen çerçevelenir.
      for (const img of root.querySelectorAll<HTMLImageElement>(`${MEDIA_SELECTOR} img`)) {
        if (img.dataset.smartSeen === "1") continue;
        if (img.complete && img.naturalWidth > 0) {
          img.dataset.smartSeen = "1";
          process(img);
        } else if (getCachedEntry(cacheKeyOf(img))) {
          process(img);
        } else {
          frameEarly(img);
        }
      }
    };
    scan();
    // "Tümünü gör" gibi sonradan eklenen kartlar.
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(scan);
    mutations?.observe(root, { childList: true, subtree: true });
    return () => mutations?.disconnect();
  }, [containerRef, process]);

  return useCallback(
    (event: { target: EventTarget }) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.closest(MEDIA_SELECTOR)) {
        img.dataset.smartSeen = "1";
        process(img);
      }
    },
    [process],
  );
}
