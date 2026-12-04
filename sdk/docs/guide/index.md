# Nexus app developer guide

<!-- gen:banner -->
> **Work in progress.** This guide matches SDK `@hello-nexus/sdk` 0.8.0 (preview, SDK protocol 2). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.
<!-- /gen:banner -->

This guide is written for AI coding agents first and for people second. Every rule is stated as a rule, every example is complete and was built and validated by the test suite, and every error message is quoted exactly. The same text is available as one page in `llms-full.md`. A machine-readable catalog of every component, prop, icon, hook, dispatch action and manifest field is [`catalog.json`](../catalog.json), generated from the SDK source.

## What an app is

A Nexus app is a small sandboxed program that draws a tile (and optionally a full page) inside a Nexus panel: the desktop dashboard, a phone, a Y70, a Q60, a monitor, or a cooler LCD. It is a folder:

```
com.example.myapp/
  manifest.json     required: identity, sizes, surfaces, capabilities, settings
  widget.mjs        required: the code, one ES module
  assets/icon.svg   optional: icon and images the app ships
  renderer.mjs      optional: GPU renderer module for the Canvas component
```

The app code is real React 18 running in a Web Worker. It never touches the DOM. It describes a tree of components from a fixed set (`@hello-nexus/sdk/ui`), and Nexus renders that tree as native, themed components. Anything outside the sandbox (sensors, network, hardware control, persistence) is a capability the manifest declares and the user approves.

## Rules that apply to every app

1. An app folder holds `manifest.json` and `widget.mjs`. The folder name must equal `manifest.id`, the manifest must set `"runtime": "sdk"`, and `"schema"` must be `"nexus.app/1"`. Otherwise Nexus skips the app silently.
2. Render only components exported by `@hello-nexus/sdk/ui`. There is no `style`, no `className` and no raw DOM. An element Nexus does not know renders nothing.
3. Call `mount(App)` exactly once at the top level of `widget.mjs`. It is the only registration.
4. The worker has no DOM, no `fetch`, no `WebSocket` and no storage. Use the hooks: `useFetch` or `request` for HTTPS, `useLocalState` or `useAppData` for state, `useSensor` for hardware readings, `useDispatch` for host actions.
5. Every outside reach needs a matching entry in `manifest.capabilities`. A call without the grant is refused.
6. Apps must not call Nexus cloud services (`hellonexus.com` and its subdomains). Enforcement for side-loaded apps is coming in Nexus. An app that needs an online service uses a third-party API with the user's own token.
7. `useSettings()` is read-only. Only the user changes settings, from the Nexus settings pane. Keep your own mutable state in `useLocalState`.
8. Write for every size you list in `sizes`. The same component renders at each of them.

## Pages

| Page | What it covers |
| --- | --- |
| [Authoring paths](authoring-paths.md) | The npm package with `nexus-app build`, and the no-build hand-written module |
| [Quick start](quick-start.md) | A working app in five minutes |
| [Manifest](manifest.md) | Every manifest field, surfaces and sizes |
| [Capabilities](capabilities.md) | Permissions an app can ask for, and what is refused |
| [Components](components.md) | Every UI component with its props |
| [Hooks](hooks.md) | Every hook and function with its signature |
| [Dispatch actions](dispatch-actions.md) | Every host action an app can call |
| [Sensors](sensors.md) | Reading hardware sensors |
| [Canvas renderers](canvas-renderers.md) | GPU drawing with your own renderer module |
| [Developer mode](developer-mode.md) | Side-loading your own apps (coming in Nexus) |
| [Debugging](debugging.md) | Iterating and finding errors |
| [Gotchas](gotchas.md) | Verified traps, each with its exact symptom |
| [Examples](examples.md) | Complete apps |
| [Recipes](recipes.md) | Small complete apps to copy and adapt |
| [Authoring for AI agents](ai-authoring.md) | The fastest correct path, the top mistakes, how to read the catalog and the validator output |
| [Publishing](publishing.md) | The Marketplace (not open yet) |
