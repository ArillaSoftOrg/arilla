/** Sade tanıtım sahneleri: yalnız ürün ve hareket; başlık, metin ve düğme kabuktadır. */
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";
import { BAG, countTo, PERF, Pop, tl, typeInto, useScript } from "../classic/kit";
import { Photo, Tabs, useCompact, useHeroSize } from "./common";

const INCIR = PERF[0];
const AMBER = PERF[1];
const YESIL = PERF[2];

/** Yavaşça büyüyerek ve açılarak beliren ana ürün (Dupe'deki ürün girişi gibi). */
function Rise({ show, children }: { show: boolean; children: React.ReactNode }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(show ? 1 : 0, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [show, p]);
  const style = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ scale: 0.9 + 0.1 * p.value }, { translateY: (1 - p.value) * 14 }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/* ---------------------------------------------------------------- 1. Asistan */

const QUERY = "Yaz akşamları için incir kokulu bir parfüm, 3.000 TL altı";
const REPLY = "Bütçene uyan 3 ürün buldum. İncir Bahçesi en uygunu.";

export function AssistantScene() {
  const { colors } = useTheme();
  const compact = useCompact();
  const [q, setQ] = useState<string | null>(null);
  const [a, setA] = useState<string | null>(null);
  const [rows, setRows] = useState(0);

  useScript(async (s) => {
    await s.wait(500);
    setQ("");
    await typeInto(s, setQ, QUERY, 32);
    await s.wait(650);
    setA("");
    await typeInto(s, setA, REPLY, 40);
    await s.wait(350);
    for (let i = 1; i <= 3; i++) {
      setRows(i);
      await s.wait(260);
    }
  }, []);

  const list = [INCIR, AMBER, YESIL];
  return (
    <View style={styles.assistant}>
      <View style={styles.qRow}>
        {q !== null ? (
          <Pop style={[styles.qBubble, { backgroundColor: colors.surface }]}>
            <Text style={[styles.qText, { color: colors.ink }]}>{q || " "}</Text>
          </Pop>
        ) : null}
      </View>
      <View style={styles.aBlock}>
        {a !== null ? <Text style={[styles.aText, { color: colors.ink }]}>{a || " "}</Text> : null}
      </View>
      <View>
        {list.slice(0, compact ? 2 : 3).map((p, i) =>
          p ? (
            <Pop key={p.id} show={rows > i}>
              <View style={[styles.row, { borderColor: colors.line }]}>
                <Photo source={p.image} size={58} radius={14} py={0.93} zoom={1.25} />
                <View style={styles.rowMid}>
                  <Text style={[styles.rowStore, { color: colors.inkMuted }]}>
                    {p.stores[0]?.[0]}
                    {i === 0 ? "  ·  Öneri" : ""}
                  </Text>
                  <Text numberOfLines={1} style={[styles.rowName, { color: colors.ink }]}>
                    {p.name}
                  </Text>
                </View>
                <Text style={[styles.rowPrice, { color: colors.ink }]}>{tl(p.price)}</Text>
              </View>
            </Pop>
          ) : null,
        )}
      </View>
    </View>
  );
}

/* ---------------------------------------------------------------- 2. Arama */

type Mode = "photo" | "link" | "text";
const MODES = [
  ["photo", "Fotoğraf"],
  ["link", "Bağlantı"],
  ["text", "Yazı"],
] as const;
const URL_TEXT = "magaza.example/siyah-omuz-canta";
const TEXT_QUERY = "siyah zincirli omuz çantası";

export function SearchScene() {
  const { colors } = useTheme();
  const compact = useCompact();
  const size = useHeroSize(compact ? 0.92 : 1);
  const [job, setJob] = useState<{ m: "auto" | Mode; n: number }>({ m: "auto", n: 0 });
  const [mode, setMode] = useState<Mode | null>(null);
  const [field, setField] = useState("");
  const [caret, setCaret] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [frame, setFrame] = useState(false);
  const [flash, setFlash] = useState(0);
  const [info, setInfo] = useState(false);
  const [thumb, setThumb] = useState(false);

  useScript(
    async (s) => {
      const reset = () => {
        setField("");
        setCaret(false);
        setPhoto(false);
        setFrame(false);
        setInfo(false);
        setThumb(false);
      };
      const reveal = async () => {
        setPhoto(true);
        await s.wait(700);
        setInfo(true);
      };
      const table: Record<Mode, () => Promise<void>> = {
        async photo() {
          setMode("photo");
          reset();
          await s.wait(350);
          setPhoto(true);
          setFrame(true);
          await s.wait(1100);
          setFlash((n) => n + 1);
          await s.wait(350);
          setFrame(false);
          setThumb(true);
          setField("Fotoğrafla arıyorsun");
          await s.wait(450);
          setInfo(true);
        },
        async link() {
          setMode("link");
          reset();
          setCaret(true);
          await s.wait(350);
          await typeInto(s, setField, URL_TEXT, 34);
          setCaret(false);
          await s.wait(700);
          await reveal();
        },
        async text() {
          setMode("text");
          reset();
          setCaret(true);
          await s.wait(350);
          await typeInto(s, setField, TEXT_QUERY, 30);
          setCaret(false);
          await s.wait(600);
          await reveal();
        },
      };
      if (job.m === "auto") {
        await s.wait(250);
        for (const m of ["photo", "link", "text"] as const) {
          await table[m]();
          await s.wait(1700);
        }
      } else {
        await table[job.m]();
      }
    },
    [job],
  );

  return (
    <View style={styles.center}>
      <Tabs items={MODES} active={mode} onPress={(m) => setJob((j) => ({ m, n: j.n + 1 }))} />
      <View style={[styles.gap, { height: compact ? 14 : 22 }]} />
      <View style={{ width: size, height: size }}>
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.placeholder,
            { backgroundColor: colors.surface, borderRadius: 26 },
          ]}
        />
        <Rise show={photo}>
          <Photo source={BAG} size={size} py={0.9} zoom={1.1} />
        </Rise>
        {frame ? <Viewfinder flash={flash} /> : null}
        <FlashOverlay size={size} flash={flash} />
      </View>
      <Pop show={info} style={styles.info}>
        <Text style={[styles.infoName, { color: colors.ink }]}>Siyah zincirli omuz çantası</Text>
        <Text style={[styles.infoSub, { color: colors.inkMuted }]}>1.290 TL'den · 4 mağaza</Text>
      </Pop>
      <View
        style={[styles.field, { backgroundColor: colors.surface, marginTop: compact ? 10 : 16 }]}
      >
        {thumb ? (
          <Pop>
            <Photo source={BAG} size={30} radius={8} py={0.9} zoom={1.2} />
          </Pop>
        ) : (
          <Ionicons name="search-outline" size={19} color={colors.inkMuted} />
        )}
        <Text
          numberOfLines={1}
          style={[styles.fieldText, { color: field ? colors.ink : colors.inkMuted }]}
        >
          {field || "Ne arıyorsun?"}
          {caret ? " |" : ""}
        </Text>
      </View>
    </View>
  );
}

function Viewfinder({ flash }: { flash: number }) {
  const { colors } = useTheme();
  const inset = 16;
  const c = {
    position: "absolute" as const,
    width: 28,
    height: 28,
    borderColor: colors.brand,
  };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: flash > 0 ? 0 : 1 }]}>
      <View
        style={[
          c,
          {
            top: inset,
            left: inset,
            borderTopWidth: 3,
            borderLeftWidth: 3,
            borderTopLeftRadius: 12,
          },
        ]}
      />
      <View
        style={[
          c,
          {
            top: inset,
            right: inset,
            borderTopWidth: 3,
            borderRightWidth: 3,
            borderTopRightRadius: 12,
          },
        ]}
      />
      <View
        style={[
          c,
          {
            bottom: inset,
            left: inset,
            borderBottomWidth: 3,
            borderLeftWidth: 3,
            borderBottomLeftRadius: 12,
          },
        ]}
      />
      <View
        style={[
          c,
          {
            bottom: inset,
            right: inset,
            borderBottomWidth: 3,
            borderRightWidth: 3,
            borderBottomRightRadius: 12,
          },
        ]}
      />
    </View>
  );
}

function FlashOverlay({ size, flash }: { size: number; flash: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    if (flash > 0)
      v.value = withSequence(withTiming(0.8, { duration: 90 }), withTiming(0, { duration: 420 }));
  }, [flash, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          borderRadius: 26,
          backgroundColor: "#fff",
        },
        style,
      ]}
    />
  );
}

/* ---------------------------------------------------------------- 3. Akıllı alışveriş */

type Tab = "price" | "alt" | "ai";
const TABS = [
  ["price", "Fiyatlar"],
  ["alt", "Alternatifler"],
  ["ai", "Özet"],
] as const;
const AI_TEXT =
  "İncir notası arayanlar için öne çıkıyor; fiyatı diğer iki alternatifin altında. Kalıcılık yorumları karışık.";

export function SmartScene() {
  const { colors } = useTheme();
  const compact = useCompact();
  const size = useHeroSize(compact ? 0.62 : 0.7);
  const [hero, setHero] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [rows, setRows] = useState(0);
  const [aiText, setAiText] = useState("");
  const [aiSrc, setAiSrc] = useState(false);
  const [job, setJob] = useState<{ t: "auto" | Tab; n: number }>({ t: "auto", n: 0 });

  useScript(
    async (s) => {
      const table: Record<Tab, () => Promise<void>> = {
        async price() {
          setTab("price");
          setRows(0);
          for (let i = 1; i <= 3; i++) {
            await s.wait(230);
            setRows(i);
          }
        },
        async alt() {
          setTab("alt");
          setRows(0);
          for (let i = 1; i <= 2; i++) {
            await s.wait(260);
            setRows(i);
          }
        },
        async ai() {
          setTab("ai");
          setAiText("");
          setAiSrc(false);
          await s.wait(600);
          await typeInto(s, setAiText, AI_TEXT, 60);
          setAiSrc(true);
        },
      };
      if (job.t === "auto") {
        await s.wait(300);
        setHero(true);
        await s.wait(1000);
        await table.price();
        await s.wait(1700);
        await table.alt();
        await s.wait(1700);
        await table.ai();
      } else {
        setHero(true);
        await table[job.t]();
      }
    },
    [job],
  );

  if (!INCIR || !AMBER || !YESIL) return null;
  const lo = Math.min(...INCIR.stores.map((x) => x[1]));
  return (
    <View style={styles.center}>
      <Rise show={hero}>
        <View style={styles.heroCol}>
          <Photo source={INCIR.image} size={size} py={0.92} zoom={1.05} />
          <Text style={[styles.infoName, { color: colors.ink, marginTop: 10 }]}>{INCIR.name}</Text>
          <Text style={[styles.infoSub, { color: colors.inkMuted }]}>{tl(INCIR.price)}'den</Text>
        </View>
      </Rise>
      <View style={{ height: compact ? 12 : 20 }} />
      <Tabs items={TABS} active={tab} onPress={(t) => setJob((j) => ({ t, n: j.n + 1 }))} />
      <View style={[styles.panel, { minHeight: compact ? 110 : 150 }]}>
        {tab === "price"
          ? INCIR.stores.map(([store, price], i) => (
              <Pop key={store} show={rows > i}>
                <View style={[styles.priceRow, { borderColor: colors.line }]}>
                  <Text style={[styles.priceStore, { color: colors.ink }]}>{store}</Text>
                  <Text
                    style={[styles.rowPrice, { color: price === lo ? colors.save : colors.ink }]}
                  >
                    {tl(price)}
                  </Text>
                </View>
              </Pop>
            ))
          : null}
        {tab === "alt"
          ? [AMBER, YESIL].map((p, i) => (
              <Pop key={p.id} show={rows > i}>
                <View style={[styles.priceRow, { borderColor: colors.line }]}>
                  <Photo source={p.image} size={42} radius={11} py={0.93} zoom={1.2} />
                  <Text style={[styles.priceStore, styles.flexOne, { color: colors.ink }]}>
                    {p.short}
                  </Text>
                  <Text style={[styles.rowPrice, { color: colors.ink }]}>
                    +{(p.price - INCIR.price).toLocaleString("tr-TR")} TL
                  </Text>
                </View>
              </Pop>
            ))
          : null}
        {tab === "ai" ? (
          <View style={styles.ai}>
            <Text style={[styles.aiLabel, { color: colors.inkMuted }]}>Yapay zekâ özeti</Text>
            <Text style={[styles.aiText, { color: colors.ink }]}>{aiText}</Text>
            <Pop show={aiSrc}>
              <Text style={[styles.aiLabel, { color: colors.save }]}>3 kaynaktan doğrulandı</Text>
            </Pop>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/* ---------------------------------------------------------------- 4. Fiyatı Düşenler */

const REF = 1590;
const NOW = 1290;

export function DropsScene({ onBanner }: { onBanner: (show: boolean) => void }) {
  const { colors } = useTheme();
  const compact = useCompact();
  const size = useHeroSize(compact ? 0.85 : 0.95);
  const [hero, setHero] = useState(false);
  const [price, setPrice] = useState(REF);
  const [dropped, setDropped] = useState(false);
  const badge = useSharedValue(0);

  useScript(async (s) => {
    await s.wait(300);
    setHero(true);
    await s.wait(1700);
    setDropped(true);
    badge.value = withTiming(1, { duration: 500, easing: Easing.out(Easing.back(2)) });
    await countTo(s, setPrice, REF, NOW, 1000);
    await s.wait(1700);
    onBanner(true);
    await s.wait(4200);
    onBanner(false);
  }, []);
  useEffect(() => () => onBanner(false), [onBanner]);

  const badgeStyle = useAnimatedStyle(() => ({
    opacity: badge.value,
    transform: [{ scale: 0.7 + 0.3 * badge.value }],
  }));
  const percent = Math.round((1 - NOW / REF) * 100);
  return (
    <View style={styles.center}>
      <Rise show={hero}>
        <View style={styles.heroCol}>
          <Photo source={BAG} size={size} py={0.9} zoom={1.1} />
          <Text style={[styles.infoName, { color: colors.ink, marginTop: 12 }]}>
            Siyah zincirli omuz çantası
          </Text>
          <View style={styles.dropRow}>
            <Text style={[styles.dropPrice, { color: colors.ink }]}>{tl(price)}</Text>
            <Text style={[styles.dropOld, { color: colors.inkMuted, opacity: dropped ? 1 : 0 }]}>
              {tl(REF)}
            </Text>
            <Animated.View
              style={[styles.dropBadge, { backgroundColor: colors.dropStrong }, badgeStyle]}
            >
              <Text style={[styles.dropBadgeText, { color: colors.paper }]}>↓ %{percent}</Text>
            </Animated.View>
          </View>
        </View>
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  gap: {},
  placeholder: {},
  flexOne: { flex: 1 },
  /* asistan */
  assistant: { flex: 1, paddingHorizontal: 24, paddingTop: 12, gap: 14 },
  qRow: { alignItems: "flex-end", minHeight: 54 },
  qBubble: {
    maxWidth: "88%",
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  qText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22 },
  aBlock: { minHeight: 46 },
  aText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowMid: { flex: 1, gap: 2 },
  rowStore: { fontFamily: fonts.regular, fontSize: 12.5 },
  rowName: { fontFamily: fonts.medium, fontSize: 15 },
  rowPrice: { fontFamily: fonts.semibold, fontSize: 15.5, fontVariant: ["tabular-nums"] },
  /* arama */
  info: { alignItems: "center", marginTop: 14, gap: 2 },
  infoName: { fontFamily: fonts.medium, fontSize: 15, textAlign: "center" },
  infoSub: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  field: {
    alignSelf: "stretch",
    height: 50,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  fieldText: { flex: 1, fontFamily: fonts.regular, fontSize: 15 },
  /* akıllı */
  heroCol: { alignItems: "center" },
  panel: { alignSelf: "stretch", marginTop: 8 },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  priceStore: { fontFamily: fonts.regular, fontSize: 15 },
  ai: { gap: 8, paddingTop: 10 },
  aiLabel: { fontFamily: fonts.medium, fontSize: 12.5 },
  aiText: { fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 22 },
  /* düşenler */
  dropRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  dropPrice: { fontFamily: fonts.bold, fontSize: 24, fontVariant: ["tabular-nums"] },
  dropOld: {
    fontFamily: fonts.regular,
    fontSize: 14,
    textDecorationLine: "line-through",
    fontVariant: ["tabular-nums"],
  },
  dropBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  dropBadgeText: { fontFamily: fonts.semibold, fontSize: 12.5 },
});
