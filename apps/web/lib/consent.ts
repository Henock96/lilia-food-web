/**
 * Consentement aux traceurs de mesure (WSEC-05, audit du 28/11/2026).
 *
 * Google Analytics était chargé dès la première visite, alors que la politique
 * de confidentialité promettait un bandeau de consentement. Désormais :
 *
 * - **refus par défaut** : aucun script de mesure tiers n'est chargé tant que
 *   le visiteur n'a pas accepté ;
 * - le choix est gardé **13 mois**, puis redemandé (durée maximale annoncée par
 *   la politique pour les traceurs de mesure) ;
 * - il se modifie à tout moment depuis le pied de page (« Gérer les cookies »).
 *
 * Seule la **mesure d'audience** est concernée. La session, le panier et les
 * préférences sont nécessaires au service et ne demandent pas de consentement.
 *
 * Fonctions pures : le stockage et l'horloge sont injectés, pour que les règles
 * annoncées ci-dessus soient testées sans attendre treize mois.
 */

export const CONSENT_KEY = 'lilia_consent';
/** Incrémenté si la liste des traceurs change : un ancien accord ne vaut plus. */
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_MS = 13 * 30 * 24 * 60 * 60 * 1000;

/** Diffusé sur `window` quand le choix change, dans cet onglet. */
export const CONSENT_EVENT = 'lilia:consent';
/** Demande de réouverture du bandeau (pied de page). */
export const CONSENT_OPEN_EVENT = 'lilia:consent-open';

export type ConsentState = 'granted' | 'denied' | 'unknown';

interface StoredConsent {
  v: number;
  analytics: boolean;
  at: number;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function readConsent(storage: Storage | null, now: number = Date.now()): ConsentState {
  if (!storage) return 'unknown';
  try {
    const raw = storage.getItem(CONSENT_KEY);
    if (!raw) return 'unknown';
    const value = JSON.parse(raw) as Partial<StoredConsent>;
    if (value.v !== CONSENT_VERSION || typeof value.analytics !== 'boolean') return 'unknown';
    if (typeof value.at !== 'number' || now - value.at > CONSENT_MAX_AGE_MS || value.at > now) {
      return 'unknown';
    }
    return value.analytics ? 'granted' : 'denied';
  } catch {
    // Stockage refusé ou valeur illisible : on redemande plutôt que de deviner.
    return 'unknown';
  }
}

export function writeConsent(storage: Storage | null, analytics: boolean, now: number = Date.now()): void {
  if (!storage) return;
  try {
    const value: StoredConsent = { v: CONSENT_VERSION, analytics, at: now };
    storage.setItem(CONSENT_KEY, JSON.stringify(value));
  } catch {
    // Navigation privée stricte : le choix vaut pour la page en cours seulement.
  }
}

/**
 * Cookies déposés par Google Analytics (`_ga`, `_ga_<flux>`, `_gid`), à
 * effacer quand le visiteur retire son accord. Ils sont posés sur le domaine
 * racine (`.liliafood.com`) : il faut les effacer sur l'hôte **et** sur ses
 * domaines parents.
 */
export function analyticsCookieNames(cookieHeader: string): string[] {
  return cookieHeader
    .split(';')
    .map((c) => c.trim().split('=')[0] ?? '')
    .filter((name) => /^(_ga|_ga_[A-Z0-9]+|_gid|_gat.*)$/.test(name));
}

export function cookieDomains(hostname: string): string[] {
  const parts = hostname.split('.');
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`.${parts.slice(i).join('.')}`);
  return domains;
}
