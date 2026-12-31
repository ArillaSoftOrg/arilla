import { type ComponentRef, type RefObject, useEffect, useRef } from "react";
import type { View } from "react-native";
import { makeMutable, useAnimatedStyle } from "react-native-reanimated";

/**
 * Açılış animasyonunun (intro.tsx) ana ekrandaki GERÇEK öğelerle konuşabilmesi için ortak kayıt:
 * üstteki "ManiCepte" başlığı ve ortadaki logo kendi görünümlerini burada kaydeder. Intro,
 * bitişte başlığın konum/boyutunu ölçer (sabit koordinat yok) ve yazı oraya iner; ana ekran
 * logosunun görünürlüğünü de buradan yönetir. Varsayılan görünürlük 1: intro yoksa hiçbir şey değişmez.
 */
export type AnchorId = "title" | "mark";
export type Rect = { x: number; y: number; width: number; height: number };

/** `View` ref'inin gerçek türü (ölçüm yöntemlerini içerir). */
export type ViewNode = ComponentRef<typeof View>;

const nodes: Partial<Record<AnchorId, RefObject<ViewNode | null>>> = {};

export const anchorOpacity = { title: makeMutable(1), mark: makeMutable(1) };

export function measureNode(ref: RefObject<ViewNode | null>): Promise<Rect | null> {
  return new Promise((resolve) => {
    const node = ref.current;
    if (!node) return resolve(null);
    node.measureInWindow((x, y, width, height) => {
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

export function measureAnchor(id: AnchorId): Promise<Rect | null> {
  const ref = nodes[id];
  return ref ? measureNode(ref) : Promise.resolve(null);
}

/** Ölçülecek görünümün ref'i + intro yönetirken gizleyen animasyonlu stil. */
export function useAnchor(id: AnchorId) {
  const ref = useRef<ViewNode>(null);
  useEffect(() => {
    nodes[id] = ref;
    return () => {
      if (nodes[id] === ref) delete nodes[id];
    };
  }, [id]);
  const style = useAnimatedStyle(() => ({ opacity: anchorOpacity[id].value }));
  return { ref, style };
}
