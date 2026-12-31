import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { api } from "../lib/api";
import { Button, T } from "./base";
import { Markdown } from "./markdown";
import { ThinkingRow } from "./thinking";

const POLL_MS = 1000;
const RETRY_MS = 4000;
const GIVE_UP_MS = 10 * 60_000;

interface Event {
  kind: string;
  payload: Record<string, unknown>;
}

const value = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Süren araştırma (web `ResearchLive`, karar 0348): ölçütler, aramalar, okunan kaynaklar ve
 * doğrulanan bölümler; bitince sohbet yeniden okunur. Metinler web ile aynıdır.
 */
export function ResearchLive({
  chatId,
  seq,
  onDone,
}: {
  chatId: string;
  seq: number;
  onDone: () => void;
}) {
  const [events, setEvents] = useState<Event[]>([]);
  const [offline, setOffline] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const path = `chats/${chatId}/research?seq=${seq}`;

  useEffect(() => {
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const poll = async () => {
      const body = await api<{ status: string; events?: Event[] }>(path).catch(() => null);
      if (stopped) return;
      failures = body ? 0 : failures + 1;
      setOffline(failures >= 3);
      if (body) {
        setEvents(body.events ?? []);
        if (body.status !== "queued" && body.status !== "running") return done.current();
      }
      if (Date.now() - started < GIVE_UP_MS) timer = setTimeout(poll, body ? POLL_MS : RETRY_MS);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [path]);

  const plan = events.find((e) => e.kind === "plan");
  const criteria = Array.isArray(plan?.payload.criteria) ? plan.payload.criteria.join(", ") : "";
  const queries = events.flatMap((e) => (e.kind === "query" ? [value(e.payload.query)] : []));
  const domains = [
    ...new Set(events.flatMap((e) => (e.kind === "source_read" ? [value(e.payload.domain)] : []))),
  ];
  const texts = events.flatMap((e) => (e.kind === "text" ? [value(e.payload.text)] : []));
  return (
    <View style={styles.root}>
      {texts.length > 0 ? (
        texts.map((text) => <Markdown key={text} source={text} />)
      ) : (
        <>
          {criteria ? (
            <T variant="small" tone="muted">
              Bakacaklarım: {criteria}
            </T>
          ) : null}
          {queries.length > 0 ? (
            <View>
              <T variant="small" tone="muted">
                {queries.length} arama yaptım
              </T>
              {queries.map((query) => (
                <T key={query} variant="small" tone="secondary">
                  {query}
                </T>
              ))}
            </View>
          ) : null}
          {domains.length > 0 ? (
            <View>
              <T variant="small" tone="muted">
                {domains.length} kaynak okudum
              </T>
              <T variant="small" tone="secondary">
                {domains.join(" · ")}
              </T>
            </View>
          ) : null}
        </>
      )}
      <ThinkingRow label={plan || texts.length > 0 ? "Araştırıyorum" : "Sorunu inceliyorum."} />
      {offline ? (
        <T variant="small" tone="muted">
          Bağlantıda sorun var, yeniden deniyorum.
        </T>
      ) : null}
      <Button
        label="Araştırmayı durdur"
        kind="secondary"
        style={styles.stop}
        onPress={() => void api(path, { method: "DELETE" }).then(() => done.current())}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  stop: { alignSelf: "flex-start" },
});
