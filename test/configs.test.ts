import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const ROOT = dirname(import.meta.dir);
const PACKAGE = '@oleksii-latyshev/configs';
const BIOME = join(ROOT, 'node_modules/.bin/biome');
let project = '';

function run(command: string[], cwd = project) {
  const done = Bun.spawnSync(command, { cwd });
  return { ok: done.success, output: `${done.stdout}${done.stderr}` };
}

function write(path: string, content: unknown) {
  return Bun.write(
    join(project, path),
    typeof content === 'string' ? content : JSON.stringify(content),
  );
}

async function lint(path: string, source: string) {
  await write(path, source);
  const result = run([BIOME, 'lint', '--reporter=concise', '--colors=off', path]);
  rmSync(join(project, path));
  return result;
}

beforeAll(async () => {
  project = mkdtempSync(join(tmpdir(), 'configs-'));
  run(['bun', 'pm', 'pack', '--destination', project], ROOT);
  const archive = readdirSync(project).find((name) => name.endsWith('.tgz')) ?? '';
  const installed = join(project, 'node_modules', PACKAGE);
  mkdirSync(installed, { recursive: true });
  run(['tar', '-xzf', archive, '--strip-components=1', '-C', installed]);
  symlinkSync(join(ROOT, 'node_modules/.bin'), join(project, 'node_modules/.bin'));
  await write('package.json', { dependencies: { react: '*' } });
  await write('biome.json', {
    extends: ['base', 'typescript', 'react'].map((name) => `${PACKAGE}/biome/${name}`),
    overrides: [
      {
        includes: ['src/**', '!**/use-*.ts'],
        plugins: [`./node_modules/${PACKAGE}/biome/plugins/no-use-effect.grit`],
      },
      { includes: ['legacy/**'], linter: { rules: { suspicious: { noExplicitAny: 'off' } } } },
    ],
  });
});

afterAll(() => rmSync(project, { recursive: true, force: true }));

test.each([
  ['noExplicitAny', 'src/a.ts', 'export function a(x: any) {\n  return x;\n}\n'],
  ['noEnum', 'src/a.ts', 'export enum A {\n  B = 1,\n}\n'],
  ['noDefaultExport', 'src/a.ts', 'export default 1;\n'],
  ['useFilenamingConvention', 'src/BadName.ts', 'export const a = 1;\n'],
  [
    'noUnsafeTypeAssertion',
    'src/a.ts',
    'export function a(x: unknown) {\n  return x as string;\n}\n',
  ],
  ['noEmptyBlockStatements', 'src/a.ts', 'try {\n  a();\n} catch {}\n'],
  ['noFloatingPromises', 'src/a.ts', 'async function a() {\n  await b();\n}\na();\n'],
  ['noProcessEnv', 'src/a.ts', 'export const a = process.env.A;\n'],
  ['noExcessiveLinesPerFunction', 'src/a.ts', `export function a() {\n${'  b();\n'.repeat(90)}}\n`],
  ['noSkippedTests', 'src/a.test.ts', "test.skip('a', () => b());\n"],
  ['useErrorCause', 'src/a.ts', "try {\n  a();\n} catch (error) {\n  throw new Error('b');\n}\n"],
  ['with `function`', 'src/a.ts', 'export const a = () => 1;\n'],
  [
    'No effects',
    'src/a.ts',
    "import { useEffect as run } from 'react';\n\nexport function a() {\n  run(b);\n}\n",
  ],
  ['No effects', 'src/a.ts', 'export function a() {\n  React.useLayoutEffect(b);\n}\n'],
  [
    'listener is never removed',
    'src/a.ts',
    "export function a() {\n  window.addEventListener('focus', b);\n}\n",
  ],
  ['interval never stops', 'src/a.ts', 'export function a() {\n  setInterval(b, 1000);\n}\n'],
  [
    'observer never stops',
    'src/a.ts',
    'export function a() {\n  return new ResizeObserver(b);\n}\n',
  ],
  ['hides the error', 'src/a.ts', 'export function a() {\n  b().catch(() => undefined);\n}\n'],
  ['hides the error', 'src/a.ts', 'export function a() {\n  return b().catch(() => null);\n}\n'],
  [
    'useAtomicUpdates',
    'src/a.ts',
    'let total = 0;\n\nexport async function a() {\n  total += await b();\n}\n',
  ],
  [
    'noReactForwardRef',
    'src/a.tsx',
    "import { forwardRef } from 'react';\n\nexport const A = forwardRef(b);\n",
  ],
])('reports %s', async (message, path, source) => {
  const { ok, output } = await lint(path, source);
  expect(output).toContain(message);
  expect(ok).toBe(false);
});

test('accepts clean code, and the exceptions of the project', async () => {
  expect(await lint('src/a.ts', 'export function a(x: number) {\n  return x;\n}\n')).toMatchObject({
    ok: true,
  });
  expect((await lint('legacy/a.ts', 'export const a: any = 1;\n')).ok).toBe(true);
  expect(
    (await lint('src/use-a.ts', "import { useEffect } from 'react';\n\nuseEffect(b);\n")).output,
  ).not.toContain('No effects');
});

test('accepts listeners, intervals and observers that stop', async () => {
  const { output } = await lint(
    'src/a.ts',
    `export function a(element: Element) {
  window.addEventListener('focus', b);
  document.addEventListener('pointerup', b, { once: true });
  const ticking = setInterval(b, 1000);
  const resizing = new ResizeObserver(b);
  resizing.observe(element);
  return () => {
    window.removeEventListener('focus', b);
    clearInterval(ticking);
    resizing.disconnect();
  };
}
`,
  );
  expect(output).not.toContain('never');
});

test('formats with the shared style', async () => {
  await write('a.ts', 'export const a = {b: "c"}');
  run([BIOME, 'format', '--write', 'a.ts']);
  expect(await Bun.file(join(project, 'a.ts')).text()).toBe("export const a = { b: 'c' };\n");
  rmSync(join(project, 'a.ts'));
});

test('sorts imports: libraries, aliases, neighbours, then the rest', async () => {
  const sorted = [
    "import { join } from 'node:path';",
    "import { a } from '@scope/a';",
    "import { b } from 'b';",
    "import { c } from '@/c';",
    "import { d } from './d';",
    "import { e } from '../e';",
    'export const all = [join, a, b, c, d, e];',
  ];
  await write('a.ts', `${[...sorted.slice(0, 6).toReversed(), sorted[6]].join('\n')}\n`);
  run([BIOME, 'check', '--write', 'a.ts']);
  const lines = (await Bun.file(join(project, 'a.ts')).text()).split('\n').filter(Boolean);
  rmSync(join(project, 'a.ts'));
  expect(lines).toEqual(sorted);
});

test('stops a commit with a problem', async () => {
  const lefthook = join(ROOT, 'node_modules/.bin/lefthook');
  await write('lefthook.yml', `extends:\n  - node_modules/${PACKAGE}/lefthook/biome.yml\n`);
  await write('src/a.ts', 'export const a: any = 1;\n');
  run(['git', 'init', '-q']);
  run(['git', 'add', 'src/a.ts']);
  const { ok, output } = run([lefthook, 'run', 'pre-commit', '--no-auto-install']);
  expect(output).toContain('noExplicitAny');
  expect(ok).toBe(false);
});

test.each(['base', 'react', 'node', 'bun', 'nest'])(
  'gives TypeScript %s strictness',
  async (name) => {
    await write('tsconfig.json', {
      extends: `${PACKAGE}/typescript/${name}`,
      compilerOptions: { types: [] },
      files: ['b.ts'],
    });
    await write('b.ts', 'const list: string[] = [];\nexport const b: string = list[0];\n');
    const { ok, output } = run([join(ROOT, 'node_modules/.bin/tsc'), '-p', '.']);
    expect(output).toContain('TS2322');
    expect(output).not.toContain('TS5');
    expect(ok).toBe(false);
  },
);

test('builds a package into dist with types', async () => {
  await write('packages/a/src/index.ts', 'export const a = 1;\n');
  await write('packages/a/tsconfig.json', {
    extends: [`${PACKAGE}/typescript/base`, `${PACKAGE}/typescript/build`],
  });
  expect(run([join(ROOT, 'node_modules/.bin/tsc'), '-p', 'packages/a'])).toEqual({
    ok: true,
    output: '',
  });
  expect(readdirSync(join(project, 'packages/a/dist')).sort()).toContain('index.d.ts');
  rmSync(join(project, 'packages'), { recursive: true });
});

test('runs the architecture check as a command', async () => {
  await write('src/features/cart/cart.ts', '');
  run(['git', 'init', '-q']);
  const { ok, output } = run(['bun', `node_modules/${PACKAGE}/src/cli.ts`]);
  expect(output).toContain('src/features/cart:1 feature');
  expect(ok).toBe(false);
});
