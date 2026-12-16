import { describe, expect, it } from 'vitest';
import { expandBraces, firstMatch, matchesGlob, rulePaths } from '../globs';

describe('expandBraces', () => {
  it('expands each brace group into its alternatives', () => {
    expect(expandBraces('src/**/*.{ts,tsx}')).toEqual(['src/**/*.ts', 'src/**/*.tsx']);
    expect(expandBraces('{a,b}/{c,d}/*.ts')).toEqual(['a/c/*.ts', 'a/d/*.ts', 'b/c/*.ts', 'b/d/*.ts']);
  });

  it('handles nested groups and leaves a group without a comma alone', () => {
    expect(expandBraces('x/{a,{b,c}}.md')).toEqual(['x/a.md', 'x/b.md', 'x/c.md']);
    expect(expandBraces('x/{a}.md')).toEqual(['x/{a}.md']);
    expect(expandBraces('plain/*.md')).toEqual(['plain/*.md']);
  });
});

describe('matchesGlob, with the examples from the rules docs', () => {
  it('**/*.ts matches files anywhere under the base folder', () => {
    expect(matchesGlob('Foo.ts', '**/*.ts')).toBe(true);
    expect(matchesGlob('a/b/Foo.ts', '**/*.ts')).toBe(true);
    expect(matchesGlob('a/b/Foo.tsx', '**/*.ts')).toBe(false);
  });

  it('src/**/* matches everything under src only', () => {
    expect(matchesGlob('src/a/b.scss', 'src/**/*')).toBe(true);
    expect(matchesGlob('lib/a.ts', 'src/**/*')).toBe(false);
  });

  it('*.md matches at any depth, /*.md only at the top', () => {
    expect(matchesGlob('docs/guide.md', '*.md')).toBe(true);
    expect(matchesGlob('README.md', '/*.md')).toBe(true);
    expect(matchesGlob('docs/guide.md', '/*.md')).toBe(false);
  });

  it('a single * stays inside one folder', () => {
    expect(matchesGlob('src/components/Card.tsx', 'src/components/*.tsx')).toBe(true);
    expect(matchesGlob('src/components/card/Card.tsx', 'src/components/*.tsx')).toBe(false);
  });

  it('** can stand for no folders at all', () => {
    expect(matchesGlob('src/App.tsx', 'src/**/*.tsx')).toBe(true);
    expect(matchesGlob('src/pages/Home.tsx', 'src/**/{services,hooks,context,pages}/**/*.{ts,tsx}')).toBe(true);
    expect(matchesGlob('src/components/Card.tsx', 'src/**/{services,hooks,context,pages}/**/*.{ts,tsx}')).toBe(false);
  });

  it('matches test folders, dotted names and trailing **', () => {
    expect(matchesGlob('src/components/Chart/__tests__/Chart.test.tsx', 'src/**/__tests__/**')).toBe(true);
    expect(matchesGlob('src/components/Chart/Chart.spec.tsx', 'src/**/*.spec.{ts,tsx}')).toBe(true);
    expect(matchesGlob('src/components/Chartxspec.tsx', 'src/**/*.spec.tsx')).toBe(false);
    expect(matchesGlob('e2e/login/login.spec.ts', 'e2e/**')).toBe(true);
    expect(matchesGlob('api/Dockerfile', '**/Dockerfile')).toBe(true);
  });

  it('supports ? and bracket classes, and an unclosed bracket matches nothing', () => {
    expect(matchesGlob('logs/a1.txt', 'logs/a?.txt')).toBe(true);
    expect(matchesGlob('logs/b.txt', 'logs/[ab].txt')).toBe(true);
    expect(matchesGlob('logs/c.txt', 'logs/[!ab].txt')).toBe(true);
    expect(matchesGlob('photos [2024/x.png', 'photos [2024/**')).toBe(false);
  });

  it('ignores a leading ./ on the file', () => {
    expect(matchesGlob('./src/App.tsx', 'src/*.tsx')).toBe(true);
  });
});

describe('firstMatch', () => {
  it('names the first file and pattern that match', () => {
    expect(firstMatch(['src/a.scss', 'src/b.tsx'], ['**/*.cs', 'src/**/*.tsx'])).toEqual({ file: 'src/b.tsx', pattern: 'src/**/*.tsx' });
    expect(firstMatch(['src/a.scss'], ['**/*.cs'])).toBeNull();
    expect(firstMatch([], ['**/*'])).toBeNull();
  });
});

describe('rulePaths', () => {
  it('is null when there is no paths field, so the rule loads every session', () => {
    expect(rulePaths('# Always\n\n- be brief\n')).toBeNull();
    expect(rulePaths('---\ndescription: x\n---\nbody\n')).toBeNull();
  });

  it('reads a YAML list, quoted or not', () => {
    expect(rulePaths('---\npaths:\n  - "src/**/*.{ts,tsx}"\n  - lib/**/*.ts\n---\n# Rule\n')).toEqual(['src/**/*.{ts,tsx}', 'lib/**/*.ts']);
  });

  it('reads a comma separated string without splitting brace groups', () => {
    expect(rulePaths('---\npaths: "src/*.{ts,tsx}, docs/**"\n---\nx\n')).toEqual(['src/*.{ts,tsx}', 'docs/**']);
    expect(rulePaths("---\npaths: ['a/**', 'b/*.md']\n---\nx\n")).toEqual(['a/**', 'b/*.md']);
  });

  it('stops the list at the next key', () => {
    expect(rulePaths('---\npaths:\n  - "**/*.cs"\ndescription: C# only\n---\nx\n')).toEqual(['**/*.cs']);
  });
});
