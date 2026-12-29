"use client";

import { LoginModal } from "@arilla/ui";
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { LegalNote } from "./giris/credential-shell.tsx";
import { LoginFormClient } from "./giris/login-form-client.tsx";
import { SignupEmailChoice } from "./giris/signup-email-choice-client.tsx";

const subscribeNever = () => () => {};

/**
 * Karar 0342: modalda e-posta her zaman sunulur; yapılandırma yoksa `/giris/eposta` bunu söyler
 * (`authProviderAvailability` yalnız sunucuda okunur).
 */
const MODAL_PROVIDERS = { google: true, apple: true, email: true } as const;
const EMAIL_LABEL = "E-posta ile devam et";

export interface LoginGateModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  compact?: boolean;
  next?: string;
  /** Kapaninca odagin donecegi oge (bkz. `LoginModal.returnFocusRef`). */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * docs/copy.md `auth.modal_title` / `auth.modal_body`, docs/design.md
 * "Giriş modali". `/ara` (search_limit) ve ürün sayfasındaki Kaydet/Alarm
 * eylemleri (save/alert) aynı modalı paylaşır - decision 0002 ve
 * docs/events.md `login_modal_shown.trigger` üçü için de aynı akışı
 * tanımlıyor.
 */
export function LoginGateModal({
  open,
  onClose,
  title = "Sonuçlarını kaydedelim mi?",
  description = "Hesabın yok mu? Ücretsiz kaydol, bu sonuçları senin için saklayalım.",
  compact = false,
  next,
  returnFocusRef,
}: LoginGateModalProps) {
  const [browserNext, setBrowserNext] = useState<string | undefined>(undefined);
  // Arama limiti modali sunucuda da acik gelebilir. Ilk istemci render'i
  // sunucuyla ayni kalir; sorgulu donus yolu hydration'dan sonra okunur.
  useEffect(() => {
    if (open && next === undefined) {
      setBrowserNext(`${window.location.pathname}${window.location.search}`);
    }
  }, [open, next]);
  const resolvedNext = next ?? (open ? browserNext : undefined);
  // Modal `document.body`'ye tasinir: transform'lu bir ata (sohbet giris animasyonu) `position: fixed`
  // ortuyu viewport yerine kendine baglar. Sunucu ve hydration render'i yerinde kalir (uyusmazlik yok).
  const inBrowser = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const modal = (
    <LoginModal
      open={open}
      onClose={onClose}
      compact={compact}
      returnFocusRef={returnFocusRef}
      title={title}
      description={description}
      closeLabel="Kapat"
    >
      <LoginFormClient
        next={resolvedNext}
        compact={compact}
        availability={MODAL_PROVIDERS}
        emailLabel={EMAIL_LABEL}
      />
      <SignupEmailChoice initialChecked={false} inModal />
      <LegalNote />
    </LoginModal>
  );
  return inBrowser && typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
