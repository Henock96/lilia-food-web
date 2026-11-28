import { describe, expect, it } from 'vitest';

import {
  TIMELINE_STATUSES,
  acceptFirstDeadline,
  canClientCancel,
  cancellationNotice,
  readyAtLabel,
  timelinePosition,
} from './order-status-view';

/**
 * Ce que le client voit de sa commande (Phase 3, F3-01).
 *
 * Une commande payée que le vendeur refuse, ou laisse sans réponse, est
 * annulée et REMBOURSÉE automatiquement : le client doit le lire, pas deviner
 * qu'on l'a oublié.
 */
describe('chronologie', () => {
  it('« Acceptée » s’intercale entre le paiement et la préparation', () => {
    expect(TIMELINE_STATUSES).toEqual([
      'EN_ATTENTE',
      'PAYER',
      'ACCEPTEE',
      'EN_PREPARATION',
      'PRET',
      'EN_ROUTE',
      'LIVRER',
    ]);
  });

  it('une commande préparée sans passer par « Acceptée » (acceptation implicite) coche quand même l’étape', () => {
    expect(timelinePosition('EN_PREPARATION')).toBeGreaterThan(timelinePosition('ACCEPTEE'));
  });

  it('un statut hors chronologie n’y a pas de position', () => {
    expect(timelinePosition('ANNULER')).toBe(-1);
    expect(timelinePosition('ECHEC_LIVRAISON')).toBe(-1);
  });
});

describe('readyAtLabel', () => {
  it('heure de fin annoncée, à l’heure de Brazzaville', () => {
    expect(readyAtLabel('2026-09-24T11:40:00.000Z')).toBe('Prête vers 12:40');
  });

  it('rien sans heure annoncée', () => {
    expect(readyAtLabel(null)).toBeNull();
    expect(readyAtLabel(undefined)).toBeNull();
    expect(readyAtLabel('pas une date')).toBeNull();
  });
});

describe('cancellationNotice', () => {
  it('jamais payée : simple annulation, aucun remboursement annoncé', () => {
    expect(cancellationNotice({ paidAt: null })).toEqual({
      title: 'Commande annulée',
      detail: 'Cette commande a été annulée. Aucun montant n’a été débité.',
    });
  });

  it('payée puis refusée par le vendeur : le motif, et le remboursement', () => {
    const notice = cancellationNotice({
      paidAt: '2026-09-24T11:00:00.000Z',
      vendorRejectionReason: 'OUT_OF_STOCK',
      restaurant: { nom: 'Chez Awa' },
    });
    expect(notice.title).toBe('Chez Awa n’a pas pu prendre votre commande');
    expect(notice.detail).toContain('rupture de stock');
    expect(notice.detail).toContain('remboursement');
  });

  it('payée puis restée sans réponse : remboursement annoncé', () => {
    const notice = cancellationNotice({ paidAt: '2026-09-24T11:00:00.000Z' });
    expect(notice.detail).toContain('remboursement');
  });
});

describe('canClientCancel', () => {
  it('le serveur fait foi quand il publie ses gestes', () => {
    expect(canClientCancel({ status: 'EN_ATTENTE', allowedActions: [] })).toBe(false);
    expect(canClientCancel({ status: 'EN_ATTENTE', allowedActions: ['CANCEL'] })).toBe(true);
  });

  it('serveur antérieur : seulement avant paiement', () => {
    expect(canClientCancel({ status: 'EN_ATTENTE' })).toBe(true);
    expect(canClientCancel({ status: 'PAYER' })).toBe(false);
  });
});

/** WFUN-01 — les échéances du parcours « accepter puis payer » se lisent. */
describe('acceptFirstDeadline', () => {
  const now = Date.parse('2026-11-28T11:00:00Z'); // 12:00 à Brazzaville
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

  it('annonce le délai de réponse du vendeur', () => {
    expect(acceptFirstDeadline({ orderFlow: 'ACCEPT_FIRST', status: 'DEMANDE_ENVOYEE', requestExpiresAt: at(5) }, now))
      .toEqual({ kind: 'awaiting_vendor', label: 'Le restaurant a jusqu’à 12:05 pour répondre (encore 5 minutes).' });
  });

  it('annonce la fenêtre de paiement après acceptation', () => {
    expect(acceptFirstDeadline({
      orderFlow: 'ACCEPT_FIRST', status: 'EN_ATTENTE', acceptedAt: at(-1), paymentDueAt: at(10),
    }, now)).toEqual({ kind: 'payment_window', label: 'Payez avant 12:10 (encore 10 minutes), sinon la commande sera annulée.' });
  });

  it('dit la fenêtre close sans attendre le cron', () => {
    expect(acceptFirstDeadline({
      orderFlow: 'ACCEPT_FIRST', status: 'EN_ATTENTE', acceptedAt: at(-20), paymentDueAt: at(-1),
    }, now)?.kind).toBe('expired');
  });

  it('se tait hors ACCEPT_FIRST, sans échéance, ou avec une date illisible', () => {
    expect(acceptFirstDeadline({ orderFlow: 'PAY_FIRST', status: 'EN_ATTENTE', paymentDueAt: at(5), acceptedAt: at(-1) }, now)).toBeNull();
    expect(acceptFirstDeadline({ orderFlow: 'ACCEPT_FIRST', status: 'DEMANDE_ENVOYEE' }, now)).toBeNull();
    expect(acceptFirstDeadline({ orderFlow: 'ACCEPT_FIRST', status: 'DEMANDE_ENVOYEE', requestExpiresAt: 'demain' }, now)).toBeNull();
  });

  it('ne compte jamais moins d’une minute restante', () => {
    expect(acceptFirstDeadline({ orderFlow: 'ACCEPT_FIRST', status: 'DEMANDE_ENVOYEE', requestExpiresAt: at(0.2) }, now)?.label)
      .toContain('encore 1 minute)');
  });
});
