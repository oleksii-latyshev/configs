import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type Imported = { line: number; text: string; target: string | undefined };

const IMPORT = /(?:from|import\(?) ?['"]([^'"]+)['"]/;

function resolved(path: string, name: string, aliases: Record<string, string>): string | undefined {
  if (name.startsWith('.')) return join(dirname(path), name);
  const alias = Object.entries(aliases).find(
    ([prefix]) => name === prefix || name.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`),
  );
  return alias && join(alias[1], name.slice(alias[0].length));
}

export function importsOf(root: string, path: string, aliases: Record<string, string>): Imported[] {
  const lines = readFileSync(join(root, path), 'utf8').split('\n');
  return lines.map((text, index) => {
    const name = IMPORT.exec(text)?.[1];
    const target = name === undefined ? undefined : resolved(path, name, aliases);
    return { line: index + 1, text, target };
  });
}
