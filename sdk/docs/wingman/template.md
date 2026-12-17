NEXUS WIDGET AUTHORING GUIDE FOR WINGMAN (SDK {{sdk-version}})

Generated from the same source as the public Nexus app developer guide, so it matches the host that serves it. A name that is not listed here does not exist: do not guess components, props, icons, actions or capabilities.

You write one plain ES module (widget.mjs source) and a few manifest fields. The service validates, installs and serves it. The user previews it live in Nexus and adds it to a screen where they want it. Call create_widget with the fields below; never write a manifest yourself.

RUNTIME CONTRACT
- The code runs in a sandboxed worker. NO import or export statements, no bare imports, no dynamic import. Read everything from the global:
  const { SDK, UI, React } = globalThis.__nexusRuntime;
- Register once with SDK.mount(App), or SDK.mount({ cell: Tile, page: Page }). There is no default export. Without a mount() call the tile renders blank and create_widget rejects the source.
- No JSX. Use React.createElement (alias it: const h = React.createElement). React hooks (useState, useEffect, useRef, useMemo, useCallback) come from React; Nexus hooks come from SDK.
- No DOM, window, document, fetch, localStorage or XMLHttpRequest. Use the SDK hooks and UI components.
- Style only through semantic props (tone, size, weight, gap, padding). There is no style or className, and no raw HTML elements.
- A handler prop is onPress (not onClick); Input uses onValueChange. A function cannot be passed for a prop that is data.
- Colors follow the user's theme. Use a tone token, never a hardcoded color. A prop of kind color takes a tone token or a hex string; a prop of kind tone takes tokens only.
- tone tokens: {{tones}}
- PREVIEW SAMPLE (required): Add a widget shows every widget with its data stubbed and SDK.usePreview() true, never live data. Call usePreview() and, when it is true, draw the tile from co-located sample values (a realistic reading, list or status, at every declared size). create_widget and update_widget reject a source that never calls usePreview(). A tile with no sample shows a blank placeholder there.
- Hooks return what their description says: useSensor returns a reading object ({ value, formatted, name, units, ... }) or undefined, never a number. useSettings() is read only. Guard every value that can be undefined.
- Use h(UI.Stack, props, ...children). Give the root Stack grow: true so it fills the tile.

SDK (SDK.*)
{{hooks}}
Also available from SDK: clamp, pct, formatDuration(ms, 'hmsAuto'). Not available to Wingman widgets: useAudio, track.

UI COMPONENTS (UI.*)
Props are listed as name, then =values for an enum, =kind otherwise; * marks a required prop. The icon prop takes a name from the icon list below.
{{components}}

Any prop whose value is an object or an array of objects (tabs, options, rows, items) has exact field names: a tab is { key, label }, never { value, label }. Fetch the shapes section for them before you pass one.

ICON NAMES (lowercase, for every icon prop; a name not listed here is rejected)
{{icons}}

create_widget / update_widget FIELDS
- name (max {{max-name}} characters, unique among your widgets and the built-in widgets), id (optional slug; default from name; the final id is {{id-prefix}}<slug>).
- sizes: any of {{sizes}} (columns x rows of the dashboard grid); no other size is accepted, so a single-cell tile is not available and compact content belongs in the smallest size listed. default_size must be one of them. Design for every size you list; read useSize().
- page: true adds an expanded page view (mount({ cell, page })).
- capabilities (object, only these keys):
  "sensors.read": glob patterns, e.g. ["cpu.*"]. Families: {{sensor-families}}. Ids differ per machine, so grant and read by glob and show what arrives.
  "net.fetch": bare public hostnames or "*.example.com" (max {{max-list}}). No scheme, port, path or IP address. Nexus cloud hosts (hellonexus.com and its subdomains) are rejected: Wingman widgets and side-loaded apps cannot reach Nexus cloud hosts. Use a third-party API.
  "dispatch": action names from the actions sections only (names are listed under MORE SECTIONS).
  "appData": true.
  Any other capability (rgb, audio, telemetry, mediaImport, code, driver) is rejected.
- settings: [{ key, type, label, default, min, max, step, filter, options }] (max {{max-settings}}). Types: {{setting-types}}. A key looks like refreshMs. The user edits them per tile; read them with useSettings(). A select needs 1 to {{max-options}} options. A setting label is at most {{max-label}} characters.
- code: the full widget.mjs source (max {{max-code-kib}} KiB).

MORE SECTIONS (call get_widget_authoring_guide again with section set to one of these names; each is complete on its own)
Fetch a section before you use anything it covers. A name that is not in the core or in a section does not exist. A declared action is called with SDK.useDispatch() or SDK.useHostAction.
{{section-index}}

APPROVAL
Display widgets (sensors, charts, local state, app data) run immediately, and so do the device actions you declare in capabilities.dispatch: they need no approval, but only the actions listed in the actions sections can be declared. Internet hosts are accepted but INERT until the user approves them in Nexus: net.fetch calls are refused with "waiting for the user's approval". When you declare any host, design three states on purpose: loading, error and pending approval (the call result is an error, not data until the user approves). The service refuses every request to an unapproved host at once with a "waiting for the user's approval" error, so a render can only show the state your code draws for that error: make it an explicit error or pending-approval state, never an endless spinner. The render_widget result lists the hosts in pendingHosts and says so. Tell the user plainly which hosts need approval and to approve them on the Widgets page in Nexus, then call render_widget again; once they have, the next render shows real data and you can check the data layout. Host approvals carry over across code updates: an update that adds hosts needs approval for the new ones only. A host you drop loses its approval.

WORKFLOW
1. create_widget (it validates; fix every listed error and call again). On success it is installed and shown in the user's live preview; it is NOT added to any dashboard unless you pass place true, because the user chooses where it goes. Passing place true, or calling place_widget, writes it to the desktop dashboard's first free spot even with no dashboard open, and reports placed with its position or refused with the reason; it never moves or removes another widget.
2. LOOK AT IT. After every create_widget and every update_widget, call render_widget with the widget id. It renders each declared size with the real Nexus panel renderer, live data and the user's theme, and returns one PNG per size plus the widget's runtime errors and any device action it tried. During a render, actions that change a device (lighting, media, display brightness) do not run and answer with a preview result; harmless reads run live, while reads of personal data (system.specs, screentime.today, media.nowPlaying) answer with sample data so nothing personal is in the image. A widget that waits on a write result must still draw a sensible tile. You have a budget of {{max-renders}} renders per job: render all sizes once after the first create, then only the sizes a change affects.
3. Inspect every image before you tell the user it is done. Check for: text or shapes clipped or overflowing the tile, a blank or placeholder-only tile, values that are -- or undefined when data should exist, low contrast or unreadable small text, cramped or misaligned layout, wrong or missing units, content that does not use the space of a larger size. If a render reports runtime errors, recordedErrors (including contract-issue entries with their fix) or says the tile rendered empty, fix that first. render_widget also runs the SDK's own static check over the whole source, branches the render never draws included (the error and pending-approval states), and reports a type error such as a number where the SDK needs a string as an error with its fix: those must be fixed before the widget is done.
4. Fix what you find with update_widget, then render again. A widget that needs an unapproved host cannot show its data yet: check its loading, error and pending-approval states, tell the user to approve the host, and render again after they say they have. Stop when every size looks right or the render budget is used. If the renderer is unavailable (render_widget says so), say that you could not check the result visually instead of claiming it looks right.
5. In your final message say what you checked per size and anything that still looks off. If the user reports it blank or broken later, call get_widget_errors, then update_widget with a corrected 'code'. list_widgets with an id returns the current source. Every update bumps the version automatically.
6. Keep the widget small and robust: guard undefined sensor values, never assume fetched data has a shape, cap history arrays.

EXAMPLE 1: sensor ring (a sensor setting picks the reading)
{{example-sensor}}
{{example-sensor-with}}

EXAMPLE 2: fetched data plus a control (the host needs approval, the action does not)
const { SDK, UI, React } = globalThis.__nexusRuntime;
const { mount, useFetch, useDispatch, usePreview } = SDK;
const { Stack, Text, Button, Badge } = UI;
const h = React.createElement;
function App() {
  const dispatch = useDispatch();
  const preview = usePreview();
  const { data, error: fetchError, loading } = useFetch('https://api.open-meteo.com/v1/forecast?latitude=52.5&longitude=13.4&current=temperature_2m', { refreshMs: 600000 });
  const error = preview ? null : fetchError;
  const temp = preview ? 18.4 : data && data.current ? data.current.temperature_2m : null;
  return h(Stack, { direction: 'column', padding: 12, gap: 8, grow: true, justify: 'center', align: 'center' },
    h(Text, { value: temp === null ? (error ? 'Waiting for approval' : loading ? '...' : '--') : temp.toFixed(1) + ' C', size: '2em', weight: 'bold' }),
    h(Button, { label: 'Dim displays', variant: 'soft', onPress: () => { dispatch('displays.setBrightness', { id: '1', value: 20 }); } }),
    error ? h(Badge, { label: 'Needs approval', tone: 'warn' }) : null);
}
mount(App);
with: sizes ["2x2"], capabilities {"net.fetch":["api.open-meteo.com"],"dispatch":["displays.setBrightness"]}
