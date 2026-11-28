'use client';

import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import type { Order } from '@lilia/types';
import { cn } from '@lilia/utils';
import { acceptFirstDeadline } from '@/lib/order-status-view';

/** Horloge locale : l'échéance avance même quand le sondage ne rend rien de neuf. */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * Échéance du parcours « accepter puis payer » (WFUN-01) : délai de réponse du
 * vendeur, puis fenêtre de paiement. Ne rend rien hors de ce parcours.
 */
export function AcceptFirstDeadline({ order }: { order: Order }) {
  const now = useNow();
  const deadline = acceptFirstDeadline(order, now);
  if (!deadline) return null;

  return (
    <p
      role="status"
      className={cn(
        'mb-4 flex items-start gap-2 rounded-2xl border p-4 text-sm',
        deadline.kind === 'expired'
          ? 'border-red-200 bg-red-50 text-red-800'
          : 'border-amber-200 bg-amber-50 text-amber-900',
      )}
    >
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {deadline.label}
    </p>
  );
}
