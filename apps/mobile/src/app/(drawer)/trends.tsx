import type { MobileTrend } from "@contract";
import { router } from "expo-router";
import { Pressable } from "react-native";
import { useLoad } from "../../lib/useLoad";
import { T } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { ProductImage } from "../../ui/media";

export default function Trends() {
  const state = useLoad<{ trends: MobileTrend[] }>("trends");
  return (
    <Loaded
      state={state}
      empty={(data) =>
        data.trends.length === 0
          ? {
              title: "Güncel seçkiler hazırlanıyor",
              description: "Bu sırada aradığın ürünü yeni sohbetten bulabilirsin.",
            }
          : null
      }
    >
      {(data) =>
        data.trends.map((trend) => (
          <Pressable
            key={trend.slug}
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: "/trends/[slug]", params: { slug: trend.slug } })
            }
            style={{ gap: 6 }}
          >
            {trend.imageUrl ? (
              <ProductImage
                source={{ uri: trend.imageUrl }}
                contentFit="cover"
                style={{ width: "100%", aspectRatio: 1.6, borderRadius: 14 }}
                accessible={false}
              />
            ) : null}
            <T variant="heading">{trend.title}</T>
            <T tone="muted">{trend.description}</T>
          </Pressable>
        ))
      }
    </Loaded>
  );
}
