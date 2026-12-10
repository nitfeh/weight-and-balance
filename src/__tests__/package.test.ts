import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const dist = join(root, 'dist');

describe('the published package', () => {
  beforeAll(() => {
    execFileSync('pnpm', ['build'], { cwd: root, stdio: 'pipe' });
  }, 120_000);

  it('has no @/ import left in dist', () => {
    const files = readdirSync(dist, {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => file.endsWith('.js') || file.endsWith('.d.ts'));
    const withAlias = files.filter((file) =>
      /(?:from|import)\s*\(?\s*['"]@\//.test(
        readFileSync(join(dist, file), 'utf8'),
      ),
    );

    expect(files.length).toBeGreaterThan(0);
    expect(withAlias).toEqual([]);
  });

  it('imports by name in Node and runs', () => {
    const script = `
      const { resolveWeightLimits } = await import('@nitfeh/weight-and-balance');
      console.log(JSON.stringify(resolveWeightLimits({
        maxRampWeight: 2558,
        maxTakeoffWeight: 2550,
        maxLandingWeight: 2550,
      })));
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      { cwd: root, encoding: 'utf8' },
    );

    expect(JSON.parse(output)).toEqual({
      maxRampWeight: 2558,
      maxTakeoffWeight: 2550,
      maxLandingWeight: 2550,
      maxZeroFuelWeight: 2550,
    });
  });
});
