/**
 * İstek gövdesini ÜST SINIRLA okur: sınır aşılınca akışı keser (belleğe sınırsız yığmaz).
 * `Content-Length` yoksa ya da yalan söylüyorsa da çalışır. Aşımda `null` döner.
 */
export async function readBodyLimited(request: Request, maxBytes: number): Promise<Buffer | null> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      // Kalan akış okunmaz; iptal hatası aşım yanıtını bozmasın.
      reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}
