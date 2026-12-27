import { afterAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { cleanup, project } from './fixture';
import { check as checkProject } from '../src/check';

const CONFIG = {
  areas: ['call', 'words'],
  sides: [
    { path: 'ui/src', kind: 'areas' },
    { path: 'engine/src', kind: 'flat', folders: ['words/exercises'] },
  ],
  shared: ['tasks'],
  limits: { entries: 4 },
};

const CLEAN = {
  'ui/src/call/screen/index.tsx': "import { a } from './part';\nimport { w } from '../../words';\n",
  'ui/src/call/screen/part.tsx': '',
  'ui/src/call/state.ts': "import { b } from './screen';\n",
  'ui/src/words/index.ts': '',
  'ui/src/tasks/deep/er/task.ts': '',
  'engine/src/call/mod.rs': 'use crate::words::Word;\n',
  'engine/src/words/mod.rs': '',
  'engine/src/words/exercises/one.rs': '',
};

function check(files: Record<string, string>, config: object = CONFIG): string[] {
  const root = project({ ...files, 'architecture.json': JSON.stringify(config) });
  return checkProject(root).map(({ path, line, rule }) => `${path}:${line} ${rule}`);
}

function planted(files: Record<string, string>): string[] {
  return check({ ...CLEAN, ...files });
}

afterAll(cleanup);

describe('architecture', () => {
  test('is silent on a clean tree', () => {
    expect(check(CLEAN)).toEqual([]);
  });

  test('requires an area on every side and rejects unknown ones', () => {
    expect(check({ ...CLEAN, 'ui/src/extra/a.ts': '' })).toEqual(['ui/src/extra:1 areas']);
    const {
      'engine/src/words/mod.rs': _,
      'engine/src/words/exercises/one.rs': __,
      ...rest
    } = CLEAN;
    expect(check(rest)).toEqual(['engine/src/words:1 areas']);
  });

  test('shapes feature folders', () => {
    expect(planted({ 'ui/src/call/card/card.tsx': '', 'ui/src/call/card/b.tsx': '' })).toEqual([
      'ui/src/call/card:1 feature',
    ]);
    expect(planted({ 'ui/src/call/card/index.tsx': '' })).toEqual(['ui/src/call/card:1 feature']);
    expect(planted({ 'ui/src/call/screen/deep/a.ts': '' })).toEqual([
      'ui/src/call/screen/deep:1 feature',
    ]);
    expect(planted({ 'ui/src/call/hooks/index.ts': '', 'ui/src/call/hooks/a.ts': '' })).toEqual([
      'ui/src/call/hooks:1 feature',
    ]);
  });

  test('limits the entries of a folder', () => {
    expect(
      planted({ 'ui/src/call/a.ts': '', 'ui/src/call/b.ts': '', 'ui/src/call/c.ts': '' }),
    ).toEqual(['ui/src/call:1 entries']);
  });

  test('keeps a flat side flat', () => {
    expect(planted({ 'engine/src/call/deep/a.rs': '' })).toEqual(['engine/src/call/deep:1 flat']);
  });

  test('keeps areas and feature folders closed', () => {
    expect(planted({ 'ui/src/words/a.ts': "\nimport { s } from '../call/state';\n" })).toEqual([
      'ui/src/words/a.ts:2 border',
    ]);
    expect(planted({ 'engine/src/words/add.rs': 'use crate::call::start::run;\n' })).toEqual([
      'engine/src/words/add.rs:1 border',
    ]);
    expect(planted({ 'ui/src/top.ts': "import { p } from './call/screen/part';\n" })).toEqual([
      'ui/src/top.ts:1 entrance',
    ]);
  });

  test('works with one side', () => {
    const config = { areas: ['call'], sides: [{ path: 'src', kind: 'areas' }] };
    expect(check({ 'src/call/a.ts': '' }, config)).toEqual([]);
  });
});

describe('features', () => {
  const config = {
    sides: [{ path: 'src/features', kind: 'features' }],
    aliases: { '@/': 'src/' },
  };
  const clean = {
    'src/features/cart/index.tsx': "import { Row } from './components/row';\n",
    'src/features/cart/components/row/index.tsx': "import { Price } from './price';\n",
    'src/features/cart/components/row/price.tsx': "import { total } from '../../helpers/total';\n",
    'src/features/cart/helpers/total/index.ts': '',
    'src/features/cart/helpers/total/total.test.ts': "import { total } from './index';\n",
    'src/features/user/index.tsx': "import { Cart } from '@/features/cart';\n",
  };
  function added(files: Record<string, string>) {
    return check({ ...clean, ...files }, config);
  }

  test('accepts nested components and tested helpers', () => {
    expect(added({})).toEqual([]);
  });

  test('opens a feature and a nested folder only through index', () => {
    const user = 'src/features/user/a.tsx';
    expect(added({ [user]: "import '../cart/index';\n" })).toEqual([]);
    const inner = "import { p } from '@/features/cart/components/row/price';\n";
    expect(added({ [user]: inner })).toEqual([`${user}:1 entrance`]);
    const sibling = 'src/features/cart/list.tsx';
    const price = "import { p } from './components/row/price';\n";
    expect(added({ [sibling]: price })).toEqual([`${sibling}:1 entrance`]);
  });

  test('requires an index, a tested helper and a feature name', () => {
    expect(added({ 'src/features/pay/a.ts': '' })).toEqual(['src/features/pay:1 feature']);
    expect(added({ 'src/features/cart/helpers/sum.ts': '' })).toEqual([
      'src/features/cart/helpers/sum.ts:1 helper',
    ]);
    expect(added({ 'src/features/utils/index.ts': '' })).toEqual(['src/features/utils:1 feature']);
  });
});

describe('config', () => {
  const PRESET = { extends: join(import.meta.dir, '../architecture/base.json') };
  function inApp(path: string) {
    return `apps/web/src/${path}`;
  }

  test('works without a config file', () => {
    const root = project({ 'src/features/cart/cart.ts': '// why\n' });
    expect(checkProject(root).map(({ rule }) => rule)).toEqual(['comment', 'feature']);
  });

  test('keeps layers in order, across folders and packages', () => {
    const files = {
      'packages/ui/package.json': '{"name":"@x/ui"}',
      'apps/web/package.json': '{"name":"@x/web"}',
      'packages/ui/src/a.ts': "import { b } from '@x/web/src/b';\n",
      [inApp('shared/a.ts')]: "import { b } from '../features/cart';\n",
      [inApp('features/cart/index.ts')]: "import { a } from '../../shared/a';\nimport '@x/ui';\n",
      [inApp('features/pay/index.ts')]: "import { a } from '../../app/router';\n",
    };
    expect(check(files, PRESET)).toEqual([
      `${inApp('features/pay/index.ts')}:1 layer`,
      `${inApp('shared/a.ts')}:1 layer`,
      'packages/ui/src/a.ts:1 layer',
    ]);
  });

  test('lets a project change a limit, drop a rule and allow old files', () => {
    const files = { 'src/features/a/index.ts': '// x\n', 'src/features/a/b.ts': '// x\n' };
    expect(check(files, { ...PRESET, rules: { comment: false }, limits: { entries: 1 } })).toEqual([
      'src/features/a:1 entries',
    ]);
    const allow = { comment: ['**/b.ts'] };
    expect(check(files, { ...PRESET, allow })).toEqual(['src/features/a/index.ts:1 comment']);
  });

  test('rejects a misspelt key or rule', () => {
    expect(() => check({}, { side: [] })).toThrow('unknown side');
    expect(() => check({}, { rules: { coment: false } })).toThrow('unknown coment');
  });
});
