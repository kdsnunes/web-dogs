// Programação de exposições lida na circular. Listar uma panamericana ou
// latinoamericana não é oferta de título: é o que o evento vai realizar, e o
// país ao lado do juiz é o que o cartaz escreveu.

export interface ProgramJudge {
  name: string;
  countryCode: string | null;
  country: string | null;
}

export interface ProgramShow {
  name: string;
  kind: 'latinoamericana' | 'panamericana' | 'internacional' | 'nacional' | 'especializada' | 'outra';
  judges: ProgramJudge[];
}

const COUNTRIES: Record<string, string> = {
  ARG: 'Argentina',
  BOL: 'Bolívia',
  BRA: 'Brasil',
  CHI: 'Chile',
  CHL: 'Chile',
  COL: 'Colômbia',
  DEU: 'Alemanha',
  ENG: 'Inglaterra',
  ESP: 'Espanha',
  FRA: 'França',
  GBR: 'Reino Unido',
  GER: 'Alemanha',
  ITA: 'Itália',
  MEX: 'México',
  PAR: 'Paraguai',
  PER: 'Peru',
  POR: 'Portugal',
  PRT: 'Portugal',
  PRY: 'Paraguai',
  URY: 'Uruguai',
  URU: 'Uruguai',
  USA: 'Estados Unidos',
};

const HEADING = /exposi[cç][aã]o/i;
const ANNIVERSARY = /exposi[cç][aã]o\s+de\s+anivers/i;
const JUDGE = /ju[ií]za?\s*:\s*(.+)/i;

/** Exposições e juízes citados no texto. Não cria título. */
export function parseShowProgram(text: string): ProgramShow[] {
  const lines = text.split(/\n/).map(cleanLine).filter(Boolean);
  const shows: ProgramShow[] = [];
  let current: ProgramShow | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (HEADING.test(line) && !ANNIVERSARY.test(line)) {
      let name = showName(line);
      const next = lines[index + 1];
      if (next && /ra[cç]a\s*$/i.test(name) && !JUDGE.test(next) && !HEADING.test(next)) {
        const continuation = next.replace(/^[^A-Za-zÀ-ú0-9]+/, '').replace(/^[A-Z]\s+(?=[A-ZÀ-Ú])/, '');
        name = `${name} ${continuation}`;
        index += 1;
      }
      current = { name: tidy(name), kind: kindOf(name), judges: [] };
      shows.push(current);
      continue;
    }
    const judge = JUDGE.exec(line);
    const parsed = judge?.[1] ? parseJudge(judge[1]) : null;
    if (parsed && current) current.judges.push(parsed);
  }

  return shows.filter((show) => show.name.length > 8);
}

function cleanLine(line: string): string {
  return line.replace(/[|]/g, ' ').replace(/\s+/g, ' ').trim();
}

function showName(line: string): string {
  const match = /((?:\d+\s*[ºªo°.]?\s*)?exposi[cç][aã]o\b.*)$/i.exec(line);
  return tidy(match?.[1] ?? line);
}

function tidy(value: string): string {
  return value
    .replace(/\s+[A-Z]$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function kindOf(name: string): ProgramShow['kind'] {
  const key = name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
  if (key.includes('LATINO')) return 'latinoamericana';
  if (key.includes('PANAMERICANA')) return 'panamericana';
  if (key.includes('INTERNACIONAL')) return 'internacional';
  if (key.includes('ESPECIALIZADA')) return 'especializada';
  if (key.includes('NACIONAL')) return 'nacional';
  return 'outra';
}

function parseJudge(rest: string): ProgramJudge | null {
  const cleaned = rest.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
  const match = /^(.+?)\s+-\s+([A-Za-z]{2,3})\b/.exec(cleaned);
  const rawName = match?.[1] ?? cleaned;
  const name = rawName.replace(/^[^A-Za-zÀ-ú]+/, '').replace(/\s+/g, ' ').trim();
  if (name.length < 3) return null;
  const countryCode = match?.[2]?.toUpperCase() ?? null;
  return { name, countryCode, country: countryCode ? (COUNTRIES[countryCode] ?? null) : null };
}
