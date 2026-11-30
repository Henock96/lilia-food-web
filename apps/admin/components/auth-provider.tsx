'use client';

import { useEffect } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import * as Sentry from '@sentry/nextjs';
import { getFirebaseAuth } from '@/lib/firebase';
import { setSessionCookie, clearSessionCookie } from '@/lib/session';
import { releaseBrowserPush } from '@/lib/push-loader';
import { loadSessionProfile, purgeLegacyAuthStorage, sentryUserOf } from '@/lib/session-profile';
import { useAuthStore } from '@/store/auth';

/**
 * Admin AuthProvider — gestion du token, et du profil au rechargement.
 * Le sync backend est fait directement dans la page connexion,
 * pour éviter une race condition (double sync concurrent).
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { user, setUser, setToken, setLoading, signOut } = useAuthStore();

  // ADM-09 — le profil n'est plus persisté : effacer celui des versions
  // précédentes, resté dans le navigateur des opérateurs déjà connectés.
  useEffect(() => {
    purgeLegacyAuthStorage(typeof window === 'undefined' ? undefined : window.localStorage);
  }, []);

  // Contexte Sentry : suit l'utilisateur du store (login depuis la page connexion,
  // logout depuis la sidebar ou l'expiration de session Firebase). Identifiant
  // et rôle seulement : l'e-mail de l'opérateur ne part pas chez un tiers (ADM-09).
  useEffect(() => {
    Sentry.setUser(sentryUserOf(user));
  }, [user]);

  useEffect(() => {
    // Premier appel = session restaurée au chargement de la page. Le profil,
    // qui n'est plus persisté (ADM-09), est relu sur le serveur à ce moment-là
    // seulement : une connexion ultérieure passe par la page connexion, qui le
    // synchronise elle-même.
    let restoring = true;
    // `onIdTokenChanged` fire aussi au refresh auto Firebase (~1h) — sans ça,
    // le cookie expirait et le middleware éjectait l'admin actif (LIL-97).
    const unsubscribe = onIdTokenChanged(getFirebaseAuth(), async (firebaseUser) => {
      const restoringNow = restoring;
      restoring = false;
      if (firebaseUser) {
        try {
          const token = await firebaseUser.getIdToken();
          setToken(token);
          await setSessionCookie(token);
          if (restoringNow && !useAuthStore.getState().user) {
            // Échec (réseau, backend endormi) : `user` reste vide et la garde
            // des pages protégées renvoie vers la connexion.
            setUser(await loadSessionProfile(token));
          }
        } catch {
          // token refresh ou profil impossible
        }
      } else {
        // Firebase session terminée (déconnexion ou expiration)
        // Expiration ou révocation : plus de jeton pour prévenir le serveur,
        // mais le désabonnement local suffit à ce que ce navigateur cesse de
        // recevoir les alertes du compte parti (poste partagé).
        void releaseBrowserPush(null);
        signOut();
        await clearSessionCookie();
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [setUser, setToken, setLoading, signOut]);

  return <>{children}</>;
}
