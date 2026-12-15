import { describe, expect, it } from 'vitest';
import { detectChallenge } from './challenge';

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

describe('detectChallenge', () => {
  it('não bloqueia uma página normal, mesmo com o script passivo do Cloudflare', () => {
    const body =
      '<html><body><table></table><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>';
    const verdict = detectChallenge({ status: 200, headers: headers({ server: 'cloudflare' }), body });
    expect(verdict).toEqual({ blocked: false, reason: null });
  });

  it('reconhece a página "Just a moment" mesmo com status 200', () => {
    const verdict = detectChallenge({
      status: 200,
      headers: headers({}),
      body: '<html><head><title>Just a moment...</title></head></html>',
    });
    expect(verdict.blocked).toBe(true);
  });

  it('reconhece o cabeçalho cf-mitigated', () => {
    const verdict = detectChallenge({ status: 403, headers: headers({ 'cf-mitigated': 'challenge' }), body: '' });
    expect(verdict.blocked).toBe(true);
    expect(verdict.reason).toContain('cf-mitigated');
  });

  it('trata 403 e 503 do Cloudflare como bloqueio', () => {
    for (const status of [403, 503]) {
      expect(detectChallenge({ status, headers: headers({ server: 'cloudflare' }), body: 'x' }).blocked).toBe(true);
    }
  });

  it('não confunde 503 de outro servidor com desafio', () => {
    expect(detectChallenge({ status: 503, headers: headers({ server: 'nginx' }), body: 'x' }).blocked).toBe(false);
  });
});
