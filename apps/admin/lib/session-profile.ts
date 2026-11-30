import { apiClient } from '@lilia/api-client';
import type { User } from '@lilia/types';

/**
 * Identité de l'opérateur hors du serveur (audit admin du 29/11/2026, ADM-09).
 *
 * Le profil complet (e-mail, téléphone, rôle, capacités) était persisté dans
 * `localStorage['lilia-admin-auth']` : sur un poste partagé, il restait lisible
 * par quiconque ouvre la console, et survivait à la session. Il ne vit plus
 * qu'en mémoire ; au rechargement, il est relu sur `GET /users/me` une fois la
 * session Firebase restaurée. Le serveur reste la seule source du rôle et des
 * capacités — une copie locale ne servait qu'à l'affichage, et pouvait mentir.
 */

/** Ancienne clé de persistance du store d'authentification. */
export const LEGACY_AUTH_STORAGE_KEY = 'lilia-admin-auth';

/**
 * Efface le profil laissé par les versions précédentes. Sans cela, il resterait
 * indéfiniment dans le navigateur des opérateurs déjà connectés.
 */
export function purgeLegacyAuthStorage(storage: Pick<Storage, 'removeItem'> | undefined): void {
  try {
    storage?.removeItem(LEGACY_AUTH_STORAGE_KEY);
  } catch {
    // Stockage bloqué (navigation privée stricte) : rien à effacer.
  }
}

/**
 * Ce que Sentry apprend de l'opérateur : de quoi regrouper les erreurs par
 * compte et par rôle, pas de quoi le contacter. L'e-mail partait chez un tiers.
 */
export function sentryUserOf(user: Pick<User, 'id' | 'role'> | null): { id: string; role: string } | null {
  return user ? { id: user.id, role: user.role } : null;
}

/** `GET /users/me` répond `{ user }` (ou `null` pour un compte pas encore synchronisé). */
export async function loadSessionProfile(token: string): Promise<User | null> {
  const res = await apiClient<{ user: User | null } | User | null>('/users/me', { token });
  if (!res) return null;
  return 'user' in res ? res.user : res;
}

/**
 * Déconnexion côté serveur (ADM-08) : pour un ADMIN, le backend révoque ses
 * jetons — un jeton intercepté cesse d'ouvrir les routes `/admin/*`. À appeler
 * AVANT `signOut` Firebase, tant que le jeton est valable.
 *
 * Au mieux : un réseau coupé ne doit pas empêcher de quitter le poste. Plafonné
 * à 5 s pour la même raison — un backend endormi (Render) ne retient pas
 * l'opérateur sur la page.
 */
export async function revokeServerSession(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await apiClient('/users/me/logout', {
      method: 'POST',
      token,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // La déconnexion locale continue ; le jeton expire de lui-même (≤ 1 h).
  }
}
