import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RULES, type Rule } from './report';

export type Side = { path: string; kind?: 'features' | 'areas' | 'flat'; folders?: string[] };
export type Config = {
  layers: string[][];
  sides: Side[];
  areas?: string[];
  shared: string[];
  aliases: Record<string, string>;
  limits: { entries: number; lines: number };
  ignore: string[];
  rules: Partial<Record<Rule, boolean>>;
  allow: Partial<Record<Rule, string[]>>;
};
type Written = Partial<Omit<Config, 'limits'>> & {
  extends?: string;
  limits?: Partial<Config['limits']>;
};

const RULE_NAMES: readonly string[] = RULES;
const FILE = 'architecture.json';
const KEYS = ['$schema', 'extends', 'layers', 'sides', 'areas', 'shared', 'aliases'];
const ALL_KEYS = [...KEYS, 'limits', 'ignore', 'rules', 'allow'];

function parse(path: string): Written {
  const written: Written = JSON.parse(readFileSync(path, 'utf8'));
  const unknown = [
    ...Object.keys(written).filter((key) => !ALL_KEYS.includes(key)),
    ...Object.keys({ ...written.rules, ...written.allow }).filter(
      (rule) => !RULE_NAMES.includes(rule),
    ),
  ];
  if (unknown.length > 0) throw new Error(`${path}: unknown ${unknown.join(', ')}`);
  return written;
}

function merged(lower: Written, upper: Written): Written {
  return {
    ...lower,
    ...upper,
    aliases: { ...lower.aliases, ...upper.aliases },
    limits: { ...lower.limits, ...upper.limits },
    rules: { ...lower.rules, ...upper.rules },
    allow: { ...lower.allow, ...upper.allow },
    ignore: [...(lower.ignore ?? []), ...(upper.ignore ?? [])],
  };
}

function load(path: string): Written {
  const own = parse(path);
  if (own.extends === undefined) return own;
  return merged(load(Bun.resolveSync(own.extends, dirname(path))), own);
}

export function readConfig(root: string): Config {
  const path = join(root, FILE);
  const base = join(import.meta.dir, '../architecture/base.json');
  const { extends: _, limits, ...written } = load(existsSync(path) ? path : base);
  return {
    layers: [],
    sides: [],
    shared: [],
    aliases: {},
    ignore: [],
    rules: {},
    allow: {},
    ...written,
    limits: { entries: 12, lines: 300, ...limits },
  };
}
