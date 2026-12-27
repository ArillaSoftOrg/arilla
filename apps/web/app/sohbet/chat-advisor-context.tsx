"use client";

import type { AdvisorView } from "@arilla/core";
import { ArrowRightIcon, ProductCardSkeleton } from "@arilla/ui";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { loadChatAnalysisAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { FeaturedPicks, type FeaturedProduct } from "./chat-featured-picks.tsx";
import { GuidanceText, withoutShown } from "./chat-guidance.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";
import { ChatPendingRow } from "./chat-shell-parts.tsx";
import styles from "./sohbet.module.css";

const POLL_MS = 1_500;
/** Model çağrısı sınırı 20 sn; ardından yazma payı. Bu süreden sonra yer tutucu kaybolur. */
const GIVE_UP_MS = 38_000;
const DETAIL_AFTER_MS = 10_000;

interface AdvisorState {
  advisor: AdvisorView | null;
  pending: boolean;
  products: ReadonlyMap<number, FeaturedProduct>;
  expectedPicks: number;
  anchorRef: RefObject<HTMLSpanElement | null>;
}

const AdvisorContext = createContext<AdvisorState | null>(null);

/** Önerilen devam mesajını sohbet kutusunun gönderme akışına iletir (model çağrısı mesajla başlar). */
function suggest(text: string) {
  window.dispatchEvent(new CustomEvent("sohbet:suggest", { detail: { text } }));
}

/**
 * Karar 0302 ve 0306: bir arama turunun danışman değerlendirmesi. Kayıtlı değerlendirme sunucudan
 * hazır gelir; yazılmakta olan yoklanır (yeni model çağrısı yapılmaz). Değerlendirme sonradan
 * gelirken kullanıcı aşağıyı okuyorsa kaydırma konumu korunur.
 */
export function ChatAdvisorProvider({
  conversationId,
  turnId,
  initial,
  poll,
  expectedPicks,
  products,
  children,
}: {
  conversationId: string;
  turnId: string;
  initial: AdvisorView | null;
  poll: boolean;
  expectedPicks: number;
  products: readonly FeaturedProduct[];
  children: ReactNode;
}) {
  const [polled, setPolled] = useState<AdvisorView | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  // Sekme değişiminde sunucu `poll` göndermese de başlamış yoklama sürer.
  const [wanted, setWanted] = useState(poll);
  const [picks, setPicks] = useState(expectedPicks);
  if (poll && !wanted) setWanted(true);
  if (expectedPicks > picks) setPicks(expectedPicks);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const before = useRef<number | null>(null);
  const advisor = initial ?? polled;
  const pending = advisor === null && wanted && !gaveUp;

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    const started = Date.now();
    /** Yerleşim değişmeden önce işaretin yerini al. */
    const remember = () => {
      before.current = anchorRef.current?.getBoundingClientRect().top ?? null;
      document.documentElement.style.overflowAnchor = "none";
    };
    async function run() {
      while (!stopped) {
        const view = await loadChatAnalysisAction(conversationId, turnId).catch(() => null);
        if (stopped) return;
        if (view?.state === "ready") {
          remember();
          setPolled(view.advisor);
          return;
        }
        if (view?.state === "failed" || Date.now() - started > GIVE_UP_MS) {
          remember();
          setGaveUp(true);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
    }
    void run();
    return () => {
      stopped = true;
    };
  }, [pending, conversationId, turnId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnız sonuç gelince.
  useLayoutEffect(() => {
    const top = before.current;
    before.current = null;
    if (top === null) return;
    const now = anchorRef.current?.getBoundingClientRect().top;
    // İşaret ekranın üst bölümünde ya da üstündeyse kullanıcı altını okuyor: görünen içerik oynamasın.
    if (now !== undefined && top < window.innerHeight * 0.4) window.scrollBy(0, now - top);
    requestAnimationFrame(() => {
      document.documentElement.style.overflowAnchor = "";
    });
  }, [polled, gaveUp]);

  return (
    <AdvisorContext
      value={{
        advisor,
        pending,
        products: new Map(products.map((product) => [product.productId, product])),
        expectedPicks: picks,
        anchorRef,
      }}
    >
      {children}
    </AdvisorContext>
  );
}

/** Değerlendirmenin öne çıkardığı ürünler; hazırlanırken aynı düzende yer tutulur. */
export function AdvisorFeatured() {
  const state = useContext(AdvisorContext);
  if (!state) return null;
  if (state.pending) {
    return (
      <div className={styles.featuredPending}>
        <PendingStatus />
        {state.expectedPicks > 0 ? (
          <div className={styles.featuredList} aria-hidden="true">
            {Array.from({ length: state.expectedPicks }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: sabit sayıda, sırasız iskelet kartı.
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  return state.advisor && state.advisor.picks.length > 0 ? (
    <FeaturedPicks picks={state.advisor.picks} products={state.products} />
  ) : null;
}

function PendingStatus() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), DETAIL_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <ChatPendingRow
      label={CHAT_COPY.analysisPending}
      {...(slow ? { detail: CHAT_COPY.analysisSlow } : {})}
    />
  );
}

/** Özet, farklar ve genel tavsiye. */
export function AdvisorEvaluation({ shownGuidance = [] }: { shownGuidance?: readonly string[] }) {
  const advisor = useContext(AdvisorContext)?.advisor;
  const guidance = withoutShown(advisor?.guidance ?? [], shownGuidance);
  if (
    !advisor ||
    (!advisor.summary && advisor.notes.length === 0 && !advisor.advice && guidance.length === 0)
  ) {
    return null;
  }
  return (
    <section className={styles.advisor} aria-label={CHAT_COPY.analysisLabel} data-copy-source="">
      <GuidanceText texts={guidance} />
      {advisor.summary ? <ChatMarkdown text={advisor.summary} /> : null}
      {advisor.notes.map((note) => (
        <ChatMarkdown key={note} text={note} />
      ))}
      {advisor.advice ? <ChatMarkdown text={advisor.advice} /> : null}
    </section>
  );
}

/** Aksiyon şeridi ve kaydırma işareti: değerlendirme yazılırken şerit bekler. */
export function AdvisorSettled({ children }: { children: ReactNode }) {
  const state = useContext(AdvisorContext);
  return (
    <>
      {state?.pending ? null : children}
      {state ? <span ref={state.anchorRef} aria-hidden="true" /> : null}
    </>
  );
}

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, "");

/** Danışmanın devam önerileri (sonuçların altında); katalog önerileriyle aynı metin tekrarlanmaz. */
export function AdvisorFollowUps({ exclude }: { exclude: readonly string[] }) {
  const advisor = useContext(AdvisorContext)?.advisor;
  const taken = new Set(exclude.map(fold));
  const texts = (advisor?.followUps ?? []).filter((text) => !taken.has(fold(text)));
  return <SuggestionChips texts={texts} label={CHAT_COPY.advisorFollowUpsLabel} />;
}

/** Metin önerisi çipleri: tıklama metni mesaj kutusuna koyar, göndermez (model çağrısı yok). */
export function SuggestionChips({
  texts,
  label = CHAT_COPY.followUpsLabel,
}: {
  texts: readonly string[];
  label?: string;
}) {
  if (texts.length === 0) return null;
  return (
    <ul className={styles.followUpList} aria-label={label}>
      {texts.map((text) => (
        <li key={text}>
          <button type="button" className={styles.followUpChip} onClick={() => suggest(text)}>
            <span>{text}</span>
            <ArrowRightIcon size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
