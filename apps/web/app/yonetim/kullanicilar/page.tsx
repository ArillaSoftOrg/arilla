import { listUsers, parseUserListFilters, parseUserListSort } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import { PageHeader } from "../admin-ui.tsx";
import { SearchFormClient } from "./search-form-client.tsx";
import {
  LIST_QUERY_KEYS,
  type ListSearchParams,
  single,
  UserListSection,
} from "./user-list-section.tsx";

/**
 * Kullanıcı arama (Faz 6). Yalnızca yönetici. Ad ve e-postada kısmi arama,
 * hesap kimliğinde tam eşleşme; sonuçlar sınırlı ve sayfalı (core
 * `searchUsers`). Rol düzenleme, hesap silme ve kimliğe bürünme YOK
 * (docs/decisions/0039). Her arama ve görüntüleme denetim kaydına yazılır.
 *
 * Karar 0049 §1b: kontrollü özet liste (maskeli e-posta, enum/tarih
 * filtreleri, keyset sayfalama, toplam sayım yok). Görüntüleme `users.list`
 * olarak denetime yazılır; filtre değerleri yazılmaz.
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams?: Promise<ListSearchParams>;
} = {}) {
  const { actor } = await requireCapability("users.read");
  const params = (await searchParams) ?? {};
  const db = getDatabase();
  const list = await listUsers(db, actor, {
    sort: parseUserListSort(single(params[LIST_QUERY_KEYS.sort])),
    cursor: single(params[LIST_QUERY_KEYS.cursor]) ?? null,
    filters: parseUserListFilters({
      provider: single(params[LIST_QUERY_KEYS.provider]),
      role: single(params[LIST_QUERY_KEYS.role]),
      analytics: single(params[LIST_QUERY_KEYS.analytics]),
      createdFrom: single(params[LIST_QUERY_KEYS.createdFrom]),
      createdTo: single(params[LIST_QUERY_KEYS.createdTo]),
      lastActiveFrom: single(params[LIST_QUERY_KEYS.lastActiveFrom]),
      lastActiveTo: single(params[LIST_QUERY_KEYS.lastActiveTo]),
    }),
  });

  return (
    <div className={styles.page}>
      <PageHeader
        title="Kullanıcılar"
        description="E-posta maskelidir. Arama ve görüntüleme denetim kaydına yazılır; aranan değer yazılmaz."
      />
      <UserListSection page={list} search={<SearchFormClient />} />
    </div>
  );
}
