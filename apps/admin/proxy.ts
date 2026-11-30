import { type NextRequest, NextResponse } from 'next/server';
import { adminContentSecurityPolicy, generateNonce } from './lib/content-security-policy';

// Toutes les routes sont protégées sauf l'authentification. La présence du
// cookie `firebase-token` (HttpOnly, posé par /api/auth/session) est vérifiée
// côté serveur AVANT le rendu — defense-in-depth en plus du gating client
// (`(protected)/layout.tsx`). Le rôle ADMIN/RESTAURATEUR reste vérifié côté
// client + backend (le cookie ne sert qu'à la présence de session).
const PUBLIC_PATHS = ['/connexion'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('firebase-token')?.value;

  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  if (!isPublic && !token) {
    const url = new URL('/connexion', request.url);
    return NextResponse.redirect(url);
  }

  // ADM-07 — CSP appliquée, à nonce tiré par requête (voir
  // `lib/content-security-policy.ts`). Next lit la politique dans les en-têtes
  // de la REQUÊTE pour marquer ses propres scripts du nonce : elle doit donc
  // être posée des deux côtés.
  const csp = adminContentSecurityPolicy({
    nonce: generateNonce(),
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
    sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

// Next.js 16 lit proxy.ts — on réexporte sous le nom middleware pour compatibilité
export { proxy as middleware };

export const config = {
  // `robots.txt` doit être exclu : toutes les routes étant protégées, le
  // middleware le redirigeait vers `/connexion`, ce qui le rendait illisible
  // pour les robots — le fichier existait mais n'était jamais servi.
  // Même raison pour le service worker des notifications et son icône : le
  // navigateur revérifie le script sans garantie de session, et une redirection
  // vers `/connexion` ferait échouer la mise à jour du worker.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|push-sw.js|icon-192.png|api).*)'],
};
