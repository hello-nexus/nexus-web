# Quick start

Goal: a running app in five steps. This page uses Path A (see [Authoring paths](authoring-paths.md)). For a no-build start, copy `hand-written-clock` from [Examples](examples.md) and skip to step 5.

## 1. Scaffold

From a checkout of the open-source `nexus-web` repository, with nothing else installed:

```sh
node sdk/cli/nexus-app.mjs new my-app
```

With the package from npm (the public `@hello-nexus/sdk` package, a 0.x preview that starts at 0.8.0; until it is published, use the checkout form above):

```sh
npx -p @hello-nexus/sdk nexus-app new my-app
```

The scaffold creates `index.tsx`, `manifest.json`, `package.json`, `tsconfig.json`, `.gitignore`, `README.md` and `assets/icon.svg`. The manifest id is `com.example.<folder name>`. Change `com.example` to your own reverse-DNS prefix before you share the app.

Error: `error: <dir> exists and is not empty`. `new` refuses to write into a folder that has files.

## 2. Install

```sh
cd my-app
npm install
```

The scaffold's `package.json` depends on `@hello-nexus/sdk` and `react@^18`. No registry configuration is needed.

## 3. Edit

Open `index.tsx`. A minimal app:

```tsx
import { mount } from '@hello-nexus/sdk';
import { Stack, Text } from '@hello-nexus/sdk/ui';

function App() {
  return (
    <Stack direction="column" align="center" justify="center" grow>
      <Text value="Hello" size="1.6em" weight="bold" />
    </Stack>
  );
}

mount(App);
```

## 4. Build and validate

```sh
npx nexus-app build .
npx nexus-app validate .
```

`build` prints `built <dir>/widget.mjs (<size> KB)`. `validate` prints `ok: <dir> validates`, plus `warn:` lines for anything suspicious, or `error:` lines (each with a `fix:` line) and exit code 1. Add `--json` for machine-readable output. See [Manifest](manifest.md) and [Authoring for AI agents](ai-authoring.md) for the checks.

To rebuild on every save while you work:

```sh
npx nexus-app dev .
```

## 5. Run it in Nexus

Today, a side-loaded app is a folder inside the Nexus apps folder, and the folder name must equal the manifest id:

| OS | Apps folder |
| --- | --- |
| Windows | `%ProgramData%\Nexus\apps` (needs administrator rights to write) |
| macOS | `~/Library/Application Support/Nexus/apps` |
| Linux | `$XDG_DATA_HOME/Nexus/apps`, or `~/.local/share/Nexus/apps` when unset |

Create a folder there named exactly the manifest id (for example `com.example.my-app`) and copy into it only `manifest.json`, `widget.mjs`, `renderer.mjs` if the app has a renderer, and `assets/`. Do not copy `node_modules`, `index.tsx` or the other project files. Then restart Nexus. The app then appears in the widget picker of a panel.

Coming in Nexus (next release): side-loaded apps move to an `apps-local` folder that is only read while Developer mode is on, with hot reload and `nexus-app install`. See [Developer mode](developer-mode.md).

If the app does not appear, see [Debugging](debugging.md): Nexus skips an app folder silently when the folder name, schema, runtime or `widget.mjs` is wrong.
