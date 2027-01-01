import type { MobileBlock, MobileComparison, MobileLiveCard, MobileQuestion } from "@contract";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { API_ROOT, api, apiHeaders, errorText } from "../lib/api";
import { openMerchant } from "../lib/exit";
import { Button, Chip, T } from "./base";
import { showDialog } from "./dialog";
import { Disclosure } from "./disclosure";
import { Markdown } from "./markdown";
import { ProductImage } from "./media";
import { ProductCompact, ProductGrid, ProductPreview } from "./products";
import { ResearchLive } from "./research-live";
import { useTheme } from "./theme";
import { ThinkingRow } from "./thinking";

export interface BlockActions {
  /** Yalnız son yanıtta seçilebilir. */
  active: boolean;
  chatId: string;
  answer: (question: MobileQuestion, values: string[]) => void;
  skip: (question: MobileQuestion) => void;
  /** Kart içi serbest cevap (karar 0412); gönderildiyse `true`, hata olursa `false` (metin kalır). */
  custom: (question: MobileQuestion, text: string) => Promise<boolean>;
  /** Kart içi alan odaklanınca: klavye açılırken alan görünür kalsın. */
  reveal: () => void;
  chip: (envelope: unknown) => void;
  /** Süren araştırma bitti ya da durduruldu: sohbet yeniden okunur. */
  refresh: () => void;
  /** Tamamlanamayan katalog araması yeniden denenir. */
  retrySearch: (seq: number) => void;
}

/** Alt yazma alanıyla aynı sınır (`composer.tsx` MAX_LENGTH). */
const CUSTOM_MAX_LENGTH = 1000;

function Question({ question, actions }: { question: MobileQuestion; actions: BlockActions }) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string[]>([]);
  // Taslak alt yazma alanından bağımsızdır; gönderim başarısız olursa kalır.
  const [custom, setCustom] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const canCustom =
    question.allowCustomAnswer || question.mode === "open" || question.options.length === 0;
  const text = custom?.trim() ?? "";

  async function sendCustom() {
    // Çift dokunuş, Enter + düğme ve eski kart: tek gönderim.
    if (!actions.active || sendingRef.current || text === "") return;
    sendingRef.current = true;
    setSending(true);
    try {
      if (await actions.custom(question, text)) setCustom(null);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <View style={styles.gap}>
      <T variant="strong">{question.title}</T>
      <View style={styles.wrap}>
        {question.options.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            disabled={!actions.active}
            selected={selected.includes(option.value)}
            onPress={() =>
              question.multi
                ? setSelected((all) =>
                    all.includes(option.value)
                      ? all.filter((v) => v !== option.value)
                      : [...all, option.value].slice(0, 6),
                  )
                : actions.answer(question, [option.value])
            }
          />
        ))}
      </View>
      {actions.active && question.multi && selected.length > 0 ? (
        <Button
          label="Seçimi gönder"
          kind="brand"
          onPress={() => actions.answer(question, selected)}
        />
      ) : null}
      {actions.active && canCustom && custom === null ? (
        <Button label="Başka bir şey…" kind="plain" onPress={() => setCustom("")} />
      ) : null}
      {actions.active && canCustom && custom !== null ? (
        <View style={styles.customRow}>
          <TextInput
            accessibilityLabel="Kendi cevabın"
            placeholder="Cevabını yaz…"
            placeholderTextColor={colors.inkMuted}
            value={custom}
            onChangeText={setCustom}
            onFocus={actions.reveal}
            autoFocus
            maxLength={CUSTOM_MAX_LENGTH}
            returnKeyType="send"
            submitBehavior="submit"
            editable={!sending}
            // Enter, IME birleştirmesi bittikten sonra gelir (onSubmitEditing).
            onSubmitEditing={() => void sendCustom()}
            style={[
              styles.customInput,
              {
                color: colors.ink,
                borderColor: colors.lineStrong,
                backgroundColor: colors.surfaceRaised,
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Gönder"
            accessibilityState={{ disabled: sending || text === "" }}
            disabled={sending || text === ""}
            onPress={() => void sendCustom()}
            style={[
              styles.customSend,
              { backgroundColor: text !== "" && !sending ? colors.brand : colors.surfaceHover },
            ]}
          >
            <Ionicons
              name="arrow-up"
              size={22}
              color={text !== "" && !sending ? colors.onBrand : colors.inkMuted}
            />
          </Pressable>
        </View>
      ) : null}
      {actions.active && question.skippable ? (
        <Button label="Atla" kind="plain" onPress={() => actions.skip(question)} />
      ) : null}
    </View>
  );
}

function Comparison({ comparison }: { comparison: MobileComparison }) {
  const { colors } = useTheme();
  const cell = [styles.cell, { borderColor: colors.line }];
  return (
    <View style={styles.gap}>
      <ScrollView horizontal accessibilityLabel="Karşılaştırma tablosu">
        <View>
          <View style={styles.tableRow}>
            <View style={[cell, styles.labelCell]} />
            {comparison.columns.map((column) => (
              <View key={column.title} style={cell}>
                <T
                  variant="small"
                  numberOfLines={3}
                  onPress={
                    column.slug
                      ? () =>
                          router.push({
                            pathname: "/product/[slug]",
                            params: { slug: column.slug as string },
                          })
                      : undefined
                  }
                >
                  {column.title}
                </T>
                {column.price ? <T variant="strong">{column.price}</T> : null}
              </View>
            ))}
          </View>
          {comparison.rows.map((row) => (
            <View key={row.label} style={styles.tableRow}>
              <View style={[cell, styles.labelCell]}>
                <T variant="small" tone="muted">
                  {row.label}
                </T>
              </View>
              {row.values.map((value, index) => (
                <View key={comparison.columns[index]?.title ?? index} style={cell}>
                  <T variant="small">{value ?? "—"}</T>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      {comparison.notes.map((note) => (
        <T key={note} variant="small" tone="muted">
          {note}
        </T>
      ))}
    </View>
  );
}

function LiveCard({ card, chatId }: { card: MobileLiveCard; chatId: string }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      const result = await api<{ goPath: string | null; message: string }>(
        `chats/${chatId}/live-links`,
        { method: "POST", body: { ref: card.ref } },
      );
      if (result.goPath) await openMerchant({ goPath: result.goPath });
      else showDialog("Mağaza bağlantısı", result.message);
    } catch (error) {
      showDialog("Mağaza bağlantısı", errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      style={[styles.live, { borderColor: colors.line, backgroundColor: colors.surfaceRaised }]}
    >
      {card.imagePath ? (
        <ProductImage
          source={{ uri: `${API_ROOT}/${card.imagePath}`, headers: apiHeaders() }}
          style={styles.liveImage}
          accessible={false}
        />
      ) : null}
      <View style={styles.flex}>
        <T variant="small" tone="muted">
          {card.badge}
        </T>
        <T numberOfLines={3}>{card.title}</T>
        <T variant="strong">{card.priceLine}</T>
        <T variant="small" tone="muted">
          {[card.condition, card.sellers, card.note].filter(Boolean).join(" · ")}
        </T>
        <Button label="Mağazaya git" kind="secondary" busy={busy} onPress={() => void open()} />
      </View>
    </View>
  );
}

export function Block({
  block,
  actions,
  seq,
}: {
  block: MobileBlock;
  actions: BlockActions;
  seq: number;
}) {
  switch (block.type) {
    case "text":
      return <Markdown source={block.markdown} />;
    case "question":
      return <Question question={block.question} actions={actions} />;
    case "products":
      return (
        <View style={styles.gap}>
          {block.heading ? <T variant="strong">{block.heading}</T> : null}
          {block.layout === "preview" ? (
            <ProductPreview products={block.products} />
          ) : block.layout === "compact" ? (
            <ProductCompact products={block.products} />
          ) : (
            <ProductGrid products={block.products} />
          )}
        </View>
      );
    case "notes":
      return (
        <View>
          {block.lines.map((line) => (
            <T key={line} variant="small" tone="muted">
              {line}
            </T>
          ))}
        </View>
      );
    case "comparison":
      return <Comparison comparison={block.comparison} />;
    case "chips":
      return actions.active ? (
        <View style={styles.wrap}>
          {block.chips.map((chip) => (
            <Chip key={chip.label} label={chip.label} onPress={() => actions.chip(chip.envelope)} />
          ))}
        </View>
      ) : null;
    case "live":
      return (
        <View style={styles.gap}>
          <T variant="small" tone="muted">
            {block.note}
          </T>
          {block.cards.map((card) => (
            <LiveCard key={card.ref} card={card} chatId={actions.chatId} />
          ))}
        </View>
      );
    case "linkSource": {
      const offerId = block.offerId;
      return (
        <View style={styles.gap}>
          <T variant="small" tone="muted">
            {block.site}
          </T>
          {block.title ? <T variant="strong">{block.title}</T> : null}
          {block.price ? <T>{block.price}</T> : null}
          {offerId ? (
            <Button
              label="Mağazada gör"
              kind="secondary"
              onPress={() => void openMerchant({ offerId, surface: "search" })}
            />
          ) : null}
        </View>
      );
    }
    case "pending":
      return block.reason === "link" ? (
        <ThinkingRow label="Bağlantıyı inceliyor..." />
      ) : (
        <ResearchLive chatId={actions.chatId} seq={seq} onDone={actions.refresh} />
      );
    case "timeline":
      return (
        <Disclosure summary={block.summary}>
          {block.steps.map((step) => (
            <T key={step.label} variant="small" tone={step.failed ? "alert" : "secondary"}>
              {step.failed ? "!" : "✓"} {step.label}
            </T>
          ))}
        </Disclosure>
      );
    case "sources":
      return (
        <Disclosure summary={`Kaynaklar · ${block.sources.length}`}>
          {block.sources.map((source) => (
            <Pressable
              key={source.url}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(source.url)}
            >
              <T variant="small" tone="muted">
                {source.publisher}
              </T>
              <T variant="small" numberOfLines={2} style={styles.sourceTitle}>
                {source.title}
              </T>
            </Pressable>
          ))}
        </Disclosure>
      );
    case "failed":
      return (
        <View>
          <T variant="strong">{block.title}</T>
          <T tone="muted">{block.description}</T>
          {block.retry ? (
            <Button
              label="Tekrar dene"
              kind="secondary"
              onPress={() => actions.retrySearch(block.retry?.seq ?? 0)}
            />
          ) : null}
        </View>
      );
    default:
      // Karar 0390: sözleşmeye eklenen tür burada çizilmeden derlenmez; eski sunucu/yeni istemci için boş.
      block satisfies never;
      return null;
  }
}

/**
 * Yanıt blokları. Yeni gelen yanıtta önce metin okuma hızında açılır, sonra kartlar ve geri
 * kalanı gelir; hareket azaltma açıksa her şey bir anda görünür.
 */
export function Reply({
  blocks,
  animate,
  actions,
  onRevealed,
  seq,
  footer,
}: {
  blocks: MobileBlock[];
  seq: number;
  /** Yalnız yanıt tamamen göründükten ve süren iş kalmadıktan sonra çizilir. */
  footer?: ReactNode;
  animate: boolean;
  actions: BlockActions;
  /** Yanıt tamamen göründüğünde (metin açıldı, kartlar geldi) bir kez çağrılır; geçmiş yanıtlarda hemen. */
  onRevealed?: () => void;
}) {
  // Açılan metin ilk metin bloğudur; önündeki adım satırı hemen görünür (web düzeni).
  const textAt = blocks.findIndex((block) => block.type === "text");
  const lead = textAt >= 0 && blocks.slice(0, textAt).every((b) => b.type === "timeline");
  const first = lead ? blocks[textAt] : undefined;
  const text = first?.type === "text" ? first.markdown : "";
  const [shown, setShown] = useState(animate ? 0 : text.length);

  useEffect(() => {
    if (!animate || !text) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return setShown(text.length);
      timer = setInterval(() => {
        setShown((n) => {
          if (n >= text.length) {
            clearInterval(timer);
            return n;
          }
          const space = text.indexOf(" ", n + 6);
          return space < 0 ? text.length : space;
        });
      }, 45);
    });
    return () => clearInterval(timer);
  }, [animate, text]);

  const done = shown >= text.length;
  const reported = useRef(false);
  useEffect(() => {
    if (!done || reported.current) return;
    reported.current = true;
    onRevealed?.();
  }, [done, onRevealed]);
  return (
    <View style={styles.reply}>
      {blocks.map((block, index) => {
        if (lead && index === textAt && block.type === "text") {
          return <Markdown key="text" source={done ? block.markdown : text.slice(0, shown)} />;
        }
        return done || (lead && index < textAt) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: bloklar sunucu sırasında sabit
          <Block key={index} block={block} actions={actions} seq={seq} />
        ) : null;
      })}
      {done && !blocks.some((block) => block.type === "pending") ? footer : null}
    </View>
  );
}

const styles = StyleSheet.create({
  reply: { gap: 14 },
  gap: { gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  customRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  customInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  customSend: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  tableRow: { flexDirection: "row" },
  cell: { width: 148, padding: 8, borderBottomWidth: 1, gap: 4 },
  labelCell: { width: 96 },
  live: { borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: "row", gap: 12 },
  liveImage: { width: 80, height: 80 },
  flex: { flex: 1, gap: 4 },
  sourceTitle: { textDecorationLine: "underline" },
});
