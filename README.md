# configs

Strict checks for TypeScript projects, imported in a few lines: [Biome](https://biomejs.dev), TypeScript,
[Lefthook](https://lefthook.dev) and an architecture check. A project keeps only what differs.

## Install

Needs [Bun](https://bun.sh) 1.3 or later.

```bash
bun add -d github:oleksii-latyshev/configs#v1.2.0 @biomejs/biome@~2.6.12 lefthook
```

The tag pins the version. To update, change the tag and install again.

## Biome

```json
{
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
  "extends": [
    "@oleksii-latyshev/configs/biome/base",
    "@oleksii-latyshev/configs/biome/typescript",
    "@oleksii-latyshev/configs/biome/react"
  ]
}
```

| Config | What it adds |
| :--- | :--- |
| `base` | Formatting, Biome's recommended rules, no swallowed errors, leaked listeners, races after `await`, shadowed names, skipped tests or dead code |
| `typescript` | No `any`, unsafe `as`, enums, default exports or import cycles; 300 lines a file, 80 a function, 4 parameters |
| `react` | React Compiler rules, no nested components, sorted Tailwind classes from the theme |
| `nest` | Parameter decorators and empty constructors; goes last |

The project's own rules win. `biome.json` must be next to `node_modules`: Biome looks for the plugins from there.

Imports are sorted: libraries, aliases (`@/`, `~`, `#`), files next to this one (`./`), then the rest (`../`). Workspace packages look like libraries to Biome. To sort them with the aliases, repeat the groups in the project:

```json
{
  "assist": {
    "actions": {
      "source": {
        "organizeImports": {
          "level": "on",
          "options": {
            "groups": [
              [":BUN:", ":NODE:", ":PACKAGE_WITH_PROTOCOL:", ":PACKAGE:", ":URL:", "!@my-scope/**"],
              [":ALIAS:", "@my-scope/**"],
              "./**"
            ]
          }
        }
      }
    }
  }
}
```

Effects are allowed by default. To forbid `useEffect`, `useLayoutEffect` and `useInsertionEffect`, also under another name, name the folders and, if you need them, the exceptions:

```json
{
  "overrides": [
    {
      "includes": ["src/**", "!**/use-*.ts"],
      "plugins": ["./node_modules/@oleksii-latyshev/configs/biome/plugins/no-use-effect.grit"]
    }
  ]
}
```

## TypeScript

```json
{ "extends": "@oleksii-latyshev/configs/typescript/react", "include": ["src"] }
```

| Config | For |
| :--- | :--- |
| `base` | A package without a browser or Node; every other config extends it |
| `react` | An app or UI package behind a bundler |
| `node` | A Node service or library |
| `bun` | Bun scripts and servers |
| `nest` | `node` with decorators |
| `build` | Add it to one of the above to emit `src` into `dist` with types |

In a monorepo each package extends its own kind. A package that is built has a second file, `tsconfig.build.json`:

```json
{ "extends": ["@oleksii-latyshev/configs/typescript/node", "@oleksii-latyshev/configs/typescript/build"] }
```

## Architecture

`bunx check-architecture` checks the structure of the whole repository. Without a config file it expects:

```text
src/
  app/                 routes and setup; may import everything below
  features/
    cart/              one folder per feature, named after what the user sees
      index.tsx        the only file others may import
      components/row/  a part with parts of its own, also with an index
      helpers/total/   index and its test
  shared/              imports neither features nor app
```

In a monorepo the same holds inside `apps/*`, `packages/*` and `services/*`, and a package never imports an app.

| Rule | Meaning |
| :--- | :--- |
| `feature` | A feature has an `index` and is not named after a kind of file |
| `entrance` | Others import the folder, not a file inside it |
| `layer` | A lower layer does not import a higher one |
| `helper` | A helper has its own folder and a test |
| `entries` | At most 12 entries in a folder |
| `comment` | No comments; say it with names, types or tests |
| `file-name` | No `utils`, `helpers`, `common` or `misc` files |
| `max-lines` | At most 300 lines in a Rust or Python file |
| `areas`, `border`, `flat` | For `areas`, see below |

To change something, add `architecture.json`:

```json
{
  "extends": "@oleksii-latyshev/configs/architecture/base",
  "limits": { "entries": 15 },
  "aliases": { "@/": "src/" },
  "rules": { "helper": false },
  "allow": { "comment": ["src/legacy/**"] }
}
```

A key written here replaces the same key of the base; `aliases`, `limits`, `rules`, `allow` and `ignore` are added to it.
An unknown key or rule is an error.

- `layers`: lists of globs, lowest layer first.
- `sides`: folders that hold features. `kind` is `features` (default), `areas` (area, then feature) or `flat` (area, then files).
- `areas`: the only allowed areas. Each must exist on every side, such as the interface and the backend.

## Lefthook

```yaml
assert_lefthook_installed: true

extends:
  - node_modules/@oleksii-latyshev/configs/lefthook/biome.yml
  - node_modules/@oleksii-latyshev/configs/lefthook/architecture.yml

pre-commit:
  jobs:
    - name: installed
      run: test -d node_modules/@oleksii-latyshev/configs || { echo "Run bun install first"; exit 1; }
```

Also there: `rust.yml` (`cargo fmt`) and `knip.yml` (unused files and exports, before a push).

Without the first line and the `installed` job, a commit made before `bun install` would pass unchecked.
