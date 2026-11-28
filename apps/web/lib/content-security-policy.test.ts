import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, type CspEnv } from './content-security-policy';

const PROD: CspEnv = {
  nodeEnv: 'production',
  vercelEnv: 'production',
  apiUrl: 'https://lilia-backend.onrender.com',
  sentryDsn: 'https://key@o1.ingest.de.sentry.io/42',
  firebaseAuthDomain: 'lilia-food.firebaseapp.com',
  clarityEnabled: false,
};

function directive(policy: string, name: string): string[] {
  const found = policy.split('; ').find((d) => d.startsWith(`${name} `) || d === name);
  return found ? found.split(' ').slice(1) : [];
}

describe('contentSecurityPolicy (WSEC-03)', () => {
  const policy = contentSecurityPolicy(PROD);

  it("n'autorise pas eval en production", () => {
    expect(directive(policy, 'script-src')).not.toContain("'unsafe-eval'");
  });

  it('ne laisse plus partir une image vers n’importe quel hôte : `https:` fermait mal l’exfiltration', () => {
    const img = directive(policy, 'img-src');
    expect(img).not.toContain('https:');
    expect(img).not.toContain('*');
    expect(img).toContain('https://res.cloudinary.com');
  });

  it('ne laisse les connexions partir que vers les services appelés', () => {
    const connect = directive(policy, 'connect-src');
    expect(connect).not.toContain('https:');
    expect(connect).toEqual(expect.arrayContaining([
      "'self'",
      'https://lilia-backend.onrender.com',
      'https://*.googleapis.com',
      'https://*.ingest.de.sentry.io',
      'https://*.google-analytics.com',
    ]));
  });

  it('admet GA4 et la fenêtre de connexion Google', () => {
    expect(directive(policy, 'script-src')).toEqual(
      expect.arrayContaining(['https://www.googletagmanager.com', 'https://apis.google.com']),
    );
    expect(directive(policy, 'frame-src')).toEqual(
      expect.arrayContaining(['https://*.firebaseapp.com', 'https://accounts.google.com']),
    );
  });

  it('interdit l’encadrement, les plugins et le détournement de <base>', () => {
    expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
    expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
    expect(policy).toContain('upgrade-insecure-requests');
  });

  it('rapporte les violations à Sentry', () => {
    expect(policy).toMatch(/report-uri https:\/\/o1\.ingest\.de\.sentry\.io\/api\/42\/security\//);
  });

  it('autorise eval et le rechargement à chaud en développement seulement', () => {
    const dev = contentSecurityPolicy({ ...PROD, nodeEnv: 'development', vercelEnv: undefined });
    expect(directive(dev, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(dev, 'connect-src')).toContain('ws:');
    expect(dev).not.toContain('upgrade-insecure-requests');
  });

  it('n’ouvre la barre Vercel que sur les préversions', () => {
    expect(policy).not.toContain('vercel.live');
    expect(contentSecurityPolicy({ ...PROD, vercelEnv: 'preview' })).toContain('https://vercel.live');
  });

  it('ajoute Clarity seulement quand il est configuré', () => {
    expect(policy).not.toContain('clarity.ms');
    expect(directive(contentSecurityPolicy({ ...PROD, clarityEnabled: true }), 'script-src'))
      .toContain('https://www.clarity.ms');
  });

  it('admet un domaine d’authentification personnalisé, jamais une valeur malformée', () => {
    const custom = contentSecurityPolicy({ ...PROD, firebaseAuthDomain: 'auth.liliafood.com' });
    expect(directive(custom, 'frame-src')).toContain('https://auth.liliafood.com');
    const hostile = contentSecurityPolicy({ ...PROD, firebaseAuthDomain: "x; script-src *" });
    expect(hostile).not.toContain('script-src *');
  });
});
