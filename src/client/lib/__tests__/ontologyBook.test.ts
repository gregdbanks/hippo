import { describe, expect, it } from 'vitest';
import { buildBook, neighbors, parseTerm, searchBook } from '../ontologyBook';

const root = '/h/.claude/skills/shop-ontology';

const files: Record<string, string> = {
  [`${root}/terms/02-orders/_chapter.md`]: '---\ntitle: Orders\norder: 2\naudience: business\n---\n\nHow orders flow.\n',
  [`${root}/terms/01-store/_chapter.md`]: '---\ntitle: The store\norder: 1\naudience: business\n---\n\nWho we are.\n',
  [`${root}/terms/01-store/store.md`]: '---\nname: Store\nchapter: 01-store\norder: 1\nparent:\naka: shop\nrelated:\naudience: business\nchecked: 2026-12-10\n---\n\nThe company.\n',
  [`${root}/terms/02-orders/order.md`]: '---\nname: Order\nchapter: 02-orders\norder: 1\nparent: store\naka: purchase, sale\nrelated: placed at > store; has > refund\naudience: business\nchecked: 2026-12-14\n---\n\nA customer purchase.\nSecond line.\n\n## Where it lives\n\n- `/orders` field `status`.\n\n## Sources\n\n- [Ops guide](https://example.com), Verified\n',
  [`${root}/terms/02-orders/refund.md`]: '---\nname: Refund\nchapter: 02-orders\norder: 2\nparent: order\naka:\nrelated: undoes > order; ghost > missing\naudience: business\nchecked:\n---\n\nMoney back.\n',
};

const book = buildBook(Object.entries(files).map(([path, text]) => ({ path, text })));

describe('parseTerm', () => {
  it('reads flat frontmatter, the definition paragraph and the sections', () => {
    const term = parseTerm(`${root}/terms/02-orders/order.md`, files[`${root}/terms/02-orders/order.md`]);
    expect(term).toMatchObject({
      slug: 'order', chapter: '02-orders', name: 'Order', order: 1, parent: 'store',
      aka: ['purchase', 'sale'], checked: '2026-12-14', definition: 'A customer purchase.\nSecond line.',
      related: [{ verb: 'placed at', slug: 'store' }, { verb: 'has', slug: 'refund' }],
    });
    expect(term.sections.map(s => s.title)).toEqual(['Where it lives', 'Sources']);
    expect(term.sections[0].body).toBe('- `/orders` field `status`.');
  });
});

describe('buildBook', () => {
  it('orders chapters and the terms inside them', () => {
    expect(book.chapters.map(c => [c.title, c.terms.map(t => t.slug)])).toEqual([
      ['The store', ['store']],
      ['Orders', ['order', 'refund']],
    ]);
    expect(book.reading).toEqual(['store', 'order', 'refund']);
  });

  it('keeps the chapter intro', () => {
    expect(book.chapters[0].intro).toBe('Who we are.');
  });
});

describe('neighbors', () => {
  it('collects the parent, children and links in both directions, skipping missing terms', () => {
    const n = neighbors(book, 'order');
    expect(n.map(e => [e.slug, e.label, e.direction])).toEqual([
      ['store', 'part of', 'out'],
      ['refund', 'part of', 'in'],
      ['store', 'placed at', 'out'],
      ['refund', 'has', 'out'],
      ['refund', 'undoes', 'in'],
    ]);
  });

  it('is empty for an unknown term', () => {
    expect(neighbors(book, 'nope')).toEqual([]);
  });
});

describe('searchBook', () => {
  it('matches names and other names in any letter case', () => {
    expect(searchBook(book, 'SALE').map(t => t.slug)).toEqual(['order']);
    expect(searchBook(book, 'r').map(t => t.slug)).toEqual(['store', 'order', 'refund']);
    expect(searchBook(book, '  ')).toEqual([]);
  });
});
