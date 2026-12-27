import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import type { Config, Side } from './config';
import { type Imported, importsOf } from './imports';
import type { Problem, Rule } from './report';

const KINDS_OF_FILE = ['components', 'helpers', 'hooks', 'model', 'services', 'state', 'utils'];
const SOURCE = /\.(tsx?|jsx?|rs|py)$/;
const TEST = /\.(test|spec)\.|_test\.|^test_/;
const ENTRANCE = /^index\.(tsx?|jsx?|py|rs)$/;

class Architecture {
  readonly problems: Problem[] = [];
  private readonly root: string;
  private readonly config: Config;
  private readonly areas: string[];

  constructor(root: string, config: Config) {
    this.root = root;
    this.config = config;
    this.areas = config.areas ?? [];
  }

  private add(path: string, rule: Rule, fix: string, line = 1): void {
    this.problems.push({ path, line, rule, fix });
  }

  private isFolder(path: string): boolean {
    const full = join(this.root, path);
    return existsSync(full) && statSync(full).isDirectory();
  }

  private names(folder: string): string[] {
    return readdirSync(join(this.root, folder)).filter((name) => !name.startsWith('.'));
  }

  private entries(folder: string): string[] {
    const names = this.names(folder);
    const max = this.config.limits.entries;
    if (names.length > max) {
      this.add(folder, 'entries', `merge or split it: ${names.length} entries, max ${max}`);
    }
    return names;
  }

  private sources(folder: string): string[] {
    return this.names(folder).flatMap((name) => {
      const path = join(folder, name);
      if (this.isFolder(path)) return name === 'node_modules' ? [] : this.sources(path);
      return SOURCE.test(name) ? [path] : [];
    });
  }

  check(): Problem[] {
    const present = this.config.sides.map((side) => this.checkSide(side));
    for (const area of this.areas) {
      const missing = this.config.sides.filter((_, i) => !present[i]?.includes(area));
      if (missing.length === 0 || missing.length === this.config.sides.length) continue;
      for (const side of missing) {
        const fix = `add it: the area "${area}" must exist on every side under this name`;
        this.add(join(side.path, area), 'areas', fix);
      }
    }
    return this.problems;
  }

  private checkSide(side: Side): string[] {
    if (!this.isFolder(side.path)) {
      this.add(side.path, 'areas', 'create the folder or remove it from "sides"');
      return [];
    }
    const folders = this.names(side.path).filter(
      (name) => this.isFolder(join(side.path, name)) && !this.config.shared?.includes(name),
    );
    for (const area of folders) this.checkArea(side, area);
    if (side.kind !== 'flat') this.checkEntrances(side);
    return folders;
  }

  private checkArea(side: Side, area: string): void {
    const folder = join(side.path, area);
    if (this.areas.length > 0 && !this.areas.includes(area)) {
      const fix = `move it into one of ${this.areas.join(', ')}, or add it to "areas"`;
      this.add(folder, 'areas', fix);
    }
    if ((side.kind ?? 'features') === 'features') {
      this.checkFeature(folder);
      return;
    }
    for (const entry of this.entries(folder)) {
      const path = join(folder, entry);
      if (!this.isFolder(path)) this.checkBorders(side, path, area);
      else if (side.kind === 'areas') this.checkFlatFeature(side, path, area);
      else this.checkFlatFolder(side, path, area);
    }
  }

  private checkFlatFolder(side: Side, folder: string, area: string): void {
    if (!side.folders?.includes(relative(side.path, folder))) {
      this.add(folder, 'flat', 'move its files up: one action is one file, no folders here');
      return;
    }
    for (const path of this.sources(folder)) this.checkBorders(side, path, area);
  }

  private hasEntrance(folder: string): boolean {
    return this.isFolder(folder) && this.names(folder).some((name) => ENTRANCE.test(name));
  }

  private checkFeature(folder: string): void {
    if (KINDS_OF_FILE.includes(basename(folder))) {
      this.add(folder, 'feature', 'move its files into the feature that uses them');
    } else if (!this.hasEntrance(folder)) {
      this.add(folder, 'feature', 'add an index file, the only one others may import');
    }
    this.checkInside(folder);
  }

  private checkInside(folder: string): void {
    for (const entry of this.entries(folder)) {
      const path = join(folder, entry);
      if (basename(folder) === 'helpers') this.checkHelper(path);
      if (this.isFolder(path)) this.checkInside(path);
    }
  }

  private checkHelper(path: string): void {
    const tested = this.isFolder(path) && this.names(path).some((name) => TEST.test(name));
    if (tested && this.hasEntrance(path)) return;
    this.add(path, 'helper', 'give each helper its own folder with an index file and a test');
  }

  private checkFlatFeature(side: Side, folder: string, area: string): void {
    const entries = this.entries(folder);
    if (KINDS_OF_FILE.includes(basename(folder))) {
      this.add(folder, 'feature', 'name the folder after what the user sees, not a kind of file');
    }
    if (!entries.some((entry) => ENTRANCE.test(entry))) {
      this.add(folder, 'feature', 'add an index file, the only one others may import');
    } else if (entries.length === 1) {
      this.add(folder, 'feature', 'move the file up: one file needs no folder');
    }
    for (const entry of entries) {
      const path = join(folder, entry);
      if (this.isFolder(path)) this.add(path, 'feature', 'move its files up: one level only');
      else this.checkBorders(side, path, area);
    }
  }

  private imports(path: string): Imported[] {
    return SOURCE.test(path) ? importsOf(this.root, path, this.config.aliases) : [];
  }

  private checkBorders(side: Side, path: string, area: string): void {
    const others = this.areas.filter((name) => name !== area);
    const rust = new RegExp(`(crate|super::super)::(${others.join('|')})::\\w+::`);
    for (const { line, text, target } of this.imports(path)) {
      const reaches = path.endsWith('.rs')
        ? others.length > 0 && rust.test(text)
        : others.some((other) => target?.startsWith(join(side.path, other, '/')));
      if (reaches) {
        this.add(path, 'border', 'use an event or the public part of the other area', line);
      }
    }
  }

  private checkEntrances(side: Side): void {
    for (const path of this.sources(side.path)) {
      for (const { line, target } of this.imports(path)) {
        const folder = target === undefined ? undefined : this.closedFolder(side, path, target);
        if (folder !== undefined) {
          this.add(path, 'entrance', `import ${folder}, not a file inside it`, line);
        }
      }
    }
  }

  private closedFolder(side: Side, importer: string, target: string): string | undefined {
    if (!target.startsWith(join(side.path, '/'))) return undefined;
    const parts = relative(side.path, target).split('/');
    const alwaysClosed = side.kind === 'areas' ? 2 : 1;
    for (let depth = alwaysClosed; depth < parts.length; depth++) {
      const folder = join(side.path, ...parts.slice(0, depth));
      const outside = !importer.startsWith(join(folder, '/'));
      const closed =
        depth === alwaysClosed ? this.isClosed(side, folder) : this.hasEntrance(folder);
      const entrance = depth === parts.length - 1 && /^index(\.\w+)?$/.test(parts[depth] ?? '');
      if (outside && closed && !entrance) return folder;
    }
    return undefined;
  }

  private isClosed(side: Side, folder: string): boolean {
    const [area = ''] = relative(side.path, folder).split('/');
    if (this.config.shared?.includes(area)) return false;
    return this.isFolder(folder) && (this.areas.length === 0 || this.areas.includes(area));
  }
}

export function architectureProblems(root: string, config: Config): Problem[] {
  return new Architecture(root, config).check();
}
