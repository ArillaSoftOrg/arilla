/** 3. ekran: akıllı alışveriş (alternatifler, fiyatlar, yapay zekâ araştırması). */
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";
import { Card, PERF, Pop, tl, typeInto, useScript } from "./kit";
import { Head, Spin, TickDot, useCompact } from "./parts";

type Tab = "alt" | "price" | "ai";
const TABS: [Tab, string][] = [
  ["alt", "Alternatifler"],
  ["price", "Fiyatlar"],
  ["ai", "Araştırma"],
];
const AI_TEXT =
  "İncir notası arayanlar için öne çıkıyor; fiyatı diğer iki alternatifin altında. Kalıcılık yorumları karışık.";

export function Smart() {
  const { colors } = useTheme();
  const compact = useCompact();
  const [cols, setCols] = useState(0);
  const [tab, setTab] = useState<Tab | null>(null);
  const [sel, setSel] = useState(-1);
  const [best, setBest] = useState(false);
  const [rows, setRows] = useState(0);
  const [bars, setBars] = useState(0);
  const [aiDone, setAiDone] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiSrc, setAiSrc] = useState(false);
  const [job, setJob] = useState(0);
  const [manual, setManual] = useState<{ tab: Tab; sel: number } | null>(null);

  useScript(
    async (s) => {
      const alt = async () => {
        setTab("alt");
        setSel(0);
        setRows(0);
        for (let i = 1; i <= 2; i++) {
          await s.wait(320);
          setRows(i);
        }
      };
      const price = async (index: number) => {
        setTab("price");
        setSel(index);
        setBars(0);
        await s.wait(250);
        for (let i = 1; i <= 3; i++) {
          setBars(i);
          await s.wait(220);
        }
      };
      const ai = async () => {
        setTab("ai");
        setAiDone(false);
        setAiText("");
        setAiSrc(false);
        await s.wait(1100);
        setAiDone(true);
        await typeInto(s, setAiText, AI_TEXT, 60);
        setAiSrc(true);
      };
      if (manual) {
        setSel(manual.sel);
        if (manual.tab === "alt") await alt();
        else if (manual.tab === "price") await price(manual.sel < 0 ? 0 : manual.sel);
        else await ai();
        return;
      }
      await s.wait(250);
      for (let i = 1; i <= 3; i++) {
        setCols(i);
        await s.wait(230);
      }
      await s.wait(300);
      await alt();
      await s.wait(1300);
      setBest(true);
      await price(0);
      await s.wait(1600);
      await ai();
    },
    [job],
  );

  const pick = (t: Tab, index = sel) => {
    setCols(3);
    setManual({ tab: t, sel: index });
    setJob((n) => n + 1);
  };

  const current = PERF[Math.max(sel, 0)] ?? PERF[0];
  const base = PERF[0];
  const lo = current ? Math.min(...current.stores.map((x) => x[1])) : 0;
  const hi = current ? Math.max(...current.stores.map((x) => x[1])) : 0;

  return (
    <View style={styles.fill}>
      <Head
        title="Akıllı alışveriş"
        sub="Alternatifleri gör, fiyatları incele, yapay zekâyla araştır."
      />
      <View style={styles.canvas}>
        <View style={styles.cols}>
          {PERF.map((p, i) => (
            <Pop key={p.id} show={cols > i} style={styles.colSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${p.short} fiyatlarını göster`}
                onPress={() => pick(tab === "alt" || !tab ? "price" : tab, i)}
              >
                <Card
                  style={[
                    styles.col,
                    sel === i && { borderColor: colors.ink, borderWidth: 2, padding: 7 },
                  ]}
                >
                  {i === 0 && best ? (
                    <Pop style={[styles.best, { backgroundColor: colors.brand }]}>
                      <Text style={[styles.bestText, { color: colors.onBrand }]}>En uygun</Text>
                    </Pop>
                  ) : null}
                  <Image
                    source={p.image}
                    contentFit="cover"
                    style={[styles.colImg, { height: compact ? 64 : 84 }]}
                  />
                  <Text numberOfLines={2} style={[styles.colName, { color: colors.ink }]}>
                    {p.short}
                  </Text>
                  <Text style={[styles.colPrice, { color: colors.ink }]}>{tl(p.price)}</Text>
                </Card>
              </Pressable>
            </Pop>
          ))}
        </View>

        <View style={[styles.tabs, { backgroundColor: colors.surface }]}>
          {TABS.map(([id, label]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === id }}
              onPress={() => pick(id)}
              style={[styles.tab, tab === id && { backgroundColor: colors.surfaceRaised }]}
            >
              <Text
                style={{
                  fontFamily: tab === id ? fonts.medium : fonts.regular,
                  fontSize: 13,
                  color: tab === id ? colors.ink : colors.inkSecondary,
                }}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={[styles.body, { minHeight: compact ? 150 : 188 }]}>
          {tab === "alt" && base ? (
            <View style={{ gap: 8 }}>
              <Text style={[styles.cap, { color: colors.inkMuted }]}>
                {base.name} ile karşılaştırılan alternatifler
              </Text>
              {PERF.slice(1).map((p, i) => (
                <Pop
                  key={p.id}
                  show={rows > i}
                  style={[styles.altRow, { backgroundColor: colors.surface }]}
                >
                  <View style={styles.fill}>
                    <Text style={[styles.altName, { color: colors.ink }]}>{p.short}</Text>
                    <Text style={[styles.cap, { color: colors.inkMuted }]}>{p.notes}</Text>
                  </View>
                  <Text style={[styles.altDiff, { color: colors.ink }]}>
                    +{(p.price - base.price).toLocaleString("tr-TR")} TL
                  </Text>
                </Pop>
              ))}
            </View>
          ) : null}
          {tab === "price" && current ? (
            <Card style={styles.detail}>
              <View style={styles.dh}>
                <Text style={[styles.cap, { color: colors.inkMuted }]}>{current.name}</Text>
                <Text style={[styles.cap, { color: colors.inkMuted }]}>
                  {current.stores.length} mağaza
                </Text>
              </View>
              {current.stores.map(([name, v], i) => (
                <View key={name} style={styles.store}>
                  <Text style={[styles.storeName, { color: colors.ink }]}>{name}</Text>
                  <View style={[styles.barTrack, { backgroundColor: colors.surface }]}>
                    <Bar
                      on={bars > i}
                      pct={Math.round(55 + (1 - (v - lo) / (hi - lo + 400)) * 45)}
                      color={v === lo ? colors.save : colors.lineStrong}
                    />
                  </View>
                  <Text style={[styles.storePrice, { color: v === lo ? colors.save : colors.ink }]}>
                    {v.toLocaleString("tr-TR")}
                  </Text>
                </View>
              ))}
              <View style={styles.saveRow}>
                <TickDot size={16} />
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.save }}>
                  En düşük ile en yüksek arasında {tl(hi - lo)} fark
                </Text>
              </View>
            </Card>
          ) : null}
          {tab === "ai" && current ? (
            <Card style={styles.ai}>
              <View style={styles.aiHead}>
                {aiDone ? <TickDot /> : <Spin />}
                <Text style={[styles.aiHeadText, { color: colors.ink }]}>
                  {aiDone ? "Araştırma tamamlandı" : `${current.short} araştırılıyor`}
                </Text>
              </View>
              <Text style={[styles.aiText, { color: colors.ink }]}>{aiText}</Text>
              {aiSrc ? (
                <Pop style={styles.src}>
                  <TickDot size={14} />
                  <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.save }}>
                    3 kaynaktan doğrulandı
                  </Text>
                </Pop>
              ) : null}
            </Card>
          ) : null}
        </View>
        <Text style={[styles.sample, { color: colors.inkMuted }]}>
          Temsili ürün, fiyat ve metinler
        </Text>
      </View>
    </View>
  );
}

function Bar({ on, pct, color }: { on: boolean; pct: number; color: string }) {
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(on ? pct : 0, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [on, pct, w]);
  const style = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  canvas: { flex: 1, marginTop: 14, paddingHorizontal: 16, gap: 10 },
  cols: { flexDirection: "row", gap: 8 },
  colSlot: { flex: 1 },
  col: { padding: 8, gap: 6 },
  colImg: { width: "100%", borderRadius: 10 },
  colName: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 15, minHeight: 15 },
  colPrice: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ["tabular-nums"] },
  best: {
    position: "absolute",
    top: -9,
    left: 8,
    zIndex: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  bestText: { fontFamily: fonts.medium, fontSize: 11 },
  tabs: { flexDirection: "row", borderRadius: 12, padding: 3, gap: 2 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 9 },
  body: {},
  cap: { fontFamily: fonts.regular, fontSize: 12 },
  altRow: { flexDirection: "row", alignItems: "center", padding: 10, borderRadius: 12, gap: 10 },
  altName: { fontFamily: fonts.medium, fontSize: 13.5 },
  altDiff: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ["tabular-nums"] },
  detail: { padding: 12, gap: 9 },
  dh: { flexDirection: "row", justifyContent: "space-between" },
  store: { flexDirection: "row", alignItems: "center", gap: 10 },
  storeName: { width: 78, fontFamily: fonts.regular, fontSize: 13.5 },
  barTrack: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: "100%", borderRadius: 4 },
  storePrice: {
    width: 56,
    textAlign: "right",
    fontFamily: fonts.medium,
    fontSize: 13.5,
    fontVariant: ["tabular-nums"],
  },
  saveRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  ai: { padding: 12, gap: 9, minHeight: 150 },
  aiHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  aiHeadText: { fontFamily: fonts.regular, fontSize: 14 },
  aiText: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19 },
  src: { flexDirection: "row", alignItems: "center", gap: 6 },
  sample: { textAlign: "center", fontFamily: fonts.regular, fontSize: 11 },
});
