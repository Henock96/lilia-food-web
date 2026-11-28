import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Bike, Wallet } from 'lucide-react';
import { RestaurantCardSkeleton } from '@/components/ui';
import { VendorGrid, VENDOR_GRID_CLASSNAME } from '@/components/restaurants/vendor-grid';
import { VendorsLoadError } from '@/components/restaurants/vendors-load-error';
import { CatalogueControls } from '@/components/restaurants/catalogue-controls';
import { CataloguePagination } from '@/components/restaurants/catalogue-pagination';
import { TrackEmptyFilter } from '@/components/restaurants/track-empty-filter';
import { getAllVendors, getVendorFacets, getVendorPage, type Loaded } from '@/lib/vendors';
import {
  CATALOGUE_PAGE_SIZE,
  VENDOR_TYPE_PLURAL,
  availableTypeFilters,
  catalogueHref,
  matchesVendorQuery,
  paginate,
  parseCatalogueParams,
  vendorCountLabel,
  type CatalogueParams,
} from '@/lib/vendor-catalog';
import type { Restaurant } from '@lilia/types';

export const metadata: Metadata = {
  title: 'Vendeurs à Brazzaville',
  description:
    'Restaurants, cuisines maison et boutiques de boissons à Brazzaville : filtre par univers ou par ouverture, consulte les cartes et commande en ligne.',
  alternates: { canonical: '/restaurants' },
};

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Catalogue complet des vendeurs.
 *
 * ## Avant
 *
 * `GET /vendors?limit=50`, puis filtres, recherche et décompte **en mémoire**
 * sur ces 50 : au 51ᵉ vendeur, il disparaissait du catalogue et des filtres,
 * sans message.
 *
 * ## Maintenant
 *
 * - **Sans recherche texte** : une vraie page serveur
 *   (`/vendors?page=N&limit=24&vendorType=…&isOpen=true`). Les filtres sont
 *   ceux du serveur, la pagination aussi ; `meta.total` donne le décompte.
 * - **Avec recherche texte** : `/vendors` n'a pas de paramètre de recherche.
 *   On lit alors tout le catalogue filtré par le serveur (pages de 100,
 *   borné), on cherche, puis on pagine **côté serveur** : seules les 24 cartes
 *   de la page partent au navigateur. Une page de lecture en échec fait
 *   échouer l'ensemble — jamais un résultat partiel présenté comme complet.
 *
 * Tous les filtres vivent dans l'URL (`?q=`, `?vendorType=`, `?ouvert=1`,
 * `?page=`) : partageables, rechargeables, compatibles avec le retour arrière.
 */
export default function RestaurantsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <div className="min-h-screen bg-[#faf7f2]">
      <div className="mx-auto max-w-7xl px-4 pt-8 pb-16 sm:px-6 lg:px-8 lg:pt-12">
        <Suspense fallback={<CatalogueFallback />}>
          <Catalogue searchParams={searchParams} />
        </Suspense>
        <section className="border-tomato-100 bg-tomato-50 mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 sm:p-6">
          <div>
            <h2 className="font-display text-ink-900 text-xl font-extrabold">
              Tu as un restaurant ou une cuisine ?
            </h2>
            <p className="text-ink-700 mt-1 text-sm">
              Rejoins Lilia Food pour recevoir des commandes à Brazzaville.
            </p>
          </div>
          <Link
            href="/devenir-vendeur"
            className="bg-tomato-600 hover:bg-tomato-700 inline-flex min-h-11 items-center rounded-full px-5 text-sm font-bold text-white"
          >
            Devenir vendeur
          </Link>
        </section>
      </div>
    </div>
  );
}

interface CatalogueResult {
  vendors: Restaurant[];
  total: number;
  totalPages: number;
}

async function loadCatalogue(params: CatalogueParams): Promise<Loaded<CatalogueResult>> {
  const filter = { vendorType: params.vendorType, isOpen: params.openOnly || undefined };

  if (!params.q && !params.sort) {
    const result = await getVendorPage({
      ...filter,
      page: params.page,
      limit: CATALOGUE_PAGE_SIZE,
    });
    if (result.status === 'error') return result;
    const { vendors, meta } = result.value;
    return { status: 'ok', value: { vendors, total: meta.total, totalPages: meta.totalPages } };
  }

  const all = await getAllVendors(filter);
  if (all.status === 'error') return all;
  const matches = all.value.vendors.filter((v) => matchesVendorQuery(v, params.q));
  if (params.sort === 'nom') {
    matches.sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || a.nom.localeCompare(b.nom, 'fr'));
  }
  const { items, totalPages } = paginate(matches, params.page, CATALOGUE_PAGE_SIZE);
  return { status: 'ok', value: { vendors: items, total: matches.length, totalPages } };
}

async function Catalogue({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = parseCatalogueParams(await searchParams);
  const [facets, result] = await Promise.all([getVendorFacets(), loadCatalogue(params)]);

  const typeFilters = facets.status === 'ok' ? availableTypeFilters(facets.value) : [];
  // Le filtre courant reste proposé même si son compteur est tombé à zéro
  // entre-temps : sinon on ne pourrait plus le désélectionner.
  if (params.vendorType && !typeFilters.some((f) => f.type === params.vendorType)) {
    typeFilters.push({
      type: params.vendorType,
      label: VENDOR_TYPE_PLURAL[params.vendorType],
      count: 0,
    });
  }
  const hasFilter = Boolean(params.q || params.vendorType || params.openOnly);

  return (
    <>
      <CatalogueControls
        params={params}
        typeFilters={typeFilters}
        openCount={facets.status === 'ok' ? facets.value.open : null}
        summary={
          facets.status === 'ok'
            ? vendorCountLabel(facets.value.total, facets.value.open)
            : 'Restaurants, cuisines maison et boutiques de Brazzaville.'
        }
      />
      <ul
        className="border-ink-100 text-ink-700 mt-5 flex flex-wrap gap-x-6 gap-y-2 rounded-xl border bg-white px-4 py-3 text-sm"
        aria-label="Services proposés"
      >
        <li className="flex items-center gap-2">
          <Bike className="text-tomato-700 size-4" aria-hidden /> Livraison ou retrait selon le
          vendeur
        </li>
        <li className="flex items-center gap-2">
          <Wallet className="text-tomato-700 size-4" aria-hidden /> Paiement par MTN MoMo ou Airtel
          Money
        </li>
      </ul>

      <div className="mt-6" id="resultats">
        {result.status === 'error' ? (
          <VendorsLoadError />
        ) : result.value.total === 0 ? (
          <EmptyResult params={params} hasFilter={hasFilter} />
        ) : result.value.vendors.length === 0 ? (
          <div className="border-ink-100 rounded-2xl border bg-white p-6">
            <p className="text-ink-900 font-semibold">Cette page n’existe plus.</p>
            <Link
              href={catalogueHref(params, { page: 1 })}
              className="text-tomato-700 mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
            >
              Revenir à la première page
            </Link>
          </div>
        ) : (
          <>
            {hasFilter && (
              <p className="text-ink-500 mb-4 text-sm" role="status">
                {result.value.total} résultat{result.value.total > 1 ? 's' : ''}
              </p>
            )}
            <CatalogueVendorGroups vendors={result.value.vendors} />
            <CataloguePagination
              params={params}
              page={params.page}
              totalPages={result.value.totalPages}
            />
          </>
        )}
      </div>
    </>
  );
}

function CatalogueVendorGroups({ vendors }: { vendors: Restaurant[] }) {
  const groups = [
    { title: 'Ouverts maintenant', vendors: vendors.filter((vendor) => vendor.isOpen), open: true },
    {
      title: 'Fermés pour l’instant',
      vendors: vendors.filter((vendor) => !vendor.isOpen),
      open: false,
    },
  ].filter((group) => group.vendors.length > 0);

  return (
    <div className="space-y-8">
      {groups.map((group, index) => (
        <section key={group.title} aria-label={group.title}>
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="font-display text-ink-900 flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
              <span
                aria-hidden
                className={
                  group.open ? 'bg-success size-2 rounded-full' : 'bg-ink-300 size-2 rounded-full'
                }
              />
              {group.title}
            </h2>
            <span className="text-ink-500 text-sm">{group.vendors.length} sur cette page</span>
          </div>
          <VendorGrid vendors={group.vendors} priorityCount={index === 0 ? 2 : 0} />
        </section>
      ))}
    </div>
  );
}

function emptyMessage(params: CatalogueParams): string {
  const among = params.openOnly ? ' parmi les vendeurs ouverts' : '';
  if (params.q) return `Aucun vendeur ne correspond à « ${params.q} »${among}.`;
  if (params.vendorType) return `Aucun vendeur dans cet univers${among}.`;
  return 'Aucun vendeur n’est ouvert en ce moment.';
}

function EmptyResult({ params, hasFilter }: { params: CatalogueParams; hasFilter: boolean }) {
  if (!hasFilter) {
    return (
      <div className="border-ink-100 rounded-2xl border bg-white p-6">
        <p className="text-ink-900 font-semibold">Aucun vendeur disponible pour le moment.</p>
        <p className="text-ink-500 mt-1 text-sm">Les premières boutiques arrivent bientôt.</p>
      </div>
    );
  }
  return (
    <div className="border-ink-100 rounded-2xl border bg-white p-6">
      <TrackEmptyFilter vendorType={params.vendorType} hasSearch={Boolean(params.q)} />
      <p className="text-ink-900 font-semibold">{emptyMessage(params)}</p>
      <p className="text-ink-500 mt-1 text-sm">
        {params.openOnly
          ? 'Beaucoup de vendeurs ouvrent plus tard dans la journée.'
          : 'Essaie un autre mot ou un autre univers.'}
      </p>
      <Link
        href="/restaurants"
        className="text-tomato-700 mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
      >
        Voir tous les vendeurs
      </Link>
    </div>
  );
}

/** Reprend la structure de `Catalogue` — pas de décalage visuel à l'arrivée. */
function CatalogueFallback() {
  return (
    <>
      <h1 className="font-display text-ink-900 text-3xl font-extrabold tracking-tight sm:text-5xl">
        Tous les vendeurs à Brazzaville
      </h1>
      <p className="text-ink-500 mt-2 text-sm">
        Restaurants, cuisines maison et boutiques de Brazzaville.
      </p>
      <div className="mt-5 space-y-3" aria-hidden>
        <div className="skeleton h-12 rounded-xl" />
        <div className="skeleton h-11 rounded-xl" />
        <div className="skeleton h-11 rounded-xl" />
      </div>
      <div className={`mt-6 ${VENDOR_GRID_CLASSNAME}`} aria-hidden>
        {Array.from({ length: 8 }).map((_, i) => (
          <RestaurantCardSkeleton key={i} />
        ))}
      </div>
    </>
  );
}
