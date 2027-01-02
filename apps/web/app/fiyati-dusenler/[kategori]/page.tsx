import {
  FOREIGN_SCOPE,
  getPriceDropList,
  isAliExpressImageVariantsEnabled,
  PRICE_DROP_SORTS,
  type PriceDropFacet,
  type PriceDropSort,
  priceDropScope,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Button, EmptyState } from "@arilla/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SavedProductsProvider } from "../../favorites/saved-products.tsx";
import { requireProductAccess } from "../../lib/dal.ts";
import actions from "../../public-actions.module.css";
import { SITE_BRAND } from "../../site-config.ts";
import { AppliedFilterForm } from "../applied-filter-form.tsx";
import { DropCard } from "../cards.tsx";
import { PRICE_DROP_COPY } from "../copy.ts";
import styles from "../page.module.css";

const DROP_STEPS = [15, 25, 40, 60];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ kategori: string }>;
}): Promise<Metadata> {
  const scope = priceDropScope((await params).kategori);
  if (!scope) return {};
  return {
    title: `${scope.label} – ${PRICE_DROP_COPY.title} – ${SITE_BRAND}`,
    description: PRICE_DROP_COPY.description,
    alternates: { canonical: `/fiyati-dusenler/${scope.key}` },
  };
}

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Whole positive number from the address, or nothing. */
function whole(value: string | undefined): number | undefined {
  return value && /^\d{1,9}$/.test(value) && Number(value) > 0 ? Number(value) : undefined;
}

function Select({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: number | undefined;
  options: readonly PriceDropFacet[];
}) {
  // A value the list does not offer shows as "Tümü", so it is not marked as applied.
  const applied = options.some((option) => option.id === value) ? value : undefined;
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select data-control="" name={name} defaultValue={value ?? ""} data-applied={applied}>
        <option value="">{PRICE_DROP_COPY.all}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name} ({option.count})
          </option>
        ))}
      </select>
    </label>
  );
}

export default async function PriceDropCategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ kategori: string }>;
  searchParams: SearchParams;
}) {
  const user = await requireProductAccess();
  const scope = priceDropScope((await params).kategori);
  if (!scope) notFound();
  const query = await searchParams;
  const sortValue = single(query.sirala);
  const sort: PriceDropSort = PRICE_DROP_SORTS.find((option) => option === sortValue) ?? "dusus";
  const minTyped = whole(single(query.en_az));
  const maxTyped = whole(single(query.en_cok));
  const brandId = whole(single(query.marka));
  const merchantId = whole(single(query.magaza));
  const minDropPercent = whole(single(query.dusus));

  const list = await getPriceDropList(getDatabase(), {
    scope: scope.key,
    brandId,
    merchantId,
    minPrice: minTyped === undefined ? undefined : minTyped * 100,
    maxPrice: maxTyped === undefined ? undefined : maxTyped * 100,
    minDropPercent,
    sort,
    page: whole(single(query.sayfa)),
  });
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const unit = scope.key === FOREIGN_SCOPE.key ? "USD" : "TL";
  const path = `/fiyati-dusenler/${scope.key}`;
  const pageHref = (page: number) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      const text = single(value);
      if (text && key !== "sayfa") next.set(key, text);
    }
    next.set("sayfa", String(page));
    return `${path}?${next}`;
  };

  return (
    <div className={styles.page}>
      <header className={styles.intro}>
        <a href="/fiyati-dusenler" className={styles.viewAll}>
          ← {PRICE_DROP_COPY.back}
        </a>
        <h1 className={styles.title}>{scope.label}</h1>
        {list.summary ? (
          <p className={styles.lead}>
            {PRICE_DROP_COPY.count(list.summary.count)} ·{" "}
            {PRICE_DROP_COPY.stats(list.summary.averagePercent, list.summary.maxPercent)}
          </p>
        ) : null}
        {scope.key === FOREIGN_SCOPE.key ? (
          <p className={styles.stats}>{PRICE_DROP_COPY.foreignNote}</p>
        ) : null}
      </header>

      <AppliedFilterForm
        method="get"
        action={path}
        className={styles.filters}
        aria-label={PRICE_DROP_COPY.filtersLabel}
      >
        <Select name="marka" label={PRICE_DROP_COPY.brand} value={brandId} options={list.brands} />
        <Select
          name="magaza"
          label={PRICE_DROP_COPY.merchant}
          value={merchantId}
          options={list.merchants}
        />
        <label className={styles.field}>
          <span>{PRICE_DROP_COPY.minPrice(unit)}</span>
          <input
            data-control=""
            name="en_az"
            type="number"
            min="1"
            inputMode="numeric"
            defaultValue={minTyped}
            data-applied={minTyped}
          />
        </label>
        <label className={styles.field}>
          <span>{PRICE_DROP_COPY.maxPrice(unit)}</span>
          <input
            data-control=""
            name="en_cok"
            type="number"
            min="1"
            inputMode="numeric"
            defaultValue={maxTyped}
            data-applied={maxTyped}
          />
        </label>
        <label className={styles.field}>
          <span>{PRICE_DROP_COPY.minDrop}</span>
          <select
            data-control=""
            name="dusus"
            defaultValue={minDropPercent ?? ""}
            data-applied={DROP_STEPS.find((step) => step === minDropPercent)}
          >
            <option value="">{PRICE_DROP_COPY.all}</option>
            {DROP_STEPS.map((step) => (
              <option key={step} value={step}>
                {PRICE_DROP_COPY.atLeast(step)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>{PRICE_DROP_COPY.sort}</span>
          <select
            data-control=""
            name="sirala"
            defaultValue={sort}
            data-applied={sort === "dusus" ? undefined : sort}
          >
            {PRICE_DROP_SORTS.map((option) => (
              <option key={option} value={option}>
                {PRICE_DROP_COPY.sortOptions[option]}
              </option>
            ))}
          </select>
        </label>
        <Button shape="pill" type="submit" variant="accent">
          {PRICE_DROP_COPY.apply}
        </Button>
      </AppliedFilterForm>

      {list.items.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={list.summary ? PRICE_DROP_COPY.noMatchTitle : PRICE_DROP_COPY.emptyTitle}
          description={PRICE_DROP_COPY.emptyBody}
          action={
            <a href={path} className={actions.secondary}>
              {PRICE_DROP_COPY.clear}
            </a>
          }
        />
      ) : (
        <SavedProductsProvider signedIn={Boolean(user)}>
          <ul className={styles.grid}>
            {list.items.map((item) => (
              <li key={item.productId}>
                <DropCard item={item} aliexpressVariants={aliexpressVariants} />
              </li>
            ))}
          </ul>
        </SavedProductsProvider>
      )}

      {list.pageCount > 1 ? (
        <nav className={styles.pages} aria-label={PRICE_DROP_COPY.page(list.page, list.pageCount)}>
          {list.page > 1 ? (
            <a href={pageHref(list.page - 1)}>{PRICE_DROP_COPY.previousPage}</a>
          ) : null}
          <span>{PRICE_DROP_COPY.page(list.page, list.pageCount)}</span>
          {list.page < list.pageCount ? (
            <a href={pageHref(list.page + 1)}>{PRICE_DROP_COPY.nextPage}</a>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
