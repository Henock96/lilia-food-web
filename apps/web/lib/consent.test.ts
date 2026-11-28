import { describe, expect, it } from 'vitest';
import {
  analyticsCookieNames,
  CONSENT_KEY,
  CONSENT_MAX_AGE_MS,
  cookieDomains,
  readConsent,
  writeConsent,
} from './consent';

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

describe('consentement à la mesure (WSEC-05)', () => {
  it('refus par défaut : sans choix, rien n’est accordé', () => {
    expect(readConsent(memory())).toBe('unknown');
    expect(readConsent(null)).toBe('unknown');
  });

  it('retient un accord et un refus', () => {
    const s = memory();
    writeConsent(s, true, 1_000);
    expect(readConsent(s, 2_000)).toBe('granted');
    writeConsent(s, false, 3_000);
    expect(readConsent(s, 4_000)).toBe('denied');
  });

  it('redemande au bout de 13 mois', () => {
    const s = memory();
    writeConsent(s, true, 0);
    expect(readConsent(s, CONSENT_MAX_AGE_MS)).toBe('granted');
    expect(readConsent(s, CONSENT_MAX_AGE_MS + 1)).toBe('unknown');
  });

  it('ignore une valeur illisible, d’une autre version ou datée du futur', () => {
    const s = memory();
    s.map.set(CONSENT_KEY, '{oops');
    expect(readConsent(s)).toBe('unknown');
    s.map.set(CONSENT_KEY, JSON.stringify({ v: 0, analytics: true, at: 1 }));
    expect(readConsent(s, 2)).toBe('unknown');
    s.map.set(CONSENT_KEY, JSON.stringify({ v: 1, analytics: true, at: 10 }));
    expect(readConsent(s, 5)).toBe('unknown');
  });

  it('ne casse pas quand le stockage lève (navigation privée)', () => {
    const hostile = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(readConsent(hostile)).toBe('unknown');
    expect(() => writeConsent(hostile, true)).not.toThrow();
  });

  it('repère les cookies GA à effacer, pas les autres', () => {
    expect(analyticsCookieNames('_ga=1; firebase-token=1; _ga_ABC123=2; _gid=3; theme=x'))
      .toEqual(['_ga', '_ga_ABC123', '_gid']);
  });

  it('efface sur l’hôte et ses domaines parents', () => {
    expect(cookieDomains('www.liliafood.com')).toEqual(['', '.www.liliafood.com', '.liliafood.com']);
  });
});
