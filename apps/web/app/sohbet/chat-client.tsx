"use client";

import type { AssistantPreview, ClarifyQuestion } from "@arilla/core";
import { classifyError, type PublicError } from "@arilla/core/errors";
import {
  appendTimelineEvent,
  buildResearchTimeline,
  type TimelineEventInput,
} from "@arilla/core/research-timeline";
import {
  Button,
  isSubmitKey,
  ProductCardSkeleton,
  resolveComposerSubmit,
  VisuallyHidden,
} from "@arilla/ui";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ErrorView } from "../error-view.tsx";
import { validateAttachmentFile } from "../home-image-chat.ts";
import { trackEvent } from "../lib/track-event.ts";
import {
  getTurnStatusAction,
  runTurnAction,
  type SendMessageStatus,
  sendMessageAction,
} from "./actions.ts";
import { CHAT_COPY, CHAT_ERROR_COPY, type ChatErrorKind, errorKindForStatus } from "./chat-copy.ts";
import { useChatImageConsentGate } from "./chat-image-consent.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";
import { chatMark } from "./chat-metrics.ts";
import { chatProductBackend } from "./chat-product-backend.ts";
import { ChatCompareTray } from "./chat-product-cards.tsx";
import toolStyles from "./chat-product-tools.module.css";
import { ChatProductToolsProvider } from "./chat-product-tools.tsx";
import { ChatQuestionPanel } from "./chat-question-panel.tsx";
import {
  distanceFromBottom,
  keyboardInsetPx,
  NEAR_BOTTOM_PX,
  shouldAutoScroll,
} from "./chat-scroll.ts";
import {
  CHAT_MESSAGE_MAX,
  ChatComposer,
  ChatPendingRow,
  ChatUserRow,
} from "./chat-shell-parts.tsx";
import { streamTurn } from "./chat-turn-stream.ts";
import { ResearchTimeline } from "./research-timeline.tsx";
import styles from "./sohbet.module.css";
import { useProgressLabel } from "./use-progress-label.ts";

type SendRequest =
  | { kind: "text"; text: string }
  | { kind: "option"; questionId: string; value: string; values?: string[] }
  | { kind: "skip"; questionId: string };

/** Meşgul (`busy`) dönen turu en çok bu kadar bekleriz: 20 x 1,5 sn. */
const MAX_BUSY_POLLS = 20;
const BUSY_POLL_MS = 1500;
const MAX_LENGTH = CHAT_MESSAGE_MAX;
/** Ilk tur sunucuda `after()` ile calisir; bu sure icinde baslamadiysa kurtarma devreye girer. */
const RECOVERY_GRACE_MS = 2500;
const WAIT_POLL_MS = 700;
const MAX_WAIT_POLLS = 110;

function newRequestKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Karar 0091: mesaja eklenmek uzere secilmis, henuz gonderilmemis fotograf. */
interface StagedImage {
  file: File;
  url: string;
  /** Her yeni secim yeni anahtar; ayni secimin yeniden gonderimi sunucuda tekillesir. */
  key: string;
}

interface Props {
  conversationId: string;
  /** `CHAT_IMAGE_ENABLED`: kapaliysa "+" hic gorunmez ve eski aramaya dusulmez. */
  imageEnabled: boolean;
  /** Karar 0101: gecerli acik riza var mi; yoksa dosya secilince bilgilendirme sorulur. */
  imageConsent: boolean;
  /** Son mesaj kullanıcınındır: asistan yanıtı bekleniyor (ilk mesaj, yenileme, hata sonrası). */
  awaitingReply: boolean;
  /** Açık netlestirme sorusu; yalnızca son mesaj o soruysa dolu. */
  question: ClarifyQuestion | null;
  /** Soru metni son mesajda yazılı: başlık yalnız ekran okuyucuya kalır. */
  questionRepeats?: boolean;
  /** Hata durumunda `Doğrudan ara` bağlantısı için son kullanıcı metni. */
  lastUserText: string | null;
  /** Son mesajın sırası; yeni mesaj gelince aşağı kaydırmak için. */
  lastSeq: number;
  /** Plan F5 (karar 0247, `CHAT_SSE`): tur olaylarını akışla bekle; olmazsa yoklama. */
  streamEnabled?: boolean;
  /** Canlı araştırma çizelgesi (`CHAT_RESEARCH_TIMELINE`, varsayılan kapalı): akıştaki gerçek olaylardan; akış yoksa mevcut bekleme satırı. */
  timelineEnabled?: boolean;
  /** Karar 0283 (`CHAT_CLARIFY_V2`): kompakt soru paneli (çoklu seçim, satır içi cevap). Kapalıysa eski düzen. */
  adaptiveQuestions?: boolean;
  /** Sunucuda çizilen geçmiş (mesajlar ve ürün sonuçları). */
  children: ReactNode;
}

/**
 * Sohbetin etkileşimli parçası. İş mantığı yok (CLAUDE.md kural 6): her şey
 * sunucu eylemleri üzerinden `packages/core`a gider; burada yalnızca durum
 * (gönderiliyor, hata) ve odak yönetimi vardır.
 *
 * Akış: gönder -> `sendMessageAction` (kaydeder) -> `router.refresh()` (kullanıcı
 * mesajı görünür) -> `runTurnAction` (model) -> `router.refresh()` (yanıt görünür).
 * `runTurnAction` tekrar-güvenlidir; sayfa yenileme, çift sekme ve hata sonrası
 * "tekrar dene" aynı eylemi çağırır.
 */
export function ChatInteractive({
  conversationId,
  imageEnabled,
  imageConsent,
  awaitingReply,
  question,
  questionRepeats = false,
  lastUserText,
  lastSeq,
  children,
  streamEnabled = false,
  timelineEnabled = false,
  adaptiveQuestions = false,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [draft, setDraft] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setErrorKind] = useState<ChatErrorKind | null>(null);
  // Dogrulanmis neden (karar 0104); yoksa `CHAT_ERROR_COPY` metni gosterilir.
  const [errorInfo, setErrorInfo] = useState<PublicError | null>(null);
  const [staged, setStaged] = useState<StagedImage | null>(null);
  const stagedUrlRef = useRef<string | null>(null);
  // Sunucu cevabi yazdi ama tam sayfa yenilemesi (urun sonuclari) henuz gelmedi:
  // cevap metni hemen gorunur. `lastSeq` ilerleyince (yenileme geldi) kendiliginden gizlenir.
  const [preview, setPreview] = useState<AssistantPreview | null>(null);
  // Plan F5: tur aşaması (akıştan); yoksa varsayılan "düşünüyor" etiketi.
  const [stageLabel, setStageLabel] = useState<string | null>(null);
  // Canlı araştırma çizelgesi: AYNI akıştan gelen gerçek olaylar (yinelenen seq birikmez); yoksa boş.
  const [timelineEvents, setTimelineEvents] = useState<TimelineEventInput[]>([]);
  // Gönderilen metin sunucu turu dönene kadar hemen görünsün (kullanıcı ne yazdığını görür).
  // `lastSeq` ilerleyince (sunucu mesajı getirdi) kendiliğinden gizlenir.
  const [pending, setPending] = useState<{ text: string; seq: number } | null>(null);
  const workingRef = useRef(false);
  const keyRef = useRef<{ signature: string; key: string } | null>(null);
  const autoStartedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  // Karar 0201: akıllı kaydırma durumu.
  const [newReply, setNewReply] = useState(false);
  const scrolledOnceRef = useRef(false);
  // Sayfa açılışında "sondadır" kabul edilir; yalnızca kullanıcı yukarı kaydırınca false olur.
  const nearBottomRef = useRef(true);
  const prevWorkingRef = useRef(false);
  const customInputRef = useRef<HTMLInputElement>(null);
  const questionId = useId();
  const consent = useChatImageConsentGate(imageConsent);
  const toolsBackend = useMemo(() => chatProductBackend(conversationId), [conversationId]);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  function prepareToolMessage(text: string): boolean {
    if (workingRef.current || awaitingReply) return false;
    const combined = draft.trim().endsWith(text)
      ? draft
      : draft.trim()
        ? `${draft}\n${text}`
        : text;
    if (combined.length > MAX_LENGTH) return false;
    setDraft(combined);
    requestAnimationFrame(() => {
      composerInput.current?.focus();
      composerInput.current?.scrollIntoView({ block: "nearest" });
    });
    return true;
  }

  // Onizleme blob'u: degisince/kalkinca/unmount'ta serbest birakilir.
  useEffect(() => {
    stagedUrlRef.current = staged?.url ?? null;
  }, [staged]);
  useEffect(
    () => () => {
      if (stagedUrlRef.current) URL.revokeObjectURL(stagedUrlRef.current);
    },
    [],
  );

  /** Hata durumunu yazar; `info` yoksa onceki ayrinti temizlenir. */
  function setError(kind: ChatErrorKind | null, info: PublicError | null = null): void {
    setErrorKind(kind);
    setErrorInfo(kind ? info : null);
  }

  /** Sunucu eylemi firlatti (ag, dagitim uyumsuzlugu, sunucu hatasi): nedeni istemcide siniflar. */
  function failThrown(thrown: unknown): void {
    const code = classifyError(thrown, { client: true });
    const reference = (thrown as { digest?: unknown } | null)?.digest;
    setError(code === "network" ? "network" : "provider", {
      code,
      ...(typeof reference === "string" && reference ? { reference } : {}),
    });
  }

  function stageFile(file: File): void {
    if (workingRef.current) return;
    const invalid = validateAttachmentFile(file);
    if (invalid === "invalid_type" || invalid === "too_large") {
      setError(invalid);
      return;
    }
    setError(null);
    // Karar 0101: riza yoksa dosya bellekte bekler; kabulden once hicbir sey gonderilmez.
    consent.gate(file, (allowed) => {
      if (workingRef.current) return;
      if (stagedUrlRef.current) URL.revokeObjectURL(stagedUrlRef.current);
      setStaged({ file: allowed, url: URL.createObjectURL(allowed), key: newRequestKey() });
    });
  }

  function clearStaged(): void {
    if (stagedUrlRef.current) URL.revokeObjectURL(stagedUrlRef.current);
    stagedUrlRef.current = null;
    setStaged(null);
  }

  function removeStaged(): void {
    if (workingRef.current) return;
    clearStaged();
    setError(null);
  }

  function showPreview(answer: AssistantPreview): void {
    chatMark("chat:assistant_visible");
    setPreview(answer);
  }

  /**
   * Ilk tur sunucuda zaten calisiyor (`after()`): ikinci bir Gemini cagrisi
   * baslatmadan hafif durum sorgusuyla bekler. Tur hic baslamadiysa (kira yok,
   * `RECOVERY_GRACE_MS` doldu) `runTurn` kurtarma olarak calisir; kira tek
   * Gemini cagrisini garanti eder.
   */
  async function waitForTurn(): Promise<void> {
    const startedAt = Date.now();
    try {
      // Plan F5 (karar 0247): akış açılırsa tur bitince tek durum sorgusu; açılmazsa yoklama.
      if (streamEnabled) {
        const finished = await streamTurn(
          conversationId,
          lastSeq,
          (stage) =>
            setStageLabel(
              stage === "interpreted" || stage === "searching" ? CHAT_COPY.stageSearching : null,
            ),
          undefined,
          timelineEnabled
            ? (event) => setTimelineEvents((prev) => appendTimelineEvent(prev, event))
            : undefined,
        );
        setStageLabel(null);
        if (finished) {
          const status = await getTurnStatusAction(conversationId);
          if (status.state === "answered") {
            if (status.preview) showPreview(status.preview);
            router.refresh();
            return;
          }
        }
      }
      for (let poll = 0; poll < MAX_WAIT_POLLS; poll++) {
        const status = await getTurnStatusAction(conversationId);
        if (status.state === "answered") {
          if (status.preview) showPreview(status.preview);
          router.refresh();
          return;
        }
        if (status.state === "not_found" || status.state === "unavailable") {
          setError(status.state, status.error ?? null);
          return;
        }
        if (status.state === "pending" && Date.now() - startedAt >= RECOVERY_GRACE_MS) {
          await runTurn();
          return;
        }
        await sleep(WAIT_POLL_MS);
      }
      setError("busy");
    } catch (thrown) {
      failThrown(thrown);
    }
  }

  /** Cevaplanmamış mesajı yorumlatır; meşgulse bekler. Hata durumunu kendisi yazar. */
  async function runTurn(): Promise<void> {
    try {
      for (let attempt = 0; attempt < MAX_BUSY_POLLS; attempt++) {
        const { status, preview: answer, error: info } = await runTurnAction(conversationId);
        if (status === "busy") {
          await sleep(BUSY_POLL_MS);
          continue;
        }
        const kind = errorKindForStatus(status);
        if (kind) setError(kind, info ?? null);
        else if (answer) showPreview(answer);
        router.refresh();
        return;
      }
      setError("busy");
    } catch (thrown) {
      failThrown(thrown);
    }
  }

  /** Tek giriş kapısı: aynı anda tek eylem, çift gönderim engellenir. */
  async function run(action: () => Promise<void>): Promise<void> {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setError(null);
    // Onceki turun olaylari yeni eylemde gosterilmez (takip mesajlari akis kullanmaz).
    setTimelineEvents([]);
    try {
      await action();
    } finally {
      workingRef.current = false;
      setWorking(false);
    }
  }

  async function send(request: SendRequest, image?: StagedImage): Promise<boolean> {
    let sent = false;
    if (request.kind === "text" && !image) setPending({ text: request.text, seq: lastSeq });
    await run(async () => {
      // Aynı yük yeniden gönderilirse (ağ hatası sonrası) aynı anahtar: sunucu bir kez kabul eder.
      // Görselli mesajda aynı seçim aynı anahtarı taşır (karar 0091).
      const signature = JSON.stringify(image ? { ...request, image: image.key } : request);
      const key = keyRef.current?.signature === signature ? keyRef.current.key : newRequestKey();
      keyRef.current = { signature, key };
      let status: SendMessageStatus;
      let info: PublicError | undefined;
      try {
        if (image) {
          const photo = new FormData();
          photo.set("photo", image.file);
          ({ status, error: info } = await sendMessageAction(
            conversationId,
            request,
            key,
            photo,
            searchParams.get("sirala"),
          ));
        } else {
          ({ status, error: info } = await sendMessageAction(
            conversationId,
            request,
            key,
            undefined,
            searchParams.get("sirala"),
          ));
        }
      } catch (thrown) {
        // Taslak ve gorsel yerinde kalir; ayni anahtarla yeniden gonderim guvenlidir.
        failThrown(thrown);
        return;
      }
      const kind = errorKindForStatus(status);
      if (kind) {
        setError(kind, info ?? null);
        if (kind === "invalid_option") router.refresh();
        return;
      }
      keyRef.current = null;
      sent = true;
      // Karar 0219: yalnızca etkileşim türü; mesaj içeriği hiçbir olaya girmez.
      if (request.kind === "text")
        trackEvent("ai_chat_message", { interaction_type: "user_message" });
      else if (request.kind === "option") {
        trackEvent("ai_chat_message", { interaction_type: "suggestion_click" });
      }
      clearStaged();
      setDraft("");
      setCustom("");
      setCustomOpen(false);
      router.refresh();
      await runTurn();
    });
    if (!sent) setPending(null);
    return sent;
  }

  async function retry(): Promise<void> {
    await run(async () => {
      await runTurn();
    });
  }

  // Sayfa yüklendiğinde cevaplanmamış mesaj varsa (ilk mesaj, yenileme) tur başlatılır.
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnızca bir kez, ilk yüklemede.
  useEffect(() => {
    if (!awaitingReply || autoStartedRef.current) return;
    autoStartedRef.current = true;
    // Normal yol: ilk tur sunucuda zaten basladi, yalnizca beklenir. Baslamadiysa kurtarma.
    void run(waitForTurn);
  }, []);

  // Yeni mesaj ya da durum gelince son içeriğe kaydır (hareket tercihine saygı). Karar 0201:
  // kullanıcı bu turu kendisi gönderdiyse ya da sayfa yeni açıldıysa ya da zaten alta yakınsa
  // kaydırılır; eski mesajları okuyorsa zorla kaydırılmaz, "Yeni yanıt" düğmesi çıkar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: kaydırma tetikleyicileri bilinçli.
  useEffect(() => {
    const initial = !scrolledOnceRef.current;
    scrolledOnceRef.current = true;
    const userJustSent = working && !prevWorkingRef.current;
    prevWorkingRef.current = working;
    if (shouldAutoScroll({ userJustSent, initial })) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      bottomRef.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
      setNewReply(false);
    } else if (!working) {
      setNewReply(true);
    }
  }, [lastSeq, working, error, preview]);

  // Kullanıcı kaydırdıkça "alta yakın mı" durumu güncellenir; alta inince "Yeni yanıt" düğmesi kalkar.
  useEffect(() => {
    function onScroll() {
      const distance = distanceFromBottom(
        document.documentElement.scrollHeight,
        window.scrollY,
        window.innerHeight,
      );
      nearBottomRef.current = distance <= NEAR_BOTTOM_PX;
      if (nearBottomRef.current) setNewReply(false);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mobil klavye (özellikle iOS Safari): görsel görünüm küçülünce yapışkan mesaj kutusu klavyenin
  // üstüne alınır (`--kb-inset`). visualViewport yoksa hiçbir şey yapılmaz.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    function update() {
      if (!viewport) return;
      const inset = keyboardInsetPx(window.innerHeight, viewport);
      root.style.setProperty("--kb-inset", `${inset}px`);
    }
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--kb-inset");
    };
  }, []);

  // Karar 0274: yapışkan alanın gerçek yüksekliği (çok satırlı girdi, fotoğraf, karşılaştırma
  // tepsisi) son içeriğin kaydırma boşluğu olur; alt çubuk son yanıtı kapatmaz.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
    });
    observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--dock-h");
    };
  }, []);

  // Sunucu yenilemesi geldi (kalici cevap + urunler): olcum isareti.
  useEffect(() => {
    if (preview && preview.seq <= lastSeq) chatMark("chat:render_ready");
  }, [lastSeq, preview]);

  useEffect(() => {
    if (customOpen) customInputRef.current?.focus();
  }, [customOpen]);

  function submitDraft(event?: FormEvent) {
    event?.preventDefault();
    // Ana sayfa kutusuyla AYNI kural: metin ya da fotograf yeterli, ikisi de yoksa hicbir sey olmaz.
    const decision = resolveComposerSubmit({
      text: draft,
      hasImage: staged !== null,
      busy: working || awaitingReply,
    });
    if (decision === "noop") return;
    void send({ kind: "text", text: draft.trim() }, staged ?? undefined);
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter gönderir, Shift+Enter satır ekler; IME birleştirme sırasında göndermez.
    if (
      isSubmitKey({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.keyCode,
      })
    ) {
      event.preventDefault();
      submitDraft();
    }
  }

  function submitCustom(event: FormEvent) {
    event.preventDefault();
    const text = custom.trim();
    if (!text || working) return;
    void send({ kind: "text", text });
  }

  const errorCopy = error ? CHAT_ERROR_COPY[error] : null;
  // Yanıt beklerken (ya da hata sonrası bekleyen mesaj varken) yeni mesaj yazılamaz.
  const composerLocked = working || awaitingReply;
  const showThinking = working || (awaitingReply && error === null);
  const showQuestion = question !== null && !awaitingReply && !working;
  const previewActive = preview !== null && preview.seq > lastSeq;
  const thinkingStep = useProgressLabel(showThinking && !previewActive, CHAT_COPY.thinkingSteps);
  const resultsStep = useProgressLabel(previewActive, CHAT_COPY.resultsSteps);

  return (
    <ChatProductToolsProvider
      key={conversationId}
      conversationId={conversationId}
      backend={toolsBackend}
      busy={composerLocked}
      prepareMessage={prepareToolMessage}
    >
      <div className={styles.chat}>
        {children}

        {pending && pending.seq === lastSeq ? (
          <ol className={styles.thread} aria-label={CHAT_COPY.threadLabel}>
            <ChatUserRow text={pending.text} />
          </ol>
        ) : null}

        {preview && preview.seq > lastSeq ? (
          <>
            <div className={`${styles.row} ${styles.rowAssistant}`}>
              <VisuallyHidden as="span">{CHAT_COPY.assistantLabel}: </VisuallyHidden>
              <ChatMarkdown text={preview.content} />
            </div>
            {preview.kind === "search" ? (
              <div className={styles.results} aria-busy="true">
                <ChatPendingRow label={resultsStep ?? CHAT_COPY.resultsLoading} />
                <div className={styles.resultGrid} aria-hidden="true">
                  {Array.from({ length: 8 }, (_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: sabit sayıda, sırasız iskelet kartı.
                    <ProductCardSkeleton key={i} />
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : showThinking ? (
          timelineEnabled && timelineEvents.length > 0 ? (
            <div className={`${styles.row} ${styles.rowAssistant}`}>
              <ResearchTimeline timeline={buildResearchTimeline(timelineEvents)} />
            </div>
          ) : (
            <ChatPendingRow label={stageLabel ?? thinkingStep ?? CHAT_COPY.thinking} />
          )
        ) : null}

        {showQuestion && question && adaptiveQuestions ? (
          <ChatQuestionPanel
            key={question.id}
            question={question}
            titleRepeats={questionRepeats}
            disabled={working}
            maxLength={MAX_LENGTH}
            onAnswer={(values) =>
              void send({
                kind: "option",
                questionId: question.id,
                value: values[0] ?? "",
                ...(values.length > 1 ? { values } : {}),
              })
            }
            onCustom={(text) => void send({ kind: "text", text })}
            onSkip={() => void send({ kind: "skip", questionId: question.id })}
          />
        ) : showQuestion && question ? (
          <section className={styles.question} aria-labelledby={questionId}>
            {questionRepeats ? (
              <VisuallyHidden as="h2" id={questionId}>
                {question.title}
              </VisuallyHidden>
            ) : (
              <h2 id={questionId} className={styles.questionTitle}>
                {question.title}
              </h2>
            )}
            <ul className={styles.options}>
              {question.options.map((option) => (
                <li key={option.value}>
                  <button
                    type="button"
                    className={styles.option}
                    disabled={working}
                    onClick={() =>
                      void send({ kind: "option", questionId: question.id, value: option.value })
                    }
                  >
                    <span className={styles.optionLabel}>{option.label}</span>
                    {option.description ? (
                      <span className={styles.optionDescription}>{option.description}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
            <div className={styles.questionActions}>
              {question.allowCustomAnswer ? (
                <button
                  type="button"
                  className={styles.secondaryAction}
                  aria-expanded={customOpen}
                  disabled={working}
                  onClick={() => setCustomOpen((open) => !open)}
                >
                  {CHAT_COPY.otherLabel}
                </button>
              ) : null}
              {question.skippable ? (
                <button
                  type="button"
                  className={`${styles.secondaryAction} ${styles.skip}`}
                  disabled={working}
                  onClick={() => void send({ kind: "skip", questionId: question.id })}
                >
                  {CHAT_COPY.skipLabel}
                </button>
              ) : null}
            </div>
            {customOpen ? (
              <form className={styles.customForm} onSubmit={submitCustom}>
                <label className={styles.customLabel}>
                  <VisuallyHidden as="span">{CHAT_COPY.otherInputLabel}</VisuallyHidden>
                  <input
                    data-clarity-mask="True"
                    ref={customInputRef}
                    className={styles.customInput}
                    type="text"
                    value={custom}
                    maxLength={MAX_LENGTH}
                    placeholder={CHAT_COPY.otherPlaceholder}
                    autoComplete="off"
                    enterKeyHint="send"
                    disabled={working}
                    onChange={(event) => setCustom(event.target.value)}
                  />
                </label>
                <Button type="submit" variant="accent" disabled={working || custom.trim() === ""}>
                  {CHAT_COPY.otherSubmit}
                </Button>
              </form>
            ) : null}
          </section>
        ) : null}

        {errorInfo && errorCopy ? (
          <ErrorView
            error={errorInfo}
            disabled={working}
            onRetry={() => void (awaitingReply ? retry() : router.refresh())}
            extraActions={
              <>
                {errorCopy.searchDirectly && lastUserText ? (
                  <a
                    className={styles.errorLink}
                    href={`/?${new URLSearchParams({ q: lastUserText }).toString()}`}
                  >
                    {CHAT_COPY.searchDirectlyLabel}
                  </a>
                ) : null}
                {errorCopy.newChat ? (
                  <a className={styles.errorLink} href="/">
                    {CHAT_COPY.newChatLabel}
                  </a>
                ) : null}
              </>
            }
          />
        ) : errorCopy ? (
          <div className={styles.error} role="alert">
            <p className={styles.errorMessage}>{errorCopy.message}</p>
            <div className={styles.errorActions}>
              {errorCopy.retry ? (
                <Button
                  variant="accent"
                  disabled={working}
                  onClick={() => void (awaitingReply ? retry() : router.refresh())}
                >
                  {CHAT_COPY.retryLabel}
                </Button>
              ) : null}
              {errorCopy.searchDirectly && lastUserText ? (
                <a
                  className={styles.errorLink}
                  href={`/?${new URLSearchParams({ q: lastUserText }).toString()}`}
                >
                  {CHAT_COPY.searchDirectlyLabel}
                </a>
              ) : null}
              {errorCopy.newChat ? (
                <a className={styles.errorLink} href="/">
                  {CHAT_COPY.newChatLabel}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        <div ref={bottomRef} className={styles.bottom} aria-hidden="true" />

        {newReply ? (
          <button
            type="button"
            className={styles.newReply}
            onClick={() => {
              const reduce =
                window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
              bottomRef.current?.scrollIntoView({
                block: "end",
                behavior: reduce ? "auto" : "smooth",
              });
              setNewReply(false);
            }}
          >
            {CHAT_COPY.newReply}
          </button>
        ) : null}

        {consent.prompt}

        <div ref={dockRef} className={toolStyles.composerDock}>
          <ChatCompareTray />
          <ChatComposer
            inputRef={composerInput}
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={submitDraft}
            onKeyDown={onComposerKeyDown}
            locked={composerLocked}
            busy={working}
            attachment={
              imageEnabled
                ? {
                    previewUrl: staged?.url ?? null,
                    onFileSelected: stageFile,
                    onRemove: removeStaged,
                  }
                : undefined
            }
          />
        </div>
      </div>
    </ChatProductToolsProvider>
  );
}
