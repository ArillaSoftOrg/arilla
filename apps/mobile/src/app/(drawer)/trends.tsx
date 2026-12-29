import type { MobileTrend } from "@contract";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable } from "react-native";
import { useLoad } from "../../lib/useLoad";
import { T } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { useTheme } from "../../ui/theme";

export default function Trends() {
  const state = useLoad<{ trends: MobileTrend[] }>("trends");
  const { colors } = useTheme();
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
              <Image
                source={{ uri: trend.imageUrl }}
                style={{
                  width: "100%",
                  aspectRatio: 1.6,
                  borderRadius: 14,
                  backgroundColor: colors.tintMist,
                }}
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
