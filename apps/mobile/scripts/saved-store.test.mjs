import assert from "node:assert/strict";
import test from "node:test";
import { SAVED_CHUNK, SavedStore } from "../src/lib/saved-store.ts";

/** Elle çözülen söz: yarış koşullarını sıraya koymak için. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Sahte ağ ve geri bildirim; her çağrı kaydedilir. */
function setup({ saved = [], read, add, remove } = {}) {
  const log = { reads: [], adds: [], removes: [], events: [] };
  const server = new Set(saved);
  const api = {
    read: (ids) => {
      log.reads.push([...ids]);
      return read ? read(ids) : Promise.resolve(ids.filter((id) => server.has(id)));
    },
    add: (id) => {
      log.adds.push(id);
      if (add) return add(id);
      const created = !server.has(id);
      server.add(id);
      return Promise.resolve(created ? "saved" : "already_exists");
    },
    remove: (id) => {
      log.removes.push(id);
      if (remove) return remove(id);
      server.delete(id);
      return Promise.resolve();
    },
  };
  const hooks = {
    added: () => log.events.push("added"),
    removed: () => log.events.push("removed"),
    signInRequired: () => log.events.push("signin"),
    failed: (title) => log.events.push(`failed:${title}`),
    // Okumayı mikro görevde topla; testler `tick` ile bekler.
    defer: (run) => void Promise.resolve().then(run),
  };
  return { store: new SavedStore(api, hooks), log, server };
}

test("misafir istek yapmaz; kalbe basınca giriş ister", async () => {
  const { store, log } = setup();
  store.watch(1);
  await tick();
  assert.deepEqual(log.reads, []);
  assert.equal(store.state(1), "unknown");
  await store.toggle(1);
  assert.deepEqual(log.events, ["signin"]);
  assert.deepEqual(log.adds, []);
});

test("aynı anda izlenen ürünler tek istekte okunur", async () => {
  const { store, log } = setup({ saved: [2] });
  store.setOwner("user:1");
  store.watch(1);
  store.watch(2);
  store.watch(3);
  await tick();
  assert.deepEqual(log.reads, [[1, 2, 3]]);
  assert.equal(store.state(1), "unsaved");
  assert.equal(store.state(2), "saved");
});

test("parçalı okuma: sınırı aşan kimlikler parçalara bölünür ve hepsi işlenir", async () => {
  const ids = Array.from({ length: SAVED_CHUNK * 2 + 5 }, (_, i) => i + 1);
  const { store, log } = setup({ saved: [1, SAVED_CHUNK + 1, ids.length] });
  store.setOwner("user:1");
  for (const id of ids) store.watch(id);
  await tick();
  assert.deepEqual(
    log.reads.map((chunk) => chunk.length),
    [SAVED_CHUNK, SAVED_CHUNK, 5],
  );
  assert.equal(store.state(1), "saved");
  assert.equal(store.state(SAVED_CHUNK + 1), "saved");
  assert.equal(store.state(ids.length), "saved");
  assert.equal(store.state(2), "unsaved");
});

test("parçalı okuma: ikinci parça başarısız olursa yalnız o parça 'okunamadı' olur", async () => {
  let call = 0;
  const { store } = setup({
    saved: [1],
    read: (chunk) => {
      call += 1;
      return call === 2
        ? Promise.reject(new Error("ağ"))
        : Promise.resolve(chunk.filter((id) => id === 1));
    },
  });
  store.setOwner("user:1");
  for (let id = 1; id <= SAVED_CHUNK + 3; id++) store.watch(id);
  await tick();
  assert.equal(store.state(1), "saved");
  assert.equal(store.state(2), "unsaved");
  assert.equal(store.state(SAVED_CHUNK + 1), "unreadable");
  assert.equal(store.state(SAVED_CHUNK + 3), "unreadable");
});

test("okuma hatası kayıtlı ürünü 'kayıtlı değil' göstermez", async () => {
  const { store } = setup({ saved: [1], read: () => Promise.reject(new Error("ağ")) });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  assert.equal(store.state(1), "unreadable");
  assert.notEqual(store.state(1), "unsaved");
});

test("durum okunamadıysa kalbe basınca önce okunur; okunamazsa hiçbir şey yazılmaz", async () => {
  const { store, log } = setup({ saved: [1], read: () => Promise.reject(new Error("ağ")) });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  await store.toggle(1);
  assert.deepEqual(log.adds, []);
  assert.deepEqual(log.removes, []);
  assert.deepEqual(log.events, ["failed:Kaydedilemedi"]);
  assert.equal(store.state(1), "unreadable");
});

test("okunamayan ama aslında kayıtlı ürün: basış yinelenen kayıt ve ses üretmez", async () => {
  let fail = true;
  const { store, log } = setup({
    saved: [1],
    read: (ids) => (fail ? Promise.reject(new Error("ağ")) : Promise.resolve(ids)),
  });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  fail = false;
  await store.toggle(1);
  assert.equal(store.state(1), "saved");
  assert.deepEqual(log.adds, []);
  assert.deepEqual(log.removes, []);
  assert.deepEqual(log.events, []);
});

test("okunamayan ve gerçekten kayıtlı olmayan ürün: önce okur, sonra ekler", async () => {
  let fail = true;
  const { store, log } = setup({
    read: () => (fail ? Promise.reject(new Error("ağ")) : Promise.resolve([])),
  });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  fail = false;
  await store.toggle(1);
  assert.deepEqual(log.adds, [1]);
  assert.equal(store.state(1), "saved");
  assert.deepEqual(log.events, ["added"]);
});

test("okuma sürerken yapılan değişikliği geç gelen eski yanıt ezmez", async () => {
  const slow = deferred();
  const { store, log } = setup({ read: () => slow.promise });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  // Okuma uçuşta; kullanıcı kütüphaneden kaldırdı (ya da başka ekrandan kaydetti).
  store.mark(1, true);
  slow.resolve([]);
  await tick();
  assert.equal(store.state(1), "saved");
  assert.deepEqual(log.events, []);
});

test("ekle ve kaldır: başarıda durum ve geri bildirim, 'zaten var' sessiz", async () => {
  const { store, log } = setup({ saved: [2] });
  store.setOwner("user:1");
  store.watch(1);
  store.watch(2);
  await tick();
  await store.toggle(1);
  assert.equal(store.state(1), "saved");
  await store.toggle(1);
  assert.equal(store.state(1), "unsaved");
  assert.deepEqual(log.events, ["added", "removed"]);
  // Durum eski okunmuş, sunucuda ise zaten var.
  const racing = setup({ add: () => Promise.resolve("already_exists") });
  racing.store.setOwner("user:1");
  racing.store.watch(5);
  await tick();
  await racing.store.toggle(5);
  assert.equal(racing.store.state(5), "saved");
  assert.deepEqual(racing.log.events, []);
});

test("aynı ürüne üst üste basış tek istek yapar", async () => {
  const gate = deferred();
  const { store, log } = setup({ add: () => gate.promise });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  const first = store.toggle(1);
  const second = store.toggle(1);
  gate.resolve("saved");
  await Promise.all([first, second]);
  assert.deepEqual(log.adds, [1]);
  assert.deepEqual(log.events, ["added"]);
});

test("yazma hatasında durum değişmez ve hata bildirilir", async () => {
  const { store, log } = setup({
    saved: [1],
    remove: () => Promise.reject(new Error("ağ")),
  });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  await store.toggle(1);
  assert.equal(store.state(1), "saved");
  assert.deepEqual(log.events, ["failed:Kaldırılamadı"]);
});

test("oturum izolasyonu: çıkışta durum silinir, başka hesaba geçince eski hesabın kalbi görünmez", async () => {
  const { store } = setup({ saved: [1] });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  assert.equal(store.state(1), "saved");
  store.setOwner(null);
  assert.equal(store.state(1), "unknown");
  store.setOwner("user:2");
  // Yeni hesap için yeniden okunana kadar eski hesabın durumu görünmez.
  assert.equal(store.state(1), "unknown");
});

test("oturum izolasyonu: eski hesabın uçuştaki okuması yeni hesabın durumuna yazılmaz", async () => {
  const slow = deferred();
  let call = 0;
  const { store } = setup({
    read: () => {
      call += 1;
      return call === 1 ? slow.promise : Promise.resolve([]);
    },
  });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  store.setOwner("user:2");
  await tick();
  // Yeni hesap için okuma yapıldı: kayıtlı değil.
  assert.equal(store.state(1), "unsaved");
  // Eski hesabın geç gelen yanıtı ("kayıtlı") yok sayılır.
  slow.resolve([1]);
  await tick();
  assert.equal(store.state(1), "unsaved");
});

test("oturum izolasyonu: eski hesabın uçuştaki kaydı yeni hesapta durum ya da ses üretmez", async () => {
  const gate = deferred();
  const { store, log } = setup({ add: () => gate.promise });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  const pending = store.toggle(1);
  store.setOwner("user:2");
  await tick();
  gate.resolve("saved");
  await pending;
  assert.equal(store.state(1), "unsaved");
  assert.deepEqual(log.events, []);
});

test("oturum değişince ekrandaki ürünler yeni hesap için yeniden okunur", async () => {
  const { store, log } = setup();
  store.setOwner("user:1");
  store.watch(1);
  store.watch(2);
  await tick();
  store.setOwner("user:2");
  await tick();
  assert.deepEqual(log.reads, [
    [1, 2],
    [1, 2],
  ]);
});

test("hesap bilgisi sonradan gelince (pending → kimlik) durum sıfırlanıp yeniden okunur", async () => {
  const { store, log } = setup({ saved: [1] });
  store.setOwner("user:pending");
  store.watch(1);
  await tick();
  store.setOwner("user:7");
  await tick();
  assert.equal(log.reads.length, 2);
  assert.equal(store.state(1), "saved");
});

test("aynı sahip yeniden bildirilirse durum korunur", async () => {
  const { store, log } = setup({ saved: [1] });
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  store.setOwner("user:1");
  assert.equal(store.state(1), "saved");
  assert.equal(log.reads.length, 1);
});

test("dinleyiciler her değişiklikte haber alır ve abonelik iptal edilebilir", async () => {
  const { store } = setup({ saved: [1] });
  let calls = 0;
  const off = store.subscribe(() => {
    calls += 1;
  });
  const before = store.snapshot();
  store.setOwner("user:1");
  store.watch(1);
  await tick();
  assert.ok(calls > 0);
  assert.ok(store.snapshot() > before);
  off();
  const seen = calls;
  store.mark(1, false);
  assert.equal(calls, seen);
});
