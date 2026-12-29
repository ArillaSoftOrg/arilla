import type { MobileTrendDetail } from "@contract";
import { useLocalSearchParams } from "expo-router";
import { useLoad } from "../../lib/useLoad";
import { T } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { ProductGrid } from "../../ui/products";

export default function Trend() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const state = useLoad<MobileTrendDetail>(`trends/${encodeURIComponent(slug)}`);
  return (
    <Loaded state={state}>
      {({ trend, products }) => (
        <>
          <T variant="title" accessibilityRole="header">
            {trend.title}
          </T>
          <T tone="muted">{trend.description}</T>
          <ProductGrid products={products} />
        </>
      )}
    </Loaded>
  );
}
