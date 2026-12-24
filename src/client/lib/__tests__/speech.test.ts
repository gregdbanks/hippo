import { describe, expect, it } from 'vitest';
import { parseTerm } from '../ontologyBook';
import { speechChunks } from '../speech';

const term = (body: string, name = 'Order') => parseTerm('/terms/02-orders/order.md', `---\nname: ${name}\n---\n\n${body}`);

describe('speechChunks', () => {
  it('starts with the name alone, so the first sound comes quickly', () => {
    expect(speechChunks(term('A request to buy.'))).toEqual(['Order.', 'A request to buy.']);
  });

  it('reads the sections people listen to and skips data paths and sources', () => {
    const text = speechChunks(term('One.\n\n## How it works\n\n- Two\n\n## Where it lives\n\n- `orders.id`\n\n## Gotchas\n\n- Three\n\n## Sources\n\n- [Doc](https://x.test/a), Verified')).join(' ');
    expect(text).toBe('Order. One. How it works. Two. Gotchas. Three.');
  });

  it('says links, code and arrows as words, without markdown or ticket numbers', () => {
    const text = speechChunks(term('See **[the guide](https://x.test/a)** for `isEnabled` and `unit_tags` → done (#24472). More at https://x.test/b.')).join(' ');
    expect(text).toBe('Order. See the guide for is Enabled and unit tags to done. More at.');
  });

  it('says a ticket number inside a sentence as a ticket, and drops placeholder brackets', () => {
    expect(speechChunks(term('Seen in #24582 (#24530: one area). Open `orders/<id>`.')).join(' '))
      .toBe('Order. Seen in ticket 24582 (ticket 24530: one area). Open orders/id.');
  });

  it('reads table cells as a list and drops the divider row', () => {
    expect(speechChunks(term('| Name | Meaning |\n|---|---|\n| New | Just placed |')).join(' ')).toBe('Order. Name, Meaning. New, Just placed.');
  });

  it('groups short sentences and never passes the chunk limit', () => {
    const chunks = speechChunks(term(`${'Short one. '.repeat(40)}${'word '.repeat(120)}`));
    expect(Math.max(...chunks.map(c => c.length))).toBeLessThanOrEqual(220);
    expect(chunks.length).toBeLessThan(12);
    expect(chunks.join(' ').match(/word/g)).toHaveLength(120);
  });

  it('does not split numbers, versions or abbreviations', () => {
    expect(speechChunks(term('Version 5.6.101 runs, e.g. on two units.'))[1]).toBe('Version 5.6.101 runs, for example on two units.');
  });
});
