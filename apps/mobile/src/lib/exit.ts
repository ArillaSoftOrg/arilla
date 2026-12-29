import { Alert, Linking } from "react-native";
import { api, errorText } from "./api";

/** Mağazaya çıkış: adres yalnız sunucu tıklamayı kaydettikten sonra gelir (karar 0345). */
export async function openMerchant(body: {
  offerId?: number;
  goPath?: string;
  surface?: "compare" | "product_primary" | "search";
}): Promise<void> {
  try {
    const { url } = await api<{ url: string }>("exits", { method: "POST", body });
    if (!/^https?:\/\//i.test(url)) throw new Error("scheme");
    await Linking.openURL(url);
  } catch (error) {
    Alert.alert("Mağaza açılamadı", errorText(error));
  }
}
