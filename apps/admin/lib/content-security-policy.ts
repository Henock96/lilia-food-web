import { apiConnectSources, cspReporting } from './csp-report';

/**
 * Politique de sécurité du contenu du back-office (audit admin du 29/11/2026,
 * ADM-07).
 *
 * ## Ce qui change
 *
 * La politique était servie en `Report-Only`, avec `'unsafe-inline'` et
 * `'unsafe-eval'` dans `script-src` : elle n'empêchait rien. Or l'admin porte
 * les gestes financiers, et la session Firebase (jeton de rafraîchissement
 * compris) vit en IndexedDB, lisible par n'importe quel script de l'origine.
 *
 * Elle est désormais **appliquée**, et `script-src` repose sur un **nonce**
 * tiré à chaque requête par `proxy.ts` :
 *
 * - `'nonce-…' 'strict-dynamic'` : seuls s'exécutent les scripts que Next
 *   marque du nonce (amorçage, bundles) et ceux qu'ils chargent eux-mêmes
 *   (Firebase, Sentry). Un script injecté — balise, attribut `onerror` — n'a
 *   pas le nonce et ne s'exécute pas ;
 * - plus de `'unsafe-inline'` ni, en production, de `'unsafe-eval'`.
 *
 * Le site client a fait l'autre choix le 28/11 (hôtes restreints, pas de
 * nonce) parce qu'un nonce rend toutes les pages dynamiques, au prix de la
 * vitesse sur la 4G de Brazzaville. Ce coût est nul ici : un back-office
 * authentifié n'a rien à servir depuis un cache statique.
 *
 * ## Ce qui reste, et pourquoi
 *
 * - `style-src 'unsafe-inline'` : React écrit des attributs `style`, que les
 *   nonces ne couvrent pas. Un style injecté ne vole pas de session ;
 * - `img-src https:` : les URL d'images sont saisies par les vendeurs
 *   (`images.unoptimized`), elles peuvent viser n'importe quel hôte.
 * - La barre de commentaires Vercel des préversions, injectée sans nonce, y
 *   est bloquée. Elle ne sert pas à l'admin.
 *
 * Toute violation est rapportée à Sentry (`lib/csp-report.ts`).
 * `content-security-policy.test.ts` fige la liste.
 */
export interface AdminCspEnv {
  /** Base64, tiré à chaque requête (`proxy.ts`). */
  nonce: string;
  nodeEnv: string | undefined;
  vercelEnv: string | undefined;
  apiUrl: string | undefined;
  sentryDsn: string | undefined;
}

/** 128 bits d'aléa, en base64 — un nonce par réponse. */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function adminContentSecurityPolicy(env: AdminCspEnv): string {
  const dev = env.nodeEnv !== 'production';
  // Un nonce mal formé ouvrirait une brèche dans l'en-tête (`;` injecté).
  if (!/^[A-Za-z0-9+/=]+$/.test(env.nonce)) {
    throw new Error('Nonce CSP invalide');
  }
  const reporting = cspReporting(env.sentryDsn, env.vercelEnv);

  const directives: Array<[string, ...string[]]> = [
    ['default-src', "'self'"],
    [
      'script-src',
      "'self'",
      `'nonce-${env.nonce}'`,
      "'strict-dynamic'",
      // React reconstruit les piles d'erreur serveur avec eval, en dev seulement.
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    // Police Inter importée par `app/globals.css` depuis Google Fonts : la
    // feuille sur fonts.googleapis.com, les fichiers sur fonts.gstatic.com.
    ['style-src', "'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    ['font-src', "'self'", 'https://fonts.gstatic.com', 'data:'],
    ['img-src', "'self'", 'data:', 'blob:', 'https:'],
    [
      'connect-src',
      "'self'",
      ...apiConnectSources(env.apiUrl).split(' '),
      // Firebase Auth, jetons, installations et Cloud Messaging.
      'https://*.googleapis.com',
      'https://*.firebaseio.com',
      'https://securetoken.googleapis.com',
      'https://*.ingest.sentry.io',
      'https://*.ingest.de.sentry.io',
      // Rechargement à chaud du serveur de développement.
      ...(dev ? ['ws:', 'wss:'] : []),
    ],
    ['frame-src', "'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
    ['worker-src', "'self'"],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'self'"],
    ['frame-ancestors', "'none'"],
    ...(dev ? [] : [['upgrade-insecure-requests'] as [string]]),
  ];

  return [
    ...directives.map((parts) => parts.join(' ')),
    ...reporting.directives,
  ].join('; ');
}
