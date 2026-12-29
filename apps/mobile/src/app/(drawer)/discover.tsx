import type { MobileDiscover } from "@contract";
import { View } from "react-native";
import { useLoad } from "../../lib/useLoad";
import { T } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { ProductGrid } from "../../ui/products";

export default function Discover() {
  const state = useLoad<MobileDiscover>("discover");
  return (
    <Loaded
      state={state}
      empty={(data) =>
        data.sections.length === 0
          ? { title: "Henüz seçki yok", description: "Aradığın ürünü yeni sohbetten bulabilirsin." }
          : null
      }
    >
      {(data) =>
        data.sections.map((section) => (
          <View key={section.key} style={{ gap: 10 }}>
            <T variant="heading" accessibilityRole="header">
              {section.title}
            </T>
            <ProductGrid products={section.products} />
          </View>
        ))
      }
    </Loaded>
  );
}
