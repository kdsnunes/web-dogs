// Teste de acesso: o servidor onde isto roda consegue ler o DogShow sem cair em verificação?
// Faz poucas requisições (calendário e índice de resultados de um evento), com o mesmo
// User-Agent e o mesmo cabeçalho do coletor, e diz qual é o IP de saída.
// Saída 0 = acesso normal; 3 = bloqueado ou conteúdo inesperado.
import { appendFileSync } from 'node:fs';
import { loadConfig } from './config';
import { ChallengeError, HttpSession, HttpStatusError, Throttle } from './core/http';
import { parseEvents, parseResultsIndex } from './sources/dogshow/parse';

const BASE = 'https://www.dogshow.com.br';

interface Step {
  name: string;
  ok: boolean;
  detail: string;
}

async function egress(): Promise<string> {
  try {
    const res = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(10_000) });
    const info = (await res.json()) as { ip?: string; org?: string; country?: string; city?: string };
    return `${info.ip ?? '?'} · ${info.org ?? '?'} · ${[info.city, info.country].filter(Boolean).join('/')}`;
  } catch {
    return 'não foi possível descobrir';
  }
}

async function main(): Promise<number> {
  const config = loadConfig();
  const steps: Step[] = [];
  const ip = await egress();
  const year = new Date().getFullYear();

  const throttle = new Throttle({ minIntervalMs: config.minIntervalMs });
  const session = () =>
    new HttpSession({ userAgent: config.userAgent, throttle, defaultCharset: 'windows-1252', retries: 0 });

  // 1. Calendário
  let firstEventId: string | null = null;
  try {
    const page = await session().get(`${BASE}/Eventos/eventos.asp?ano=${year}`);
    const { events } = parseEvents(page.body);
    firstEventId = events[0]?.sourceEventId ?? null;
    steps.push({
      name: 'Calendário',
      ok: events.length > 0,
      detail: `HTTP ${page.status}, ${events.length} evento(s) em ${year}, server=${page.headers.get('server')}, cf-ray=${page.headers.get('cf-ray') ?? '-'}`,
    });
  } catch (error) {
    steps.push({ name: 'Calendário', ok: false, detail: describe(error) });
  }

  // 2. Índice de resultados de um evento (exige a sessão com cookie do site)
  if (firstEventId) {
    try {
      const page = await session().get(`${BASE}/Resultados/ativaresultadoget.asp?Evento=${encodeURIComponent(firstEventId)}`);
      const index = parseResultsIndex(page.body);
      steps.push({
        name: 'Resultados',
        ok: true,
        detail: `HTTP ${page.status}, evento ${firstEventId}, ${index.breeds.length} raça(s) no índice`,
      });
    } catch (error) {
      steps.push({ name: 'Resultados', ok: false, detail: describe(error) });
    }
  }

  const passed = steps.length >= 2 && steps.every((s) => s.ok);
  const lines = [
    `IP de saída: ${ip}`,
    ...steps.map((s) => `${s.ok ? 'OK    ' : 'FALHOU'} ${s.name}: ${s.detail}`),
    passed ? 'Resultado: acesso normal.' : 'Resultado: acesso comprometido neste ambiente.',
  ];
  console.log(lines.join('\n'));

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    appendFileSync(summaryFile, `### Teste de acesso ao DogShow\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
  }
  return passed ? 0 : 3;
}

function describe(error: unknown): string {
  if (error instanceof ChallengeError) return `verificação detectada: ${error.reason}`;
  if (error instanceof HttpStatusError) return `HTTP ${error.status} em ${error.url}`;
  return error instanceof Error ? error.message : String(error);
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(describe(error));
    process.exit(1);
  },
);
