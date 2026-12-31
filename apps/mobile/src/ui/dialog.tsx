import { useEffect, useState } from "react";
import { Button, Sheet, T } from "./base";

/**
 * Android'in yerel uyarı kutusu düğmeleri büyük harfe çevirir ve Türkçede i/İ bozulur
 * ("HESABI SIL"). Bu yüzden onay ve bilgi kutuları uygulamanın kendi sayfasıdır.
 */
export interface DialogAction {
  text: string;
  destructive?: boolean;
  /** Vurgusuz eylem (ör. oturum kapatma). */
  neutral?: boolean;
  onPress?: () => void;
}

interface Dialog {
  title: string;
  message?: string;
  actions: DialogAction[];
}

let present: (dialog: Dialog) => void = () => {};

export function showDialog(title: string, message?: string, actions?: DialogAction[]): void {
  present({ title, message, actions: actions ?? [{ text: "Tamam" }] });
}

export function DialogHost() {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  useEffect(() => {
    present = setDialog;
  }, []);
  return (
    <Sheet visible={dialog !== null} onClose={() => setDialog(null)} title={dialog?.title ?? ""}>
      {dialog?.message ? <T>{dialog.message}</T> : null}
      {dialog?.actions.map((action, index) => (
        <Button
          key={action.text}
          label={action.text}
          kind={
            action.destructive ? "danger" : action.neutral || index === 0 ? "secondary" : "primary"
          }
          onPress={() => {
            setDialog(null);
            action.onPress?.();
          }}
        />
      ))}
    </Sheet>
  );
}
