/** Hesabım lig kartı (karar 0381). Değerler sunucudan gelir; kapalıysa ya da okunamazsa çizilmez. */
import type { MobileLeague } from "@contract";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { api, errorText } from "../lib/api";
import { useLoad } from "../lib/useLoad";
import { Button, T } from "./base";
import { showDialog } from "./dialog";
import { openWeb } from "./settings";
import { useTheme } from "./theme";

export function LeagueCard() {
  const { colors } = useTheme();
  const { data, error, reload } = useLoad<MobileLeague>("me/league");
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function declare() {
    setSaving(true);
    try {
      await api("me/consents", {
        method: "POST",
        body: { kind: "adultDeclaration", granted: true },
      });
      await reload();
    } catch (caught) {
      showDialog("Kaydedilemedi", errorText(caught));
    } finally {
      setSaving(false);
    }
  }
  // Hata sıfır puan ya da düşmüş lig gibi gösterilmez.
  if (error && !data) {
    return (
      <T tone="muted" style={styles.error}>
        Lig bilgin şu anda okunamıyor. Puanların korunuyor.
      </T>
    );
  }
  const league = data?.league;
  if (!league) return null;
  const ratio = league.targetLp > 0 ? Math.min(1, league.lp / league.targetLp) : 0;
  return (
    <View style={[styles.card, { borderColor: colors.line }]}>
      <T variant="heading">{league.name}</T>
      <View style={styles.row}>
        <T>{`Bu hafta ${league.lp} / ${league.targetLp} LP`}</T>
        <T>
          {league.targetDays === null
            ? `${league.activeDays} aktif gün`
            : `${league.activeDays} / ${league.targetDays} aktif gün`}
        </T>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: league.targetLp,
          now: Math.min(league.lp, league.targetLp),
        }}
        style={[styles.track, { backgroundColor: colors.surface }]}
      >
        <View style={[styles.fill, { backgroundColor: colors.accent, width: `${ratio * 100}%` }]} />
      </View>
      <T>{league.status}</T>
      {league.note ? <T tone="muted">{league.note}</T> : null}
      {data?.points == null ? null : <T>{`${data.points} ManiPuan`}</T>}
      {data?.adult === false && !dismissed ? (
        <>
          <T tone="muted">
            ManiPuan 18 yaş ve üzeri içindir. Kimlik ya da fotoğraf istemiyoruz; beyandan önceki
            hareketler puana dönüşmez.
          </T>
          <Button label="18 yaşından büyüğüm, katıl" busy={saving} onPress={() => void declare()} />
          <Button label="Şimdi değil" kind="plain" onPress={() => setDismissed(true)} />
        </>
      ) : null}
      <Button label="Ligimi gör" kind="secondary" onPress={() => openWeb("/hesap/ligim")} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8 },
  error: { textAlign: "center" },
});
