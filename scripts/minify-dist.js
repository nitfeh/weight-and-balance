import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { minifySync } from 'rolldown/utils';

const dist = join(import.meta.dirname, '..', 'dist');

const files = readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.js'))
  .map((file) => join(dist, file));

for (const file of files) {
  const { code, errors } = minifySync(file, readFileSync(file, 'utf8'), {
    module: true,
    compress: { target: 'es2022' },
  });
  // A file that can't be parsed comes back empty, not as an exception.
  if (errors.length > 0) {
    throw new Error(`Could not minify ${file}: ${errors[0].message}`);
  }
  writeFileSync(file, code);
}
