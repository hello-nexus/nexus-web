# Authoring paths

There are two ways to produce `widget.mjs`. They produce the same kind of app and use the same manifest. Pick one.

| | Path A: package and build | Path B: hand-written module |
| --- | --- | --- |
| You write | TypeScript and JSX in `index.tsx` | One ES module, `widget.mjs`, by hand |
| Tooling | `npm install @hello-nexus/sdk`, `nexus-app build` | None. A text editor |
| JSX | Yes | No. Use `React.createElement` |
| Imports | `react`, `@hello-nexus/sdk`, `@hello-nexus/sdk/ui` | None. Read `globalThis.__nexusRuntime` |
| Type checking | Yes, with the package types | No |
| Other npm packages | Bundled into `widget.mjs` by esbuild | Not possible |
| Best for | Real apps, anything over about 100 lines | Tiny apps, generated apps, AI-authored one-file widgets |

## Path A: the npm package and `nexus-app build`

Rules:

1. Install `@hello-nexus/sdk` and `react@^18`. The package is a public 0.x preview on npmjs.com, starting at 0.8.0. Until it is published, run the CLI from a nexus-web checkout (`node sdk/cli/nexus-app.mjs`).
2. Import hooks from `@hello-nexus/sdk` and components from `@hello-nexus/sdk/ui`. Import the Canvas renderer entry from `@hello-nexus/sdk/renderer`.
3. Only `react`, `react/jsx-runtime`, `@hello-nexus/sdk` and `@hello-nexus/sdk/ui` are external. `nexus-app build` replaces them with thin shims over the host runtime, so `widget.mjs` holds only your code (a starter app is about 1.6 KB). Any other package you import is bundled into `widget.mjs`.
4. The `react` shim re-exports only the names below. Importing any other name from `react` fails the build.

<!-- gen:react-exports -->
`react`: `useState`, `useEffect`, `useContext`, `useReducer`, `useCallback`, `useMemo`, `useRef`, `useImperativeHandle`, `useLayoutEffect`, `useDebugValue`, `useDeferredValue`, `useTransition`, `useId`, `useSyncExternalStore`, `useInsertionEffect`, `createElement`, `cloneElement`, `createContext`, `forwardRef`, `Fragment`, `memo`, `lazy`, `Suspense`, `StrictMode`, `Children`, `isValidElement`, `createRef`, `Component`, `PureComponent`, `startTransition`, `version`.

`react/jsx-runtime`: `jsx`, `jsxs`, `jsxDEV`, `Fragment`.
<!-- /gen:react-exports -->

5. `react-dom` is not available. Do not import it.

Commands (also see [Quick start](quick-start.md)):

```sh
nexus-app new my-app          # scaffold index.tsx, manifest.json, assets, config
nexus-app build my-app        # index.tsx -> widget.mjs  (--dev unminified, --sourcemap)
nexus-app dev my-app          # rebuild widget.mjs on every save, unminified
nexus-app validate my-app     # check manifest.json and the source against nexus.app/1 and the SDK catalog (--json for agents)
```

`build` also bundles `renderer.ts` into `renderer.mjs` when the file exists. `build`, `dev` and `validate` default to the current directory.

## Path B: the no-build hand-written module

Rules:

1. `widget.mjs` is the whole app. It is loaded as an ES module in the worker, after the host runtime has populated `globalThis.__nexusRuntime`.
2. Write no `import` statements. A worker has no import map, so every `import` of a bare name fails. Take everything from `globalThis.__nexusRuntime`, which holds `{ React, JsxRuntime, UI, SDK }`.
3. `React` is the React 18 namespace (`React.createElement`, `React.useState`, and so on). `UI` holds every component from [Components](components.md). `SDK` holds `mount` and every hook from [Hooks](hooks.md).
4. There is no JSX. Build elements with `React.createElement(Component, props, ...children)`.
5. Call `mount(App)` once. It is the only registration.
6. Do not use `export`. Nothing reads exports from the module.

Skeleton:

```js
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h } = React;
const { Stack, Text } = UI;
const { mount } = SDK;

function App() {
  return h(Stack, { direction: 'column', align: 'center', justify: 'center', grow: true },
    h(Text, { value: 'Hello' }));
}

mount(App);
```

A complete hand-written app is in [Examples](examples.md) (`hand-written-clock`).

## Choosing between the two

Choose Path B when the whole app fits comfortably in one file and you do not need a type checker. Choose Path A in every other case. An app can be moved from B to A by turning `h(...)` calls into JSX and the `__nexusRuntime` destructuring into imports; the manifest does not change.
