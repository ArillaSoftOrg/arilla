import { StyleSheet, View } from "react-native";
import { T } from "./base";
import { fonts } from "./theme";

/** Sunucu yanıtındaki küçük alt küme: paragraf, başlık, madde ve **kalın**. Bağlantı işlenmez. */
function inline(source: string) {
  // Bağlantı işlenmez: `[ad](adres)` yalnız ada iner.
  const line = source.replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1");
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: metin parçaları sıralı ve sabit
      <T key={index} style={styles.bold}>
        {part.slice(2, -2)}
      </T>
    ) : (
      part
    ),
  );
}

export function Markdown({ source }: { source: string }) {
  return (
    <View style={styles.root}>
      {source.split("\n").map((raw, index) => {
        const line = raw.trim();
        if (!line) return null;
        const bullet = /^([-*•]|\d+\.)\s+(.*)$/.exec(line);
        const heading = /^#{1,4}\s+(.*)$/.exec(line);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: satır sırası sabit
          <View key={index} style={styles.row}>
            {bullet ? <T>{/\d/.test(bullet[1] ?? "") ? bullet[1] : "•"}</T> : null}
            <T variant={heading ? "strong" : "body"} style={styles.flex} selectable>
              {inline(heading?.[1] ?? bullet?.[2] ?? line)}
            </T>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  row: { flexDirection: "row", gap: 8 },
  flex: { flex: 1 },
  bold: { fontFamily: fonts.semibold },
});
