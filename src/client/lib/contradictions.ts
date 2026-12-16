export type CheckId = 'branchNaming' | 'mergePolicy' | 'testRunner';

export interface Voice {
  says: string;
  gps: string;
  test: (line: string) => boolean;
}

export interface ContradictionCheck {
  id: CheckId;
  topic: string;
  inScope: (line: string, heading: string) => boolean;
  voices: [Voice, Voice];
}

export interface Quote {
  line: number;
  text: string;
}

export interface VoiceFile {
  path: string;
  quotes: Quote[];
}

export interface Side {
  says: string;
  gps: string;
  files: VoiceFile[];
}

export interface Contradiction {
  id: CheckId;
  topic: string;
  sides: [Side, Side];
}

export interface CheckedText {
  path: string;
  text: string;
}

const MAX_QUOTE = 200;
const TYPE_PREFIX = /`(?:feature|fix|bugfix|hotfix|refactor|chore)\/[^`]*`/i;
const BANNED_PREFIX = /\bno\b[^.;]*`(?:feature|fix|bugfix|hotfix|refactor|chore)\/|\bno other prefix\b/i;
const TICKET_FIRST = /`<?[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*>?_[a-z][a-z0-9_]*`/;

export const CHECKS: ContradictionCheck[] = [
  {
    id: 'branchNaming',
    topic: 'Branch naming',
    inScope: (line, heading) => /\bbranch/i.test(line) || /\bbranch/i.test(heading),
    voices: [
      { says: 'Start branches with a type prefix, like feature/ or fix/', gps: 'Turn left onto feature/ Street!', test: line => TYPE_PREFIX.test(line) && !BANNED_PREFIX.test(line) },
      { says: 'Start branches with the ticket key, no prefix', gps: 'Recalculating... take KEY-123_snake_case Avenue!', test: line => TICKET_FIRST.test(line) || BANNED_PREFIX.test(line) },
    ],
  },
  {
    id: 'mergePolicy',
    topic: 'Merge policy',
    inScope: () => true,
    voices: [
      { says: 'Never merge a PR', gps: 'Do not enter the merge lane. Ever.', test: line => /\bnever merge\b|\b(?:do not|don't) merge\b/i.test(line) },
      { says: 'Squash merge PRs', gps: 'In 200 feet, squash merge!', test: line => /\bsquash[ -]merge\b|`gh pr merge\b|\bsquash and merge\b/i.test(line) },
    ],
  },
  {
    id: 'testRunner',
    topic: 'Test runner',
    inScope: () => true,
    voices: [
      { says: 'Tests run with Jest', gps: 'Take the Jest exit!', test: line => /\bjest\b(?!-dom)/i.test(line) },
      { says: 'Tests run with Vitest', gps: 'No! Vitest Boulevard!', test: line => /\bvitest\b/i.test(line) },
    ],
  },
];

const quote = (text: string): string => {
  const t = text.trim();
  return t.length > MAX_QUOTE ? `${t.slice(0, MAX_QUOTE - 1)}…` : t;
};

function voiceQuotes(check: ContradictionCheck, text: string): [Quote[], Quote[]] {
  const found: [Quote[], Quote[]] = [[], []];
  let heading = '';
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^#{1,6}\s/.test(line)) heading = line;
    if (!check.inScope(line, heading)) return;
    check.voices.forEach((voice, side) => {
      if (voice.test(line)) found[side].push({ line: i + 1, text: quote(line) });
    });
  });
  return found;
}

function run(check: ContradictionCheck, files: CheckedText[]): Contradiction | null {
  const sides: [VoiceFile[], VoiceFile[]] = [[], []];
  for (const f of files) {
    const [a, b] = voiceQuotes(check, f.text);
    if (a.length && b.length) continue;
    if (a.length) sides[0].push({ path: f.path, quotes: a });
    if (b.length) sides[1].push({ path: f.path, quotes: b });
  }
  if (!sides[0].length || !sides[1].length) return null;
  const side = (i: 0 | 1): Side => ({ says: check.voices[i].says, gps: check.voices[i].gps, files: sides[i] });
  return { id: check.id, topic: check.topic, sides: [side(0), side(1)] };
}

export function findContradictions(files: CheckedText[]): Contradiction[] {
  return CHECKS.map(c => run(c, files)).filter((c): c is Contradiction => c !== null);
}
