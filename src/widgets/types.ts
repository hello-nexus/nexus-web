// TypeScript shapes mirroring the nexus.app/1 app manifest +
// `/apps-api/installed` listing wire shape. The host runtime in
// nexus-service is the source of truth.
// An app's widget facet renders from the bundle's widget.mjs - there is no
// declarative view tree.

export interface AppManifestAuthor {
  name?: string;
  url?: string;
  email?: string;
}

export interface AppManifestViewport {
  min?: [number, number];
  preferred?: [number, number];
  max?: [number, number];
  aspect?: string;
}

export interface AppManifestCapabilities {
  'sensors.read': string[];
  'rgb.read': boolean;
  'rgb.write': boolean;
  'net.fetch': string[];
  config: boolean;
  /** Host-action allowlist. The app may POST to /apps-api/dispatch only with
   *  action names listed here (the server-side registry routes each). */
  dispatch?: string[];
  /** Opt-in Tier 2. `"worker"` means the bundle ships `worker.js`. */
  code?: string | null;
  /** Service routes the app may POST files to via the host-mediated MediaImport
   *  component. The host enforces this allowlist; the worker cannot upload to a
   *  path not listed here. */
  mediaImport?: string[];
  /** Grants the app one persistent JSON document per key
   *  (/apps-api/data/{appId}/{key}), shared by every running instance of this
   *  app on the install. Default false. */
  appData?: boolean;
  /** Grants the app a host-side WebAudio sampler via useAudio - PCM the app
   *  synthesizes in its worker, played through the host's document. Default
   *  false. The host still refuses playback (useAudio().available stays
   *  false) in preview, on a streamed/headless panel render, or where the
   *  host document has no WebAudio support. */
  audio?: boolean;
}

export type AppManifestSettingType =
  | 'sensor'
  | 'rgb-profile'
  | 'color'
  | 'number'
  | 'boolean'
  | 'string'
  | 'select'
  | 'text';

export interface AppManifestSettingEntry {
  key: string;
  type: AppManifestSettingType | string;
  label?: string;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  filter?: string;
  options?: string[];
  /** Parallel to options, for the `icon-select` control: per-option display
   *  label + icon name (mapped host-side to a lucide glyph). */
  optionLabels?: string[];
  optionIcons?: string[];
}

export interface AppInstalledListing {
  id: string;
  name: string;
  version: string;
  description?: string;
  iconUrl?: string | null;
  surfaces: string[];
  /** Render runtime. Always "sdk": the widget facet loads from widget.mjs. */
  runtime?: string;
  /** True when the bundle ships an expanded page surface (mount({cell,page})).
   *  The dashboard makes the tile click-through into a full section view. */
  page?: boolean;
  capabilities: AppManifestCapabilities;
  viewport?: AppManifestViewport;
  settings?: AppManifestSettingEntry[];
  sizes?: string[];
  defaultSize?: string;
  /** The sizes offered on panels that hold several widgets, when fewer than `sizes`; unset offers them all. */
  gridSizes?: string[];
  source: 'user' | 'bundled' | 'local' | string;
  /** Where the app came from; `unverified` and `local` appear only while Developer mode is on and are not first party. Absent on a service older than Developer mode. */
  origin?: 'bundled' | 'marketplace' | 'bundledCopy' | 'legacy' | 'unverified' | 'local' | 'wingman' | string;
  /** Set for `unverified` and `local` apps; part of the bundle cache key so a rebuild reloads without a version bump. */
  contentHash?: string | null;
  /** A non-first-party app does not run until the user approves what it asks for. */
  consentRequired?: boolean;
  /** Wingman widgets only: the source draws sample data for the catalog preview. False means a blank tile there. */
  samplePreview?: boolean;
  requestedCapabilities?: string[];
  missingCapabilities?: string[];
  /** The user chose "always allow" for this local app's key presses and typed text. */
  inputGranted?: boolean;
  /** The SDK protocol the bundle was built against; absent means unknown and is not checked. */
  sdkProtocol?: number;
  /** OEM bake-in: a bundled app to treat as active at first boot (its page
   *  section is auto-pinned), no user "add" required. */
  preinstalled?: boolean;
  /** App opts its widget into the panel's fullscreen immersive view. */
  immersive?: boolean;
  /** Immersive view requires a second swipe to close; the first only reveals the close hint. */
  immersiveDoubleSwipe?: boolean;
  /** Only one instance of this app may sit on a panel. Default: many allowed. */
  singleInstance?: boolean;
  /** App opts its widget into freeform resizing: any span of at least 4x4 the grid holds, beyond `sizes`. */
  freeform?: boolean;
  /** Apps with category "device" appear under DEVICES in the sidebar nav
   *  and render via the device-page chrome. */
  category?: string;
}

/** An app found on disk but not loaded. */
export interface AppOffEntry {
  id: string;
  name: string;
  version: string;
  source: 'user' | 'local' | string;
  /** `developer_mode_off`, `id_collision` or `unverified`. */
  reason: string;
}

export interface AppInstalledListingResponse {
  apps: AppInstalledListing[];
  off?: AppOffEntry[];
  /** Side-loaded copies whose id another app owns; never loaded, informational only. */
  refused?: AppOffEntry[];
}

export interface AppCatalogEntry {
  id: string;
  name: string;
  version: string;
  description?: string;
  iconUrl?: string | null;
  surfaces: string[];
  capabilities: AppManifestCapabilities;
  source: 'bundled' | 'user' | string;
  installed: boolean;
}

export interface AppCatalogResponse {
  entries: AppCatalogEntry[];
}
