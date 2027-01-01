import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { api, errorText } from "./api";

/** Ekran odağa gelince okur; eski veri yenisi gelene kadar ekranda kalır. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Adres değişince (örn. boyut seçimi) geç gelen eski yanıt yenisinin üstüne yazılmaz.
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    latest.current += 1;
    const call = latest.current;
    setLoading(true);
    try {
      const next = await api<T>(path);
      if (call !== latest.current) return;
      setData(next);
      setError(null);
    } catch (caught) {
      if (call === latest.current) setError(errorText(caught));
    } finally {
      if (call === latest.current) setLoading(false);
    }
  }, [path]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, loading, reload };
}
