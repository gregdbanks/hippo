import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import demoHashes from '../tours/demo-image-hashes.json';

const repo = path.resolve(__dirname, '../../..');
const hashes = demoHashes as Record<string, string>;
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' }).split('\n');
const images = files.filter(f => /\.(jpe?g|png|webp|gif)$/i.test(f) && !f.startsWith('src-tauri/icons/') && fs.existsSync(path.join(repo, f)));

describe('screenshots in this public repo', () => {
  it('are only the ones npm run screenshots took from the Northwind demo', () => {
    const notFromDemo = images.filter(f => {
      const hash = createHash('sha256').update(fs.readFileSync(path.join(repo, f))).digest('hex');
      return hashes[f] !== hash;
    });
    expect(notFromDemo, 'Never commit screenshots of real config files. Run npm run demo, then npm run screenshots').toEqual([]);
  });
});
