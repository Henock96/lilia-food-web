import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Bricolage_Grotesque, Inter } from 'next/font/google';
import { Toaster } from 'sonner';
import { AnalyticsProvider } from '@/components/analytics/analytics-provider';
import { ConsentBanner } from '@/components/analytics/consent-banner';
import { Providers } from '@/components/providers';
import { PushBridge } from '@/components/push/push-bridge';
import { ScrollToTop } from '@/components/ui/scroll-to-top';
import { SITE_URL } from '@/lib/site';
import './globals.css';

/**
 * Polices auto-hébergées par Next au moment du build : le navigateur les
 * télécharge depuis notre domaine, en parallèle du CSS et non à sa suite.
 * `display: 'swap'` affiche immédiatement le texte dans la police système en
 * attendant — mieux vaut un texte lisible tout de suite qu'un blanc.
 */
const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-bricolage',
  display: 'swap',
});

// `alternates.canonical` n'est VOLONTAIREMENT pas défini ici : une valeur
// posée sur le layout racine est héritée par toutes les routes descendantes
// qui ne la surchargent pas. Avec `canonical: '/'`, chaque page déclarait la
// home comme sa version de référence — Google n'indexait donc que la home.
// Chaque page publique définit désormais son propre canonical.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Lilia Food — Commande et livraison de repas à Brazzaville',
    template: '%s | Lilia Food',
  },
  // Marketplace multi-vendeurs, pas une simple livraison de restaurants :
  // restaurants, cuisines maison et boutiques de boissons ; livraison ou
  // retrait selon le vendeur ; MTN MoMo et Airtel Money (pawaPay). Les
  // boulangeries ne sont citées nulle part tant qu'aucune n'est publiée.
  description:
    'Commande auprès des restaurants, cuisines maison et boutiques de Brazzaville. Livraison ou retrait selon le vendeur, paiement MTN MoMo ou Airtel Money.',
  keywords: ['Brazzaville', 'livraison de repas', 'cuisine maison', 'restaurant', 'commander en ligne', 'MTN MoMo', 'Airtel Money', 'Congo'],
  authors: [{ name: 'Lilia Food' }],
  manifest: '/manifest.json',
  openGraph: {
    title: 'Lilia Food — Commande et livraison de repas à Brazzaville',
    description: 'Restaurants, cuisines maison et boutiques de Brazzaville au même endroit. Livraison ou retrait, paiement MTN MoMo ou Airtel Money.',
    url: SITE_URL,
    siteName: 'Lilia Food',
    locale: 'fr_CG',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Lilia Food',
    description: 'Commande tes repas à Brazzaville, livrés ou à retirer sur place.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Lilia Food',
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  // orange500 de l'app. Pas de variante sombre : le site n'a pas de mode sombre,
  // et une barre noire au-dessus d'une page crème annonçait le contraire (UX-07).
  themeColor: '#E8541F',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${bricolage.variable}`}
      suppressHydrationWarning
    >
      <body>
        {/* Le contenu arrive en flux et n'est révélé que par JavaScript : sans
            lui, la page restait blanche sans explication (PERF-10). */}
        <noscript>
          <p style={{ padding: '1rem', textAlign: 'center' }}>
            Lilia Food a besoin de JavaScript pour afficher ses pages. Activez-le dans votre navigateur, puis rechargez la page.
          </p>
        </noscript>
        <Suspense>
          <Providers>
            {children}
            <ScrollToTop />
            <AnalyticsProvider />
            <ConsentBanner />
            <PushBridge />
            <Toaster
              position="top-center"
              richColors
              toastOptions={{
                style: { fontFamily: 'var(--font-sans)' },
              }}
            />
          </Providers>
        </Suspense>
      </body>
    </html>
  );
}
