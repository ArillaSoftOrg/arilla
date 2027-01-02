import type { MobileConversation, MobileMessage, MobileQuestion } from "@contract";
import { Image } from "expo-image";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView, type ScrollViewInstance, StyleSheet, View } from "react-native";
import { shouldPlayAnswerSound } from "../../../lib/answer-sound";
import { API_ROOT, ApiError, api, apiHeaders, errorText } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useConsent } from "../../../lib/consent";
import { feedback } from "../../../lib/feedback";
import { requestKeys } from "../../../lib/request-key";
import { type ChatRequest, type Draft, newRequestKey, sendMessage } from "../../../lib/send";
import { PROGRESS_DEFAULT, type TurnProgress, waitForAnswer } from "../../../lib/turn";
import { Button, Loading, Notice, Sheet, T } from "../../../ui/base";
import { type BlockActions, Reply } from "../../../ui/blocks";
import { Composer } from "../../../ui/composer";
import { showDialog } from "../../../ui/dialog";
import { keepScroll } from "../../../ui/disclosure";
import { Markdown } from "../../../ui/markdown";
import { ComposerScreen } from "../../../ui/screen";
import { useTheme } from "../../../ui/theme";
import { ThinkingRow } from "../../../ui/thinking";

const REASONS = [
  ["offensive", "Rahatsız edici ya da uygunsuz"],
  ["wrong", "Yanlış ya da yanıltıcı"],
  ["unsafe", "Tehlikeli"],
  ["other", "Diğer"],
] as const;

const lastSeqOf = (view: MobileConversation) => view.messages.at(-1)?.seq ?? 0;

/** Çekmece ekranı bağlı kalır: her sohbet ve oturum kendi durumuyla başlar. */
export default function ChatScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { signedIn } = useAuth();
  if (!signedIn) {
    return (
      <Notice
        title="Giriş gerekli"
        description="Bu sohbeti görmek için giriş yap."
        action="Giriş yap"
        actionKind="brand"
        onAction={() => router.push("/login")}
      />
    );
  }
  return <Chat key={id} id={id} fresh={fresh} />;
}

function Chat({ id, fresh }: { id: string; fresh?: string }) {
  const { config } = useAuth();
  const { colors } = useTheme();
  const ensureConsent = useConsent();
  const [view, setView] = useState<MobileConversation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<TurnProgress | null>(null);
  const [stalled, setStalled] = useState<"model_error" | "timeout" | null>(null);
  const [report, setReport] = useState<number | null>(null);
  /** Bu sıradan sonraki yanıtlar yenidir ve okuma hızında açılır. */
  const animateFrom = useRef<number | null>(null);
  const abort = useRef(new AbortController());
  const busy = useRef(false);
  /** Sohbet ekranı şu an odakta mı (tamamlanma sesi yalnız odaktayken çalar). */
  const focused = useRef(false);
  /**
   * Tamamlanma sesi bekleyen tur: bu sıradan SONRA gelen ilk asistan yanıtı tamamen göründüğünde ses bir kez çalar.
   * Yalnız bu oturumda beklenen bir yanıt için kurulur; geçmişi açma, yenileme ve yeniden çizim kurmaz.
   */
  const chimeAfter = useRef<number | null>(null);
  const keys = useRef(requestKeys(newRequestKey));
  const scroll = useRef<ScrollViewInstance>(null);
  const contentHeight = useRef(0);
  const sse = config?.sse ?? false;

  const load = useCallback(async () => {
    const next = await api<MobileConversation>(`chats/${id}`);
    animateFrom.current ??= fresh ? 0 : lastSeqOf(next);
    setView(next);
    setError(null);
    return next;
  }, [id, fresh]);

  const follow = useCallback(
    async (current: MobileConversation) => {
      if (!current.awaitingReply || busy.current) return;
      busy.current = true;
      chimeAfter.current = lastSeqOf(current);
      setStalled(null);
      setWaiting(PROGRESS_DEFAULT);
      try {
        const outcome = await waitForAnswer(id, lastSeqOf(current), {
          sse,
          signal: abort.current.signal,
          onProgress: setWaiting,
        });
        if (abort.current.signal.aborted) return;
        if (outcome === "answered") await load();
        else {
          chimeAfter.current = null;
          setStalled(outcome);
        }
      } catch (caught) {
        chimeAfter.current = null;
        setError(errorText(caught));
      } finally {
        busy.current = false;
        setWaiting(null);
      }
    },
    [id, sse, load],
  );

  const open = useCallback(async () => {
    try {
      await follow(await load());
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [load, follow]);

  useEffect(() => {
    abort.current = new AbortController();
    void open();
    return () => abort.current.abort();
  }, [open]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, []),
  );

  // Ekrana dönünce güncelle: web'de süren ya da silinen sohbet eski haliyle kalmasın.
  useFocusEffect(
    useCallback(() => {
      if (busy.current) return;
      load().catch((caught) => {
        if (caught instanceof ApiError && caught.status === 404) setView(null);
        setError(errorText(caught));
      });
    }, [load]),
  );

  // Uygulama ön plana dönünce: iş sunucuda sürmüştür, güncel durum okunur.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && focused.current && !busy.current) void open();
    });
    return () => subscription.remove();
  }, [open]);

  // Bağlantı çözümü yanıttan sonra arka planda biter (araştırmayı `ResearchLive` yoklar).
  const last = view?.messages.at(-1);
  const pending =
    last?.role === "assistant" ? last.blocks.find((block) => block.type === "pending") : undefined;
  useEffect(() => {
    if (pending?.type !== "pending" || pending.reason !== "link") return;
    let count = 0;
    const timer = setInterval(() => {
      if (++count > 40) return clearInterval(timer);
      void load().catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [pending, load]);

  /** Yanıt tamamen göründü: beklenen tazeyse tamamlanma sesi bir kez çalar. */
  function revealed(seq: number) {
    const after = chimeAfter.current;
    if (after === null || seq <= after) return;
    chimeAfter.current = null;
    if (
      shouldPlayAnswerSound({
        outcome: "answered",
        aborted: abort.current.signal.aborted,
        focused: focused.current,
        appState: AppState.currentState ?? "",
      })
    )
      feedback.answerDone();
  }

  async function submit(request: ChatRequest, photo: string | null = null): Promise<boolean> {
    if (!view || busy.current) return false;
    try {
      if (!(await ensureConsent(photo !== null))) return false;
      await sendMessage(id, request, keys.current.for([request, photo]), photo);
      keys.current.reset();
      animateFrom.current = lastSeqOf(view);
      void load()
        .then(follow)
        .catch((caught) => setError(errorText(caught)));
      return true;
    } catch (caught) {
      showDialog("Gönderilemedi", errorText(caught));
      // Kart artık güncel değil (ör. başka cihazda yanıtlandı): sohbet yeniden okunur.
      if (caught instanceof ApiError && caught.code === "invalid_option")
        void load().catch(() => {});
      return false;
    }
  }

  const actions: Omit<BlockActions, "active"> = {
    chatId: id,
    answer: (question: MobileQuestion, values: string[]) =>
      void submit({ kind: "option", questionId: question.id, value: values[0] ?? "", values }),
    skip: (question) => void submit({ kind: "skip", questionId: question.id }),
    custom: (question, text) => submit({ kind: "text", text, questionId: question.id }),
    reveal: () => {
      // Klavye açılırken kart son öğedir: animasyon bitince sona kaydır.
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 250);
    },
    chip: (envelope) => {
      if (!view || busy.current) return;
      animateFrom.current = lastSeqOf(view);
      void api(`chats/${id}/actions`, {
        method: "POST",
        body: { envelope, requestKey: newRequestKey() },
      })
        .then(load)
        .catch((caught) => showDialog("Uygulanamadı", errorText(caught)));
    },
    refresh: () => void load().catch(() => {}),
    retrySearch: (seq) =>
      void api(`chats/${id}/searches/${seq}/retry`, { method: "POST", body: {} })
        .then(load)
        .catch((caught) => showDialog("Uygulanamadı", errorText(caught))),
  };

  async function sendReport(reason: string) {
    const messageSeq = report;
    setReport(null);
    try {
      await api("reports", { method: "POST", body: { conversationId: id, messageSeq, reason } });
      showDialog("Teşekkürler", "Bildirimin alındı ve incelenecek.");
    } catch (caught) {
      showDialog("Bildirilemedi", errorText(caught));
    }
  }

  function message(item: MobileMessage) {
    if (item.role === "user") {
      return (
        <View key={item.id} style={[styles.bubble, { backgroundColor: colors.surface }]}>
          {item.imagePath ? (
            <Image
              source={{ uri: `${API_ROOT}/${item.imagePath}`, headers: apiHeaders() }}
              style={styles.photo}
              accessibilityLabel="Gönderdiğin fotoğraf"
            />
          ) : null}
          {item.text ? <T selectable>{item.text}</T> : null}
        </View>
      );
    }
    return (
      <View key={item.id} style={styles.answer}>
        <Reply
          blocks={item.blocks}
          animate={item.seq > (animateFrom.current ?? item.seq)}
          actions={{ ...actions, active: item.seq === last?.seq && !waiting }}
          onRevealed={() => revealed(item.seq)}
          seq={item.seq}
          footer={
            <Button
              label="Yanıtı bildir"
              kind="plain"
              style={styles.report}
              onPress={() => setReport(item.seq)}
            />
          }
        />
      </View>
    );
  }

  if (!view) {
    return error ? (
      <Notice
        title="Sohbet açılamadı"
        description={error}
        action="Tekrar dene"
        onAction={() => void open()}
      />
    ) : (
      <Loading />
    );
  }

  return (
    <ComposerScreen>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={(_width, height) => {
          // Yalnız içerik büyüyünce: yeni mesaj, açılan metin, gelen kartlar.
          const grew = height > contentHeight.current;
          if (grew && !keepScroll.next) scroll.current?.scrollToEnd({ animated: true });
          keepScroll.next = false;
          contentHeight.current = height;
        }}
      >
        {view.messages.map(message)}
        {waiting?.opening ? <Markdown source={waiting.opening} /> : null}
        {waiting ? <ThinkingRow label={waiting.label} done={waiting.done} /> : null}
        {stalled ? (
          <Notice
            title={stalled === "model_error" ? "Şu anda yanıt veremiyorum" : "Yanıt gecikti"}
            description={
              stalled === "model_error"
                ? "Mesajın kaydedildi. Biraz sonra tekrar dene."
                : "Bağlantını kontrol edip tekrar dene."
            }
            action="Tekrar dene"
            onAction={() => void open()}
          />
        ) : null}
        {error ? (
          <Notice
            title="Bir sorun oluştu"
            description={error}
            action="Tekrar dene"
            onAction={() => void open()}
          />
        ) : null}
      </ScrollView>
      <Composer
        disabled={waiting !== null}
        onSend={(draft: Draft) => submit({ kind: "text", text: draft.text }, draft.photo)}
      />
      <Sheet visible={report !== null} onClose={() => setReport(null)} title="Yanıtı bildir">
        {REASONS.map(([value, label]) => (
          <Button
            key={value}
            label={label}
            kind="secondary"
            onPress={() => void sendReport(value)}
          />
        ))}
      </Sheet>
    </ComposerScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: 16, gap: 18 },
  bubble: { alignSelf: "flex-end", maxWidth: "85%", padding: 12, borderRadius: 16, gap: 8 },
  photo: { width: 180, height: 180, borderRadius: 10 },
  answer: { gap: 4 },
  report: { alignSelf: "flex-start", paddingHorizontal: 0 },
});
