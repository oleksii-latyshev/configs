export type Comment = { line: number; endLine: number; alone: boolean; text: string };

const RUST_TOKENS = [
  /b?r(#*)"[\s\S]*?"\1/y,
  /"(\\[\s\S]|[^"\\])*"/y,
  /'(\\[^'\n]+|\\'|[^\\'\n])'/y,
  /[A-Za-z_]\w*/y,
];
const PYTHON_TOKENS = [
  /"""(\\[\s\S]|[\s\S])*?"""/y,
  /'''(\\[\s\S]|[\s\S])*?'''/y,
  /"(\\[\s\S]|[^"\\\n])*"/y,
  /'(\\[\s\S]|[^'\\\n])*'/y,
];
const QUOTED = /"(\\[\s\S]|[^"\\\n])*"|'(\\[\s\S]|[^'\\\n])*'/y;
const REGEX_LITERAL = /\/(\\.|\[(\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const WORD = /[\p{L}\p{N}_$#]+/uy;
const JSX_OPEN = /<(>|(?![A-Z]>\()[A-Za-z][\w.:-]*(?!\s*(,|=|extends\s))(?=[\s/>{<]))/y;
const BEFORE_EXPRESSION =
  /^(|return|typeof|case|of|in|delete|void|throw|new|else|do|yield|await|default|[^\p{L}\p{N}_$#)\]}"'`])$/u;

function matchAt(pattern: RegExp, source: string, index: number): string | undefined {
  pattern.lastIndex = index;
  return pattern.exec(source)?.[0];
}

export class Scanner {
  readonly comments: Comment[] = [];
  private last = '';
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  private add(start: number, end: number): number {
    const before = this.source.slice(this.source.lastIndexOf('\n', start - 1) + 1, start);
    const line = this.source.slice(0, start).split('\n').length;
    const text = this.source.slice(start, end);
    const endLine = line + text.split('\n').length - 1;
    this.comments.push({ line, endLine, alone: /^\s*\{?$/.test(before), text });
    return end;
  }

  private until(marker: string, from: number): number {
    const found = this.source.indexOf(marker, from);
    return found < 0 ? this.source.length : found + marker.length;
  }

  private slashComment(i: number): number | undefined {
    if (this.source.startsWith('//', i)) {
      const end = this.source.indexOf('\n', i);
      return this.add(i, end < 0 ? this.source.length : end);
    }
    return this.source.startsWith('/*', i) ? this.add(i, this.until('*/', i + 2)) : undefined;
  }

  typescript(jsx: boolean): Comment[] {
    this.code(0, jsx);
    return this.comments;
  }

  private code(from: number, jsx: boolean, nested = false): number {
    let i = from;
    let depth = 0;
    while (i < this.source.length) {
      const char = this.source[i];
      if (nested && char === '}' && depth === 0) return i + 1;
      if (char === '{') depth += 1;
      if (char === '}') depth -= 1;
      i = this.slashComment(i) ?? this.token(i, jsx);
    }
    return i;
  }

  private token(i: number, jsx: boolean): number {
    const char = this.source[i] ?? '';
    if (/\s/.test(char)) return i + 1;
    const expression = BEFORE_EXPRESSION.test(this.last);
    if (char === '`') return this.done('`', this.template(i + 1, jsx));
    if (jsx && expression && matchAt(JSX_OPEN, this.source, i)) {
      return this.done(')', this.element(i));
    }
    const literal =
      matchAt(QUOTED, this.source, i) ??
      (char === '/' && expression ? matchAt(REGEX_LITERAL, this.source, i) : undefined);
    if (literal) return this.done('"', i + literal.length);
    const word = matchAt(WORD, this.source, i) ?? char;
    return this.done(word, i + word.length);
  }

  private done(last: string, next: number): number {
    this.last = last;
    return next;
  }

  private template(from: number, jsx: boolean): number {
    let i = from;
    while (i < this.source.length && this.source[i] !== '`') {
      if (this.source.startsWith('${', i)) {
        this.last = '';
        i = this.code(i + 2, jsx, true);
      } else i += this.source[i] === '\\' ? 2 : 1;
    }
    return i + 1;
  }

  private element(from: number): number {
    let i = from + 1;
    let generics = 0;
    while (i < this.source.length) {
      const char = this.source[i];
      if (char === '>' && generics === 0) {
        return this.source[i - 1] === '/' ? i + 1 : this.children(i + 1);
      }
      if (char === '<') generics += 1;
      if (char === '>') generics -= 1;
      i = this.slashComment(i) ?? this.attribute(i);
    }
    return i;
  }

  private attribute(i: number): number {
    const char = this.source[i] ?? '';
    if (char === '"' || char === "'") return this.until(char, i + 1);
    if (char !== '{') return i + 1;
    this.last = '';
    return this.code(i + 1, true, true);
  }

  private children(from: number): number {
    let i = from;
    while (i < this.source.length) {
      if (this.source.startsWith('</', i)) return this.until('>', i);
      if (this.source[i] === '<') i = this.element(i);
      else if (this.source[i] === '{') i = this.attribute(i);
      else i += 1;
    }
    return i;
  }

  rust(): Comment[] {
    for (let i = 0; i < this.source.length; ) {
      if (this.source.startsWith('/*', i)) i = this.add(i, this.nestedBlockEnd(i));
      else i = this.slashComment(i) ?? this.skip(RUST_TOKENS, i);
    }
    return this.comments;
  }

  private nestedBlockEnd(from: number): number {
    const marks = /\/\*|\*\//g;
    marks.lastIndex = from;
    let depth = 0;
    for (let mark = marks.exec(this.source); mark; mark = marks.exec(this.source)) {
      depth += mark[0] === '/*' ? 1 : -1;
      if (depth === 0) return marks.lastIndex;
    }
    return this.source.length;
  }

  private skip(tokens: RegExp[], i: number): number {
    for (const token of tokens) {
      const found = matchAt(token, this.source, i);
      if (found) return i + found.length;
    }
    return i + 1;
  }

  python(): Comment[] {
    for (let i = 0; i < this.source.length; ) {
      const comment = matchAt(/#.*/y, this.source, i);
      i = comment ? this.add(i, i + comment.length) : this.skip(PYTHON_TOKENS, i);
    }
    return this.comments;
  }
}
