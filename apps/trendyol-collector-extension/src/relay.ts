/**
 * Icerik betigi (ManiCepte tek toplama merkezi /yonetim/katalog/toplama*, karar 0230; 0.4.0 oncesi
 * yalniz /trendyol yolu): eklenti
 * deposundaki yakalamalari ayni pencereye `postMessage` ile iletir. Gonderimi sayfa yapar
 * (ayni koken + yonetici oturumu); bu betik ag istegi atmaz.
 */
import {
  ackCaptures,
  parseToExtensionMessage,
  RELAY_CHANNEL,
  type ToPageMessage,
} from "@arilla/core/catalog-collection-trendyol-relay";
import { ARMED_KEY, armedRunId, FINISH_KEY, NAV_KEY, QUEUE_KEY, readQueue } from "./storage.ts";

function post(message: ToPageMessage): void {
  window.postMessage(message, window.location.origin);
}

async function pushQueue(): Promise<void> {
  const pages = await readQueue();
  if (pages.length > 0) post({ channel: RELAY_CHANNEL, type: "pages", pages: pages.slice(0, 200) });
}

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const msg = parseToExtensionMessage(event.data);
  if (!msg) return;
  void (async () => {
    if (msg.type === "arm") {
      await chrome.storage.local.set({ [ARMED_KEY]: msg.runId });
      await pushQueue();
    } else if (msg.type === "ping") {
      // Sayfa dinleyicisini yeni kurdu: eklentinin varligini ve surumunu yeniden bildir.
      post({
        channel: RELAY_CHANNEL,
        type: "hello",
        version: chrome.runtime.getManifest().version,
      });
    } else if (msg.type === "disarm") {
      // Kosu kapandi: bekleyen yakalamalar baska kosuya karismasin diye silinir.
      await chrome.storage.local.remove([ARMED_KEY, QUEUE_KEY]);
    } else if (msg.type === "navigate") {
      // Zamanlanmis koşu (karar 0221): adresi arka plan zamanlayicisi acar; yalniz silahli kosu.
      if ((await armedRunId()) !== msg.runId) return;
      await chrome.storage.local.set({
        [NAV_KEY]: { runId: msg.runId, url: msg.url, at: Date.now() },
      });
    } else if (msg.type === "finish") {
      await chrome.storage.local.set({ [FINISH_KEY]: Date.now() });
    } else if (msg.type === "ack") {
      await chrome.storage.local.set({
        [QUEUE_KEY]: ackCaptures(await readQueue(), msg.captureIds),
      });
    }
  })();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && QUEUE_KEY in changes) void pushQueue();
});

// `document_idle` anında yönetim sayfası (React) henüz hydrate olmamış olabilir; tek "hello"
// kaçarsa sayfa eklentiyi "bulunamadı" sanar. Sayfa `hello`'yu idempotent işler (sürüm yazar,
// açık koşu varsa aynı runId ile yeniden silahlar), bu yüzden ilk saniyelerde birkaç kez tekrarlanır.
const HELLO_RETRY_MS = [0, 500, 1500, 3000, 6000];
for (const delay of HELLO_RETRY_MS) {
  window.setTimeout(
    () =>
      post({
        channel: RELAY_CHANNEL,
        type: "hello",
        version: chrome.runtime.getManifest().version,
      }),
    delay,
  );
}
