import { router } from "expo-router";
import { useEffect } from "react";

/** Android'de `manicepte://auth` yönlendiriciye de düşer; kodu oturum açma çağrısı okur. */
export default function AuthReturn() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);
  return null;
}
