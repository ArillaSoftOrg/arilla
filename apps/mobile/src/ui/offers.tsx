/**
 * Web ürün sayfasının teklif görünümü, mobil düzende (karar 0405, 0407). Yalnız çizer: tutar, stok,
 * kur, fark, sıra, ana teklif ve boyut ayrımı sunucudan hazır gelir; burada hesap ya da seçim yoktur.
 */
import type { MobileOfferHeadline, MobileOfferView, MobileStockState } from "@contract";
import type { ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { openMerchant } from "../lib/exit";
import { Button, T } from "./base";
import { fonts, useTheme } from "./theme";

const STOCK_TONE = {
  available: "save",
  unavailable: "alert",
  unknown: "muted",
} as const satisfies Record<MobileStockState, string>;

export function OfferHeadline({ headline }: { headline: MobileOfferHeadline }) {
  if (headline.style === "none") return <T tone="muted">{headline.message}</T>;
  if (headline.style === "block") {
    return (
      <View style={styles.tight}>
        <T variant="small" tone="muted">
          {headline.label}
        </T>
        <T variant="title">{headline.price}</T>
        <T variant="small" tone="muted">
          {headline.hint}
        </T>
      </View>
    );
  }
  return (
    <View style={styles.tight}>
      {headline.seenLabel ? (
        <T variant="small" tone="muted">
          {headline.seenLabel}
        </T>
      ) : null}
      <View style={styles.priceLine}>
        <T
          variant="title"
          accessibilityLabel={
            headline.srLabel ? `${headline.srLabel}: ${headline.price}` : undefined
          }
        >
          {headline.price}
        </T>
        {headline.listPrice ? (
          <T
            tone="muted"
            style={styles.struck}
            accessibilityLabel={`Liste fiyatı ${headline.listPrice}`}
          >
            {headline.listPrice}
          </T>
        ) : null}
      </View>
      {headline.saving ? (
        <T variant="strong" tone="save">
          {headline.saving}
        </T>
      ) : null}
      {headline.unitPrice ? (
        <T variant="small" tone="muted">
          {headline.unitPrice}
        </T>
      ) : null}
    </View>
  );
}

function Card({ children, highlighted }: { children: ReactNode; highlighted?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { borderColor: highlighted ? colors.lineStrong : colors.line }]}>
      {children}
    </View>
  );
}

function Heading({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={styles.heading}>
      <T variant="heading" accessibilityRole="header">
        {title}
      </T>
      {meta ? (
        <T variant="small" tone="muted">
          {meta}
        </T>
      ) : null}
    </View>
  );
}

function VariantPicker({
  picker,
  onSelect,
  busy,
}: {
  picker: NonNullable<MobileOfferView["variantPicker"]>;
  onSelect: (key: string) => void;
  busy: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.section} accessibilityState={{ busy }}>
      <T variant="strong">{picker.label}</T>
      <View style={styles.options}>
        {picker.options.map((option) => (
          <Pressable
            key={option.key}
            accessibilityRole="button"
            accessibilityState={{ selected: option.selected }}
            accessibilityLabel={`${picker.label} ${option.label}, ${option.meta}`}
            onPress={() => onSelect(option.key)}
            style={({ pressed }) => [
              styles.option,
              {
                borderColor: option.selected ? colors.selectedBg : colors.line,
                backgroundColor: option.selected ? colors.selectedBg : colors.surfaceRaised,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <T
              variant="strong"
              style={option.selected && { color: colors.selectedInk, fontFamily: fonts.semibold }}
            >
              {option.label}
            </T>
            <T
              variant="small"
              tone={option.available ? "muted" : "alert"}
              style={option.selected && { color: colors.selectedInk }}
            >
              {option.meta}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function OfferSections({
  view,
  onSelectVariant,
  busy,
  onCompare,
  onOffersLayout,
}: {
  view: MobileOfferView;
  onSelectVariant: (key: string) => void;
  busy: boolean;
  /** Web'deki "#magazalar" bağlantısının karşılığı. */
  onCompare: () => void;
  onOffersLayout: (y: number) => void;
}) {
  const { colors } = useTheme();
  const { primary, offers, foreign, fxCredit } = view;
  const notes = [...view.sourceLines, ...view.positionLines];
  return (
    <>
      {notes.length > 0 || view.listPriceNote || fxCredit ? (
        <View style={styles.tight}>
          {notes.map((line) => (
            <T key={line} variant="small" tone="muted">
              {line}
            </T>
          ))}
          {view.listPriceNote ? (
            <T variant="small" tone="muted">
              {view.listPriceNote}
            </T>
          ) : null}
          {fxCredit ? (
            <T
              variant="small"
              tone="muted"
              accessibilityRole="link"
              style={styles.link}
              onPress={() => void Linking.openURL(fxCredit.url)}
            >
              {fxCredit.label}
            </T>
          ) : null}
        </View>
      ) : null}

      {view.variantPicker ? (
        <VariantPicker picker={view.variantPicker} onSelect={onSelectVariant} busy={busy} />
      ) : null}

      {primary ? (
        <View style={styles.section}>
          {primary.soldOut ? (
            <View style={styles.tight}>
              <T variant="strong" tone="alert">
                {primary.soldOut.title}
              </T>
              <T variant="small" tone="muted">
                {primary.soldOut.note}
              </T>
            </View>
          ) : null}
          <Button
            label={primary.label}
            kind={primary.look === "check" ? "secondary" : "brand"}
            onPress={() =>
              void openMerchant({ offerId: primary.offerId, surface: primary.surface })
            }
          />
          {primary.totalLabel ? (
            <T variant="small" tone="muted">
              {primary.totalLabel}
              {primary.stockNote ? ` · ${primary.stockNote}` : ""}
            </T>
          ) : null}
          {primary.compareLabel ? (
            <Button label={primary.compareLabel} kind="plain" onPress={onCompare} />
          ) : null}
          <T variant="small" tone="muted">
            {view.affiliateNotice}
          </T>
        </View>
      ) : null}

      {offers ? (
        <View style={styles.section} onLayout={(e) => onOffersLayout(e.nativeEvent.layout.y)}>
          <Heading title={offers.title} meta={offers.countLabel} />
          {offers.rows.map((row) => {
            const best = row.offerId === offers.bestOfferId;
            return (
              <Card key={row.key} highlighted={best}>
                <View style={styles.rowTop}>
                  <T variant="strong" style={styles.fill}>
                    {row.merchantName}
                    {row.variantLabel ? ` · ${row.variantLabel}` : ""}
                  </T>
                  <T variant="strong">{row.total}</T>
                </View>
                <T variant="small" tone="muted">
                  {row.shipping}
                </T>
                <T variant="small" tone={STOCK_TONE[row.stock]}>
                  {row.stockLabel}
                </T>
                {row.note ? (
                  <T variant="small" tone="muted">
                    {row.note}
                  </T>
                ) : null}
                {best ? (
                  <View style={[styles.badge, { backgroundColor: colors.selectedBg }]}>
                    <T variant="small" style={{ color: colors.selectedInk }}>
                      {offers.bestOfferLabel}
                    </T>
                  </View>
                ) : row.difference ? (
                  <T variant="small">{`Fark: ${row.difference}`}</T>
                ) : null}
                <Button
                  label={row.exitLabel}
                  kind="secondary"
                  onPress={() => void openMerchant({ offerId: row.offerId, surface: row.surface })}
                />
              </Card>
            );
          })}
          <T variant="small" tone="muted">
            {offers.disclaimer}
          </T>
        </View>
      ) : null}

      {foreign ? (
        <View style={styles.section}>
          <Heading title={foreign.title} />
          {foreign.rows.map((row) => (
            <Card key={row.offerId}>
              <T variant="strong">{row.price}</T>
              <T variant="small" tone="muted">
                {row.meta}
              </T>
              <Button
                label={row.exitLabel}
                kind="secondary"
                onPress={() => void openMerchant({ offerId: row.offerId, surface: row.surface })}
              />
            </Card>
          ))}
          <T variant="small" tone="muted">
            {foreign.disclaimer}
          </T>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tight: { gap: 4 },
  section: { gap: 8 },
  heading: { gap: 2 },
  priceLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 },
  struck: { textDecorationLine: "line-through" },
  link: { textDecorationLine: "underline" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6 },
  rowTop: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fill: { flex: 1 },
  badge: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
});
