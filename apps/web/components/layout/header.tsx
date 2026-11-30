'use client';

import Image from 'next/image';
import { cloudinaryLoader } from '@/lib/cloudinary-image';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Heart, ShoppingCart, Menu, X } from 'lucide-react';
import { useAuthSession } from '@/lib/auth-session';
import { useCartView } from '@/lib/use-cart-view';
import { useCartStore } from '@/store/cart';
import { cn } from '@lilia/utils';

const navLinks = [
  { href: '/restaurants', label: 'Nos Vendeurs' },
  { href: '/commandes', label: 'Mes commandes' },
  { href: '/devenir-vendeur', label: 'Devenir vendeur' },
];

export function Header() {
  const pathname = usePathname();
  const { user, token, firebaseDisplayName, firebasePhotoUrl } = useAuthSession();
  const { itemCount, setItemCount, toggleCart } = useCartStore();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Ferme le menu mobile à chaque changement de route (reset pendant le render).
  const [prevPath, setPrevPath] = useState(pathname);
  if (pathname !== prevPath) {
    setPrevPath(pathname);
    setMobileOpen(false);
  }

  const cart = useCartView(token);

  useEffect(() => {
    if (cart) {
      const count = (cart.items ?? []).reduce((sum, item) => sum + item.quantite, 0);
      setItemCount(count);
    }
  }, [cart, setItemCount]);

  return (
    // L'en-tête glissait depuis `y: -80` à chaque montage, donc à chaque
    // navigation : une demi-seconde pendant laquelle le haut de la page est
    // vide, sur un élément qui doit au contraire être immédiatement stable.
    // C'est de la décoration payée en confort perçu — supprimée.
    <header className="sticky top-0 z-50 border-b border-ink-100 bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-[4.5rem] items-center justify-between">
          {/* Logo */}
          <Link href="/" className="group flex min-h-11 min-w-11 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl">
              <Image src="/logo.jpg" alt="" width={72} height={72} className="h-full w-full object-cover" />
            </span>
            {/* Sous 400 px, le nom ne tient pas à côté des actions (la page
                débordait de 45 px à 320 px, UX-01) : seul le logo reste
                visible, le nom reste lu par les lecteurs d'écran. */}
            <span className="whitespace-nowrap font-display text-xl font-extrabold tracking-tight text-ink-900 max-[399px]:sr-only">
              Lilia<span className="text-tomato-600"> Food</span>
              {/* Le nom accessible commence par le texte visible (WCAG 2.5.3). */}
              <span className="sr-only">, accueil</span>
            </span>
          </Link>

          {/* Nav desktop */}
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Navigation principale">
            {navLinks.map((link) => {
              const active = pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    'whitespace-nowrap rounded-full px-4 py-2 text-sm transition-colors',
                    active ? 'font-semibold text-ink-900' : 'text-ink-500 hover:text-ink-900',
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <Link
              href="/favoris"
              aria-label="Mes favoris"
              aria-current={pathname === '/favoris' ? 'page' : undefined}
              className={cn(
                'grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-tomato-50 hover:text-tomato-700',
                pathname === '/favoris' ? 'bg-tomato-50 text-tomato-700' : 'text-ink-500',
              )}
            >
              <Heart className={cn('size-5', pathname === '/favoris' && 'fill-current')} aria-hidden />
            </Link>
            <button
              onClick={toggleCart}
              className="relative flex h-11 w-11 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-900"
              aria-label={`Panier${itemCount > 0 ? ` (${itemCount} article${itemCount > 1 ? 's' : ''})` : ''}`}
            >
              <ShoppingCart className="h-5 w-5" />
              <AnimatePresence>
                {itemCount > 0 && (
                  <motion.span
                    key={itemCount}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                    className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-tomato-600 text-xs font-bold text-white"
                  >
                    {itemCount > 9 ? '9+' : itemCount}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>

            {token ? (
              <Link
                href="/profil"
                className="flex items-center gap-2 rounded-full px-2 py-1.5 text-sm font-medium text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-900"
                aria-label="Mon profil"
              >
                {(user?.imageUrl ?? firebasePhotoUrl) ? (
                  <Image
                    src={user?.imageUrl ?? firebasePhotoUrl!}
                    alt={user?.nom ?? firebaseDisplayName ?? ''}
                    loader={cloudinaryLoader}
                    width={28}
                    height={28}
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-tomato-100">
                    <span className="text-xs font-bold text-tomato-700">
                      {(user?.nom ?? firebaseDisplayName)?.[0]?.toUpperCase() ?? '·'}
                    </span>
                  </div>
                )}
                <span className="hidden sm:block">{user?.nom ?? firebaseDisplayName ?? 'Profil'}</span>
              </Link>
            ) : (
              <Link
                href="/connexion"
                className="inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 tracking-[-0.01em] whitespace-nowrap select-none bg-tomato-600 text-white hover:bg-tomato-700 shadow-sm hover:shadow-md min-h-11 px-4 sm:px-5 py-2.5 text-sm rounded-pill"
              >
                Connexion
              </Link>
            )}

            <button
              onClick={() => setMobileOpen((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-900 lg:hidden"
              aria-label={mobileOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Menu mobile */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden border-t border-cream-300 bg-cream-100 shadow-md lg:hidden"
          >
            <nav className="flex flex-col gap-1 px-4 py-3" aria-label="Menu mobile">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'rounded-xl px-4 py-3 text-sm transition-colors',
                    pathname.startsWith(link.href)
                      ? 'bg-cream-200 font-semibold text-ink-900'
                      : 'text-ink-500 hover:bg-cream-200 hover:text-ink-900',
                  )}
                >
                  {link.label}
                </Link>
              ))}
              {/* Le menu mobile n'offrait aucun accès au support : sur un site
                  dont l'audience est très majoritairement mobile, l'aide était
                  atteignable uniquement en faisant défiler jusqu'au footer. */}
              <Link
                href="/support"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-4 py-3 text-sm text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-900"
              >
                Support
              </Link>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
