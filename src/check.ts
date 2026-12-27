import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { architectureProblems } from './architecture';
import { type Config, readConfig, type Side } from './config';
import { conventionProblems } from './conventions';
import { allFiles, matches } from './files';
import { layerProblems } from './layers';
import type { Problem } from './report';

function packageFolders(root: string, files: string[]): Record<string, string> {
  const manifests = files.filter((path) => /(^|\/)package\.json$/.test(path));
  return Object.fromEntries(
    manifests.flatMap((path) => {
      const { name }: { name?: string } = JSON.parse(readFileSync(join(root, path), 'utf8'));
      return name === undefined || dirname(path) === '.' ? [] : [[name, dirname(path)]];
    }),
  );
}

function expanded(root: string, files: string[], sides: Side[]): Side[] {
  return sides.flatMap((side) => {
    if (existsSync(join(root, side.path)) || !/[*{]/.test(side.path)) return [side];
    const depth = side.path.split('/').length;
    const folders = files.map((path) => path.split('/').slice(0, depth).join('/'));
    return [...new Set(folders)]
      .filter((folder) => matches([side.path], folder))
      .map((path) => ({ ...side, path }));
  });
}

function isWanted({ rules, allow }: Config, { rule, path }: Problem): boolean {
  return rules[rule] !== false && !matches(allow[rule], path);
}

export function check(root: string, only: string[] = []): Problem[] {
  const written = readConfig(root);
  const files = allFiles(root).filter((path) => !matches(written.ignore, path));
  const config: Config = {
    ...written,
    aliases: { ...packageFolders(root, files), ...written.aliases },
    sides: expanded(root, files, written.sides),
  };
  const changed = only.length === 0 ? files : files.filter((path) => only.includes(path));
  const problems = [
    ...conventionProblems(root, changed, config.limits.lines),
    ...layerProblems(root, files, config),
    ...architectureProblems(root, config),
  ];
  return problems.filter((problem) => isWanted(config, problem));
}
