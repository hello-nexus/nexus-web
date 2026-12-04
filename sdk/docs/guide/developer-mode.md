# Developer mode and side-loading

Status: **coming in Nexus (the next release after the current one).** The service work is in progress. This page describes the planned behavior so apps and tools can be written against it. Until it ships, see "Today" at the end.

## Planned behavior

Rules:

1. Side-loading is off by default. Without Developer mode, Nexus loads only apps bundled with Nexus and Marketplace installs that carry a valid store receipt.
2. A **Developer mode** switch in Settings turns side-loading on. Turning it on shows one plain warning: apps from outside the Marketplace can use the permissions they declare.
3. Each source of apps has its own folder under the Nexus data folder (`%ProgramData%\Nexus` on Windows, `~/Library/Application Support/Nexus` on macOS):

   | Folder | Holds |
   | --- | --- |
   | `apps` | Marketplace installs only |
   | `apps-local` | side-loaded apps, read only while Developer mode is on |
   | `apps-wingman` | widgets written by the Wingman assistant |

4. Copying an app into `apps-local` needs administrator rights on Windows, like the other app folders. There is no install route in the service.
5. An id that collides with a bundled, Marketplace or Wingman app is refused.
6. The first load of a side-loaded app, and any later capability change, shows the same capability consent dialog the Marketplace uses.
7. Hot reload: while Developer mode is on, Nexus watches side-loaded app folders. A saved change rescans the folder and the dashboard re-mounts the app, with no version bump and no restart.
8. A widget that fails to load or throws shows its error and line on the tile. Today the tile goes blank.
9. Side-loaded and Wingman apps must not call Nexus cloud services, and Nexus will refuse them (`*.hellonexus.com` and every Nexus API or relay host) through `useFetch`, `request`, `system.openUrl` or Canvas `fetch`. Those are for first-party apps only.
10. On upgrade, each app already in `apps` is checked against the Marketplace's signed release. Matches stay and keep their data. The rest move to `apps-local` with their data, and a Settings notice says how many were moved and that Developer mode brings them back.

## Planned CLI

```sh
nexus-app install [dir]           # copy a built app into apps-local (an elevated shell on Windows)
nexus-app dev --install [dir]     # build on every save, then copy into apps-local
```

`nexus-app install` is not in the CLI yet. `nexus-app dev` (rebuild `widget.mjs` on save) exists today.

## Today (before Developer mode ships)

Side-loading works by copying the app folder into the `apps` folder of the Nexus data folder and restarting Nexus. See [Quick start](quick-start.md), step 5. The folder name must equal `manifest.id`. Apps copied there are not gated: when Developer mode ships, they are checked against the Marketplace and moved to `apps-local` as described in rule 10.
