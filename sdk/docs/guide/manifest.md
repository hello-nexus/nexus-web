# Manifest reference

`manifest.json` sits next to `widget.mjs`. It is validated against the `nexus.app/1` schema by `nexus-app validate` and read by the Nexus service at startup.

Rules:

1. `schema` is `"nexus.app/1"`, `runtime` is `"sdk"`, and `id` equals the folder name. Nexus skips the app silently when any of the three is wrong, `nexus-app validate` reports a wrong schema or runtime as an error. It does not check the folder name.
2. `id` is a reverse-DNS string, validated by the same rules as the service: lowercase letters, digits, dots and hyphens, starting with a letter, ending with a letter or digit, at least one dot, no two dots in a row, no hyphen directly after a dot, at most 128 characters.
3. `version` is semver (`0.1.0`).
4. The page surface is switched on by `"page": true`. The `surfaces` field does not control it. `surfaces` lists the panels the app may be placed on.
5. `default_size` must be one of `sizes`. Each `grid_sizes` entry must be one of `sizes`.
6. An app with no valid size in `sizes` gets `2x2`.

## Fields

<!-- gen:manifest-fields -->
| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `schema` | `"nexus.app/1"` | yes | Manifest schema id. The host also still accepts the legacy `nexus.widget/2`; any other value is skipped by the host and fails validation. |
| `id` | `string` | yes | Reverse-DNS app id, for example `com.example.myapp`. Lowercase letters, digits, dots and hyphens; starts with a letter, ends with a letter or digit, has at least one dot, no two dots in a row, no hyphen directly after a dot, at most 128 characters. Must equal the app folder name. |
| `name` | `string` | yes | Display name. |
| `version` | `string` | yes | Semver, for example `0.1.0`. |
| `description` | `string` | no | One sentence shown in listings. |
| `author` | `{ name?, url?, email? }` | no | Author block. |
| `icon` | `string` | no | Bundle-relative path of the app icon, for example `assets/icon.svg`. |
| `min_nexus_version` | `string` | no | Lowest Nexus version that runs the app. |
| `runtime` | `"sdk"` | yes | Render runtime. Must be "sdk": the host silently skips an app without it. |
| `page` | `boolean` | no | True when the bundle has an expanded page surface (`mount({ cell, page })`). The tile then opens a full page. Default false. This is the only switch for the page surface; `surfaces` does not control it. |
| `surfaces` | `string[]` | no | Panel surfaces the app may be placed on. See the surface list below. Empty or absent: any panel. The legacy value `dashboard` restricts nothing. |
| `sizes` | `string[]` | no | Tile sizes the app supports. See the size list below. A list with no valid size falls back to `2x2`. |
| `default_size` | `string` | no | Size used when the tile is first placed. Must be one of `sizes`. |
| `grid_sizes` | `string[]` | no | Sizes offered on panels that hold several widgets, when fewer than `sizes`. Each entry must be one of `sizes`. |
| `freeform` | `boolean` | no | Lets the user drag a tile corner to any span of at least 4 by 4 cells. The app must lay out correctly at every ratio. Default false. |
| `immersive` | `boolean` | no | Opts the tile into the panel fullscreen immersive view. The app lays out from `useSize()`. Default false. |
| `immersive_double_swipe` | `boolean` | no | The immersive view needs a second swipe to close. Ignored unless `immersive` is true. |
| `single_instance` | `boolean` | no | Only one instance may sit on a panel. Default false. |
| `category` | `"device"` | no | `device` lists the app under Devices in the sidebar and renders its page in device-page chrome. |
| `preinstalled` | `boolean` | no | OEM bake-in. Honored for bundled apps only; ignored for side-loaded and Marketplace apps. |
| `listed` | `boolean` | no | Validated as a boolean when present. |
| `capabilities` | `object` | no | Permissions the app asks for. See the capability table. |
| `settings` | `Setting[]` | no | Per-instance settings schema. Each entry needs `key` and `type`; `label`, `default`, `min`, `max`, `step`, `filter`, `options` are optional, and `optionLabels` and `optionIcons` apply to `icon-select` only. |
| `renderers` | `string[]` | no | Bundle-relative renderer modules for `Canvas`, built from `renderer.ts` by `nexus-app build`. Each entry must exist and stay inside the app folder. |
| `viewport` | `{ min?, preferred?, max?, aspect? }` | no | Carried into the listing. Not validated. |
| `driver` | `object` | no | First-party device-driver block. Honored for bundled apps only; third-party apps do not use it. |
| `oem` | `{ manufacturer?: string[] }` | no | OEM gate for `preinstalled`. Bundled apps only. |
<!-- /gen:manifest-fields -->

## Surfaces, sizes and setting types

<!-- gen:surfaces-sizes -->
Surfaces (`surfaces`): `y70`, `q60`, `phone`, `desktop`, `monitor`, `kraken`, `lcd-round`, `lcd-square`, `lcd-wide`. `kraken` is the retired name of `lcd-round`. The legacy value `dashboard` is accepted and restricts nothing. An unknown surface is a validation warning.

Sizes (`sizes`, `default_size`, `grid_sizes`), written `<columns>x<rows>` in grid cells: `1x1`, `2x2`, `2x4`, `4x2`, `4x4`, `2x2round`. An unknown size is a validation error.

Setting types (`settings[].type`): `sensor`, `rgb-profile`, `color`, `number`, `boolean`, `string`, `select`, `text`, `icon-select`.
<!-- /gen:surfaces-sizes -->

## Settings

Each `settings` entry becomes a control in the per-instance settings pane. Read the values with `useSettings<T>()`. `type` selects the control:

| `type` | Value | Notes |
| --- | --- | --- |
| `number` | number | uses `min`, `max`, `step` |
| `boolean` | boolean | a toggle |
| `string`, `text` | string | single-line and multi-line text |
| `color` | hex string | color picker |
| `select` | string | one of `options`, shown as given |
| `icon-select` | string | one of `options`, shown as icons from `optionIcons` with display labels from `optionLabels` (the only type that uses either) |
| `sensor` | string | a picker over the sensors the app's `sensors.read` globs allow, narrowed by `filter` (a glob such as `cpu.*.temperature.*`); the value is the sensor id string, and a glob `default` stays selectable |
| `rgb-profile` | string | today a plain text box, with `filter` as its placeholder |

Always set `default`. `useSettings()` returns the stored values, and a value the user has not touched is the default.

## What `nexus-app validate` checks

It checks the manifest (below) and the source against the SDK catalog: unknown components, props, enum values and icons, values outside a documented limit, hooks and actions used without their capability, `min_nexus_version` for newer components, and the traps in [Gotchas](gotchas.md). The source checks and the `--json` output are in [Authoring for AI agents](ai-authoring.md). Each message is followed by `[code]` and, where there is one, a `fix:` line.

Errors exit with code 1 (exit code 2 means the folder could not be read):

| Message | Meaning |
| --- | --- |
| `missing index.tsx (or widget.mjs for a hand-written app)` | neither `index.tsx` (Path A) nor `widget.mjs` (Path B) exists |
| `missing manifest.json` | no manifest |
| `manifest.json is not valid JSON: <detail>` | the file does not parse |
| `manifest.id must be a reverse-DNS string (e.g. com.you.myapp): lowercase letters, digits, dots and hyphens, starting with a letter` | bad id |
| `manifest.schema must be "nexus.app/1"; the host skips any other value` | wrong or missing schema (the legacy `nexus.widget/2` is also accepted) |
| `manifest.runtime must be "sdk"; the host skips an app without it` | runtime missing or not `sdk` |
| `manifest.name is required` | missing name |
| `manifest.version must be semver (e.g. 0.1.0)` | bad version |
| `manifest.page must be a boolean` | wrong type |
| `manifest.surfaces must be an array` / `manifest.surfaces entries must be strings` | wrong type |
| `manifest.sizes must be an array` / `manifest.sizes entries must be strings` | wrong type |
| `unknown size "<size>" (known: ...)` | a size outside the list above |
| `manifest.default_size "<size>" is not one of manifest.sizes` | default not offered |
| `manifest.grid_sizes must be an array` / `manifest.grid_sizes entry "<size>" is not one of manifest.sizes` | bad grid size |
| `manifest.freeform must be a boolean` | wrong type |
| `manifest.settings must be an array` / `settings[<i>] must be an object` / `settings[<i>].key is required` / `settings[<i>].type is required` | bad settings entry |
| `manifest.renderers must be a string array` | wrong type |
| `manifest.renderers entry "<path>" must be a path inside the app` | absolute path or `..` |
| `manifest.renderers entry "<path>" does not exist (run \`nexus-app build\`)` | renderer file missing |
| `manifest.listed must be a boolean` | wrong type |
| `manifest.capabilities must be an object` | wrong type |
| `capability "<key>" must be a string array` / `capability "<key>" must be a boolean` | wrong capability value type |
| `net.fetch entry "<host>" must be a bare host name, not a URL` | a URL where a host name goes |
| `net.fetch entry "<host>" is a Nexus cloud host; apps must not call Nexus services` | `hellonexus.com` or a subdomain |
| `settings[<i>].type "<type>" is not a setting type` | a type outside the list above |
| `settings[<i>] "<key>" is a <type> setting, so its default must be a <kind>` | a default of the wrong type, outside `min` and `max`, or not one of `options` |
| `manifest.min_nexus_version is missing, but the app uses features newer than Nexus <version>` | the app uses a newer component, prop or hook (also raised when the field is too low) |

Warnings do not fail validation:

| Message | Meaning |
| --- | --- |
| `unknown surface "<surface>" (known: ...)` | surface this CLI does not know |
| `settings[<i>].label is missing` | a setting without a label |
| `capability "code" is usually "worker"` | other code model |
| `unknown capability "<key>"` | capability this CLI does not know |
