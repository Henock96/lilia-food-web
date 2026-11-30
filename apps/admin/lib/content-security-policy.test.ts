import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  adminContentSecurityPolicy,
  generateNonce,
  type AdminCspEnv,
} from './content-security-policy';

const PROD: AdminCspEnv = {
  nonce: 'bm9uY2UtZGUtdGVzdA==',
  nodeEnv: 'production',
  vercelEnv: 'production',
  apiUrl: 'https://lilia-backend.onrender.com',
  sentryDsn: 'https://key@o1.ingest.de.sentry.io/42',
};

function directive(policy: string, name: string): string[] {
  const found = policy.split('; ').find((d) => d.startsWith(`${name} `) || d === name);
  return found ? found.split(' ').slice(1) : [];
}

const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

/** ADM-07 (audit admin du 29/11/2026). */
describe('adminContentSecurityPolicy', () => {
  const policy = adminContentSecurityPolicy(PROD);

  it('scripts : nonce + strict-dynamic, ni unsafe-inline ni unsafe-eval en production', () => {
    const script = directive(policy, 'script-src');
    expect(script).toEqual(["'self'", `'nonce-${PROD.nonce}'`, "'strict-dynamic'"]);
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it('eval et rechargement à chaud en développement seulement', () => {
    const dev = adminContentSecurityPolicy({ ...PROD, nodeEnv: 'development', vercelEnv: undefined });
    expect(directive(dev, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(dev, 'connect-src')).toContain('ws:');
    expect(dev).not.toContain('upgrade-insecure-requests');
  });

  it('interdit l’encadrement, les plugins et le détournement de <base>', () => {
    expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
    expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
    expect(policy).toContain('upgrade-insecure-requests');
  });

  it('laisse passer le backend, Firebase et Sentry', () => {
    expect(directive(policy, 'connect-src')).toEqual(
      expect.arrayContaining([
        "'self'",
        'https://lilia-backend.onrender.com',
        'https://*.googleapis.com',
        'https://securetoken.googleapis.com',
        'https://*.ingest.de.sentry.io',
      ]),
    );
    expect(directive(policy, 'frame-src')).toEqual(
      expect.arrayContaining(['https://*.firebaseapp.com', 'https://accounts.google.com']),
    );
  });

  it('laisse passer la police Inter (globals.css → Google Fonts)', () => {
    expect(directive(policy, 'style-src')).toContain('https://fonts.googleapis.com');
    expect(directive(policy, 'font-src')).toContain('https://fonts.gstatic.com');
    expect(read('app/globals.css')).toContain('fonts.googleapis.com');
  });

  it('rapporte les violations à Sentry', () => {
    expect(policy).toMatch(/report-uri https:\/\/o1\.ingest\.de\.sentry\.io\/api\/42\/security\//);
  });

  it('refuse un nonce qui injecterait une directive', () => {
    expect(() => adminContentSecurityPolicy({ ...PROD, nonce: "x'; script-src *" })).toThrow();
  });

  it('un nonce neuf à chaque appel, en base64', () => {
    const a = generateNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(generateNonce()).not.toBe(a);
  });
});

describe('câblage', () => {
  it('le proxy sert la politique bloquante, et la transmet à Next pour le nonce', () => {
    const proxy = read('proxy.ts');
    expect(proxy).toContain("'Content-Security-Policy'");
    expect(proxy).toContain('request: { headers: requestHeaders }');
    expect(proxy).not.toContain('Report-Only');
  });

  it('next.config ne sert plus de CSP statique en Report-Only', () => {
    expect(read('next.config.ts')).not.toContain('Content-Security-Policy-Report-Only');
  });

  it('le layout racine force le rendu dynamique, sans quoi aucun script ne porte le nonce', () => {
    expect(read('app/layout.tsx')).toContain('await connection()');
  });
});
