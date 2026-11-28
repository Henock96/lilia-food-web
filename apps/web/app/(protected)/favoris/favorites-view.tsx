'use client';

import { Heart } from 'lucide-react';
import Link from 'next/link';
import { useAuthSession } from '@/lib/auth-session';
import { useFavorites } from '@lilia/api-client';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { RestaurantCardSkeleton } from '@/components/ui/skeleton';
import { VendorGrid, VENDOR_GRID_CLASSNAME } from '@/components/restaurants/vendor-grid';

export function FavoritesView() {
  const { token } = useAuthSession();
  const {
    data: favorites,
    isLoading,
    isError,
    isPaused,
    isFetching,
    refetch,
  } = useFavorites(token);
  const unavailable = isError || isPaused;

  return (
    <div className="min-h-screen bg-[#faf7f2]">
      <div className="mx-auto max-w-7xl px-4 pt-5 pb-14 sm:px-6 lg:px-8">
        <Breadcrumbs
          links={[
            { label: 'Accueil', href: '/' },
            { label: 'Mon profil', href: '/profil' },
          ]}
          current="Mes favoris"
        />
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-ink-900 text-3xl font-extrabold tracking-tight sm:text-5xl">
              Mes favoris
            </h1>
            {!!favorites?.length && (
              <p className="text-ink-500 mt-2 text-sm" aria-live="polite">
                {favorites.length} vendeur{favorites.length > 1 ? 's enregistrés' : ' enregistré'}
              </p>
            )}
          </div>
          {!!favorites?.length && (
            <Link
              href="/restaurants"
              className="border-ink-100 text-tomato-700 hover:border-tomato-200 hover:bg-tomato-50 inline-flex min-h-11 items-center rounded-full border bg-white px-5 text-sm font-semibold"
            >
              Explorer les vendeurs
            </Link>
          )}
        </header>

        {unavailable && (
          <div
            role="status"
            className="text-ink-700 mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm"
          >
            <p className="font-semibold">
              {isPaused ? 'Connexion interrompue' : 'Impossible de charger vos favoris'}
            </p>
            {!!favorites?.length && <p>Les derniers favoris connus sont affichés.</p>}
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="text-tomato-700 min-h-11 font-semibold hover:underline disabled:opacity-60"
            >
              Réessayer
            </button>
          </div>
        )}

        {isLoading && !unavailable && (
          <div role="status">
            <span className="sr-only">Chargement des favoris…</span>
            <div className={VENDOR_GRID_CLASSNAME} aria-hidden>
              {[1, 2, 3, 4].map((i) => (
                <RestaurantCardSkeleton key={i} />
              ))}
            </div>
          </div>
        )}

        {!isLoading && !unavailable && favorites?.length === 0 && (
          <div className="border-ink-100 flex flex-col items-center gap-3 rounded-2xl border bg-white px-5 py-16 text-center sm:py-24">
            <div className="bg-tomato-50 grid size-16 place-items-center rounded-2xl">
              <Heart className="text-tomato-700 size-8" aria-hidden />
            </div>
            <h2 className="font-display text-ink-900 text-xl font-extrabold">
              Aucun favori pour l’instant
            </h2>
            <p className="text-ink-500 max-w-xs text-sm">
              Touchez le cœur sur la fiche d’un vendeur pour le retrouver ici.
            </p>
            <Link
              href="/restaurants"
              className="bg-tomato-600 hover:bg-tomato-700 mt-2 inline-flex min-h-11 items-center rounded-full px-6 text-sm font-semibold text-white"
            >
              Explorer les vendeurs
            </Link>
          </div>
        )}

        {!!favorites?.length && <VendorGrid vendors={favorites} />}
      </div>
    </div>
  );
}
