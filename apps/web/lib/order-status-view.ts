import type {
  OrderAction,
  OrderStatus,
  VendorRejectionReason,
} from '@lilia/types';

/**
 * Ce que le client voit de sa commande (Phase 3, F3-01).
 *
 * Fonctions pures, testées (`order-status-view.test.ts`) : la page ne fait
 * que les afficher.
 */

/** Étapes de la chronologie, dans l'ordre du cycle de vie. */
export const TIMELINE_STATUSES: OrderStatus[] = [
  'EN_ATTENTE',
  'PAYER',
  'ACCEPTEE',
  'EN_PREPARATION',
  'PRET',
  'EN_ROUTE',
  'LIVRER',
];

/**
 * Position d'un statut dans la chronologie, -1 s'il n'y figure pas.
 *
 * Une commande préparée sans passer par `ACCEPTEE` (acceptation implicite,
 * avant la mise en service) a une position supérieure : l'étape se coche.
 */
export function timelinePosition(status: OrderStatus): number {
  return TIMELINE_STATUSES.indexOf(status);
}

const BRAZZAVILLE_TZ = 'Africa/Brazzaville';

/** « Prête vers 12:40 » — heure annoncée par le vendeur à l'acceptation. */
export function readyAtLabel(estimatedReadyAt: string | null | undefined): string | null {
  if (!estimatedReadyAt) return null;
  const at = new Date(estimatedReadyAt);
  if (Number.isNaN(at.getTime())) return null;
  const hhmm = at.toLocaleTimeString('fr-FR', {
    timeZone: BRAZZAVILLE_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Prête vers ${hhmm}`;
}

export type AcceptFirstDeadline =
  | { kind: 'awaiting_vendor'; label: string }
  | { kind: 'payment_window'; label: string }
  | { kind: 'expired'; label: string };

function clockLabel(at: Date): string {
  return at.toLocaleTimeString('fr-FR', {
    timeZone: BRAZZAVILLE_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
}

function remaining(at: Date, now: number): string {
  const minutes = Math.max(1, Math.ceil((at.getTime() - now) / 60_000));
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

function validDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * Échéances du parcours « accepter puis payer » (WFUN-01, audit du 28/11/2026).
 *
 * Le serveur posait `requestExpiresAt` (le vendeur doit répondre avant) et
 * `paymentDueAt` (le client doit payer avant), mais le site n'en affichait
 * aucune : le client ignorait qu'il n'avait que quelques minutes, et une fois
 * le délai passé, l'écran invitait encore à payer jusqu'au passage du cron.
 *
 * `expired` : la fenêtre de paiement est close ; le serveur refusera le
 * paiement (`PAYMENT_WINDOW_CLOSED`), la page ne doit plus le proposer.
 */
export function acceptFirstDeadline(
  order: {
    orderFlow?: string | null;
    status: OrderStatus;
    acceptedAt?: string | null;
    paymentDueAt?: string | null;
    requestExpiresAt?: string | null;
  },
  now: number = Date.now(),
): AcceptFirstDeadline | null {
  if (order.orderFlow !== 'ACCEPT_FIRST') return null;

  if (order.status === 'DEMANDE_ENVOYEE') {
    const until = validDate(order.requestExpiresAt);
    if (!until || until.getTime() <= now) return null;
    return {
      kind: 'awaiting_vendor',
      label: `Le restaurant a jusqu’à ${clockLabel(until)} pour répondre (encore ${remaining(until, now)}).`,
    };
  }

  if (order.status === 'EN_ATTENTE' && order.acceptedAt) {
    const until = validDate(order.paymentDueAt);
    if (!until) return null;
    if (until.getTime() <= now) {
      return {
        kind: 'expired',
        label: 'Le délai de paiement est dépassé : la commande va être annulée. Vous pourrez la repasser.',
      };
    }
    return {
      kind: 'payment_window',
      label: `Payez avant ${clockLabel(until)} (encore ${remaining(until, now)}), sinon la commande sera annulée.`,
    };
  }

  return null;
}

const REJECTION_TEXT: Record<VendorRejectionReason, string> = {
  OUT_OF_STOCK: 'rupture de stock',
  TOO_BUSY: 'trop de commandes en cours',
  CLOSING: 'fermeture imminente',
  OUT_OF_ZONE: 'adresse hors de sa zone de livraison',
  OTHER: 'indisponibilité',
};

/**
 * Message d'une commande annulée.
 *
 * Payée ⇒ elle a été refusée ou laissée sans réponse par le vendeur (le client
 * ne peut plus annuler après paiement) : le remboursement part
 * automatiquement, et il faut le DIRE.
 */
export function cancellationNotice(order: {
  paidAt: string | null;
  vendorRejectionReason?: VendorRejectionReason | null;
  restaurant?: { nom: string } | null;
}): { title: string; detail: string } {
  if (!order.paidAt) {
    return {
      title: 'Commande annulée',
      detail: 'Cette commande a été annulée. Aucun montant n’a été débité.',
    };
  }
  const vendor = order.restaurant?.nom ?? 'Le vendeur';
  const motive = order.vendorRejectionReason
    ? ` (${REJECTION_TEXT[order.vendorRejectionReason]})`
    : '';
  return {
    title: `${vendor} n’a pas pu prendre votre commande`,
    detail:
      `Votre commande a été annulée${motive}. ` +
      'Votre remboursement est en cours sur le numéro qui a payé.',
  };
}

/**
 * Le client peut-il annuler ? Le serveur fait foi quand il publie ses gestes ;
 * face à un serveur antérieur, seulement avant paiement (règle H5).
 */
export function canClientCancel(order: {
  status: OrderStatus;
  allowedActions?: OrderAction[];
}): boolean {
  if (order.allowedActions) return order.allowedActions.includes('CANCEL');
  return order.status === 'EN_ATTENTE';
}
