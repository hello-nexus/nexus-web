# @hello-nexus/sdk

Author-facing SDK for building **sandboxed Nexus apps**. You write a normal React
(18) component; it runs in a sandboxed worker and the Nexus host renders it from a
closed, themed component set - so every app is visually consistent with native and
can't draw raw DOM.

> 0.x preview. The API can still change between minor versions.

## Install

```sh
npm install @hello-nexus/sdk react@^18
```

## Use

```tsx
import { mount, useSensor } from '@hello-nexus/sdk';
import { Stack, Text, Ring } from '@hello-nexus/sdk/ui';

interface Reading { value: number; formatted: string }

function App() {
  // useSensor returns the reading object ({ value, formatted, units, ... }), not a number,
  // and undefined until the first reading arrives.
  const cpu = useSensor('cpu.*.temperature.*') as Reading | undefined;
  return (
    <Stack direction="column" padding={12} gap={8}>
      <Text value="CPU" tone="text-dim" size={12} />
      <Ring value={cpu?.value ?? 0} min={20} max={100} label={cpu ? cpu.formatted : '...'} />
    </Stack>
  );
}

mount(App);
```

The app also needs `"sensors.read": ["cpu.*"]` under `capabilities` in its `manifest.json`.

- `@hello-nexus/sdk` - `mount`, the `use*` hooks (`useSensor`, `useDispatch`, `useSettings`, `useTick`, …), and small format helpers.
- `@hello-nexus/sdk/ui` - the blessed component set (layout, text, indicators, controls, surfaces). No raw style/className: components theme through host tokens.
- `@hello-nexus/sdk/renderer` - `defineRenderer`, the worker end of the `Canvas` component's renderer module.

The heavy runtime (react-dom + the remote-component channel) is **provided by the host** at load; your app bundle externalizes `@hello-nexus/*` to it, so a shipped bundle is a few KB of your code.

## Status

Preview. The surface is stable enough to build "stat + control" apps; see `sdk/SDK-GAPS.md`
in the nexus-web repository for what isn't expressible yet. Versions follow `SDK_PROTOCOL_VERSION` -
an app built against one major must run on a host advertising the same protocol.

## CLI

The package ships the `nexus-app` command:

```sh
nexus-app new my-app        # scaffold an app
nexus-app build my-app      # index.tsx -> widget.mjs (and renderer.ts -> renderer.mjs)
nexus-app dev my-app        # rebuild on every save, unminified
nexus-app validate my-app   # check manifest.json and the source against the catalog (--json for agents)
```

The developer guide is in the nexus-web repository under `sdk/docs/guide/`
(`llms-full.md` is the whole guide as one page). `@hello-nexus/sdk/catalog.json` is the machine-readable
catalog of every component, prop, icon, hook, action and manifest field, for AI agents; `validate` reads it.
Source checks use the `typescript` package when it is installed (optional peer dependency).
