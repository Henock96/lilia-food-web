import { apiConnectSources, cspReporting } from './csp-report';

/**
 * Politique de sécurité du contenu du site client (WSEC-03, audit du
 * 28/11/2026).
 *
 * ## Ce qui change
 *
 * La politique était servie en `Report-Only` : elle n'empêchait rien. Or la
 * session Firebase (jeton de rafraîchissement compris) vit en IndexedDB,
 * lisible par n'importe quel script de l'origine : une injection de script
 * suffisait à prendre un compte durablement.
 *
 * Elle est désormais **appliquée**, avec des hôtes restreints :
 *
 * - `connect-src` et `img-src` n'admettent plus que les services réellement
 *   appelés. C'est ce qui empêche un script injecté d'**exfiltrer** une session
 *   (`fetch` ou `new Image()` vers un serveur tiers) ; `img-src https:`
 *   laissait passer n'importe quelle image, donc n'importe quelle fuite ;
 * - `script-src` n'admet que nos scripts, GA4 et le chargeur Google utilisé
 *   par la fenêtre de connexion Firebase ;
 * - `'unsafe-eval'` n'est servi qu'en développement (React Refresh).
 *
 * ## Ce qui reste, et pourquoi
 *
 * `'unsafe-inline'` dans `script-src` : Next injecte ses scripts d'amorçage en
 * ligne. Le remplacer par un nonce rendrait **toutes** les pages dynamiques
 * (plus de cache statique), au prix de la vitesse sur la 4G de Brazzaville —
 * option écartée le 28/11/2026. Les restrictions d'hôtes ci-dessus ferment
 * l'exfiltration, qui est le dommage d'une injection ; elles ne l'empêchent
 * pas de s'exécuter.
 *
 * Toute violation est rapportée à Sentry (`lib/csp-report.ts`).
 *
 * ⚠️ Ajouter un service tiers (carte, chat, pixel) suppose de l'ajouter ici,
 * dans le même changement : sinon il est bloqué en production, en silence côté
 * serveur. `content-security-policy.test.ts` fige la liste.
 */
export interface CspEnv {
  nodeEnv: string | undefined;
  vercelEnv: string | undefined;
  apiUrl: string | undefined;
  sentryDsn: string | undefined;
  firebaseAuthDomain: string | undefined;
  clarityEnabled: boolean;
}

/** Hôtes d'images : Cloudinary (catalogue), avatars Google, Firebase Storage, balises GA4. */
const IMAGE_SOURCES = [
  'https://res.cloudinary.com',
  'https://*.googleusercontent.com',
  'https://firebasestorage.googleapis.com',
  'https://www.googletagmanager.com',
  'https://*.google-analytics.com',
];

const GOOGLE_ANALYTICS = [
  'https://www.googletagmanager.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
];

const CLARITY = ['https://www.clarity.ms', 'https://*.clarity.ms'];

/** Barre de commentaires Vercel, servie sur les seules préversions. */
const VERCEL_LIVE = {
  script: ['https://vercel.live'],
  connect: ['https://vercel.live', 'wss://ws-us3.pusher.com'],
  img: ['https://vercel.live', 'https://vercel.com'],
  frame: ['https://vercel.live'],
};

/** Domaine d'authentification Firebase s'il est personnalisé (pas `*.firebaseapp.com`). */
function authDomainSource(domain: string | undefined): string[] {
  const value = domain?.trim();
  if (!value || /\.firebaseapp\.com$/i.test(value)) return [];
  return /^[a-z0-9.-]+$/i.test(value) ? [`https://${value}`] : [];
}

export function contentSecurityPolicy(env: CspEnv): string {
  const dev = env.nodeEnv !== 'production';
  const preview = env.vercelEnv === 'preview';
  const clarity = env.clarityEnabled ? CLARITY : [];
  const vercel = preview
    ? VERCEL_LIVE
    : { script: [], connect: [], img: [], frame: [] };
  const reporting = cspReporting(env.sentryDsn, env.vercelEnv);
  const authDomain = authDomainSource(env.firebaseAuthDomain);

  const directives: Array<[string, ...string[]]> = [
    ['default-src', "'self'"],
    [
      'script-src',
      "'self'",
      "'unsafe-inline'",
      ...(dev ? ["'unsafe-eval'"] : []),
      'https://www.googletagmanager.com',
      // Chargé par `signInWithPopup` (fenêtre de connexion Google).
      'https://apis.google.com',
      ...clarity,
      ...vercel.script,
    ],
    ['style-src', "'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    ['font-src', "'self'", 'https://fonts.gstatic.com', 'data:'],
    ['img-src', "'self'", 'data:', 'blob:', ...IMAGE_SOURCES, ...clarity, ...vercel.img],
    [
      'connect-src',
      "'self'",
      ...apiConnectSources(env.apiUrl).split(' '),
      // Firebase Auth, jetons, installations et Cloud Messaging.
      'https://*.googleapis.com',
      'https://*.firebaseio.com',
      ...authDomain,
      'https://*.ingest.sentry.io',
      'https://*.ingest.de.sentry.io',
      ...GOOGLE_ANALYTICS,
      ...clarity,
      ...vercel.connect,
      // Rechargement à chaud du serveur de développement.
      ...(dev ? ['ws:', 'wss:'] : []),
    ],
    [
      'frame-src',
      "'self'",
      'https://*.firebaseapp.com',
      'https://accounts.google.com',
      ...authDomain,
      ...vercel.frame,
    ],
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
