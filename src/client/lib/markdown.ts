import { Marked } from 'marked';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
const markdown = new Marked({ renderer: { html: token => escapeHtml(token.text) } });

export const renderMarkdown = (text: string): string => markdown.parse(text, { async: false }) as string;
