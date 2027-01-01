/**
 * Dışarıdan gelen bağlantı sohbet başlatamaz (karar 0387): `manicepte://chat/guest?q=` dokunmadan
 * arama ve girişliyken model turu açıyordu. Uygulama içi geçişler buradan geçmez.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return /(^|\/)chat(\/|\?|$)/.test(path.replace(/^[a-z]+:\/\//i, "")) ? "/" : path;
}
