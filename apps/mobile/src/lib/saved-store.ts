/**
 * Kartların ve ürün sayfasının ortak kayıt (favori) durumu (karar 0418). Çerçeveden bağımsızdır: ağ ve
 * geri bildirim dışarıdan verilir, böylece yarış, oturum ve parçalı okuma davranışı Node'da sınanır
 * (`scripts/saved-store.test.mjs`). React bağlantısı `saved.tsx`'tedir.
 *
 * Kurallar:
 * - Bir ürün için "kayıtlı değil" ancak sunucu öyle dediğinde gösterilir. Okunamayan durum `unreadable`
 *   kalır; boş kalp yanlış bir bilgi değil, "bilinmiyor" anlamına gelir.
 * - Bilinmeyen durumda kalbe basınca önce o ürün sunucudan okunur; okunamazsa hiçbir şey yazılmaz.
 * - Her okuma ve yazma, başladığı oturuma aittir: oturum değişince gelen yanıt başka hesabın durumuna
 *   yazılmaz ve geri bildirim (ses, haptik) vermez.
 */

/** Tek istekte sorulan en çok ürün; adres kısa kalır (sunucu sınırı 200). */
export const SAVED_CHUNK = 100;

export type SavedState = "saved" | "unsaved" | "unknown" | "unreadable";

export interface SavedApi {
  /** Sorulan kimliklerden kayıtlı olanlar. */
  read(ids: number[]): Promise<number[]>;
  add(productId: number): Promise<"saved" | "already_exists" | string>;
  remove(productId: number): Promise<void>;
}

export interface SavedHooks {
  added(): void;
  removed(): void;
  /** Misafir kalbe bastı. */
  signInRequired(): void;
  /** İşlem yapılamadı; kullanıcıya gösterilir. */
  failed(title: string, error: unknown): void;
  /** Okumayı bir sonraki mikro görevde yapar (aynı anda kaydedilen kartlar tek istekte toplanır). */
  defer(run: () => void): void;
}

export class SavedStore {
  private readonly states = new Map<number, SavedState>();
  /** Ekranda ilgilenilen ürünler; oturum değişince yeniden okunur. */
  private readonly watched = new Set<number>();
  private readonly queue = new Set<number>();
  private readonly busy = new Set<number>();
  /** Okuma sürerken yapılan değişikliği, geç gelen eski yanıt ezmez. */
  private readonly changes = new Map<number, number>();
  private readonly listeners = new Set<() => void>();
  private scheduled = false;
  private session = 0;
  private owner: string | null = null;
  private version = 0;

  private readonly api: SavedApi;
  private readonly hooks: SavedHooks;

  constructor(api: SavedApi, hooks: SavedHooks) {
    this.api = api;
    this.hooks = hooks;
  }

  /** `useSyncExternalStore` için: her değişiklikte artar. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  state(productId: number): SavedState {
    return this.states.get(productId) ?? "unknown";
  }

  /**
   * Oturum sahibi değişti (`null`: misafir). Eski oturumun durumu ve uçuştaki yanıtları atılır; ekrandaki
   * ürünler yeni oturum için yeniden okunur.
   */
  setOwner(owner: string | null): void {
    if (owner === this.owner) return;
    this.owner = owner;
    this.session += 1;
    this.states.clear();
    this.queue.clear();
    this.changes.clear();
    this.busy.clear();
    this.scheduled = false;
    this.emit();
    if (owner === null) return;
    for (const id of this.watched) this.queue.add(id);
    this.schedule();
  }

  /** Bir ürün ekranda: durumu okunur (misafirde istek yapılmaz). */
  watch(productId: number): void {
    this.watched.add(productId);
    if (this.owner === null) return;
    this.queue.add(productId);
    this.schedule();
  }

  /** Kütüphane gibi sunucu yanıtından bilinen durumu işler. */
  mark = (productId: number, saved: boolean): void => {
    this.set(productId, saved ? "saved" : "unsaved");
  };

  async toggle(productId: number): Promise<void> {
    if (this.owner === null) {
      this.hooks.signInRequired();
      return;
    }
    if (this.busy.has(productId)) return;
    const owner = this.session;
    this.busy.add(productId);
    try {
      let current = this.state(productId);
      if (current !== "saved" && current !== "unsaved") {
        // Durum bilinmiyor: tahminle yazma; önce sunucudan öğren. Okunamazsa hiçbir şey değişmez.
        const found = await this.api.read([productId]).catch((error: unknown) => {
          if (owner === this.session) this.hooks.failed("Kaydedilemedi", error);
          return null;
        });
        if (found === null || owner !== this.session) return;
        current = found.includes(productId) ? "saved" : "unsaved";
        this.set(productId, current);
        // Kullanıcı boş kalp görüp kaydetmek istedi; zaten kayıtlıysa yapılacak bir şey kalmadı.
        if (current === "saved") return;
      }
      if (current === "saved") {
        await this.api.remove(productId);
        if (owner !== this.session) return;
        this.set(productId, "unsaved");
        this.hooks.removed();
      } else {
        const status = await this.api.add(productId);
        if (owner !== this.session) return;
        this.set(productId, "saved");
        if (status === "saved") this.hooks.added();
      }
    } catch (error) {
      if (owner === this.session) {
        this.hooks.failed(
          this.state(productId) === "saved" ? "Kaldırılamadı" : "Kaydedilemedi",
          error,
        );
      }
    } finally {
      if (owner === this.session) this.busy.delete(productId);
    }
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    this.hooks.defer(() => void this.flush());
  }

  private async flush(): Promise<void> {
    this.scheduled = false;
    const ids = [...this.queue];
    this.queue.clear();
    const owner = this.session;
    for (let start = 0; start < ids.length; start += SAVED_CHUNK) {
      const chunk = ids.slice(start, start + SAVED_CHUNK);
      const before = new Map(chunk.map((id) => [id, this.changes.get(id)]));
      let found: Set<number> | null = null;
      try {
        found = new Set(await this.api.read(chunk));
      } catch {
        found = null;
      }
      if (owner !== this.session) return;
      for (const id of chunk) {
        if (this.changes.get(id) !== before.get(id)) continue;
        // Okunamayan ürün "kayıtlı değil" sayılmaz; bir sonraki odakta yeniden denenir.
        this.states.set(id, found === null ? "unreadable" : found.has(id) ? "saved" : "unsaved");
      }
      this.emit();
    }
  }

  private set(productId: number, state: SavedState): void {
    this.changes.set(productId, (this.changes.get(productId) ?? 0) + 1);
    this.states.set(productId, state);
    this.emit();
  }

  private emit(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
