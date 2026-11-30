import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiClient = vi.fn();
vi.mock('@lilia/api-client', () => ({ apiClient: (...args: unknown[]) => apiClient(...args) }));

import {
  LEGACY_AUTH_STORAGE_KEY,
  loadSessionProfile,
  purgeLegacyAuthStorage,
  revokeServerSession,
  sentryUserOf,
} from './session-profile';

const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

beforeEach(() => {
  apiClient.mockReset();
});

/** ADM-09 (audit admin du 29/11/2026). */
describe('identité de l’opérateur hors serveur', () => {
  it('Sentry ne reçoit que l’identifiant et le rôle — jamais l’e-mail', () => {
    const user = { id: 'u1', role: 'ADMIN', email: 'ops@example.com', phone: '+242060000000' };
    expect(sentryUserOf(user as never)).toEqual({ id: 'u1', role: 'ADMIN' });
    expect(sentryUserOf(null)).toBeNull();
  });

  it('le provider passe par sentryUserOf, sans e-mail', () => {
    const provider = read('components/auth-provider.tsx');
    expect(provider).toContain('Sentry.setUser(sentryUserOf(user))');
    expect(provider).not.toMatch(/email:\s*user\.email/);
  });

  it('le store n’est plus persisté dans le navigateur', () => {
    const store = read('store/auth.ts');
    expect(store).not.toContain('persist(');
    expect(store).not.toContain('localStorage');
  });

  it('efface l’ancien profil persisté', () => {
    const storage = { removeItem: vi.fn() };
    purgeLegacyAuthStorage(storage);
    expect(storage.removeItem).toHaveBeenCalledWith(LEGACY_AUTH_STORAGE_KEY);
  });

  it('stockage bloqué ou absent : aucune exception', () => {
    expect(() =>
      purgeLegacyAuthStorage({
        removeItem: () => {
          throw new Error('SecurityError');
        },
      }),
    ).not.toThrow();
    expect(() => purgeLegacyAuthStorage(undefined)).not.toThrow();
  });

  it('relit le profil sur GET /users/me', async () => {
    apiClient.mockResolvedValue({ user: { id: 'u1', role: 'RESTAURATEUR' } });
    await expect(loadSessionProfile('tok')).resolves.toEqual({ id: 'u1', role: 'RESTAURATEUR' });
    expect(apiClient).toHaveBeenCalledWith('/users/me', { token: 'tok' });
  });

  it('compte pas encore synchronisé : null', async () => {
    apiClient.mockResolvedValue({ user: null });
    await expect(loadSessionProfile('tok')).resolves.toBeNull();
  });
});

/** ADM-08 (audit admin du 29/11/2026). */
describe('déconnexion côté serveur', () => {
  it('appelle POST /users/me/logout avec le jeton encore valable', async () => {
    apiClient.mockResolvedValue({ revoked: true });
    await revokeServerSession('tok');
    expect(apiClient).toHaveBeenCalledWith(
      '/users/me/logout',
      expect.objectContaining({ method: 'POST', token: 'tok' }),
    );
  });

  it('un échec réseau n’empêche pas de se déconnecter', async () => {
    apiClient.mockImplementation(async () => {
      throw new Error('offline');
    });
    await expect(revokeServerSession('tok')).resolves.toBeUndefined();
  });

  it('sans jeton : aucun appel', async () => {
    await revokeServerSession(null);
    expect(apiClient).not.toHaveBeenCalled();
  });

  it.each(['components/layout/sidebar.tsx', 'components/layout/user-menu.tsx'])(
    '%s révoque la session avant signOut Firebase',
    (file) => {
      const source = read(file);
      const revoke = source.indexOf('await revokeServerSession(');
      const signOut = source.indexOf('await signOut(getFirebaseAuth())');
      expect(revoke).toBeGreaterThan(-1);
      expect(revoke).toBeLessThan(signOut);
    },
  );
});
