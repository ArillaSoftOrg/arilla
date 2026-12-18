"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

/**
 * Kayıt başarı iletisinin taşıyıcısı. Başarılı kayıttan sonra sayfa yenilenir ve form `key` değişince
 * yeniden kurulur; form içi durum (ileti dahil) kaybolur. Bu sınır formun DIŞINDA durur, yeniden
 * kurulmaz ve iletiyi taşır. Hata ve conflict iletileri formda yerel kalır (yenileme yok).
 */
interface SaveNoticeValue {
  notice: string | null;
  setNotice: (text: string | null) => void;
}

const SaveNoticeContext = createContext<SaveNoticeValue | null>(null);

export function SaveNoticeBoundary({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<string | null>(null);
  const value = useMemo(() => ({ notice, setNotice }), [notice]);
  return <SaveNoticeContext.Provider value={value}>{children}</SaveNoticeContext.Provider>;
}

/** Sınır yoksa (oluşturma ekranı) `null`: form kendi yerel iletisini kullanır. */
export function useSaveNotice(): SaveNoticeValue | null {
  return useContext(SaveNoticeContext);
}
