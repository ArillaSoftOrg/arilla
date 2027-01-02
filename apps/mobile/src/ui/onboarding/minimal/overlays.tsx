/** Sade tanıtım: bildirim afişi ve izin penceresi önizlemesi (gerçek bildirim/izin DEĞİL). */
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useEffect } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";

/** Sistem bildirimi afişi; yukarıdan iner. Yalnız görsel önizleme, bildirim gönderilmez. */
export function Banner({
  show,
  top,
  body = "Siyah zincirli omuz çantası artık 1.290 TL",
}: {
  show: boolean;
  top: number;
  body?: string;
}) {
  const { colors } = useTheme();
  const y = useSharedValue(-170);
  useEffect(() => {
    y.value = withTiming(show ? 0 : -170, {
      duration: show ? 650 : 450,
      easing: show ? Easing.out(Easing.back(1.1)) : Easing.in(Easing.cubic),
    });
  }, [show, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.banner,
        {
          top,
          backgroundColor: colors.surfaceRaised,
          borderRadius: Platform.OS === "ios" ? 22 : 26,
        },
        style,
      ]}
    >
      <Image
        source={require("../../../../assets/mark.png")}
        style={styles.icon}
        accessible={false}
      />
      <View style={styles.flex}>
        <View style={styles.head}>
          <Text style={[styles.meta, { color: colors.inkMuted }]}>ManiCepte</Text>
          <Text style={[styles.meta, { color: colors.inkMuted }]}>şimdi</Text>
        </View>
        <Text style={[styles.bTitle, { color: colors.ink }]}>Fiyat düştü</Text>
        <Text style={[styles.bBody, { color: colors.ink }]}>{body}</Text>
      </View>
    </Animated.View>
  );
}

/** Sistem izin penceresinin görünümü. Gerçek izin isteği DEĞİLDİR (bildirim altyapısı hazır değil). */
export function PermissionPreview({ onChoose }: { onChoose: (granted: boolean) => void }) {
  const { colors } = useTheme();
  const ios = Platform.OS === "ios";
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, [p]);
  const box = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ scale: 0.93 + 0.07 * p.value }],
  }));
  const scrim = useAnimatedStyle(() => ({ opacity: p.value }));
  return (
    <View style={styles.root}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrim]} />
      <Animated.View style={[styles.wrap, box]}>
        {ios ? (
          <View style={[styles.ios, { backgroundColor: colors.surfaceRaised }]}>
            <View style={styles.iosBody}>
              <Text style={[styles.iosTitle, { color: colors.ink }]}>
                “ManiCepte” Sana Bildirim Göndermek İstiyor
              </Text>
              <Text style={[styles.iosText, { color: colors.ink }]}>
                Bildirimler uyarı, ses ve simge rozetleri içerebilir. Bunları Ayarlar'dan
                düzenleyebilirsin.
              </Text>
            </View>
            <View style={[styles.iosBtns, { borderColor: colors.line }]}>
              <Pressable style={styles.iosBtn} onPress={() => onChoose(false)}>
                <Text style={[styles.iosBtnText, { color: colors.verified }]}>İzin Verme</Text>
              </Pressable>
              <View style={[styles.sep, { backgroundColor: colors.line }]} />
              <Pressable style={styles.iosBtn} onPress={() => onChoose(true)}>
                <Text
                  style={[
                    styles.iosBtnText,
                    { color: colors.verified, fontFamily: fonts.semibold },
                  ]}
                >
                  İzin Ver
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={[styles.and, { backgroundColor: colors.surfaceRaised }]}>
            <Ionicons
              name="notifications-outline"
              size={24}
              color={colors.ink}
              style={styles.andIcon}
            />
            <Text style={[styles.andTitle, { color: colors.ink }]}>
              ManiCepte uygulamasının sana bildirim göndermesine izin verilsin mi?
            </Text>
            <Pressable
              style={[styles.andBtn, { backgroundColor: colors.accent }]}
              onPress={() => onChoose(true)}
            >
              <Text style={[styles.andBtnText, { color: colors.accentForeground }]}>İzin ver</Text>
            </Pressable>
            <Pressable style={styles.andBtn} onPress={() => onChoose(false)}>
              <Text style={[styles.andBtnText, { color: colors.ink }]}>İzin verme</Text>
            </Pressable>
          </View>
        )}
        <Text style={[styles.tag, { color: colors.featureInk }]}>
          Önizleme · gerçek izin istenmez
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: {
    position: "absolute",
    left: 10,
    right: 10,
    padding: 12,
    flexDirection: "row",
    gap: 11,
    alignItems: "flex-start",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  icon: { width: 38, height: 38, borderRadius: 9 },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  meta: { fontFamily: fonts.regular, fontSize: 11.5 },
  bTitle: { fontFamily: fonts.semibold, fontSize: 13.5 },
  bBody: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 18 },
  root: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", zIndex: 50 },
  wrap: { alignItems: "center", gap: 12 },
  tag: { fontFamily: fonts.medium, fontSize: 12, opacity: 0.85 },
  ios: { width: 270, borderRadius: 14, overflow: "hidden" },
  iosBody: { padding: 18, paddingBottom: 16, alignItems: "center", gap: 4 },
  iosTitle: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, textAlign: "center" },
  iosText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, textAlign: "center" },
  iosBtns: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  iosBtn: { flex: 1, paddingVertical: 12, alignItems: "center" },
  sep: { width: StyleSheet.hairlineWidth },
  iosBtnText: { fontFamily: fonts.regular, fontSize: 17 },
  and: { width: 312, borderRadius: 28, padding: 24, paddingBottom: 18 },
  andIcon: { alignSelf: "center", marginBottom: 14 },
  andTitle: {
    fontFamily: fonts.regular,
    fontSize: 19,
    lineHeight: 25,
    textAlign: "center",
    marginBottom: 22,
  },
  andBtn: { paddingVertical: 12, borderRadius: 20, alignItems: "center", marginTop: 4 },
  andBtnText: { fontFamily: fonts.medium, fontSize: 14 },
});
