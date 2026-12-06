import { Marked, type Tokens } from 'marked';
import { linkSkillTokens, type SkillRefToken } from './skillrefs';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));

const skillRef = (token: Tokens.Generic): string => {
  const ref = token as SkillRefToken;
  const inner = ref.code ? `<code>${escapeHtml(ref.text)}</code>` : escapeHtml(ref.text);
  return `<button type="button" class="skill-ref" data-skill="${ref.name}">${inner}</button>`;
};

const markdown = new Marked({
  renderer: { html: token => escapeHtml(token.text) },
  extensions: [{ name: 'skillref', level: 'inline', renderer: skillRef }],
});

export function renderMarkdown(text: string, skills?: ReadonlySet<string>): string {
  if (!skills || skills.size === 0) return markdown.parse(text, { async: false }) as string;
  return markdown.parser(linkSkillTokens(markdown.lexer(text), skills));
}
