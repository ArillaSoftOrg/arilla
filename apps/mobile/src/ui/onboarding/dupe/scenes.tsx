/**
 * Referans düzenli tanıtım sahneleri. Yalnız ürün + hareket; başlık, açıklama ve düğme kabuktadır.
 * Ölçüler referans videodan (384×848 kare) oranla alınmıştır: ana ürün genişliğin ~%60'ı, ürün adı 15 pt,
 * fiyat 13 pt, kartlar kenar boşluğu 20, köşe 12, ince çizgi, 8 boşluk.
 */
import { Ionicons } from "@expo/vector-icons";
import { Image, type ImageSource } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { Easing, FadeIn, FadeOut } from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";
import { countTo, PERF, type Perfume, tl, typeInto, useScript } from "../classic/kit";

const INCIR = PERF[0] as Perfume;

/** Arka planı kaldırılmış (şeffaf) ürün görselleri. */
const CUT_INCIR: ImageSource = require("../../../../assets/onboarding/parfum-incir-cut.webp");
const CUT_BAG: ImageSource = require("../../../../assets/onboarding/moda-siyah-canta-cut.webp");
/** Yükseklik/genişlik oranları (kırpılmış görsellerin gerçek oranı). */
const RATIO_INCIR = 511 / 720;
const RATIO_BAG = 354 / 634;

/** Çerçevesiz, şeffaf zeminli ürün (referanstaki gibi ürün doğrudan sayfada durur). */
function Cutout({ source, width }: { source: ImageSource; width: number }) {
  const ratio = source === CUT_BAG ? RATIO_BAG : RATIO_INCIR;
  return (
    <Image
      source={source}
      contentFit="contain"
      style={{ width, height: Math.round(width * ratio) }}
      accessible={false}
    />
  );
}

/** Ana ürün genişliği: ekran genişliğinin oranı; kısa ekranda yüksekliğe bağlı sınır. */
function useHero(widthFactor = 0.7, heightFactor = 0.42) {
  const { width, height } = useWindowDimensions();
  return Math.round(Math.min(width * widthFactor, height * heightFactor));
}

const fadeIn = (delay = 0, ms = 450) =>
  FadeIn.duration(ms).delay(delay).easing(Easing.out(Easing.cubic));

function Caption({ name, children }: { name: string; children?: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.caption}>
      <Text style={[styles.name, { color: colors.ink }]}>{name}</Text>
      {children}
    </View>
  );
}

function Field({ text, caret, thumb }: { text: string; caret?: boolean; thumb?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.field, { backgroundColor: colors.surface }]}>
      {thumb ? (
        <Image source={CUT_BAG} contentFit="contain" style={styles.thumb} accessible={false} />
      ) : (
        <Ionicons name="add" size={22} color={colors.inkMuted} />
      )}
      <Text
        numberOfLines={1}
        style={[styles.fieldText, { color: text ? colors.ink : colors.inkMuted }]}
      >
        {text || "Sıradaki ürünü bul"}
        {caret ? "|" : ""}
      </Text>
    </View>
  );
}

/* ---------------------------------------------------------------- 1. Asistan */

const QUERY = "Yaz akşamları için incir kokulu parfüm";

export function AssistantScene() {
  const hero = useHero();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(false);
  const [shown, setShown] = useState(false);

  useScript(async (s) => {
    await s.wait(500);
    setCaret(true);
    await typeInto(s, setText, QUERY, 28);
    setCaret(false);
    await s.wait(500);
    setShown(true);
  }, []);

  return (
    <View style={styles.stage}>
      <View style={styles.mid}>
        {shown ? (
          <Animated.View entering={fadeIn(0, 600)} style={styles.center}>
            <Cutout source={CUT_INCIR} width={hero} />
            <Caption name={INCIR.name}>
              <PriceLine price={INCIR.price} />
            </Caption>
          </Animated.View>
        ) : null}
      </View>
      <Field text={text} caret={caret} />
    </View>
  );
}

function PriceLine({ price }: { price: number }) {
  const { colors } = useTheme();
  return <Text style={[styles.price, { color: colors.ink }]}>{tl(price)}</Text>;
}

/* ---------------------------------------------------------------- 2. Arama */

type Mode = "photo" | "link" | "text";
const TEXTS: Record<Mode, string> = {
  photo: "Fotoğrafla arıyorsun",
  link: "magaza.example/siyah-omuz-canta",
  text: "siyah zincirli omuz çantası",
};

export function SearchScene() {
  const hero = useHero();
  const [mode, setMode] = useState<Mode | null>(null);
  const [field, setField] = useState("");
  const [caret, setCaret] = useState(false);
  const [shown, setShown] = useState(false);

  useScript(async (s) => {
    await s.wait(500);
    for (const m of ["photo", "link", "text"] as const) {
      setMode(m);
      setShown(false);
      setField("");
      if (m === "photo") {
        await s.wait(300);
        setField(TEXTS.photo);
      } else {
        setCaret(true);
        await typeInto(s, setField, TEXTS[m], 30);
        setCaret(false);
      }
      await s.wait(450);
      setShown(true);
      await s.wait(1700);
      setShown(false);
      await s.wait(300);
    }
    setMode("text");
    setField(TEXTS.text);
    setShown(true);
  }, []);

  return (
    <View style={styles.stage}>
      <View style={styles.mid}>
        {shown ? (
          <Animated.View
            key={mode}
            entering={fadeIn(0, 500)}
            exiting={FadeOut.duration(250)}
            style={styles.center}
          >
            <Cutout source={CUT_BAG} width={hero} />
            <Caption name="Siyah zincirli omuz çantası">
              <PriceLine price={1290} />
            </Caption>
          </Animated.View>
        ) : null}
      </View>
      <Field text={field} caret={caret} thumb={mode === "photo" && field !== ""} />
    </View>
  );
}

/* ---------------------------------------------------------------- 3. Akıllı alışveriş */

export function SmartScene() {
  const { colors } = useTheme();
  const compact = useWindowDimensions().height < 700;
  const hero = useHero(compact ? 0.4 : 0.56, 0.3);
  const max = Math.max(...INCIR.stores.map((x) => x[1]));
  return (
    <View style={[styles.smart, compact && styles.smartCompact]}>
      <Animated.View entering={fadeIn(0, 500)} style={styles.center}>
        <Cutout source={CUT_INCIR} width={hero} />
        <Caption name={INCIR.name}>
          <PriceLine price={INCIR.price} />
        </Caption>
      </Animated.View>
      <View style={[styles.cards, compact && styles.cardsCompact]}>
        {INCIR.stores.slice(0, compact ? 2 : 3).map(([store, price], i) => {
          const less = Math.round((1 - price / max) * 100);
          return (
            <Animated.View
              key={store}
              entering={fadeIn(800 + i * 260, 420)}
              style={[styles.card, { borderColor: colors.line, backgroundColor: colors.paper }]}
            >
              <Image
                source={CUT_INCIR}
                contentFit="contain"
                style={styles.cardImg}
                accessible={false}
              />
              <View style={styles.cardMid}>
                <Text style={[styles.store, { color: colors.inkMuted }]}>{store}</Text>
                <Text numberOfLines={1} style={[styles.cardName, { color: colors.ink }]}>
                  {INCIR.short}
                </Text>
              </View>
              <View style={styles.cardEnd}>
                <Text style={[styles.cardPrice, { color: colors.ink }]}>{tl(price)}</Text>
                {less > 0 ? (
                  <View style={[styles.pill, { backgroundColor: colors.brand }]}>
                    <Text style={[styles.pillText, { color: "#0d0d0d" }]}>%{less} daha az</Text>
                  </View>
                ) : null}
              </View>
            </Animated.View>
          );
        })}
        <Animated.Text
          entering={fadeIn(1580, 420)}
          style={[styles.sample, { color: colors.inkMuted }]}
        >
          Temsili fiyat karşılaştırması
        </Animated.Text>
      </View>
    </View>
  );
}

/* ---------------------------------------------------------------- 4. Fiyatı Düşenler */

export const DROP_REF = 1590;
export const DROP_NOW = 1290;
export const DROP_PERCENT = Math.round((1 - DROP_NOW / DROP_REF) * 100);
export const DROP_BANNER = `Siyah zincirli omuz çantası ${tl(DROP_REF)}'den ${tl(DROP_NOW)}'ye düştü`;

/**
 * Sıra: ürün ilk fiyatıyla görünür → bildirim iner (650 ms) → indiği anda fiyat sayarak düşer, eski fiyat
 * ve indirim yüzdesi aynı anda belirir. Üç değer aynı sabitlerden gelir, birbiriyle tutarsız olamaz.
 */
export function DropsScene({ onBanner }: { onBanner: (show: boolean) => void }) {
  const { colors } = useTheme();
  const compact = useWindowDimensions().height < 700;
  const hero = useHero(compact ? 0.4 : 0.64, 0.36);
  const [price, setPrice] = useState(DROP_REF);
  const [dropped, setDropped] = useState(false);

  useScript(async (s) => {
    await s.wait(300);
    await s.wait(1100);
    onBanner(true);
    await s.wait(700);
    setDropped(true);
    await countTo(s, setPrice, DROP_REF, DROP_NOW, 700);
    await s.wait(5200);
    onBanner(false);
  }, []);

  return (
    <View style={styles.drops}>
      <Animated.View entering={fadeIn(150, 500)} style={styles.dropsBlock}>
        <Cutout source={CUT_BAG} width={hero} />
        <Text style={[styles.name, { color: colors.ink, marginTop: 12 }]}>
          Siyah zincirli omuz çantası
        </Text>
        <View style={styles.dropRow}>
          <View style={styles.dropPrices}>
            <Text style={[styles.price, styles.dropPrice, { color: colors.ink }]}>{tl(price)}</Text>
            <View style={styles.oldSlot}>
              {dropped ? (
                <Animated.Text
                  entering={fadeIn(0, 350)}
                  style={[styles.old, { color: colors.inkMuted }]}
                >
                  {tl(DROP_REF)}
                </Animated.Text>
              ) : null}
            </View>
          </View>
          <View style={styles.offSlot}>
            {dropped ? (
              <Animated.View
                entering={fadeIn(150, 350)}
                style={[styles.off, { backgroundColor: colors.dropStrong }]}
              >
                <Text style={[styles.offText, { color: colors.paper }]}>
                  %{DROP_PERCENT} indirim
                </Text>
              </Animated.View>
            ) : null}
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, paddingHorizontal: 20, paddingBottom: 6 },
  mid: { flex: 1, alignItems: "center", justifyContent: "center" },
  center: { alignItems: "center" },
  caption: { alignItems: "center", marginTop: 14, gap: 3 },
  name: { fontFamily: fonts.medium, fontSize: 15, textAlign: "center" },
  price: { fontFamily: fonts.semibold, fontSize: 13, fontVariant: ["tabular-nums"] },
  field: {
    height: 52,
    borderRadius: 26,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  fieldText: { flex: 1, fontFamily: fonts.regular, fontSize: 15 },
  smart: { flex: 1, paddingHorizontal: 20, paddingTop: 44, alignItems: "stretch" },
  cards: { marginTop: 22, gap: 8 },
  cardsCompact: { marginTop: 12, gap: 6 },
  smartCompact: { paddingTop: 30 },
  sample: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, textAlign: "center" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  cardMid: { flex: 1, gap: 2 },
  store: { fontFamily: fonts.regular, fontSize: 12 },
  cardName: { fontFamily: fonts.regular, fontSize: 15 },
  cardEnd: { alignItems: "flex-end", gap: 6 },
  cardPrice: { fontFamily: fonts.bold, fontSize: 17, fontVariant: ["tabular-nums"] },
  pill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontFamily: fonts.semibold, fontSize: 12 },
  thumb: { width: 30, height: 30 },
  cardImg: { width: 76, height: 54 },
  drops: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 104,
    paddingBottom: 8,
  },
  dropsBlock: { alignItems: "flex-start" },
  dropRow: { flexDirection: "row", alignItems: "center", gap: 20, marginTop: 6 },
  dropPrices: { gap: 1 },
  dropPrice: { fontSize: 15, fontVariant: ["tabular-nums"] },
  oldSlot: { height: 16, justifyContent: "center" },
  offSlot: { minWidth: 96, height: 24, justifyContent: "center" },
  old: { fontFamily: fonts.regular, fontSize: 12, textDecorationLine: "line-through" },
  off: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  offText: { fontFamily: fonts.semibold, fontSize: 11 },
});
