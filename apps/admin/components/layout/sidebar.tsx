'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/firebase';
import { clearSessionCookie } from '@/lib/session';
import { releaseBrowserPush } from '@/lib/push-loader';
import { revokeServerSession } from '@/lib/session-profile';
import { useAuthStore } from '@/store/auth';
import {
  useDashboardOverview,
  useAdminPendingVendors,
  usePendingRefundsCount,
  useOpsQueue,
  useOpenClaimsCount,
} from '@lilia/api-client';
import { useIsAdmin, useIsRestaurateur } from '@/lib/use-role';
import {
  LayoutDashboard,
  ShoppingBag,
  Store,
  Building2,
  Users,
  UserCog,
  LogOut,
  X,
  Package,
  Tag,
  FolderTree,
  ListChecks,
  UtensilsCrossed,
  CreditCard,
  Bike,
  Radar,
  MapPin,
  Settings,
  AlertTriangle,
  Gift,
  ScrollText,
  Undo2,
  Route,
  Siren,
  MessageSquareWarning, ShieldCheck, BadgePercent, BellRing, Scale, Percent, Star, CalendarClock, Crown } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Mapping nav items role-aware (LIL-102).
 *
 * - `adminOnly`: visible uniquement par ADMIN
 * - `restaurateurLabel`: si défini, remplace le `label` quand l'utilisateur
 *   est RESTAURATEUR (ex: "Restaurants" → "Mon Restaurant")
 *
 * RESTAURATEUR voit : Dashboard, Commandes, Produits, Mon Restaurant,
 * Clients (de son resto), Promos. Les sections globales (Paiements,
 * Incidents, Livreurs, Zones, Paramètres plateforme) sont admin-only.
 */
type BadgeKind = false | 'orders' | 'vendors' | 'refunds' | 'ops' | 'claims';

const NAV_ITEMS: {
  href: string;
  label: string;
  restaurateurLabel?: string;
  icon: typeof LayoutDashboard;
  badge: BadgeKind;
  adminOnly: boolean;
}[] = [
  { href: '/dashboard',   label: 'Dashboard',   icon: LayoutDashboard, badge: false,    adminOnly: false },
  // Cockpit ops (F3-04) : ce qui doit être fait maintenant, calculé par le serveur.
  { href: '/a-traiter',   label: 'À traiter',   icon: Siren,           badge: 'ops',    adminOnly: true  },
  { href: '/commandes',   label: 'Commandes',   icon: ShoppingBag,     badge: 'orders', adminOnly: false },
  // F3-06 — le vendeur y voit les réclamations de sa boutique et répond au support.
  { href: '/reclamations', label: 'Réclamations', icon: MessageSquareWarning, badge: 'claims', adminOnly: false },
  { href: '/produits',    label: 'Produits',    icon: Package,         badge: false,    adminOnly: false },
  { href: '/categories',  label: 'Catégories',  icon: FolderTree,      badge: false,    adminOnly: false },
  // F3-09 — options & suppléments (accompagnement au choix, + œuf…).
  { href: '/options',     label: 'Options',     icon: ListChecks,      badge: false,    adminOnly: false },
  { href: '/menus',       label: 'Menus',       icon: UtensilsCrossed, badge: false,    adminOnly: false },
  { href: '/restaurants', label: 'Restaurants', restaurateurLabel: 'Ma vitrine', icon: Store, badge: false, adminOnly: false },
  { href: '/mon-restaurant', label: 'Mon Restaurant', icon: Settings,  badge: false,    adminOnly: false },
  // Premium S1 — le restaurateur souscrit et paie (pawaPay) ; l'admin y suit les paiements.
  { href: '/premium',     label: 'Abonnements Premium', restaurateurLabel: 'Premium', icon: Crown, badge: false, adminOnly: false },
  // Marketplace multi-vendeurs (LIL-116) : créer / valider / suspendre les
  // HOME_COOK, BAKERY, BEVERAGE_SHOP. Admin only.
  { href: '/vendeurs',    label: 'Vendeurs',    icon: Building2,       badge: 'vendors', adminOnly: true  },
  // Audit du 28/10/2026 (F-03) — qui sera prévenu d'une commande payée.
  { href: '/vendeurs/joignabilite', label: 'Joignabilité', icon: BellRing, badge: false, adminOnly: true },
  // Clients : ADMIN seulement (/admin/clients). Lot C du 15/11/2026 (D2) : le
  // vendeur ne connaît pas ses clients, ses commandes portent un numéro.
  { href: '/clients',     label: 'Clients',     icon: Users,           badge: false, adminOnly: true  },
  // Comptes, rôles et bannissement. Les endpoints existaient depuis août sans
  // aucun appelant : changer un rôle ou suspendre un compte supposait un appel
  // HTTP à la main.
  { href: '/utilisateurs', label: 'Utilisateurs', icon: UserCog,        badge: false, adminOnly: true  },
  // Promos : endpoints /promo CRUD sont @Roles('ADMIN') côté backend.
  { href: '/promos',      label: 'Promos',      icon: Tag,             badge: false, adminOnly: true  },
  // F3-11 — offres boutique financées par les vendeurs : liste et arrêt d'urgence.
  { href: '/offres-vendeurs', label: 'Offres vendeurs', icon: BadgePercent, badge: false, adminOnly: true },
  // Lot B — modération des avis (masquer, rétablir), routes ADMIN.
  { href: '/avis',        label: 'Avis',        icon: Star,            badge: false, adminOnly: true  },
  // D-6 — réservations sur place, vues du support (annulation sur le détail).
  { href: '/reservations', label: 'Réservations', icon: CalendarClock, badge: false, adminOnly: true  },
  { href: '/paiements',   label: 'Paiements',   icon: CreditCard,      badge: false, adminOnly: true  },
  { href: '/remboursements', label: 'Remboursements', icon: Undo2,      badge: 'refunds', adminOnly: true  },
  // Lot 2 (30/10/2026) — écarts Lilia ↔ prestataire ; un écart ouvert bloque des versements.
  { href: '/rapprochement', label: 'Rapprochement', icon: Scale,       badge: false, adminOnly: true  },
  { href: '/marges',        label: 'Marges',        icon: Percent,     badge: false, adminOnly: true  },
  // F3-08 — gestes financiers à deux administrateurs.
  { href: '/approbations', label: 'Approbations', icon: ShieldCheck,    badge: false, adminOnly: true  },
  // File d'arbitrage des récompenses de parrainage retenues par le scoring
  // anti-abus. Sans elle, un parrain légitime pris dans un faux positif ne
  // serait jamais payé.
  { href: '/parrainages', label: 'Parrainages', icon: Gift,            badge: false, adminOnly: true  },
  { href: '/incidents',   label: 'Incidents',   icon: AlertTriangle,   badge: false, adminOnly: true  },
  { href: '/livreurs',    label: 'Livreurs',    icon: Bike,            badge: false, adminOnly: true  },
  // Dispatch FCFS (10/11/2026) — supervision et relance, jamais d'attribution.
  { href: '/recherche-livreurs', label: 'Recherche livreurs', icon: Radar, badge: false, adminOnly: true },
  { href: '/zones',       label: 'Zones',       icon: MapPin,          badge: false, adminOnly: true  },
  // Grille de livraison plateforme (F3-02) : versions, simulateur, publication.
  { href: '/tarifs-livraison', label: 'Tarifs livraison', icon: Route, badge: false, adminOnly: true  },
  { href: '/parametres',  label: 'Paramètres',  icon: Settings,        badge: false, adminOnly: true  },
  // Lecture seule. Seul l'Admin Flutter savait lire le journal : depuis un
  // poste, impossible de savoir qui avait posé un blocage de version.
  { href: '/journal',     label: "Journal d'audit", icon: ScrollText,  badge: false, adminOnly: true  },
];

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

interface OverviewData { orders: { pending: number } }

export function Sidebar({ open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut: clearStore, user, token } = useAuthStore();
  const { data: rawOverview } = useDashboardOverview(token);
  const pending = (rawOverview as unknown as OverviewData | undefined)?.orders?.pending ?? 0;
  const isAdmin = useIsAdmin();
  const isRestaurateur = useIsRestaurateur();
  // Pending vendeurs uniquement pour ADMIN (l'endpoint est admin-only)
  const { data: pendingVendorsResp } = useAdminPendingVendors(isAdmin ? token : null);
  const pendingVendorsCount = pendingVendorsResp?.meta.total ?? 0;
  // Argent dû aux clients. C'est le seul endroit d'où un opérateur peut
  // l'apprendre sans ouvrir l'écran : le bouton qui crée ces dettes est sur
  // l'écran Commandes, à l'autre bout de la navigation.
  const { data: pendingRefundsCount = 0 } = usePendingRefundsCount(
    isAdmin ? token : null,
  );
  const { data: openClaimsCount = 0 } = useOpenClaimsCount(token);
  const { data: opsQueue } = useOpsQueue(isAdmin ? token : null);
  const opsCount = opsQueue?.total ?? 0;

  // Filtre les items globaux pour les RESTAURATEUR + ajuste les labels.
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || isAdmin,
  ).map((item) => ({
    ...item,
    label: isRestaurateur && item.restaurateurLabel ? item.restaurateurLabel : item.label,
  }));

  async function handleSignOut() {
    try {
      // Notifications push : voir `user-menu.tsx`.
      await releaseBrowserPush(token);
      // ADM-08 — révocation des jetons côté serveur, voir `user-menu.tsx`.
      await revokeServerSession(token);
      await signOut(getFirebaseAuth());
      clearStore();
      await clearSessionCookie();
      router.replace('/connexion');
    } catch {
      toast.error('Erreur lors de la déconnexion');
    }
  }

  return (
    <>
      {/* Overlay mobile */}
      {open && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-30 w-64 flex flex-col
          bg-zinc-950 dark:bg-zinc-950
          border-r border-zinc-800
          transition-transform duration-300 ease-out
          lg:translate-x-0 lg:static lg:z-auto
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary-500 flex items-center justify-center shrink-0">
              <span className="text-white text-sm font-bold">L</span>
            </div>
            <div>
              <p className="text-white text-sm font-semibold leading-tight">Lilia Food</p>
              <p className="text-zinc-500 text-xs leading-tight">Admin</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden text-zinc-500 hover:text-zinc-300 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* User info */}
        {user && (
          <div className="px-5 py-4 border-b border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-primary-500/20 border border-primary-500/30 flex items-center justify-center shrink-0 overflow-hidden">
                {user.imageUrl ? (
                  // Admin volontairement en next/image désactivé (config `unoptimized`,
                  // URLs libres saisies par les admins) — voir CLAUDE.local.md.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.imageUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-primary-400 text-xs font-semibold">
                    {user.nom?.charAt(0)?.toUpperCase() ?? 'A'}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-zinc-200 text-xs font-medium truncate">{user.nom ?? 'Admin'}</p>
                <p className="text-zinc-500 text-xs truncate">{user.role}</p>
              </div>
            </div>
          </div>
        )}

        {/* Nav
            `overflow-y-auto` + `min-h-0` : sans eux, la sidebar débordait.
            `flex-1` vaut `flex: 1 1 0%`, mais en direction colonne le
            `min-height: auto` d'un élément flex l'empêche de rétrécir sous la
            hauteur de son contenu. Avec les 15 entrées d'un compte ADMIN, la
            nav mesure ~660 px et le total de l'aside ~868 px : au-delà de
            100vh, le bloc « Déconnexion » — dernier enfant — sortait de la
            boîte et était rogné par l'`overflow-hidden` du layout parent.
            Le bouton existait, il était juste inatteignable sous ~870 px de
            hauteur de fenêtre, c'est-à-dire sur tout portable 13 pouces. */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-0.5">
          {visibleNavItems.map(({ href, label, icon: Icon, badge }) => {
            const active = pathname === href || pathname.startsWith(href + '/');
            const badgeCount =
              badge === 'orders' ? pending
              : badge === 'vendors' ? pendingVendorsCount
              : badge === 'refunds' ? pendingRefundsCount
              : badge === 'ops' ? opsCount
              : badge === 'claims' ? openClaimsCount
              : 0;
            const showBadge = badgeCount > 0;
            return (
              <Link
                key={href}
                href={href}
                onClick={onClose}
                className={`
                  flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors
                  ${active
                    ? 'bg-primary-500/10 text-primary-400 border border-primary-500/20'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                  }
                `}
              >
                <Icon size={16} className={active ? 'text-primary-400' : ''} />
                <span className="flex-1">{label}</span>
                {showBadge && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Sign out */}
        <div className="px-3 py-4 border-t border-zinc-800">
          <button
            onClick={handleSignOut}
            className="flex items-center gap-3 px-3 py-2.5 w-full rounded-lg text-sm font-medium text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
          >
            <LogOut size={16} />
            Déconnexion
          </button>
        </div>
      </aside>
    </>
  );
}
