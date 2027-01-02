import { Linking } from "react-native";
import { showDialog } from "../ui/dialog";
import { api, errorText } from "./api";
import { haptic } from "./haptics";

/** Mağazaya çıkış: adres yalnız sunucu tıklamayı kaydettikten sonra gelir (karar 0345). */
export async function openMerchant(body: {
  offerId?: number;
  goPath?: string;
  /** Sunucunun verdiği yüzey adı aynen geri gönderilir (`MobileOfferView`). */
  surface?: string;
}): Promise<void> {
  try {
    const { url } = await api<{ url: string }>("exits", { method: "POST", body });
    if (!/^https?:\/\//i.test(url)) throw new Error("scheme");
    haptic("tap"); // Mağazaya git: yalnız hafif haptik (ses yok).
    await Linking.openURL(url);
  } catch (error) {
    showDialog("Mağaza açılamadı", errorText(error));
  }
}
