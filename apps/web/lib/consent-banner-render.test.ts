import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock('@/lib/analytics');
});

async function render(trackers: { ga4: boolean; clarity: boolean }) {
  vi.doMock('@/lib/analytics', () => ({
    ga4Enabled: trackers.ga4,
    clarityEnabled: trackers.clarity,
    GA_MEASUREMENT_ID: trackers.ga4 ? 'G-TEST' : '',
  }));
  vi.stubGlobal('React', React);
  const { ConsentBanner, ConsentSettingsButton } = await import('../components/analytics/consent-banner');
  return {
    banner: renderToStaticMarkup(React.createElement(ConsentBanner)),
    settings: renderToStaticMarkup(React.createElement(ConsentSettingsButton, {})),
  };
}

/** WSEC-05 — le bandeau de consentement à la mesure d'audience. */
describe('ConsentBanner', () => {
  it('ne s’affiche pas quand aucun outil de mesure n’est configuré : rien à consentir', async () => {
    const { banner, settings } = await render({ ga4: false, clarity: false });
    expect(banner).toBe('');
    expect(settings).toBe('');
  });

  it('demande l’accord avant tout choix, avec un refus aussi simple qu’un accord', async () => {
    const { banner, settings } = await render({ ga4: true, clarity: false });
    expect(banner).toContain('Refuser');
    expect(banner).toContain('Accepter');
    expect(banner).toContain('href="/confidentialite"');
    expect(banner).toContain('Rien n’est mesuré sans votre accord');
    expect(settings).toContain('Gérer les cookies');
  });
});
