/**
 * Web ürün sayfasının fiyat geçmişi grafiği, mobil düzende (karar 0416). Yalnız çizer: dönem, uç
 * değer, boşluk, eksen ve cümleler sunucudan gelir; burada yalnız ekran konumu bulunur.
 */
import type { MobilePriceHistory, MobilePriceHistoryRange, MobileProductDetail } from "@contract";
import { useState } from "react";
import { type GestureResponderEvent, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Circle, Line, Rect, Text as SvgText } from "react-native-svg";
import { Chip, T } from "./base";
import { fonts, useTheme } from "./theme";

const MARGIN = { top: 16, right: 14, bottom: 24, left: 76 };
const HEIGHT = 210;
/** Nokta işaretleri bu sayıdan sonra yalnızca uç değerlerde ve seçili noktada çizilir. */
const MAX_DOTS = 40;
const GLYPH = { up: "▲", down: "▼", flat: "■" } as const;

export function PriceHistory({
  history,
}: {
  history: NonNullable<MobileProductDetail["priceHistory"]>;
}) {
  const { title, chart, emptyMessage } = history;
  return (
    <View style={styles.section}>
      <T variant="heading" accessibilityRole="header">
        {title}
      </T>
      {chart ? <Chart chart={chart} /> : <T tone="muted">{emptyMessage}</T>}
    </View>
  );
}

function Chart({ chart }: { chart: MobilePriceHistory }) {
  const [selected, setSelected] = useState(chart.defaultRange);
  const range =
    chart.ranges.find((item) => item.key === selected) ??
    chart.ranges.find((item) => item.key === chart.defaultRange);
  if (!range) return null;
  return (
    <View style={styles.section}>
      {chart.showRanges ? (
        <View style={styles.ranges}>
          {chart.ranges.map((item) => (
            <Chip
              key={item.key}
              label={item.label}
              selected={item.key === range.key}
              onPress={() => setSelected(item.key)}
            />
          ))}
        </View>
      ) : null}
      {range.sparse ? (
        <View style={styles.tight}>
          {range.sparse.price ? <T variant="title">{range.sparse.price}</T> : null}
          {range.sparse.lines.map((line) => (
            <T key={line} tone="muted">
              {line}
            </T>
          ))}
        </View>
      ) : (
        <>
          <Stats range={range} />
          <Plot key={range.key} chart={chart} range={range} />
        </>
      )}
      {range.notes.map((note) => (
        <T key={note} variant="small" tone="muted">
          {note}
        </T>
      ))}
    </View>
  );
}

function Stats({ range }: { range: MobilePriceHistoryRange }) {
  const { colors } = useTheme();
  return (
    <View style={styles.stats}>
      {range.stats.map((stat) => (
        <View key={stat.label} style={styles.stat} accessible>
          <T variant="small" tone="muted">
            {stat.label}
          </T>
          <T
            variant="strong"
            style={stat.direction === "down" ? { color: colors.savingsInk } : undefined}
          >
            {stat.direction ? `${GLYPH[stat.direction]} ${stat.value}` : stat.value}
          </T>
          {stat.note ? (
            <T variant="small" tone="muted">
              {stat.note}
            </T>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function Plot({ chart, range }: { chart: MobilePriceHistory; range: MobilePriceHistoryRange }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  // Tarihle tutulur: veri yenilenince eski indis başka bir güne kaymaz.
  const [activeDate, setActiveDate] = useState<string | null>(null);

  const points = chart.points.slice(range.from);
  const activeIndex = points.findIndex((point) => point.date === activeDate);
  const active = points[activeIndex];
  // Eksen yazıları sistem yazı boyutunu izler (SVG metni kendiliğinden büyümez). 1,8 tavanı
  // çizime yer bırakır; tam değerler üstteki özet satırlarında sınırsız büyür.
  const scale = Math.min(Math.max(useWindowDimensions().fontScale, 1), 1.8);
  const labelSize = 11 * scale;
  const longest = Math.max(...range.y.ticks.map((tick) => tick.label.length));
  const margin = {
    top: MARGIN.top * scale,
    right: MARGIN.right,
    bottom: MARGIN.bottom * scale,
    left: Math.max(MARGIN.left, longest * labelSize * 0.6 + 10),
  };
  const height = HEIGHT + margin.top - MARGIN.top + margin.bottom - MARGIN.bottom;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  // Tarih etiketleri üst üste binecekse yalnız ilk ve son yazılır.
  const crowded = innerW / Math.max(range.x.ticks.length - 1, 1) < labelSize * 4.4;
  const xTicks = range.x.ticks.filter(
    (_, index) => !crowded || index === 0 || index === range.x.ticks.length - 1,
  );
  const xOf = (day: number) =>
    margin.left + ((day - range.x.min) / (range.x.max - range.x.min)) * innerW;
  const yOf = (value: number) =>
    margin.top + innerH - ((value - range.y.min) / (range.y.max - range.y.min)) * innerH;

  function select(event: GestureResponderEvent) {
    const x = event.nativeEvent.locationX;
    let best = points[0];
    for (const point of points) {
      if (best && Math.abs(xOf(point.day) - x) < Math.abs(xOf(best.day) - x)) best = point;
    }
    if (best) setActiveDate(best.date);
  }

  /** Ekran okuyucu: yukarı/aşağı kaydırma gözlemler arasında gezer. */
  function step(by: number) {
    const from = activeIndex < 0 ? points.length - 1 : activeIndex;
    const next = points[Math.min(points.length - 1, Math.max(0, from + by))];
    if (next) setActiveDate(next.date);
  }

  const readout = active ? `${active.dateText}: ${active.priceText}` : null;

  return (
    <View style={styles.tight}>
      <View
        style={{ height }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={select}
        onResponderMove={select}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={range.ariaLabel}
        accessibilityValue={{ text: readout ?? "" }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) =>
          step(event.nativeEvent.actionName === "increment" ? 1 : -1)
        }
      >
        {width > 0 ? (
          // Dokunuş konumu kapsayıcıya göre ölçülsün diye çizim dokunuş almaz.
          <Svg width={width} height={height} pointerEvents="none">
            {range.y.ticks.map((tick) => (
              <Line
                key={`grid-${tick.value}`}
                x1={margin.left}
                x2={width - margin.right}
                y1={yOf(tick.value)}
                y2={yOf(tick.value)}
                stroke={colors.line}
              />
            ))}
            {range.y.ticks.map((tick) => (
              <SvgText
                key={`y-${tick.value}`}
                x={margin.left - 8}
                y={yOf(tick.value) + labelSize * 0.36}
                textAnchor="end"
                fontFamily={fonts.regular}
                fontSize={labelSize}
                fill={colors.inkMuted}
              >
                {tick.label}
              </SvgText>
            ))}
            {xTicks.map((tick, index) => (
              <SvgText
                key={`x-${tick.day}`}
                x={xOf(tick.day)}
                y={height - 6}
                textAnchor={index === 0 ? "start" : index === xTicks.length - 1 ? "end" : "middle"}
                fontFamily={fonts.regular}
                fontSize={labelSize}
                fill={colors.inkMuted}
              >
                {tick.label}
              </SvgText>
            ))}
            {range.noDataUntilDay !== null ? (
              <>
                <Rect
                  x={margin.left}
                  y={margin.top}
                  width={Math.max(0, xOf(range.noDataUntilDay) - margin.left)}
                  height={innerH}
                  fill={colors.surface}
                  opacity={0.8}
                />
                <SvgText
                  x={margin.left + 6}
                  y={margin.top + labelSize + 3}
                  fontFamily={fonts.regular}
                  fontSize={labelSize}
                  fill={colors.inkMuted}
                >
                  Kayıt yok
                </SvgText>
              </>
            ) : null}
            {range.drawLine
              ? points.slice(1).map((point, index) => {
                  const previous = points[index];
                  if (!previous) return null;
                  const gap = range.gapEnds.includes(range.from + index + 1);
                  return (
                    <Line
                      key={`line-${point.date}`}
                      x1={xOf(previous.day)}
                      y1={yOf(previous.priceMinor)}
                      x2={xOf(point.day)}
                      y2={yOf(point.priceMinor)}
                      stroke={gap ? colors.inkMuted : colors.ink}
                      strokeWidth={gap ? 1.5 : 2}
                      strokeDasharray={gap ? "4 4" : undefined}
                      strokeLinecap="round"
                    />
                  );
                })
              : null}
            {active ? (
              <Line
                x1={xOf(active.day)}
                x2={xOf(active.day)}
                y1={margin.top}
                y2={margin.top + innerH}
                stroke={colors.inkMuted}
              />
            ) : null}
            {points.map((point, index) => {
              const isMin = range.minIndex === range.from + index;
              const isMax = range.maxIndex === range.from + index;
              const isActive = index === activeIndex;
              if (points.length > MAX_DOTS && !isMin && !isMax && !isActive) return null;
              return (
                <Circle
                  key={`dot-${point.date}`}
                  cx={xOf(point.day)}
                  cy={yOf(point.priceMinor)}
                  r={isActive || isMin || isMax ? 5 : 3.5}
                  fill={isMin ? colors.savingsInk : isMax ? colors.alert : colors.ink}
                  stroke={colors.surfaceRaised}
                  strokeWidth={1.5}
                />
              );
            })}
          </Svg>
        ) : null}
      </View>
      <T variant="small" tone={readout ? "ink" : "muted"} accessibilityLiveRegion="polite">
        {readout ?? "Noktaya dokunarak tarih ve fiyatı görebilirsin."}
      </T>
      {range.minIndex !== null ? (
        <View style={styles.legend}>
          <T variant="small" style={{ color: colors.savingsInk }}>
            ● En düşük gözlem
          </T>
          <T variant="small" tone="alert">
            ● En yüksek gözlem
          </T>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  tight: { gap: 4 },
  ranges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  stat: { flexGrow: 1, flexBasis: "45%", gap: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
});
