/** Tam ekran hesap menüsü (karar 0350). */
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../lib/auth";
import { Button, T } from "../ui/base";
import { Avatar, IconButton } from "../ui/header";
import { LeagueCard } from "../ui/league-card";
import { Row, Section } from "../ui/rows";
import { openWeb as open } from "../ui/settings";
import { useTheme } from "../ui/theme";

/** ManiPuan, lig ve ödüller ilk yayın sürümünde gösterilmez; altyapı ve sunucu ucu duruyor. */
const LEAGUE_VISIBLE: boolean = false;

export default function Account() {
  const { colors } = useTheme();
  const { signedIn, me } = useAuth();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={[
        styles.body,
        { paddingTop: insets.top + 4, paddingBottom: insets.bottom + 12 },
      ]}
    >
      <View style={styles.close}>
        <IconButton icon="close" label="Kapat" onPress={() => router.back()} />
      </View>

      <View style={styles.identity}>
        {signedIn ? (
          <>
            <Avatar size={84} />
            {me?.user.displayName ? <T variant="heading">{me.user.displayName}</T> : null}
            {me?.user.email ? <T tone="muted">{me.user.email}</T> : null}
            <Button
              label="Hesabını yönet"
              kind="secondary"
              onPress={() => router.push("/settings/account")}
              style={styles.manage}
            />
          </>
        ) : (
          <>
            <Ionicons name="person-circle-outline" size={84} color={colors.ink} />
            <T variant="heading" style={styles.centered}>
              Hesabınla devam et
            </T>
            <T tone="muted" style={styles.centered}>
              Sohbetlerin ve kaydettiklerin web ile aynı kalsın.
            </T>
            <Button
              label="Giriş yap veya hesap oluştur"
              kind="brand"
              onPress={() => router.push("/login")}
              style={styles.manage}
            />
          </>
        )}
      </View>

      {signedIn && LEAGUE_VISIBLE ? <LeagueCard /> : null}

      <Section>
        <Row icon="settings-outline" label="Ayarlar" onPress={() => router.push("/settings")} />
        <Row
          icon="chatbox-ellipses-outline"
          label="Geri bildirim"
          trailing="external"
          onPress={() => open("/geri-bildirim")}
        />
        <Row
          icon="help-circle-outline"
          label="Yardım"
          trailing="external"
          onPress={() => open("/sss")}
        />
      </Section>

      <View style={styles.legal}>
        <Button label="Gizlilik Politikası" kind="plain" onPress={() => open("/gizlilik")} />
        <Button label="Kullanım Koşulları" kind="plain" onPress={() => open("/kosullar")} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, paddingHorizontal: 16, gap: 20 },
  close: { alignItems: "flex-end" },
  identity: { alignItems: "center", gap: 8 },
  centered: { textAlign: "center" },
  manage: { marginTop: 8, borderRadius: 24, paddingHorizontal: 28 },
  legal: {
    marginTop: "auto",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: 8,
  },
});
