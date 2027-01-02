/** 1. ekran: yapay zekâ alışveriş asistanı (sohbet ederek ihtiyaca ve bütçeye uygun ürün bulma). */
import { Image } from "expo-image";
import { useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from "react-native";
import { fonts, useTheme } from "../../theme";
import { Card, PERF, Pop, Tag, tl, typeInto, useScript } from "./kit";
import { Bubble, Dots, FakeComposer, Head, Spin, TickDot, useCompact } from "./parts";

const QUERY = "Yaz akşamları için taze, incir kokulu bir parfüm. 3.000 TL altı";
const STEPS = [
  ["Katalog taranıyor", "4 mağaza", 3],
  ["Bütçene göre eleniyor", "9 teklif", 9],
] as const;
const ANSWER = "İncir Bahçesi en uygun görünüyor: notası aradığına yakın, fiyatı bütçenin altında.";

export function Assistant() {
  const { colors } = useTheme();
  const compact = useCompact();
  const scroll = useRef<ScrollViewInstance>(null);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [press, setPress] = useState(false);
  const [sent, setSent] = useState(false);
  const [dots, setDots] = useState(false);
  const [chips, setChips] = useState(-1); // 0..3: görünen çip sayısı, -1: anlama balonu yok
  const [research, setResearch] = useState(-1); // -1 yok, 0..2 bitmiş adım, 3 özet
  const [running, setRunning] = useState(-1);
  const [answer, setAnswer] = useState<string | null>(null);
  const [cards, setCards] = useState(0);

  useScript(async (s) => {
    await s.wait(350);
    setTyping(true);
    await typeInto(s, setTyped, QUERY, 30);
    await s.wait(450);
    setPress(true);
    await s.wait(200);
    setPress(false);
    setTyping(false);
    setTyped("");
    setSent(true);
    await s.wait(500);
    setDots(true);
    await s.wait(1100);
    setDots(false);
    setChips(0);
    for (let i = 1; i <= 3; i++) {
      await s.wait(220);
      setChips(i);
    }
    await s.wait(700);
    setResearch(0);
    for (let i = 0; i < STEPS.length; i++) {
      setRunning(i);
      await s.wait(900);
      setResearch(i + 1);
    }
    setRunning(-1);
    await s.wait(450);
    setResearch(3);
    await s.wait(400);
    setAnswer("");
    await typeInto(s, (t) => setAnswer(t), ANSWER, 42);
    await s.wait(300);
    for (let i = 1; i <= PERF.length; i++) {
      setCards(i);
      await s.wait(230);
    }
  }, []);

  return (
    <View style={styles.fill}>
      <Head
        title="Ne istediğini anlat"
        sub="İhtiyacını ve bütçeni yaz; ürünleri birlikte bulalım."
      />
      <View style={styles.canvas}>
        <ScrollView
          ref={scroll}
          scrollEnabled={false}
          style={styles.fill}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          {sent ? (
            <Pop>
              <Bubble user>{QUERY}</Bubble>
            </Pop>
          ) : null}
          {dots ? (
            <AssistantRow>
              <Bubble>
                <Dots />
              </Bubble>
            </AssistantRow>
          ) : null}
          {chips >= 0 ? (
            <AssistantRow>
              <Bubble>
                <Text style={[styles.plain, { color: colors.ink, marginBottom: 8 }]}>Anladım:</Text>
                <View style={styles.chips}>
                  {["İncir notası", "Yaz", "3.000 TL altı"].map((label, i) => (
                    <Pop key={label} show={chips > i}>
                      <Tag label={label} brand={i === 2} />
                    </Pop>
                  ))}
                </View>
              </Bubble>
            </AssistantRow>
          ) : null}
          {research >= 0 ? (
            <Pop>
              <Card style={styles.research}>
                {research < 3 ? (
                  <>
                    <View style={styles.rhead}>
                      <Text style={[styles.small, { color: colors.inkMuted }]}>Araştırıyor</Text>
                      <Text style={[styles.small, styles.num, { color: colors.inkMuted }]}>
                        {research === 0 ? "0" : STEPS[Math.min(research, STEPS.length) - 1]?.[2]}{" "}
                        teklif
                      </Text>
                    </View>
                    {STEPS.map(([label, result], i) =>
                      research >= i || running === i ? (
                        <Pop key={label} style={styles.rstep}>
                          {research > i ? <TickDot /> : <Spin />}
                          <Text style={[styles.plainSm, { color: colors.ink }]}>{label}</Text>
                          {research > i ? (
                            <Text style={[styles.small, styles.right, { color: colors.inkMuted }]}>
                              {result}
                            </Text>
                          ) : null}
                        </Pop>
                      ) : null,
                    )}
                  </>
                ) : (
                  <View style={styles.rstep}>
                    <TickDot />
                    <Text style={[styles.plainSm, { color: colors.ink }]}>
                      Bütçene uyan 3 ürün bulundu
                    </Text>
                  </View>
                )}
              </Card>
            </Pop>
          ) : null}
          {answer !== null ? (
            <AssistantRow>
              <Bubble>{answer || " "}</Bubble>
            </AssistantRow>
          ) : null}
          {cards > 0 ? (
            <View style={styles.cards}>
              {PERF.map((p, i) => (
                <Pop key={p.id} show={cards > i} style={styles.cardSlot}>
                  <Card style={styles.pc}>
                    {i === 0 ? (
                      <View style={[styles.rec, { backgroundColor: colors.brand }]}>
                        <Text style={[styles.recText, { color: colors.onBrand }]}>Öneri</Text>
                      </View>
                    ) : null}
                    <Image
                      source={p.image}
                      contentFit="cover"
                      style={[styles.pcImg, { height: compact ? 72 : 90 }]}
                    />
                    <Text numberOfLines={2} style={[styles.pcName, { color: colors.ink }]}>
                      {p.name}
                    </Text>
                    <Text style={[styles.pcPrice, styles.num, { color: colors.ink }]}>
                      {tl(p.price)}
                    </Text>
                    <Text style={[styles.tiny, { color: colors.inkMuted }]}>
                      {p.stores.length} mağaza
                    </Text>
                  </Card>
                </Pop>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <View style={styles.dock}>
          <FakeComposer text={typed} caret={typing} pressed={press} />
        </View>
      </View>
    </View>
  );
}

function AssistantRow({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <Pop style={styles.arow}>
      <View style={[styles.avatar, { backgroundColor: colors.brand }]}>
        <Image
          source={require("../../../../assets/robot-chat-head.png")}
          contentFit="cover"
          style={styles.avatarImg}
          accessible={false}
        />
      </View>
      {children}
    </Pop>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  canvas: { flex: 1, marginTop: 10 },
  list: {
    flexGrow: 1,
    justifyContent: "flex-end",
    gap: 10,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  dock: { paddingHorizontal: 16, paddingBottom: 6, paddingTop: 4 },
  arow: { flexDirection: "row", alignItems: "flex-end", gap: 8, maxWidth: "94%" },
  avatar: { width: 30, height: 30, borderRadius: 15, overflow: "hidden" },
  avatarImg: { width: 30, height: 30 },
  plain: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  plainSm: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  research: { padding: 12, gap: 9 },
  rhead: { flexDirection: "row", justifyContent: "space-between" },
  rstep: { flexDirection: "row", alignItems: "center", gap: 10 },
  right: { marginLeft: "auto" },
  small: { fontFamily: fonts.regular, fontSize: 13 },
  tiny: { fontFamily: fonts.regular, fontSize: 11.5 },
  num: { fontVariant: ["tabular-nums"] },
  cards: { flexDirection: "row", gap: 9 },
  cardSlot: { flex: 1 },
  pc: { padding: 8, gap: 5 },
  pcImg: { width: "100%", borderRadius: 10 },
  pcName: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 15, minHeight: 30 },
  pcPrice: { fontFamily: fonts.semibold, fontSize: 15 },
  rec: {
    position: "absolute",
    top: 14,
    left: 14,
    zIndex: 2,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  recText: { fontFamily: fonts.medium, fontSize: 11 },
});
