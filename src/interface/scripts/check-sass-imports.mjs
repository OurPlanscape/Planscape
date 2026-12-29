import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const STYLES_ROOT = 'src';
const blanked = (match) => match.replace(/[^\n]/g, ' ');

function scssFilesIn(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return scssFilesIn(path);
    }
    return path.endsWith('.scss') ? [path] : [];
  });
}

function withoutComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, blanked)
    .replace(/\/\/[^\n]*/g, blanked);
}

function importsIn(path) {
  const code = withoutComments(readFileSync(path, 'utf8'));
  return [...code.matchAll(/@import\b/g)].map((match) => ({
    path,
    line: code.slice(0, match.index).split('\n').length,
  }));
}

const found = scssFilesIn(STYLES_ROOT).flatMap(importsIn);

if (found.length > 0) {
  const where = found
    .map(({ path, line }) => `  ${path.replace(/\\/g, '/')}:${line}`)
    .join('\n');
  console.error(
    `Sass @import is no longer allowed: use @use instead.\n` +
      `See https://sass-lang.com/d/import\n\n${where}\n\n` +
      `To convert a file: npx sass-migrator module --migrate-deps ` +
      `--load-path=src/styles --load-path=node_modules <file>\n`
  );
  process.exit(1);
}

console.log(`No Sass @import found in ${STYLES_ROOT}.`);
