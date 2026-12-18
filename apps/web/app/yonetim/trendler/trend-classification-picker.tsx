"use client";

import styles from "../admin.module.css";
import {
  type ClassificationValue,
  legacyCategoryPreview,
  normalizeSelection,
  selectableTerms,
  type TermView,
} from "./classification-ui.ts";

/**
 * Ana kategori (tek, isteğe bağlı), ikincil kategoriler (çoklu, sınırsız) ve temalar (çoklu).
 * Gizli terim yalnız zaten atanmışsa görünür (işaretli, kaldırılabilir); yeni gizli atama yok.
 */
export function TrendClassificationPicker({
  terms,
  value,
  assignedIds,
  onChange,
  onThemeToggled,
  legacyCategoryLabel,
}: {
  terms: readonly TermView[];
  value: ClassificationValue;
  assignedIds: ReadonlySet<number>;
  onChange: (next: ClassificationValue) => void;
  /** Tema elle açılıp kapandığında (Sezonluk önerisinin "bilinçli kaldırma" takibi için). */
  onThemeToggled?: (termId: number, selected: boolean) => void;
  legacyCategoryLabel: (category: string) => string;
}) {
  const categories = selectableTerms(terms, "category", assignedIds);
  const themes = selectableTerms(terms, "theme", assignedIds);
  const set = (next: ClassificationValue) => onChange(normalizeSelection(next, terms));
  const mark = (term: TermView) => (term.isVisible ? term.label : `${term.label} (gizli)`);

  return (
    <div className={styles.formGrid} data-testid="classification-picker">
      <label>
        <span className={styles.meta}>Ana kategori (isteğe bağlı)</span>
        <select
          name="primary"
          value={value.primaryTermId ?? ""}
          onChange={(event) =>
            set({
              ...value,
              primaryTermId: event.target.value ? Number(event.target.value) : null,
            })
          }
        >
          <option value="">Ana kategori yok</option>
          {categories.map((term) => (
            <option key={term.id} value={term.id}>
              {mark(term)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className={styles.formGrid}>
        <legend className={styles.filterLabel}>İkincil kategoriler (sınır yok)</legend>
        <div className={styles.row}>
          {categories
            .filter((term) => term.id !== value.primaryTermId)
            .map((term) => (
              <label key={term.id} className={styles.choice}>
                <input
                  type="checkbox"
                  name="secondary"
                  value={term.id}
                  checked={value.secondaryTermIds.includes(term.id)}
                  onChange={(event) =>
                    set({
                      ...value,
                      secondaryTermIds: event.target.checked
                        ? [...value.secondaryTermIds, term.id]
                        : value.secondaryTermIds.filter((id) => id !== term.id),
                    })
                  }
                />
                {mark(term)}
              </label>
            ))}
        </div>
      </fieldset>
      <fieldset className={styles.formGrid}>
        <legend className={styles.filterLabel}>Temalar</legend>
        <div className={styles.row}>
          {themes.map((term) => (
            <label key={term.id} className={styles.choice}>
              <input
                type="checkbox"
                name="theme"
                value={term.id}
                checked={value.themeTermIds.includes(term.id)}
                onChange={(event) => {
                  onThemeToggled?.(term.id, event.target.checked);
                  set({
                    ...value,
                    themeTermIds: event.target.checked
                      ? [...value.themeTermIds, term.id]
                      : value.themeTermIds.filter((id) => id !== term.id),
                  });
                }}
              />
              {mark(term)}
            </label>
          ))}
        </div>
      </fieldset>
      <p className={styles.meta} data-testid="legacy-preview">
        {`Eski kategori alanı bu seçimlerden otomatik türetilir (doğrudan düzenlenmez): ${legacyCategoryLabel(legacyCategoryPreview(value, terms))}.`}
      </p>
    </div>
  );
}
