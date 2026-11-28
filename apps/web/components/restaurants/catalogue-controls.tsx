'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChefHat,
  Croissant,
  Grid2X2,
  Search,
  SlidersHorizontal,
  Store,
  Utensils,
  Wine,
  X,
} from 'lucide-react';
import { cn } from '@lilia/utils';
import { analytics } from '@/lib/analytics';
import { catalogueHref, type CatalogueParams, type TypeFilter } from '@/lib/vendor-catalog';

const SEARCH_DEBOUNCE_MS = 400;

const TYPE_ICONS = {
  RESTAURANT: Utensils,
  HOME_COOK: ChefHat,
  BAKERY: Croissant,
  BEVERAGE_SHOP: Wine,
  GROCERY: Store,
};

/**
 * Recherche et filtres du catalogue.
 *
 * Ce composant ne filtre rien lui-même : il écrit l'URL, et la page serveur
 * relit le catalogue avec les filtres du **serveur** (`vendorType`, `isOpen`).
 * L'ancienne version filtrait en mémoire les 50 premiers vendeurs.
 *
 * - Puces et bascule portent `aria-pressed` : leur état n'était porté que par
 *   la couleur.
 * - Seuls les univers qui ont des vendeurs sont proposés, avec leur compte.
 * - « Ouverts maintenant » est dans l'URL (`?ouvert=1`) : il se perdait au
 *   partage et au retour arrière.
 */
export function CatalogueControls({
  params,
  typeFilters,
  openCount,
  summary,
}: {
  params: CatalogueParams;
  typeFilters: TypeFilter[];
  /** `null` : compteur indisponible (le filtre reste utilisable). */
  openCount: number | null;
  summary: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(params.q);
  // Dernière recherche envoyée PAR CE CHAMP. Sert à distinguer l'arrivée de
  // notre propre recherche (ne pas toucher au champ : la personne a peut-être
  // continué à taper pendant le chargement) d'un changement venu d'ailleurs
  // (retour arrière, lien partagé), qui doit, lui, réécrire le champ.
  const [sentQ, setSentQ] = useState<string | null>(null);

  // Mise à jour pendant le rendu, pas dans un effet.
  const [syncedQ, setSyncedQ] = useState(params.q);
  if (params.q !== syncedQ) {
    setSyncedQ(params.q);
    if (params.q !== sentQ) setText(params.q);
  }

  function go(change: Partial<CatalogueParams>, mode: 'push' | 'replace' = 'push') {
    const href = catalogueHref(params, change);
    if (change.q !== undefined) setSentQ(change.q);
    startTransition(() => {
      if (mode === 'replace') router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    });
  }

  // Recherche à la frappe, temporisée : une requête de rendu par pause, pas
  // par touche. `replace` pour ne pas empiler une entrée d'historique par mot.
  //
  // Le minuteur dépend de TOUS les filtres, pas seulement de `q` : sinon un
  // filtre cliqué pendant la temporisation était défait quand le minuteur,
  // armé avec les anciens paramètres, partait (« pou » + clic « Boulangeries »
  // → `/restaurants?q=pou`, filtre perdu).
  useEffect(() => {
    const q = text.trim();
    if (q === params.q) return;
    const id = setTimeout(() => go({ q }, 'replace'), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
    // `go` lit `params` : ses trois champs filtrants sont listés ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, params.q, params.vendorType, params.openOnly, params.sort]);

  function selectType(type: TypeFilter['type'] | null) {
    // Quels univers les visiteurs réclament : l'information la plus utile
    // pour savoir quels vendeurs recruter.
    analytics.track('category_filter', { vendor_type: type ?? 'ALL' });
    go({ vendorType: type });
  }

  return (
    <div className="flex flex-col gap-5" aria-busy={pending}>
      <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,0.6fr)]">
        <div>
          <h1 className="font-display text-ink-900 text-3xl font-extrabold tracking-tight sm:text-5xl">
            Tous les vendeurs à Brazzaville
          </h1>
          <p className="text-ink-500 mt-2 text-sm">{summary}</p>
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: text.trim() }, 'replace');
          }}
          className="relative"
        >
          <label htmlFor="catalogue-recherche" className="sr-only">
            Rechercher un vendeur, une spécialité ou un quartier
          </label>
          <Search
            className="text-ink-500 pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2"
            aria-hidden
          />
          <input
            id="catalogue-recherche"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Vendeur, spécialité ou quartier…"
            className="border-ink-100 text-ink-900 placeholder:text-ink-500 focus:border-tomato-600 focus:ring-tomato-100 min-h-12 w-full rounded-xl border bg-white py-3 pr-12 pl-11 text-base transition-colors focus:ring-2 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              onClick={() => {
                setText('');
                go({ q: '' }, 'replace');
              }}
              className="text-ink-500 hover:text-ink-900 absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition-colors"
              aria-label="Effacer la recherche"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Univers des vendeurs"
        >
          <Chip active={params.vendorType === null} onClick={() => selectType(null)}>
            <Grid2X2 className="size-4" aria-hidden /> Tous
          </Chip>
          {typeFilters.map((filter) => {
            const Icon = TYPE_ICONS[filter.type];
            return (
              <Chip
                key={filter.type}
                active={params.vendorType === filter.type}
                onClick={() => selectType(filter.type)}
              >
                <Icon className="size-4" aria-hidden /> {filter.label}
              </Chip>
            );
          })}
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Tri et ouverture"
        >
          <label className="border-ink-100 text-ink-700 flex min-h-11 items-center gap-2 rounded-full border bg-white px-3 text-sm">
            <span>Trier par</span>
            <select
              value={params.sort ?? ''}
              onChange={(event) => go({ sort: event.target.value === 'nom' ? 'nom' : undefined })}
              className="min-h-10 bg-transparent pr-1 font-semibold"
            >
              <option value="">Par défaut</option>
              <option value="nom">Nom</option>
            </select>
          </label>
          <Chip active={params.openOnly} onClick={() => go({ openOnly: !params.openOnly })}>
            <SlidersHorizontal className="size-4" aria-hidden /> Ouverts maintenant
            {openCount !== null && (
              <span className="text-xs tabular-nums" aria-hidden>
                {openCount}
              </span>
            )}
          </Chip>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {pending ? 'Mise à jour des résultats…' : ''}
      </p>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-pill inline-flex min-h-11 items-center gap-2 border-[1.5px] px-4 text-sm font-semibold whitespace-nowrap transition-colors',
        active
          ? 'border-tomato-600 bg-tomato-600 text-white'
          : 'border-ink-100 text-ink-700 hover:border-tomato-600 hover:text-tomato-700 bg-white',
      )}
    >
      {children}
    </button>
  );
}
