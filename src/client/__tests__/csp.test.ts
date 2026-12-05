import { describe, expect, it } from 'vitest';
import conf from '../../../src-tauri/tauri.conf.json';

function directives(csp: string): Map<string, string[]> {
  return new Map(csp.split(';').map(d => d.trim().split(/\s+/)).filter(p => p[0]).map(([name, ...values]) => [name, values]));
}

describe('content security policy', () => {
  const csp = conf.app.security.csp;

  it('is set', () => {
    expect(typeof csp).toBe('string');
  });

  it('only runs scripts bundled with the app', () => {
    const d = directives(String(csp));
    const scripts = d.get('script-src') ?? d.get('default-src') ?? [];
    expect(scripts).toContain("'self'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it('blocks plugins, framing and outside network requests', () => {
    const d = directives(String(csp));
    expect(d.get('object-src')).toEqual(["'none'"]);
    expect(d.get('frame-src')).toEqual(["'none'"]);
    expect(d.get('connect-src')?.every(s => s === 'ipc:' || s === 'http://ipc.localhost')).toBe(true);
  });
});
