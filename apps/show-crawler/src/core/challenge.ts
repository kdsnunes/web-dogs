// Detecta quando a fonte respondeu com uma página de verificação (Cloudflare) em vez do conteúdo.
// Uma página dessas pode vir com status 200, então só o código HTTP não basta.

export interface ChallengeVerdict {
  blocked: boolean;
  /** Motivo legível quando bloqueado; nulo caso contrário. */
  reason: string | null;
}

interface HeaderReader {
  get(name: string): string | null;
}

// "challenge-platform/scripts/jsd" é o script passivo que o Cloudflare injeta em páginas normais,
// por isso não conta. Só os marcadores da página de desafio em si.
const BODY_MARKERS: Array<[RegExp, string]> = [
  [/<title>\s*just a moment/i, 'página "Just a moment"'],
  [/<title>\s*attention required/i, 'página "Attention Required"'],
  [/cf-browser-verification|cf_chl_opt|cf-chl-|challenges\.cloudflare\.com\/cdn-cgi\/challenge-platform\/h\//i, 'script de desafio do Cloudflare'],
  [/enable javascript and cookies to continue/i, 'pedido para habilitar JavaScript e cookies'],
];

export function detectChallenge(input: {
  status: number;
  headers: HeaderReader;
  body: string;
}): ChallengeVerdict {
  const mitigated = input.headers.get('cf-mitigated');
  if (mitigated) return { blocked: true, reason: `cabeçalho cf-mitigated: ${mitigated}` };

  const viaCloudflare = /cloudflare/i.test(input.headers.get('server') ?? '');
  if (viaCloudflare && (input.status === 403 || input.status === 503)) {
    return { blocked: true, reason: `HTTP ${input.status} servido pelo Cloudflare` };
  }

  for (const [pattern, reason] of BODY_MARKERS) {
    if (pattern.test(input.body)) return { blocked: true, reason };
  }
  return { blocked: false, reason: null };
}
