import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Problem } from './report';
import { type Comment, Scanner } from './scanner';

type Found = Omit<Problem, 'path'>;

const DUMPING_GROUNDS = ['utils', 'helpers', 'common', 'misc'];
const DIRECTIVES: Record<string, RegExp> = {
  ts: /^(\/[/*]\s*(biome-ignore|@ts-expect-error)|\/\/\/\s*<reference)|^\{?\/\*\s*biome-ignore/,
  rs: /^$/,
  py: /^#\s*(type:\s*ignore|noqa|pragma|ruff:|mypy:)/,
};

function findComments(path: string, source: string): Comment[] {
  const body = source.startsWith('#!') ? source.replace(/^#!.*/, '') : source;
  const scanner = new Scanner(body);
  if (path.endsWith('.rs')) return scanner.rust();
  if (path.endsWith('.py')) return scanner.python();
  return scanner.typescript(path.endsWith('.tsx'));
}

function withoutScriptBlock(comments: Comment[]): Comment[] {
  let script = false;
  return comments.filter((comment) => {
    const text = comment.text.trim();
    if (text === '# /// script') script = true;
    if (!script) return true;
    script = text !== '# ///';
    return false;
  });
}

function commentLines(path: string, source: string): number[] {
  const directive = DIRECTIVES[path.split('.').pop()?.replace('tsx', 'ts') ?? ''] ?? /^$/;
  const found = findComments(path, source);
  const comments = path.endsWith('.py') ? withoutScriptBlock(found) : found;
  const lines: number[] = [];
  let previousEnd = -1;
  for (const comment of comments.filter((c) => !directive.test(c.text))) {
    if (!(comment.alone && comment.line === previousEnd + 1)) lines.push(comment.line);
    previousEnd = comment.alone ? comment.endLine : -1;
  }
  return lines;
}

function nameProblems(path: string): Found[] {
  const stem = basename(path).split('.')[0] ?? '';
  if (!DUMPING_GROUNDS.includes(stem)) return [];
  return [{ line: 1, rule: 'file-name', fix: 'name the file after what it holds' }];
}

function sizeProblems(path: string, source: string, maxLines: number): Found[] {
  const lines = source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  if (!/\.(rs|py)$/.test(path) || lines <= maxLines) return [];
  const fix = `split the file: ${lines} lines, max ${maxLines}`;
  return [{ line: maxLines + 1, rule: 'max-lines', fix }];
}

function check(path: string, source: string, maxLines: number): Found[] {
  const comments = commentLines(path, source).map(
    (line): Found => ({
      line,
      rule: 'comment',
      fix: 'delete it; say it with names, types or tests',
    }),
  );
  return [...nameProblems(path), ...sizeProblems(path, source, maxLines), ...comments];
}

export function conventionProblems(root: string, files: string[], maxLines: number): Problem[] {
  return files
    .filter((path) => /\.(ts|tsx|rs|py)$/.test(path))
    .flatMap((path) => {
      const found = check(path, readFileSync(join(root, path), 'utf8'), maxLines);
      return found.map((problem) => ({ path, ...problem }));
    });
}
