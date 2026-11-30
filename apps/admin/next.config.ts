import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';
import path from 'path';
import { cspReporting } from './lib/csp-report';


const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: path.resolve(__dirname, '../..'),
  },
  images: {
    // Back-office interne : les images (menus, vitrine, produits…) sont des
    // URLs saisies librement par les admins / restaurateurs (y compris via le
    // mobile admin) — un allowlist d'hôtes serait du whack-a-mole permanent.
    // On désactive l'optimiseur next/image pour l'admin : sans le proxy
    // `/_next/image`, le vecteur d'open-proxy/DoS disparaît et tous les hôtes
    // passent. L'optimisation n'a aucun intérêt sur un dashboard à faible trafic.
    unoptimized: true,
  },
  /**
   * Proxy de développement uniquement.
   *
   * Ce rewrite était actif en production, et le matcher du middleware
   * (`proxy.ts`) exclut tout chemin commençant par `api` : `/api-proxy/*`
   * n'était donc protégé par rien. N'importe qui pouvait appeler
   * `https://lilia-food-admin.vercel.app/api-proxy/vendors` et atteindre le
   * backend de production sans authentification.
   *
   * L'autorisation elle-même n'était pas contournable — le backend continue
   * d'exiger le Bearer token Firebase. Le problème était le relais : masquage
   * d'IP, contournement d'un rate-limiting par IP, et amplification de charge
   * vers un service Render qui s'endort, le tout imputé à notre domaine et à
   * notre quota Vercel.
   *
   * En production l'admin appelle `NEXT_PUBLIC_API_URL` directement (vérifié
   * dans les bundles servis) : ce rewrite n'y servait à rien. Il reste utile
   * en local, où `.env.local` pointe `NEXT_PUBLIC_API_URL` sur `/api-proxy`
   * pour éviter les problèmes de CORS.
   */
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    // Plus de repli silencieux sur la production (CFG-001) : sans
    // `BACKEND_URL`, le proxy local relayait vers la vraie base. La cible doit
    // être un choix écrit dans `.env.local` — y compris quand ce choix est la
    // production.
    const backendUrl = process.env.BACKEND_URL?.trim();
    if (!backendUrl) {
      throw new Error(
        'BACKEND_URL absent de apps/admin/.env.local : le proxy /api-proxy ne sait pas ' +
          'vers quel backend relayer. Il ne retombe plus sur la production.',
      );
    }
    return [
      {
        source: '/api-proxy/:path*',
        destination: `${backendUrl}/:path*`,
      },
    ];
  },

  /**
   * En-têtes de sécurité — aucun n'était servi.
   *
   * L'enjeu est plus fort que sur le site vitrine : une page tierce pouvant
   * encadrer ce back-office peut détourner les clics d'un administrateur
   * authentifié sur des actions irréversibles (valider un vendeur, confirmer
   * un paiement, supprimer). `frame-ancestors 'none'` ferme ce vecteur.
   *
   * `noindex` est déjà posé en métadonnée ; `X-Robots-Tag` le double au
   * niveau HTTP, y compris sur les réponses non-HTML.
   *
   * La CSP n'est plus servie ici (ADM-07) : appliquée, elle repose sur un
   * nonce tiré à chaque requête, donc posée par `proxy.ts`
   * (`lib/content-security-policy.ts`). Reste ici le groupe de rapports
   * qu'elle référence (`report-to`).
   */
  async headers() {
    // Rapports envoyés à Sentry (L0-10). Absent en local, faute de DSN.
    const reporting = cspReporting(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.VERCEL_ENV);

    return [
      {
        source: '/:path*',
        headers: [
          ...reporting.headers,
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // Un back-office ne doit jamais fuiter ses URLs vers l'extérieur :
          // elles contiennent des identifiants de commandes et de vendeurs.
          { key: 'Referrer-Policy', value: 'no-referrer' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()',
          },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // Slugs du projet Sentry — définis en env Vercel (diffèrent entre web et admin).
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Upload des source maps au build Vercel (nécessite SENTRY_AUTH_TOKEN en env).
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Logs verbeux du plugin uniquement en CI.
  silent: !process.env.CI,
});
