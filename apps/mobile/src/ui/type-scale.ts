import { useWindowDimensions } from "react-native";

/**
 * Erişilebilirlik boyutlarında (yazı ölçeği 1,5 ve üstü) yan yana yerleşim sığmaz: fiyat para
 * biriminden kopar, yazma alanı düğmelerin arasında kalır. Yazıyı sınırlamak yerine yerleşim değişir.
 */
const LARGE_TEXT_SCALE = 1.5;

export function useTypeScale() {
  const { fontScale, height, width } = useWindowDimensions();
  return { fontScale, height, width, large: fontScale >= LARGE_TEXT_SCALE };
}
