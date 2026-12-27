export const RULES = [
  'areas',
  'border',
  'comment',
  'entrance',
  'entries',
  'feature',
  'file-name',
  'flat',
  'helper',
  'layer',
  'max-lines',
] as const;
export type Rule = (typeof RULES)[number];
export type Problem = { path: string; line: number; rule: Rule; fix: string };

export function format({ path, line, rule, fix }: Problem): string {
  return `${path}:${line} ${rule}: ${fix}`;
}
