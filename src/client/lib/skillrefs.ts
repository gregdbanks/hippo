import type { Token, Tokens } from 'marked';
import type { ConfigFile } from './types';
import type { SkillInfo } from './configmap';

export interface SkillRefToken {
  type: 'skillref';
  raw: string;
  text: string;
  name: string;
  code: boolean;
}

export type TextOrRef = Tokens.Text | SkillRefToken;

const SKILL_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const IN_TEXT = /(^|[\s(])(?:\/([a-z0-9][a-z0-9_-]*)\b|([a-z0-9][a-z0-9_-]*) skill\b)/g;
const SKILL_WORD = /^ skill\b/;

const textToken = (text: string): Tokens.Text => ({ type: 'text', raw: text, text });

const refToken = (name: string, text: string, code: boolean): SkillRefToken => ({ type: 'skillref', raw: text, text, name, code });

export function splitSkillText(text: string, known: ReadonlySet<string>): TextOrRef[] {
  const out: TextOrRef[] = [];
  let at = 0;
  for (const m of text.matchAll(IN_TEXT)) {
    const name = m[2] ?? m[3];
    if (!known.has(name)) continue;
    const start = (m.index ?? 0) + m[1].length;
    const shown = m[2] ? `/${name}` : name;
    if (start > at) out.push(textToken(text.slice(at, start)));
    out.push(refToken(name, shown, false));
    at = start + shown.length;
  }
  if (at < text.length || out.length === 0) out.push(textToken(text.slice(at)));
  return out;
}

const isInlineText = (token: Token): token is Tokens.Text => token.type === 'text' && !('tokens' in token && token.tokens);

function codespanRef(token: Tokens.Codespan, next: Token | undefined, known: ReadonlySet<string>): SkillRefToken | null {
  const slash = token.text.startsWith('/');
  const name = slash ? token.text.slice(1) : token.text;
  if (!SKILL_NAME.test(name) || !known.has(name)) return null;
  if (slash) return refToken(name, token.text, true);
  return next && isInlineText(next) && SKILL_WORD.test(next.text) ? refToken(name, token.text, true) : null;
}

function linkInline(tokens: Token[], known: ReadonlySet<string>): Token[] {
  const out: Token[] = [];
  tokens.forEach((token, i) => {
    if (token.type === 'codespan') {
      const ref = codespanRef(token as Tokens.Codespan, tokens[i + 1], known);
      out.push(ref ?? token);
    } else if (isInlineText(token)) {
      out.push(...splitSkillText(token.text, known));
    } else {
      out.push(token);
    }
  });
  return out;
}

export function linkSkillTokens(tokens: Token[], known: ReadonlySet<string>): Token[] {
  const walk = (list: Token[]): Token[] => linkInline(list.map(visit), known);
  const visit = (token: Token): Token => {
    if (token.type === 'table') {
      const table = token as Tokens.Table;
      return { ...table, header: table.header.map(c => ({ ...c, tokens: walk(c.tokens) })), rows: table.rows.map(r => r.map(c => ({ ...c, tokens: walk(c.tokens) }))) };
    }
    if ('tokens' in token && Array.isArray(token.tokens)) return { ...token, tokens: walk(token.tokens) };
    if (token.type === 'list') return { ...token, items: (token as Tokens.List).items.map(visit) };
    return token;
  };
  return walk(tokens);
}

export function skillRefsOf(f: ConfigFile): Map<string, string> {
  return new Map(f.references.filter(r => r.kind === 'skill').map(r => [r.label, r.path]));
}

export interface ResolvedSkill {
  info: SkillInfo;
  copies: number;
}

export function resolveSkillRef(path: string, infos: SkillInfo[]): ResolvedSkill | null {
  const found = infos.find(i => i.file.path === path);
  if (!found) return null;
  const info = (found.copyOf && infos.find(i => i.file.path === found.copyOf)) || found;
  return { info, copies: infos.filter(i => i.name === info.name && i.file.path !== info.file.path).length };
}

export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface CardPlace {
  top: number | null;
  bottom: number | null;
  left: number;
  maxHeight: number;
}

export const CARD_GAP = 6;
export const CARD_MARGIN = 8;

export function placeCard(anchor: Rect, viewport: Size, card: Size): CardPlace {
  const roomBelow = viewport.height - anchor.bottom - CARD_GAP - CARD_MARGIN;
  const roomAbove = anchor.top - CARD_GAP - CARD_MARGIN;
  const below = card.height <= roomBelow || (card.height > roomAbove && roomBelow >= roomAbove);
  const left = Math.max(CARD_MARGIN, Math.min(anchor.left, viewport.width - card.width - CARD_MARGIN));
  const maxHeight = Math.min(card.height, below ? roomBelow : roomAbove);
  if (below) return { top: anchor.bottom + CARD_GAP, bottom: null, left, maxHeight };
  return { top: null, bottom: viewport.height - anchor.top + CARD_GAP, left, maxHeight };
}
