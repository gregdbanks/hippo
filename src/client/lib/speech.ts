import type { Term } from './ontologyBook';

const MAX_CHUNK = 220;
const SILENT_SECTIONS = ['where it lives', 'sources'];

const spokenName = (code: string): string => code.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2');

const withoutMarkup = (line: string): string => line
  .replace(/^\s*(?:[-*+]|\d+\.|#+|>)\s+/, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S*[^\s.,;)]/g, '')
  .replace(/`([^`]*)`/g, (_, code: string) => spokenName(code))
  .replace(/\*\*|__/g, '')
  .replace(/\s*\(#\d+\)/g, '')
  .replace(/#(\d+)/g, 'ticket $1')
  .replace(/<([^<>]+)>/g, '$1')
  .replace(/\s*(?:→|->)\s*/g, ' to ')
  .replace(/\be\.g\.,?/g, 'for example')
  .replace(/\bi\.e\.,?/g, 'that is');

const withoutTable = (line: string): string =>
  /^\s*\|/.test(line) ? line.split('|').map(cell => cell.trim()).filter(cell => cell && !/^:?-+:?$/.test(cell)).join(', ') : line;

const tidy = (line: string): string => line.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();

const asSentence = (line: string): string => (/[.!?:]$/.test(line) ? line : `${line}.`);

function sentences(markdown: string): string[] {
  return markdown.split('\n').map(line => tidy(withoutMarkup(withoutTable(line)))).filter(Boolean).flatMap(line => asSentence(line).split(/(?<=[.!?])\s+/));
}

function splitLong(sentence: string): string[] {
  const parts: string[] = [];
  for (const word of sentence.split(' ')) {
    const last = parts.length - 1;
    if (last >= 0 && parts[last].length + word.length < MAX_CHUNK) parts[last] += ` ${word}`;
    else parts.push(word);
  }
  return parts;
}

export function speechChunks(term: Term): string[] {
  const spoken = term.sections.filter(s => !SILENT_SECTIONS.includes(s.title.toLowerCase()));
  const body = [...sentences(term.definition), ...spoken.flatMap(s => [asSentence(s.title), ...sentences(s.body)])];
  const chunks: string[] = [];
  for (const part of body.flatMap(splitLong)) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length + part.length < MAX_CHUNK) chunks[last] += ` ${part}`;
    else chunks.push(part);
  }
  return [asSentence(term.name), ...chunks];
}
