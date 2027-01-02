/** 2. ekran: çok yönlü arama (fotoğraf, bağlantı, metin). */
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";
import { BAG, Card, Crop, Pop, Tag, typeInto, useScript } from "./kit";
import { Head, useCompact } from "./parts";

type Mode = "photo" | "link" | "text";
const MODES: [Mode, string, "camera-outline" | "link-outline" | "search-outline"][] = [
  ["photo", "Fotoğraf", "camera-outline"],
  ["link", "Bağlantı", "link-outline"],
  ["text", "Yazı", "search-outline"],
];
const URL_TEXT = "magaza.example/siyah-zincirli-omuz-canta";
const TEXT_QUERY = "siyah zincirli omuz çantası, 1.500 TL altı";

export function Search() {
  const { colors } = useTheme();
  const compact = useCompact();
  const [job, setJob] = useState<{ m: "auto" | Mode; n: number }>({ m: "auto", n: 0 });
  const [mode, setMode] = useState<Mode | null>(null);
  const [field, setField] = useState("");
  const [caret, setCaret] = useState(false);
  const [thumb, setThumb] = useState(false);
  const [tags, setTags] = useState(0);
  const [flash, setFlash] = useState(0);
  const [scan, setScan] = useState(false);
  const [linkPhase, setLinkPhase] = useState<"skel" | "done">("skel");
  const [parsed, setParsed] = useState(0);
  const [result, setResult] = useState(false);
  const [offers, setOffers] = useState(7);

  const stageH = compact ? 190 : 240;

  useScript(
    async (s) => {
      const reset = () => {
        setField("");
        setCaret(false);
        setThumb(false);
        setTags(0);
        setFlash(0);
        setScan(false);
        setLinkPhase("skel");
        setParsed(0);
        setResult(false);
      };
      const finish = async () => {
        await s.wait(400);
        setOffers(0);
        setResult(true);
        for (let i = 1; i <= 7; i++) {
          setOffers(i);
          await s.wait(90);
        }
      };
      const photo = async () => {
        setMode("photo");
        reset();
        setScan(true);
        await s.wait(800);
        for (let i = 1; i <= 3; i++) {
          setTags(i);
          await s.wait(550);
        }
        await s.wait(500);
        setFlash((n) => n + 1);
        await s.wait(350);
        setScan(false);
        setThumb(true);
        setField("Fotoğrafla arıyorsun");
        await finish();
      };
      const link = async () => {
        setMode("link");
        reset();
        setCaret(true);
        await s.wait(300);
        await typeInto(s, setField, URL_TEXT, 36);
        setCaret(false);
        await s.wait(900);
        setLinkPhase("done");
        await finish();
      };
      const text = async () => {
        setMode("text");
        reset();
        setCaret(true);
        await typeInto(s, setField, TEXT_QUERY, 30);
        setCaret(false);
        await s.wait(400);
        for (let i = 1; i <= 4; i++) {
          setParsed(i);
          await s.wait(260);
        }
        await finish();
      };
      const table = { photo, link, text };
      if (job.m === "auto") {
        await s.wait(300);
        for (const m of ["photo", "link", "text"] as const) {
          await table[m]();
          await s.wait(1300);
        }
      } else {
        await table[job.m]();
      }
    },
    [job],
  );

  return (
    <View style={styles.fill}>
      <Head title="Fotoğraf, bağlantı ya da yazı" sub="Elindeki ne olursa olsun aramaya başla." />
      <View style={styles.canvas}>
        <View style={styles.modes}>
          {MODES.map(([id, label, icon]) => {
            const on = mode === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`${label} ile aramayı göster`}
                onPress={() => setJob((j) => ({ m: id, n: j.n + 1 }))}
                style={[
                  styles.mode,
                  on
                    ? { backgroundColor: colors.accent, borderColor: colors.accent }
                    : { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
                ]}
              >
                <Ionicons name={icon} size={18} color={on ? colors.accentForeground : colors.ink} />
                <Text
                  style={{
                    fontFamily: fonts.regular,
                    fontSize: 14,
                    color: on ? colors.accentForeground : colors.ink,
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.stage, { height: stageH, backgroundColor: colors.surface }]}>
          {mode === "photo" ? (
            <PhotoStage h={stageH} tags={tags} scan={scan} flash={flash} />
          ) : null}
          {mode === "link" ? (
            <Pop style={styles.linkWrap}>
              <Card style={styles.linkCard}>
                <Crop source={BAG} width={74} height={74} />
                <View style={styles.linkText}>
                  {linkPhase === "skel" ? (
                    <>
                      <Skel w="90%" />
                      <Skel w="60%" />
                      <Skel w="40%" />
                    </>
                  ) : (
                    <Pop style={{ gap: 8 }}>
                      <Text style={[styles.linkTitle, { color: colors.ink }]}>
                        Siyah zincirli omuz çantası
                      </Text>
                      <Tag brand label="✓ Ürün tanındı" />
                    </Pop>
                  )}
                </View>
              </Card>
            </Pop>
          ) : null}
          {mode === "text" ? (
            <View style={styles.parsed}>
              {["Siyah", "Zincirli", "Omuz çantası", "1.500 TL altı"].map((t, i) => (
                <Pop key={t} show={parsed > i}>
                  <Tag label={t} brand={t.includes("TL")} />
                </Pop>
              ))}
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.field,
            { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
          ]}
        >
          {thumb ? (
            <Pop>
              <Crop source={BAG} width={32} height={32} radius={8} zoom={2.2} y={0.94} />
            </Pop>
          ) : (
            <Ionicons name="search-outline" size={20} color={colors.inkMuted} />
          )}
          <Text
            numberOfLines={1}
            style={[styles.fieldText, { color: field ? colors.ink : colors.inkMuted }]}
          >
            {field || (mode === "link" ? "https://…" : "Ne arıyorsun?")}
            {caret ? " |" : ""}
          </Text>
        </View>

        <Pop show={result} style={styles.resultSlot}>
          <Card style={styles.result}>
            <Crop source={BAG} width={58} height={58} />
            <View style={styles.fill}>
              <Text style={[styles.resultTitle, { color: colors.ink }]}>
                Siyah zincirli omuz çantası
              </Text>
              <Text style={[styles.resultPrice, { color: colors.ink }]}>1.290 TL'den</Text>
              <Text style={[styles.resultSub, { color: colors.inkMuted }]}>
                4 mağazada {offers} teklif
              </Text>
            </View>
          </Card>
        </Pop>
        <Text style={[styles.sample, { color: colors.inkMuted }]}>Temsili ürün ve fiyatlar</Text>
      </View>
    </View>
  );
}

function Skel({ w }: { w: `${number}%` }) {
  const { colors } = useTheme();
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withRepeat(
      withSequence(withTiming(1, { duration: 600 }), withTiming(0, { duration: 600 })),
      -1,
    );
  }, [v]);
  const style = useAnimatedStyle(() => ({ opacity: 0.45 + 0.55 * v.value }));
  return (
    <Animated.View
      style={[{ height: 10, width: w, borderRadius: 5, backgroundColor: colors.line }, style]}
    />
  );
}

function PhotoStage({
  h,
  tags,
  scan,
  flash,
}: {
  h: number;
  tags: number;
  scan: boolean;
  flash: number;
}) {
  const { colors } = useTheme();
  const compact = useCompact();
  const vw = compact ? 140 : 170;
  const vh = compact ? 154 : 190;
  const line = useSharedValue(0);
  const fl = useSharedValue(0);
  useEffect(() => {
    line.value = scan
      ? withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1, true)
      : 0;
  }, [scan, line]);
  useEffect(() => {
    if (flash > 0)
      fl.value = withSequence(
        withTiming(0.85, { duration: 100 }),
        withTiming(0, { duration: 400 }),
      );
  }, [flash, fl]);
  const lineStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: line.value * (vh - 3) }],
  }));
  const flStyle = useAnimatedStyle(() => ({ opacity: fl.value }));
  const corner = {
    position: "absolute" as const,
    width: 26,
    height: 26,
    borderColor: colors.brand,
  };
  return (
    <View style={styles.center}>
      <View style={{ width: vw, height: vh, borderRadius: 14, overflow: "hidden" }}>
        <Crop source={BAG} width={vw} height={vh} zoom={1.7} y={0.93} radius={0} />
        {scan ? (
          <Animated.View
            style={[
              styles.scan,
              { backgroundColor: colors.brand, shadowColor: colors.brand },
              lineStyle,
            ]}
          />
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: "#fff" }, flStyle]}
        />
        <View
          style={[
            corner,
            { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 12 },
          ]}
        />
        <View
          style={[
            corner,
            { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 12 },
          ]}
        />
        <View
          style={[
            corner,
            {
              bottom: 0,
              left: 0,
              borderBottomWidth: 3,
              borderLeftWidth: 3,
              borderBottomLeftRadius: 12,
            },
          ]}
        />
        <View
          style={[
            corner,
            {
              bottom: 0,
              right: 0,
              borderBottomWidth: 3,
              borderRightWidth: 3,
              borderBottomRightRadius: 12,
            },
          ]}
        />
      </View>
      <DetectTag show={tags > 0} label="Siyah" style={{ left: 14, top: 30 }} />
      <DetectTag show={tags > 1} label="Zincir askı" style={{ right: 12, top: h * 0.38 }} />
      <DetectTag show={tags > 2} label="Omuz çantası" style={{ left: 22, bottom: 26 }} />
    </View>
  );
}

function DetectTag({ show, label, style }: { show: boolean; label: string; style: object }) {
  const { colors } = useTheme();
  return (
    <Pop show={show} style={[styles.detect, { backgroundColor: colors.featureBg }, style]}>
      <View style={[styles.detectDot, { backgroundColor: colors.brand }]} />
      <Text style={styles.detectText}>{label}</Text>
    </Pop>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  canvas: { flex: 1, marginTop: 12 },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  modes: { flexDirection: "row", gap: 6, paddingHorizontal: 20 },
  mode: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  stage: { marginHorizontal: 20, marginTop: 12, borderRadius: 20, overflow: "hidden" },
  scan: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 3,
    shadowOpacity: 0.8,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  detect: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    zIndex: 4,
  },
  detectDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  detectText: { color: "#fff", fontFamily: fonts.regular, fontSize: 12 },
  linkWrap: {
    position: "absolute",
    left: 14,
    right: 14,
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  linkCard: { padding: 10, flexDirection: "row", gap: 12, alignItems: "center" },
  linkText: { flex: 1, gap: 8, justifyContent: "center", minHeight: 74 },
  linkTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 18 },
  parsed: {
    ...StyleSheet.absoluteFill,
    padding: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignContent: "center",
    justifyContent: "center",
  },
  field: {
    marginHorizontal: 20,
    marginTop: 10,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  fieldText: { flex: 1, fontFamily: fonts.regular, fontSize: 14 },
  resultSlot: { marginHorizontal: 20, marginTop: 10 },
  result: { padding: 10, flexDirection: "row", gap: 12, alignItems: "center" },
  resultTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 18 },
  resultPrice: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    marginTop: 3,
    fontVariant: ["tabular-nums"],
  },
  resultSub: { fontFamily: fonts.regular, fontSize: 12 },
  sample: { textAlign: "center", fontFamily: fonts.regular, fontSize: 11, marginTop: 8 },
});
