import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function git(cwd: string, ...args: string[]): string {
  const done = Bun.spawnSync(['git', ...args], { cwd });
  if (!done.success) throw new Error(`git ${args[0]}: ${done.stderr.toString().trim()}`);
  return done.stdout.toString();
}

function present(root: string, listed: string): string[] {
  return listed
    .split('\0')
    .filter(Boolean)
    .filter((path) => existsSync(join(root, path)) && statSync(join(root, path)).isFile());
}

export function allFiles(root: string): string[] {
  const listed = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
  return present(root, listed);
}

export function matches(globs: string[] | undefined, path: string): boolean {
  return (globs ?? []).some((glob) => new Bun.Glob(glob).match(path));
}
