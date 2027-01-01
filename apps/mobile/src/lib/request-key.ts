/**
 * İstek anahtarı taslakla yaşar: aynı içerik tekrar denenirse aynı anahtar gider (ikinci mesaj açılmaz);
 * içerik değiştiyse yeni anahtar üretilir (düzenlenen mesaj "tekrar" sayılıp kaybolmaz).
 */
export function requestKeys(create: () => string) {
  let last: { content: string; key: string } | null = null;
  return {
    for(content: unknown): string {
      const text = JSON.stringify(content);
      if (last?.content !== text) last = { content: text, key: create() };
      return last.key;
    },
    /** Gönderim kabul edildi: aynı metin yeniden yazılırsa yeni mesajdır. */
    reset() {
      last = null;
    },
  };
}
