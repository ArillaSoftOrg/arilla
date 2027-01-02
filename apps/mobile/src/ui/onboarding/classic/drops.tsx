/**
 * 4. ekran: Fiyatı Düşenler ve bildirim. Kart düzeni web'deki `PriceDropCard`'ı izler (karar 0379, 0399).
 * Fiyatı Düşenler bugün yalnız web'de; mobilde ekran ve API yoktur. Bu ekran tasarım önizlemesidir.
 */
import { Image, type ImageSource } from "expo-image";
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
import { BAG, countTo, PERF, Pop, tl, useScript } from "./kit";
import { Head, useCompact } from "./parts";

type DropCard = {
  title: string;
  store: string;
  ref: number;
  now: number;
  spark: number[];
  note: string;
  image: ImageSource;
  /** Görselin kırpılması (çanta fotoğrafı yakınlaştırılır). */
  crop?: { zoom: number; y: number };
};

const CARDS: DropCard[] = [
  {
    title: "Siyah zincirli omuz çantası",
    store: "Mağaza A",
    ref: 1590,
    now: 1290,
    spark: [1590, 1590, 1560, 1590, 1590, 1290],
    note: "Önceki gözleme göre",
    image: BAG,
    crop: { zoom: 1.7, y: 0.93 },
  },
  {
    title: "İncir Bahçesi EDT 50 ml",
    store: "Mağaza B",
    ref: 2390,
    now: 1890,
    spark: [2390, 2350, 2390, 2380, 2390, 1890],
    note: "",
    image: PERF[0]?.image ?? BAG,
  },
];

export function Drops({ onBanner }: { onBanner: (show: boolean) => void }) {
  const { colors } = useTheme();
  const [head, setHead] = useState(false);
  const [shown, setShown] = useState(0);
  const [phase, setPhase] = useState([0, 0]); // 0 önce, 1 düşüyor/düştü
  const [price, setPrice] = useState([CARDS[0]?.ref ?? 0, CARDS[1]?.ref ?? 0]);

  useScript(async (s) => {
    setHead(true);
    await s.wait(250);
    for (let i = 1; i <= CARDS.length; i++) {
      setShown(i);
      await s.wait(260);
    }
    await s.wait(900);
    for (let i = 0; i < CARDS.length; i++) {
      const c = CARDS[i];
      if (!c) continue;
      setPhase((p) => p.map((v, k) => (k === i ? 1 : v)));
      void countTo(
        s,
        (v) => setPrice((p) => p.map((x, k) => (k === i ? v : x))),
        c.ref,
        c.now,
        900,
      ).catch(() => {});
      await s.wait(500);
    }
    await s.wait(2000);
    onBanner(true);
    await s.wait(4200);
    onBanner(false);
  }, []);

  useEffect(() => () => onBanner(false), [onBanner]);

  return (
    <View style={styles.fill}>
      <Head
        title="Fiyatı düşeni kaçırma"
        sub="Gözlenen fiyat düşüşleri burada. İstersen haber verelim."
      />
      <View style={styles.canvas}>
        <Pop show={head}>
          <Text style={[styles.section, { color: colors.inkMuted }]}>
            Günün en büyük fiyat düşüşleri
          </Text>
        </Pop>
        <View style={styles.grid}>
          {CARDS.map((c, i) => (
            <Pop key={c.title} show={shown > i} style={styles.slot}>
              <DropItem card={c} price={price[i] ?? c.ref} dropped={phase[i] === 1} />
            </Pop>
          ))}
        </View>
      </View>
    </View>
  );
}

function DropItem({ card, price, dropped }: { card: DropCard; price: number; dropped: boolean }) {
  const { colors } = useTheme();
  const compact = useCompact();
  const percent = Math.round((1 - card.now / card.ref) * 100);
  const ring = useSharedValue(0);
  const ref = useSharedValue(0);
  const badge = useSharedValue(0);
  useEffect(() => {
    if (!dropped) return;
    ring.value = withSequence(withTiming(1, { duration: 300 }), withTiming(0, { duration: 700 }));
    ref.value = withTiming(1, { duration: 500 });
    badge.value = withTiming(1, {
      duration: 1100,
      easing: Easing.out(Easing.back(2)),
    });
  }, [dropped, ring, ref, badge]);
  const ringStyle = useAnimatedStyle(() => ({
    borderColor: colors.dropStrong,
    opacity: ring.value,
  }));
  const refStyle = useAnimatedStyle(() => ({ opacity: ref.value }));
  const badgeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, badge.value * 2),
    transform: [{ scale: 0.6 + 0.4 * Math.min(1, badge.value) }],
  }));
  const done = price <= card.now + 0.5;
  return (
    <View style={styles.item}>
      <View style={[styles.media, { backgroundColor: colors.mediaMat }]}>
        {card.crop ? (
          <CropImage source={card.image} zoom={card.crop.zoom} y={card.crop.y} />
        ) : (
          <Image source={card.image} contentFit="cover" style={styles.fillImg} />
        )}
        <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
      </View>
      <Text numberOfLines={1} style={[styles.brand, { color: colors.inkSecondary }]}>
        Örnek Marka
      </Text>
      <Text
        numberOfLines={2}
        style={[styles.title, { color: colors.ink, minHeight: compact ? 0 : 32 }]}
      >
        {card.title}
      </Text>
      <Text style={[styles.price, { color: colors.ink }]}>{tl(price)}</Text>
      <Animated.Text style={[styles.ref, { color: colors.inkMuted }, refStyle]}>
        {tl(card.ref)}
      </Animated.Text>
      <Animated.View style={[styles.badge, { backgroundColor: colors.dropStrong }, badgeStyle]}>
        <Text style={[styles.badgeText, { color: colors.paper }]}>↓ %{percent}</Text>
      </Animated.View>
      <Text style={[styles.store, { color: colors.inkMuted }]}>{card.store}</Text>
      <Text style={[styles.save, { color: colors.save }]}>
        {done ? `${tl(card.ref - card.now)} tasarruf` : " "}
      </Text>
      <Spark values={card.spark} on={done} color={colors.ink} />
      <Text style={[styles.note, { color: colors.inkMuted }]}>{done ? card.note : " "}</Text>
    </View>
  );
}

function CropImage({ source, zoom, y }: { source: ImageSource; zoom: number; y: number }) {
  // Kare alan içinde görseli `zoom` kadar büyütüp alt bölgeye hizalar.
  return (
    <View style={StyleSheet.absoluteFill}>
      <Image
        source={source}
        contentFit="cover"
        style={{
          position: "absolute",
          width: `${zoom * 100}%`,
          height: `${zoom * 100}%`,
          left: `${-((zoom - 1) / 2) * 100}%`,
          top: `${-(zoom - 1) * y * 100}%`,
        }}
      />
    </View>
  );
}

/** Mini fiyat çizgisi (64×24): çizgi parçaları soldan sağa açılır. */
function Spark({ values, on, color }: { values: number[]; on: boolean; color: string }) {
  const W = 64;
  const H = 24;
  const pad = 3;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (W - 2 * pad),
    y: pad + (1 - (v - min) / span) * (H - 2 * pad),
  }));
  const reveal = useSharedValue(0);
  useEffect(() => {
    reveal.value = withTiming(on ? 1 : 0, { duration: 1400, easing: Easing.inOut(Easing.cubic) });
  }, [on, reveal]);
  const mask = useAnimatedStyle(() => ({ width: reveal.value * W }));
  const last = pts[pts.length - 1];
  return (
    <Animated.View style={[{ height: H, overflow: "hidden" }, mask]}>
      <View style={{ width: W, height: H }}>
        {pts.slice(1).map((p, i) => {
          const a = pts[i];
          if (!a) return null;
          const dx = p.x - a.x;
          const dy = p.y - a.y;
          const len = Math.hypot(dx, dy);
          return (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: sabit noktalar
              key={i}
              style={{
                position: "absolute",
                left: (a.x + p.x) / 2 - len / 2,
                top: (a.y + p.y) / 2 - 0.9,
                width: len,
                height: 1.8,
                borderRadius: 1,
                backgroundColor: color,
                transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
              }}
            />
          );
        })}
        {last ? (
          <View
            style={{
              position: "absolute",
              left: last.x - 2.5,
              top: last.y - 2.5,
              width: 5,
              height: 5,
              borderRadius: 2.5,
              backgroundColor: color,
            }}
          />
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  canvas: { flex: 1, marginTop: 12 },
  section: { paddingHorizontal: 20, fontFamily: fonts.medium, fontSize: 13 },
  grid: { flexDirection: "row", gap: 14, paddingHorizontal: 20, paddingTop: 8 },
  slot: { flex: 1 },
  item: { gap: 2 },
  media: { aspectRatio: 1, borderRadius: 20, overflow: "hidden", marginBottom: 4 },
  fillImg: { width: "100%", height: "100%" },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 3, borderRadius: 20 },
  brand: { fontFamily: fonts.semibold, fontSize: 12 },
  title: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16 },
  price: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, fontVariant: ["tabular-nums"] },
  ref: {
    fontFamily: fonts.regular,
    fontSize: 12,
    textDecorationLine: "line-through",
    fontVariant: ["tabular-nums"],
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 999,
  },
  badgeText: { fontFamily: fonts.semibold, fontSize: 12, fontVariant: ["tabular-nums"] },
  store: { fontFamily: fonts.regular, fontSize: 12 },
  save: { fontFamily: fonts.medium, fontSize: 12, fontVariant: ["tabular-nums"] },
  note: { fontFamily: fonts.regular, fontSize: 11 },
});
