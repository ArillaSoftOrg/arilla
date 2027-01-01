import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import { Linking } from "react-native";
import { Button, Sheet, T } from "../ui/base";
import { API_URL, api } from "./api";
import { useAuth } from "./auth";

type Kind = "ai" | "photo";

const Context = createContext<(needPhoto: boolean) => Promise<boolean>>(async () => false);

/** İlk model çağrısından önce açık onay; fotoğraf için ayrıca sunucudaki rıza. */
export const useConsent = () => useContext(Context);

export function ConsentProvider({ children }: { children: ReactNode }) {
  const { me, refresh } = useAuth();
  const [kind, setKind] = useState<Kind | null>(null);
  const answer = useRef<(granted: boolean) => void>(() => {});

  const ask = useCallback(
    (next: Kind) =>
      new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setKind(next);
      }),
    [],
  );
  const reply = (granted: boolean) => {
    setKind(null);
    answer.current(granted);
  };

  const ensure = useCallback(
    async (needPhoto: boolean) => {
      // İzin hesaba kayıtlıdır (karar 0387): cihazdaki başka bir hesaba miras kalmaz.
      if (!me?.aiConsent) {
        if (!(await ask("ai"))) return false;
        await api("me/consents", { method: "POST", body: { kind: "aiChat", granted: true } });
        await refresh();
      }
      if (needPhoto && !me?.chatImageConsent) {
        if (!(await ask("photo"))) return false;
        await api("me/chat-image-consent", { method: "POST", body: { granted: true } });
        await refresh();
      }
      return true;
    },
    [ask, me, refresh],
  );

  return (
    <Context.Provider value={ensure}>
      {children}
      <Sheet
        visible={kind !== null}
        onClose={() => reply(false)}
        title={kind === "photo" ? "Fotoğrafla arama" : "Yapay zekâ ile sohbet"}
      >
        <T>
          {kind === "photo"
            ? "Eklediğin fotoğraf küçültülüp konum bilgisi silinerek Google Gemini'ye gönderilir. Fotoğraf sohbetle birlikte en fazla 90 gün yalnızca sana görünür tutulur; sohbeti silince gider."
            : "Sana yanıt verebilmemiz için yazdığın mesajlar Google'ın yapay zekâ hizmeti Gemini'ye gönderilir. Ürün araştırmasında ve internette aramada, mesajından çıkarılan kısa arama sorguları Perplexity, Linkup, SerpApi ve Google Arama hizmetlerine de gönderilebilir. Bu veriler yurt dışında işlenebilir. Mesajlarına kişisel bilgi (ad, telefon, adres, sağlık bilgisi) yazma. Yapay zekâ hata yapabilir."}
        </T>
        <Button
          label="Gizlilik politikasını oku"
          kind="plain"
          onPress={() => void Linking.openURL(`${API_URL}/gizlilik`)}
        />
        <Button label="İzin veriyorum" onPress={() => reply(true)} />
        <Button label="Vazgeç" kind="secondary" onPress={() => reply(false)} />
      </Sheet>
    </Context.Provider>
  );
}
