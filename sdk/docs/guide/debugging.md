# Iterating and debugging

## The loop

1. Edit `index.tsx` (Path A) or `widget.mjs` (Path B).
2. Path A: `nexus-app dev .` rebuilds `widget.mjs` on every save, unminified. Or run `nexus-app build . --dev --sourcemap` once.
3. Copy the folder into the Nexus apps folder (see [Quick start](quick-start.md) and [Developer mode](developer-mode.md)).
4. Reload the panel or restart Nexus. Hot reload is coming in Nexus; today a changed `widget.mjs` needs a reload of the panel that shows it.
5. Run `nexus-app validate .` before copying. It catches manifest mistakes the host would skip silently.

## The app does not appear

Nexus skips an app folder without any message when one of these is true. Check them in order:

1. The folder has no `manifest.json`.
2. `manifest.json` does not parse, or is unreadable. The service logs `[widgets] skipping <dir>: <exception>`.
3. `manifest.id` is not a valid app id.
4. The folder name is not exactly `manifest.id`.
5. `manifest.schema` is not `nexus.app/1`.
6. `manifest.runtime` is not `sdk`.
7. The folder has no `widget.mjs`.
8. Another app with the same id exists in a higher-precedence root. The first one found wins: user apps shadow bundled apps.

## The tile is blank

| Cause | How to tell | Fix |
| --- | --- | --- |
| `mount(App)` was never called | no error anywhere, empty tile | call `mount(App)` at the top level |
| `widget.mjs` threw while loading | an error in the browser console, tagged with the app id | fix the error; a hand-written module must have no `import` |
| An element Nexus does not know | tile renders without that element | check the component name against [Components](components.md) |
| A misspelled component | `Minified React error #130` in the console | see [Gotchas](gotchas.md) |
| A render error in your code | the tile shows a small fallback and the console has an error tagged with the app id | fix the component; a render error is contained to the tile |
| The worker stopped responding | the host restarts it; repeated misses are reported | remove busy loops; the host pings the worker and restarts it when pings go unanswered |

## Where to look

- The browser console of the page that shows the app. A worker error is logged there as `[sdk:<app id>] worker error ...`.
- Messages the SDK runtime logs start with `[sdk]`. For example `[sdk] no UI port handed to the worker; cannot render` means the module ran outside the Nexus host.
- The service log lists apps it skipped: `[widgets] skipping <dir>: ...`, and `[apps] <id> declares a driver block but is not a bundled app; ignoring it.`

## Previewing without hardware

`usePreview()` is true in the catalog preview, where host I/O is stubbed. Render sample data there so the tile looks right without live sensors or network.
