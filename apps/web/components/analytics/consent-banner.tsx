'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { clarityEnabled, ga4Enabled, GA_MEASUREMENT_ID } from '@/lib/analytics';
import {
  analyticsCookieNames,
  CONSENT_EVENT,
  CONSENT_KEY,
  CONSENT_OPEN_EVENT,
  cookieDomains,
  readConsent,
  writeConsent,
  type ConsentState,
} from '@/lib/consent';

/** Un outil de mesure est-il configuré ? Sans lui, il n'y a rien à consentir. */
const trackersConfigured = ga4Enabled || clarityEnabled;

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === CONSENT_KEY) onChange();
  };
  window.addEventListener(CONSENT_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Choix du visiteur, partagé entre onglets. `unknown` côté serveur. */
export function useAnalyticsConsent(): ConsentState {
  return useSyncExternalStore(
    subscribe,
    () => readConsent(browserStorage()),
    () => 'unknown',
  );
}

type GaWindow = Window & Record<string, unknown>;

/**
 * Retrait de l'accord : GA cesse d'envoyer (drapeau officiel `ga-disable-<id>`)
 * et ses cookies sont effacés. Clarity n'a pas d'interrupteur à chaud ; il
 * n'est plus chargé à la page suivante.
 */
function stopAnalytics() {
  if (GA_MEASUREMENT_ID) (window as unknown as GaWindow)[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
  for (const name of analyticsCookieNames(document.cookie)) {
    for (const domain of cookieDomains(window.location.hostname)) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}

function decide(analytics: boolean) {
  writeConsent(browserStorage(), analytics);
  if (!analytics) stopAnalytics();
  else if (GA_MEASUREMENT_ID) (window as unknown as GaWindow)[`ga-disable-${GA_MEASUREMENT_ID}`] = false;
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/**
 * Bandeau de consentement (WSEC-05). Non modal : il ne bloque ni la lecture ni
 * la commande. Les deux choix ont le même poids visuel — un refus ne doit pas
 * être plus difficile qu'un accord.
 */
export function ConsentBanner() {
  const consent = useAnalyticsConsent();
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener(CONSENT_OPEN_EVENT, open);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, open);
  }, []);

  if (!trackersConfigured || (consent !== 'unknown' && !reopened)) return null;

  const choose = (analytics: boolean) => {
    decide(analytics);
    setReopened(false);
  };

  return (
    <section
      aria-label="Cookies de mesure d’audience"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-cream-300 bg-white px-4 py-4 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] sm:px-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm leading-relaxed text-ink-700">
          Nous aimerions mesurer l’audience du site (Google Analytics) pour l’améliorer. Rien
          n’est mesuré sans votre accord, et le site fonctionne de la même façon si vous
          refusez.{' '}
          <Link href="/confidentialite" className="font-medium text-tomato-700 underline">
            En savoir plus
          </Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => choose(false)}
            className="min-h-11 rounded-xl border border-ink-300 px-4 text-sm font-semibold text-ink-900 hover:bg-cream-100"
          >
            Refuser
          </button>
          <button
            type="button"
            onClick={() => choose(true)}
            className="min-h-11 rounded-xl border border-ink-900 bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700"
          >
            Accepter
          </button>
        </div>
      </div>
    </section>
  );
}

/** « Gérer les cookies » — rouvre le bandeau. Rien à gérer sans outil de mesure. */
export function ConsentSettingsButton({ className }: { className?: string }) {
  if (!trackersConfigured) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}
      className={className}
    >
      Gérer les cookies
    </button>
  );
}
