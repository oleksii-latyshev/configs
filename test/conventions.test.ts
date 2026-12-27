import { afterAll, describe, expect, test } from 'bun:test';
import { cleanup, project } from './fixture';
import { conventionProblems } from '../src/conventions';

function report(name: string, content: string): string[] {
  return conventionProblems(project({ [name]: content }), [name], 300).map(
    ({ path, line, rule }) => `${path}:${line} ${rule}`,
  );
}

function clean(name: string, lines: string[]): void {
  expect(report(name, `${lines.join('\n')}\n`)).toEqual([]);
}

afterAll(cleanup);

describe('comments', () => {
  test('flags line, block and JSX comments once per run of lines', () => {
    const source = '// one\n// two\nconst a = 1; // three\n/** doc\n */\n';
    expect(report('a.ts', source)).toEqual(['a.ts:1 comment', 'a.ts:3 comment', 'a.ts:4 comment']);
    expect(report('a.tsx', 'const a = <p>\n  {/* x */}\n</p>;\n')).toEqual(['a.tsx:2 comment']);
    expect(report('a.ts', 'const a = `${1 /* x */}`;\n')).toEqual(['a.ts:1 comment']);
  });

  test('ignores comment marks in strings, templates, regexes and colours', () => {
    clean('a.ts', [
      "const url = 'http://example.com/*';",
      'const other = "// no";',
      'const t = `// ${url} /* ${`#fff //`}`;',
      'const re = /\\/\\/[/*]+/g;',
      'const half = url.length / 2 / 1;',
      "const css = { color: '#ff0000' };",
      'if (/\\/*/.test(url)) run();',
    ]);
  });

  test('ignores URLs and apostrophes in JSX text', () => {
    clean('a.tsx', [
      'export function A<T,>({ x }: { x: T }) { return <a href="//x">don\'t // go http://x</a>; }',
      'const b = <><br />// text {x ? <i>/* y */</i> : null}</>;',
      'const c: Array<string> = [];',
    ]);
    expect(report('a.tsx', 'const b = <br />; // x\n')).toEqual(['a.tsx:1 comment']);
  });

  test('allows tool directives', () => {
    clean('a.ts', [
      '#!/usr/bin/env bun',
      '/// <reference types="vite/client" />',
      '// biome-ignore lint/x: reason',
      '// @ts-expect-error reason',
    ]);
    clean('a.py', [
      '#!/usr/bin/env python',
      '# /// script',
      '# dependencies = []',
      '# ///',
      'x = 1  # type: ignore',
      'y = 2  # noqa: E1',
      '# pragma: no cover',
      '# ruff: noqa',
      '# mypy: strict',
    ]);
  });

  test('flags Python and Rust comments', () => {
    expect(report('a.py', 'x = 1\n# why\n')).toEqual(['a.py:2 comment']);
    expect(report('a.rs', '/// doc\nfn a() {}\n/* a /* b */ c */\n')).toEqual([
      'a.rs:1 comment',
      'a.rs:3 comment',
    ]);
  });

  test('allows Python docstrings and # inside strings', () => {
    clean('a.py', ['"""Doc # not a comment."""', "x = '#fff'", 'y = f"{x}#"']);
  });

  test('ignores // in Rust strings, raw strings, chars and lifetimes', () => {
    clean('a.rs', [
      "fn a<'a>(x: &'a str) -> char { let u = \"http://x\"; '\"' }",
      'const R: &str = r#"a "// b"#;',
      'const S: &str = "/*";',
    ]);
  });
});

describe('files', () => {
  test('limits Rust and Python to 300 lines and leaves TypeScript to Biome', () => {
    expect(report('a.rs', 'fn a() {}\n'.repeat(301))).toEqual(['a.rs:301 max-lines']);
    expect(report('a.py', 'x = 1\n'.repeat(301))).toEqual(['a.py:301 max-lines']);
    expect(report('a.py', 'x = 1\n'.repeat(300))).toEqual([]);
    expect(report('a.ts', 'const a = 1;\n'.repeat(301))).toEqual([]);
  });

  test('rejects dumping-ground names only', () => {
    expect(report('src/utils.ts', 'const a = 1;\n')).toEqual(['src/utils.ts:1 file-name']);
    expect(report('common.py', 'x = 1\n')).toEqual(['common.py:1 file-name']);
    expect(report('common/date-utils.ts', 'const a = 1;\n')).toEqual([]);
  });
});
