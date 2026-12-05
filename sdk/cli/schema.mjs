// The nexus.app/1 manifest vocabulary shared by `nexus-app validate` and the
// developer guide's generated reference (sdk/scripts/gen-reference.mjs). One
// source: a field added here shows up in both the validator and the docs.

// Mirrors PANEL_SURFACES in src/panel/types.ts. A surface outside this list only
// warns, so a manifest naming one this CLI has not learned yet still validates.
// 'kraken' is the retired name of 'lcd-round'; manifests naming it stay valid.
// 'dashboard' is the legacy vocabulary: it is accepted and restricts nothing.
export const KNOWN_SURFACES = [
  'y70', 'q60', 'phone', 'desktop', 'monitor', 'kraken',
  'lcd-round', 'lcd-square', 'lcd-wide',
];
export const LEGACY_SURFACES = ['dashboard'];

// Mirrors VALID_MARKETPLACE_SIZES in src/panel/widgets/registry.ts. Any other size
// is dropped by the host's picker, so the validator rejects it.
// The service's AppIds.IsValid: lowercase, 1 to 128 characters, a dot somewhere, no `..`, no `.-`.
export function isValidAppId(id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return false;
  if (!/^[a-z]/.test(id) || !/[a-z0-9]$/.test(id)) return false;
  if (!/^[a-z0-9.-]+$/.test(id)) return false;
  if (id.includes('..') || id.includes('.-')) return false;
  return id.includes('.');
}

// Schema ids the host loads.
export const SCHEMA_IDS = ['nexus.app/1', 'nexus.widget/2'];

export const KNOWN_SIZES = ['1x1', '2x2', '2x4', '4x2', '4x4', '2x2round'];

// Capability keys whose value is a string array allowlist, a boolean flag, or the code model.
export const ARRAY_CAPS = ['net.fetch', 'sensors.read', 'dispatch', 'mediaImport'];
export const BOOL_CAPS = ['rgb.read', 'rgb.write', 'config', 'appData', 'telemetry', 'audio'];

export const CAPABILITY_FIELDS = [
  { key: 'sensors.read', type: 'string[]', description: 'Glob patterns of sensor ids the app may read with `useSensor`. Empty or absent: no sensors.' },
  { key: 'net.fetch', type: 'string[]', description: 'HTTPS host names the app may reach with `useFetch` and `request`, and open as links with `system.openUrl`. Loopback and private addresses are always refused.' },
  { key: 'dispatch', type: 'string[]', description: 'Host action names the app may call with `useDispatch` and `useHostAction`. An action not listed is refused with HTTP 403.' },
  { key: 'mediaImport', type: 'string[]', description: 'Service route paths the `MediaImport` component may upload files to.' },
  { key: 'appData', type: 'boolean', description: 'Grants `useAppData`, one persistent JSON document per key, shared by every instance of the app.' },
  { key: 'audio', type: 'boolean', description: 'Grants `useAudio`, a host-side WebAudio sampler for PCM the app synthesizes.' },
  { key: 'telemetry', type: 'boolean', description: 'Grants `track`, anonymous usage events.' },
  { key: 'config', type: 'boolean', description: 'Whether the app has a settings pane. The service defaults it to true when absent.' },
  { key: 'rgb.read', type: 'boolean', description: 'Reserved. No host action consumes it yet.' },
  { key: 'rgb.write', type: 'boolean', description: 'Reserved. No host action consumes it yet.' },
  { key: 'code', type: '"worker"', description: 'The execution model. Always "worker" for SDK apps.' },
];

export const MANIFEST_FIELDS = [
  { name: 'schema', type: '"nexus.app/1"', required: true, description: 'Manifest schema id. The host also still accepts the legacy `nexus.widget/2`; any other value is skipped by the host and fails validation.' },
  { name: 'id', type: 'string', required: true, description: 'Reverse-DNS app id, for example `com.example.myapp`. Lowercase letters, digits, dots and hyphens; starts with a letter, ends with a letter or digit, has at least one dot, no two dots in a row, no hyphen directly after a dot, at most 128 characters. Must equal the app folder name.' },
  { name: 'name', type: 'string', required: true, description: 'Display name.' },
  { name: 'version', type: 'string', required: true, description: 'Semver, for example `0.1.0`.' },
  { name: 'description', type: 'string', required: false, description: 'One sentence shown in listings.' },
  { name: 'author', type: '{ name?, url?, email? }', required: false, description: 'Author block.' },
  { name: 'icon', type: 'string', required: false, description: 'Bundle-relative path of the app icon, for example `assets/icon.svg`.' },
  { name: 'min_nexus_version', type: 'string', required: false, description: 'Lowest Nexus version that runs the app.' },
  { name: 'runtime', type: '"sdk"', required: true, description: 'Render runtime. Must be "sdk": the host silently skips an app without it.' },
  { name: 'page', type: 'boolean', required: false, description: 'True when the bundle has an expanded page surface (`mount({ cell, page })`). The tile then opens a full page. Default false. This is the only switch for the page surface; `surfaces` does not control it.' },
  { name: 'surfaces', type: 'string[]', required: false, description: 'Panel surfaces the app may be placed on. See the surface list below. Empty or absent: any panel. The legacy value `dashboard` restricts nothing.' },
  { name: 'sizes', type: 'string[]', required: false, description: 'Tile sizes the app supports. See the size list below. A list with no valid size falls back to `2x2`.' },
  { name: 'default_size', type: 'string', required: false, description: 'Size used when the tile is first placed. Must be one of `sizes`.' },
  { name: 'grid_sizes', type: 'string[]', required: false, description: 'Sizes offered on panels that hold several widgets, when fewer than `sizes`. Each entry must be one of `sizes`.' },
  { name: 'freeform', type: 'boolean', required: false, description: 'Lets the user drag a tile corner to any span of at least 4 by 4 cells. The app must lay out correctly at every ratio. Default false.' },
  { name: 'immersive', type: 'boolean', required: false, description: 'Opts the tile into the panel fullscreen immersive view. The app lays out from `useSize()`. Default false.' },
  { name: 'immersive_double_swipe', type: 'boolean', required: false, description: 'The immersive view needs a second swipe to close. Ignored unless `immersive` is true.' },
  { name: 'single_instance', type: 'boolean', required: false, description: 'Only one instance may sit on a panel. Default false.' },
  { name: 'category', type: '"device"', required: false, description: '`device` lists the app under Devices in the sidebar and renders its page in device-page chrome.' },
  { name: 'preinstalled', type: 'boolean', required: false, description: 'OEM bake-in. Honored for bundled apps only; ignored for side-loaded and Marketplace apps.' },
  { name: 'listed', type: 'boolean', required: false, description: 'Validated as a boolean when present.' },
  { name: 'capabilities', type: 'object', required: false, description: 'Permissions the app asks for. See the capability table.' },
  { name: 'settings', type: 'Setting[]', required: false, description: 'Per-instance settings schema. Each entry needs `key` and `type`; `label`, `default`, `min`, `max`, `step`, `filter`, `options` are optional, and `optionLabels` and `optionIcons` apply to `icon-select` only.' },
  { name: 'renderers', type: 'string[]', required: false, description: 'Bundle-relative renderer modules for `Canvas`, built from `renderer.ts` by `nexus-app build`. Each entry must exist and stay inside the app folder.' },
  { name: 'viewport', type: '{ min?, preferred?, max?, aspect? }', required: false, description: 'Carried into the listing. Not validated.' },
  { name: 'driver', type: 'object', required: false, description: 'First-party device-driver block. Honored for bundled apps only; third-party apps do not use it.' },
  { name: 'oem', type: '{ manufacturer?: string[] }', required: false, description: 'OEM gate for `preinstalled`. Bundled apps only.' },
];

export const SETTING_TYPES = ['sensor', 'rgb-profile', 'color', 'number', 'boolean', 'string', 'select', 'text', 'icon-select'];

// The only `react` and `react/jsx-runtime` exports an app can import: `nexus-app build`
// replaces both modules with shims over the host runtime that re-export exactly these.
export const REACT_EXPORTS = [
  'useState', 'useEffect', 'useContext', 'useReducer', 'useCallback', 'useMemo', 'useRef',
  'useImperativeHandle', 'useLayoutEffect', 'useDebugValue', 'useDeferredValue', 'useTransition',
  'useId', 'useSyncExternalStore', 'useInsertionEffect', 'createElement', 'cloneElement',
  'createContext', 'forwardRef', 'Fragment', 'memo', 'lazy', 'Suspense', 'StrictMode',
  'Children', 'isValidElement', 'createRef', 'Component', 'PureComponent', 'startTransition', 'version',
];
export const JSX_EXPORTS = ['jsx', 'jsxs', 'jsxDEV', 'Fragment'];


// ---- Version floor ---------------------------------------------------------------------
export const BASELINE_NEXUS_VERSION = '3.1.11';
export const NEXT_RELEASE = '3.1.13';
// First Nexus version with each name newer than the baseline (`Comp`, `Comp.prop`, `hook`); only ever grows. NEXT is NEXT_RELEASE's lowest prerelease, so its betas pass.
const NEXT = `${NEXT_RELEASE}-0`;
export const SINCE = {
  'Checkbox': NEXT, 'Avatar': NEXT, 'Stat': NEXT, 'InfoRows': NEXT, 'Pager': NEXT, 'Swatches': NEXT,
  'InfoTip': NEXT, 'Notice': NEXT, 'Tabs': NEXT, 'Text.fit': NEXT, 'Text.maxLines': NEXT, 'Text.href': NEXT,
  'Icon.weatherCode': NEXT, 'Icon.night': NEXT, 'Ring.smooth': NEXT, 'Bar.smooth': NEXT, 'Range.smooth': NEXT,
  'Gauge.smooth': NEXT, 'Sparkline.height': NEXT, 'Sparkline.fill': NEXT, 'Sparkline.strokeWidth': NEXT,
  'Sparkline.sampleCount': NEXT, 'Slider.info': NEXT, 'Slider.editable': NEXT, 'Slider.showRange': NEXT,
  'Slider.zeroMarker': NEXT, 'Slider.marker': NEXT, 'Slider.band': NEXT, 'Slider.fillCap': NEXT,
  'Slider.format': NEXT, 'Slider.unit': NEXT, 'Button.loading': NEXT, 'Button.pill': NEXT,
  'Button.status': NEXT, 'Stepper.orientation': NEXT, 'Stepper.pad': NEXT, 'Input.invalid': NEXT,
  'Input.sanitize': NEXT, 'Input.onFocused': NEXT, 'Toggle.showLabel': NEXT, 'Toggle.size': NEXT,
  'Toggle.mixed': NEXT, 'Select.accentValue': NEXT, 'Select.triggerIconOnly': NEXT, 'Select.ariaLabel': NEXT,
  'ChipGroup.multiple': NEXT, 'ChipGroup.wrap': NEXT, 'ChipGroup.fullWidth': NEXT, 'ChipGroup.ariaLabel': NEXT,
  'ChipGroup.onChangeMultiple': NEXT, 'Card.icon': NEXT, 'Card.compact': NEXT, 'Card.selected': NEXT,
  'Card.pressed': NEXT, 'Card.truncateSubtitle': NEXT, 'Card.fillHeight': NEXT, 'Badge.filled': NEXT,
  'Badge.uppercase': NEXT, 'Badge.compact': NEXT, 'Badge.size': NEXT, 'Badge.iconPosition': NEXT,
  'Badge.tooltip': NEXT, 'Badge.onPress': NEXT, 'Empty.hero': NEXT, 'Empty.actionLabel': NEXT,
  'Empty.onPress': NEXT, 'ConfirmDialog.bullets': NEXT, 'ConfirmDialog.noteTone': NEXT,
  'ConfirmDialog.size': NEXT, 'ConfirmDialog.icon': NEXT, 'ConfirmDialog.hideConfirm': NEXT,
  'ConfirmDialog.primaryLabel': NEXT, 'ConfirmDialog.onPrimary': NEXT, 'useSensors': NEXT, 'useTopic': NEXT,
  'SettingRow': NEXT,
  'StatusRow': NEXT,
  'Calendar': NEXT,
  'Brush': NEXT,
  'PromptDialog': NEXT,
  'Markdown': NEXT,
  'Animate': NEXT,
  'Manipulable.glide': NEXT,
  'Sprite.glide': NEXT,
  'Chart.axes': NEXT,
  'Chart.mode': NEXT,
  'Chart.legend': NEXT,
  'Chart.xFormat': NEXT,
  'Chart.unit': NEXT,
  'Chart.decimals': NEXT,
  'Chart.xTicks': NEXT,
  'Chart.yTicks': NEXT,
  'Chart.yDomain': NEXT,
  'Chart.thresholds': NEXT,
  'Chart.bands': NEXT,
  'Chart.yAxisSide': NEXT,
  'Chart.fillGradient': NEXT,
  'Chart.selectedT': NEXT,
  'Chart.baseline': NEXT,
  'Chart.onPointClick': NEXT,
  'Chart.onRangeSelect': NEXT,
  'Popover': NEXT,
  'DatePicker': NEXT,
  'EmojiPicker': NEXT,
  'TimezonePicker': NEXT,
};

// Floors for a value inside a prop, which `SINCE` cannot express: an older host ignores an unknown series
// key or draws an unknown `mode` as nothing. Each entry matches an object literal that has the `key`
// (and, when `value` is set, that value); `alongside` lists keys of which one must also be present, so a
// bare `mode: 'bar'` elsewhere in an app does not raise the floor. `name` is the `Component.prop.member`
// the entry floors; generation fails when the member is gone.
export const VALUE_SINCE = [
  { name: 'Chart.series.candles', key: 'candles', since: NEXT },
  { name: 'Chart.series.mode=candle', key: 'mode', value: 'candle', since: NEXT },
  { name: 'Chart.series.mode=bar', key: 'mode', value: 'bar', alongside: ['values', 'x'], since: NEXT },
];

// Nexus cloud hosts: only first-party Marketplace apps may reach them (mirrors NexusCloudHosts in the service).
export const FORBIDDEN_HOST_SUFFIXES = ['hellonexus.com'];

// Globals the worker sandbox strips.
export const SANDBOX_GLOBALS = {
  fetch: 'use `useFetch` or `request` from `@hello-nexus/sdk` (needs `capabilities["net.fetch"]`)',
  XMLHttpRequest: 'use `useFetch` or `request` from `@hello-nexus/sdk` (needs `capabilities["net.fetch"]`)',
  WebSocket: 'there is no socket access; poll with `useFetch` or `useHostAction`, or use `useTopic` for media, displays, lighting, cooling, volume, the app mixer and profiles',
  EventSource: 'there is no socket access; poll with `useFetch` or `useHostAction`',
  localStorage: 'use `useLocalState` (per tile) or `useAppData` (shared, needs `capabilities.appData`)',
  sessionStorage: 'use `useLocalState` (per tile) or `useAppData` (shared, needs `capabilities.appData`)',
  indexedDB: 'use `useLocalState` (per tile) or `useAppData` (shared, needs `capabilities.appData`)',
  document: 'there is no DOM; render components from `@hello-nexus/sdk/ui`',
};
