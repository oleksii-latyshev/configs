import { matches } from './files';
import { importsOf } from './imports';
import type { Problem } from './report';

const SCRIPT = /\.(tsx?|jsx?|mjs)$/;

function layerOf(chain: string[], path: string): number {
  return chain.findIndex((glob) => matches([glob], path) || matches([glob], `${path}/`));
}

export function layerProblems(
  root: string,
  files: string[],
  { layers, aliases }: { layers: string[][]; aliases: Record<string, string> },
): Problem[] {
  return files
    .filter((path) => SCRIPT.test(path))
    .flatMap((path) =>
      importsOf(root, path, aliases).flatMap(({ line, target }) => {
        if (target === undefined) return [];
        const above = layers.find((chain) => {
          const own = layerOf(chain, path);
          return own >= 0 && layerOf(chain, target) > own;
        });
        if (above === undefined) return [];
        const order = above.join(' ← ');
        return [{ path, line, rule: 'layer', fix: `do not import a higher layer: ${order}` }];
      }),
    );
}
