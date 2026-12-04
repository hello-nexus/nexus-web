// Shared element contract for the sandboxed widget SDK.
//
// This is the single source of truth shared across the two build contexts:
//   - the host (React 19, src/sandbox) imports it to build the element->component
//     map and to assert no drift.
//   - the worker SDK build (react@18, ../../sdk) imports it (relative path) to
//     define the @remote-dom RemoteElement classes authors render.
//
// It is deliberately React-agnostic and contains only data, so both contexts
// can consume it without pulling in either React version. The host renders ONLY
// the element names listed here; an element the worker invents that is not in
// this map renders nothing - that is the structural visual-consistency boundary.

export interface UiElementSpec {
  /** Property names synchronized worker -> host (passed through as props). */
  readonly properties: readonly string[];
  /** Event names the host fires back into the worker (author onX handlers). */
  readonly events?: readonly string[];
}

// Element names are namespaced `ui-*` so they never collide with real HTML tags
// in the worker's polyfilled DOM or the host tree.
export const UI_ELEMENTS = {
  // --- layout ---
  'ui-stack': {
    properties: ['direction', 'gap', 'align', 'justify', 'padding', 'wrap', 'grow', 'flex', 'basis'],
  },
  'ui-grid': {
    properties: ['columns', 'rows', 'gap', 'padding', 'align', 'justify', 'grow'],
  },
  'ui-frame': {
    properties: ['padding', 'gap', 'direction', 'align', 'justify', 'tone', 'radius', 'border', 'grow', 'image'],
  },
  'ui-spacer': { properties: ['size'] },
  'ui-divider': { properties: ['tone'] },
  // --- text ---
  'ui-text': {
    properties: [
      'value', 'tone', 'size', 'weight', 'align', 'transform', 'mono',
      'opacity', 'letterSpacing', 'lineHeight', 'tabular', 'truncate', 'copyable',
      // `fit` scales one line down to its box; `maxLines` clamps a wrapped run; `href` makes the
      // run an https link opened in the system browser (anything else is plain text).
      'fit', 'maxLines', 'href',
    ],
  },
  // --- iconography ---
  // `weatherCode` (a WMO code) picks the host's weather glyph instead of `name`; `night` swaps
  // the sun for the moon. An unknown `name` logs a console warning, and in a dev-tools build
  // draws a visible placeholder instead of nothing.
  'ui-icon': { properties: ['name', 'size', 'tone', 'weatherCode', 'night'] },
  // --- indicators ---
  // `smooth` eases the indicator to a new value (opt-in on Ring, Gauge and Range; Bar eases unless it is
  // false); Ring children are drawn in the centre.
  'ui-ring': { properties: ['value', 'min', 'max', 'label', 'sublabel', 'tone', 'thickness', 'smooth'] },
  'ui-bar': { properties: ['value', 'min', 'max', 'tone', 'label', 'smooth'] },
  // A lo..hi segment positioned within a min..max track (e.g. a day's temp range).
  'ui-range': { properties: ['lo', 'hi', 'min', 'max', 'gradient', 'glow', 'height', 'radius', 'smooth'] },
  'ui-gauge': { properties: ['value', 'min', 'max', 'tone', 'label', 'sublabel', 'smooth'] },
  'ui-sparkline': { properties: ['values', 'min', 'max', 'tone', 'height', 'fill', 'strokeWidth', 'sampleCount'] },
  // An indeterminate loading spinner (host-drawn SVG). For "loading…" states.
  'ui-spinner': { properties: ['size', 'tone'] },
  // --- interactive (events flow host -> worker) ---
  'ui-slider': {
    properties: [
      'value', 'min', 'max', 'step', 'tone', 'label', 'disabled', 'trackFill', 'orientation', 'thumbIcon', 'marks',
      // `format` + `unit` replace the native formatValue function, which cannot cross the boundary.
      'info', 'editable', 'showRange', 'zeroMarker', 'marker', 'band', 'fillCap', 'format', 'unit',
    ],
    events: ['input', 'change'],
  },
  // `href` is an https URL the host opens in the system browser on press
  // (press still fires); anything else is ignored.
  'ui-button': {
    properties: ['label', 'tone', 'variant', 'disabled', 'icon', 'size', 'href', 'loading', 'pill', 'status'],
    events: ['press', 'longpress'],
  },
  'ui-stepper': {
    properties: ['value', 'min', 'max', 'step', 'label', 'disabled', 'orientation', 'pad'],
    events: ['change'],
  },
  // An image from an https/data/blob URL (the host validates the scheme). The
  // worker supplies a URL string; the host owns sizing/fit/radius via tokens.
  // `pixelated` switches to nearest-neighbour scaling, so pixel art authored at
  // its native grid stays crisp instead of being smoothed when it is scaled up.
  // `src` is https, data:image, blob, or the app's own asset route
  // (/apps-api/installed/<id>/asset/...); the host attaches the session token
  // to the latter.
  'ui-image': { properties: ['src', 'alt', 'fit', 'radius', 'width', 'height', 'aspect', 'tone', 'pixelated'] },
  // A positioned stage: `position: relative` + clipping, so `ui-sprite` children
  // can overlap and move freely. The ONLY place the closed layout set allows
  // free 2D placement, and it stays inside the consistency boundary because the
  // children are still blessed elements the host draws.
  // `press` reports the tap position as { x, y } in layer-local pixels, so an
  // author can react where the user actually touched (the closed event set has
  // no other way to learn a coordinate).
  // `gestures` turns the layer into a manipulation stage: a drag, pinch or
  // twist that starts on a `ui-manipulable` child edits that child (a second
  // finger anywhere on the layer joins), and the child reports the result.
  'ui-layer': {
    properties: ['grow', 'padding', 'aspect', 'tone', 'radius', 'interactive', 'gestures'],
    events: ['press'],
  },
  // A freely placed, transformable child of a `ui-layer`: centre `x`/`y` as
  // 0..1 of the layer box, `size` as a fraction of the layer's shorter side,
  // `scale` multiplier and `rotation` in degrees. With the layer's `gestures`
  // on and `editable` set, the host drags / pinches / twists it and fires
  // `change` with the settled transform; a tap fires `press`. While `selected`
  // and a `remove` listener is set, the host draws a remove handle at the
  // top-right corner that fires it. Wraps any blessed content (an image, a
  // sprite, text).
  'ui-manipulable': {
    properties: ['id', 'x', 'y', 'scale', 'rotation', 'size', 'z', 'minScale', 'maxScale', 'editable', 'selected', 'alt', 'glide'],
    events: ['press', 'change', 'remove'],
  },
  // One cell of a sprite atlas, absolutely placed inside a `ui-layer`. The
  // worker ships the atlas ONCE as a data URL and then animates by sending a
  // frame INDEX plus a position - three small numbers per frame instead of a
  // fresh image URL, which is what makes per-frame animation affordable over
  // the worker MessagePort. `cols` describes the atlas grid; `cw`/`ch` are the
  // cell size; `x`/`y`/`z` place it; `scale`/`flip`/`opacity` transform it.
  // `glide` (fast, normal or slow) eases each position change so a coarse tick renders smoothly.
  'ui-sprite': {
    properties: [
      'src', 'frame', 'cols', 'cw', 'ch',
      'x', 'y', 'z', 'scale', 'flip', 'opacity', 'pixelated', 'alt', 'glide',
    ],
  },
  // A looping muted video from a same-origin (/...), https, or blob URL (the host
  // validates the scheme). Autoplays muted+inline for a live preview tile.
  'ui-video': { properties: ['src', 'fit', 'radius', 'width', 'height', 'aspect', 'tone', 'loop'] },
  // A YouTube embed player by video id (the host builds the privacy-enhanced
  // embed URL; nothing else can be framed). Fills its width at 16:9; muted
  // autoplay by default, the only autoplay a browser allows without a tap.
  'ui-youtube': { properties: ['videoId', 'autoplay', 'title', 'radius'] },
  // A scrollable container - the missing primitive for long lists (steam, emoji).
  'ui-scroll': { properties: ['direction', 'gap', 'padding', 'grow'] },
  // Text/number input. `value` is for programmatic sets (reset/compute); typing is
  // local for a smooth cursor and reported via the `input` event. `submit` fires on Enter.
  'ui-input': {
    // `sanitize` is an enum ('digits' | 'integer' | 'decimal'), not the native function.
    properties: ['value', 'placeholder', 'type', 'disabled', 'maxLength', 'tone', 'align', 'size', 'mono', 'invalid', 'sanitize'],
    events: ['input', 'submit', 'blur', 'focus'],
  },
  // A multi-series line/area chart (richer than ui-sparkline). The worker passes
  // numeric series; the host draws the SVG, so no raw-SVG escape.
  // `axes` (or a bar `mode`) switches to the native time-series chart: axes, hover tooltip, legend,
  // thresholds and bands. Formatters are enums (`xFormat`, `unit`, `decimals`) because a function
  // cannot cross the worker. Without them it draws exactly as before. A series with `mode: 'candle'` carries
  // `candles` ({ t?, o, h, l, c }) instead of `values`.
  'ui-chart': {
    properties: [
      'series', 'min', 'max', 'height', 'gridlines', 'tone',
      'axes', 'mode', 'legend', 'xFormat', 'unit', 'decimals', 'xTicks', 'yTicks', 'yDomain',
      'thresholds', 'bands', 'yAxisSide', 'fillGradient', 'selectedT', 'baseline',
    ],
    events: ['pointclick', 'rangeselect'],
  },
  // A boolean switch (the native Toggle). `value` is the on/off state; the host
  // fires `change` with the next boolean.
  // `label` names the switch for assistive tech; `showLabel` also draws it beside the switch.
  'ui-toggle': { properties: ['value', 'disabled', 'label', 'showLabel', 'size', 'mixed'], events: ['change'] },
  // A segmented switcher: one pill per option (the native IconLabelButton), like
  // the clock's design picker. `options` is [{ key, label?, icon? }]; `value` is
  // the active key; the host fires `change` with the chosen key.
  'ui-segmented': { properties: ['options', 'value', 'disabled'], events: ['change'] },
  // A dropdown select (the native themed Select, portaled to <body>). `options`
  // is [{ value, label }]; `value` is the selected value string; `placeholder`
  // is shown dimmed when nothing matches; the host fires `change` with the
  // chosen value string.
  // Each option may also carry `icon` (a name), `description`, `disabled`, or be a `divider` / `header` row.
  'ui-select': {
    properties: ['value', 'options', 'placeholder', 'disabled', 'accentValue', 'triggerIconOnly', 'ariaLabel'],
    events: ['change'],
  },
  // A chip row (ChipGroup, single-select). `options` is [{ key, label }]; `value`
  // is the active key; the host fires `change` with the chosen key.
  // With `multiple`, `value` is a key list and `change` carries the new list.
  'ui-chipgroup': { properties: ['value', 'options', 'disabled', 'multiple', 'wrap', 'fullWidth', 'ariaLabel'], events: ['change'] },
  // The native free-form HSV colour picker (SV square + hue strip + hex field) -
  // the same control lighting uses. `value` is a hex string; the host fires
  // `preview` continuously during a drag and `change` once on commit.
  'ui-color': { properties: ['value'], events: ['preview', 'change'] },
  // A draggable X/Y curve editor (the cooling fan-curve control). `points` is
  // [{x,y}]; axis ranges via xmin/xmax/ymin/ymax. Drag a point to move it,
  // double-click empty space to add, right-click a point to remove; the host
  // fires `change` with the full point array on each edit.
  'ui-curve': {
    properties: ['points', 'xmin', 'xmax', 'ymin', 'ymax', 'tone'],
    events: ['preview', 'change'],
  },
  // --- surfaces / display (presentational, reuse native chrome) ---
  // A standard Card surface. Holds children; optional title/subtitle chrome.
  // When `interactive`, the whole card is pressable and fires `press`.
  'ui-card': {
    properties: ['title', 'subtitle', 'interactive', 'icon', 'compact', 'selected', 'pressed', 'truncateSubtitle', 'fillHeight'],
    events: ['press', 'longpress'],
  },
  // A small status pill. `label` text tinted by `tone`; optional leading `icon`.
  // `press` makes it a button; `tooltip` is { title?, body }.
  'ui-badge': {
    properties: ['label', 'tone', 'icon', 'filled', 'uppercase', 'compact', 'size', 'iconPosition', 'tooltip'],
    events: ['press'],
  },
  // Standard empty state (the native EmptyState): icon + title + hint. For
  // "nothing playing" / "no devices" surfaces.
  // `actionLabel` adds a button that fires `press`; `hero` is the page-intro look.
  'ui-empty': { properties: ['title', 'hint', 'icon', 'compact', 'hero', 'actionLabel'], events: ['press'] },
  // Uppercase section header (the native SectionHeader) for grouping a page.
  'ui-section': { properties: ['title', 'grow'] },
  // --- blessed composites ---
  // Rich, host-owned widgets the worker can place but not redraw. The host
  // renders the SAME pure presentational component a native widget uses (e.g.
  // ui-worldclock -> the clock widget's WorldClockMap), so there is one
  // implementation, not a sandbox copy. The worker only supplies serializable
  // inputs (an epoch ms tick, a design key); all pixels stay host-side. This is
  // how a bespoke visual (SVG world map, analog face) reaches the SDK without a
  // raw canvas/SVG escape that would break the consistency guarantee.
  // Full day/night world clock page body (map + scrollable city cards). Self-ticks.
  'ui-worldclock': { properties: ['highlightTz'] },
  'ui-clockface': {
    properties: ['nowMs', 'design', 'tz', 'showSeconds', 'showDate', 'showTimezone', 'hour12', 'useAccentColor', 'size', 'layout'],
  },
  // Generic GPU canvas driven by an app-supplied renderer module. `renderer` is
  // the bundle-relative path of a module the host runs in its own worker with an
  // OffscreenCanvas; `props` is a JSON-serializable object handed to it on start and on every
  // change; mounts of the same app with the same `renderer` and `share` key share
  // one worker and canvas, moved to the newest mount. `interactive` forwards
  // pointer and wheel input to the renderer while this mount holds the canvas.
  // `message` carries whatever the renderer posts.
  'ui-canvas': {
    properties: ['renderer', 'props', 'share', 'interactive'],
    events: ['message'],
  },
  // Standard page header - gives SDK pages the same title/tab chrome native pages
  // use. `tabs` is [{ key, label, disabled? }]; the host fires `change` with the key.
  'ui-viewheader': {
    properties: ['title', 'tabs', 'activeTab'],
    events: ['change'],
  },
  // Host-mediated file pick + crop + upload. The worker supplies uploadPath and
  // optional crop/size constraints; the host opens a native file picker, runs
  // the picked file through the MediaCropper, then POSTs multipart to uploadPath
  // via postServiceForm (LAN/desktop only - fails closed over the relay tunnel).
  // The host validates uploadPath against the app's manifest mediaImport allowlist
  // before touching the file system or the network.
  'ui-mediaimport': {
    properties: [
      'uploadPath', 'accept', 'aspectRatio',
      'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
      'targetWidth', 'targetHeight', 'label',
    ],
    events: ['progress', 'complete', 'error'],
  },
  // The media library grid - the SAME MediaGrid the Q-series/Y70 panel-background
  // picker uses: a responsive grid of EffectCard tiles with selected state and a
  // hover-revealed delete X. `items` is [{ id, name, durationSec? }]; `thumbs`
  // maps id -> an https/data/blob thumbnail URL; `activeId` is the selected id;
  // `thumbAspect` is width/height. Fires `play`/`delete` with the item id.
  'ui-mediagrid': {
    properties: ['items', 'thumbs', 'activeId', 'thumbAspect', 'deleteAriaLabel'],
    events: ['play', 'delete'],
  },
  // The native themed confirm dialog (ConfirmModal). `open` is controlled by the
  // worker; fires `confirm` or `cancel`. `message` may carry plain newlines.
  'ui-confirm': {
    // `primaryLabel` adds a third, accent action that fires `primary` (confirm is demoted beside it).
    properties: [
      'open', 'title', 'message', 'note', 'confirmLabel', 'cancelLabel', 'destructive',
      'bullets', 'noteTone', 'size', 'icon', 'hideConfirm', 'primaryLabel',
    ],
    events: ['confirm', 'cancel', 'primary'],
  },
  // The canonical collapsible section header (CollapsibleSection): chevron + title,
  // optional right-side text, holds children. `open` is controlled by the worker;
  // fires `toggle`. `compact` is the smaller uppercase header variant.
  'ui-collapsible': {
    properties: ['title', 'open', 'right', 'compact'],
    events: ['toggle'],
  },
  // A hover/focus tooltip (HoverTooltip) wrapping its single child trigger.
  // `body` is the text (with an optional bold `title` line); `side` placement.
  'ui-tooltip': { properties: ['title', 'body', 'side'] },
  // A ghost icon button that copies `value` to the clipboard. The worker has no
  // clipboard access, so the value crosses as a prop and the HOST writes it; the
  // hover tooltip flips to a localized "Copied" confirmation after a copy.
  // `size` is 'sm' (default) or 'md'.
  'ui-copybutton': { properties: ['value', 'size'] },
  // --- small native components ---
  // A labelled tick box. `label` is its visible and accessible name; fires `change` with the next boolean.
  'ui-checkbox': { properties: ['value', 'label', 'disabled'], events: ['change'] },
  // A circular avatar; `src` takes the same schemes as `ui-image`, else the name's initial shows.
  'ui-avatar': { properties: ['name', 'src', 'size'] },
  // A boxed value over a label.
  'ui-stat': { properties: ['label', 'value', 'tone'] },
  // Label / value rows from `rows: [{ label, value, tone? }]`; `variant` is 'list' or 'zebra' (wraps long values).
  'ui-inforows': { properties: ['rows', 'variant'] },
  // Previous / "Page N of M" / Next; `page` is zero-based; fires `change` with the new page.
  'ui-pager': { properties: ['page', 'pageCount'], events: ['change'] },
  // A row of colour swatches choosing a slot; `colors` is hex strings; fires `change` with the index.
  'ui-swatches': { properties: ['colors', 'activeIndex', 'ariaLabel'], events: ['change'] },
  // A small info affordance; `message` shows on hover, focus or tap.
  'ui-infotip': { properties: ['message', 'side', 'tone'] },
  // An inline notice; children are the message, `actions` is [{ key, label }] (fires `action` with the key),
  // `dismissible` adds a close button that fires `dismiss`.
  'ui-notice': { properties: ['tone', 'role', 'actions', 'dismissible'], events: ['action', 'dismiss'] },
  // A tab strip for switching inside a tile; `tabs` is [{ key, label, icon?, disabled?, tooltip?, ariaLabel? }].
  'ui-tabs': { properties: ['tabs', 'value', 'fullWidth', 'ariaLabel'], events: ['change'] },
  // A settings row: label, description and optional state chip on the left, the child control on the right.
  'ui-settingrow': { properties: ['label', 'description', 'icon', 'state', 'disabled'] },
  // A monitored-thing row. `chip` is { label, tone }; a boolean `toggle` draws the switch (fires `toggle`);
  // a `press` listener makes the name a button.
  'ui-statusrow': {
    properties: ['name', 'subtitle', 'icon', 'value', 'note', 'dimmed', 'danger', 'selected', 'chip', 'toggle'],
    events: ['press', 'toggle'],
  },
  // A month grid. `month` is { year, month } (month 1 to 12), `selected`, `min` and `max` are
  // YYYY-MM-DD days; `pick` carries the day, `monthchange` the new { year, month }.
  'ui-calendar': {
    properties: ['month', 'selected', 'weekStart', 'min', 'max'],
    events: ['pick', 'monthchange'],
  },
  // A pan and zoom strip over a time domain: `input` while dragging, `change` on release, both [from, to].
  'ui-brush': {
    properties: ['domain', 'range', 'silhouette', 'minWindowMs', 'ariaLabel', 'edgeLabels', 'height'],
    events: ['input', 'change'],
  },
  // A text prompt dialog. `error` is set by the worker after a confirm it rejects; `charset` is an enum, never a pattern.
  'ui-prompt': {
    properties: [
      'open', 'title', 'message', 'placeholder', 'initialValue', 'maxLength', 'confirmLabel', 'cancelLabel',
      'required', 'charset', 'error',
    ],
    events: ['input', 'confirm', 'cancel'],
  },
  // Markdown text from a small host parser: paragraphs, headings, lists, bold, italic, code and https links.
  // Rendered as elements; there is no raw HTML and no image.
  'ui-markdown': { properties: ['value', 'tone', 'size'] },
  // Plays an enter or exit animation on its children. `show` false plays the exit, then draws nothing;
  // a new `trigger` value replays the enter.
  'ui-animate': { properties: ['kind', 'duration', 'delay', 'show', 'trigger', 'grow'] },
  // Two children, always both present (the author component wraps each): the first is the trigger, the second the
  // content shown in a card beside it while `open`. The host keeps the card inside the tile; `close` fires on an
  // outside press, Escape or a scroll, and the host hides it at once.
  'ui-popover': { properties: ['open', 'placement', 'ariaLabel', 'grow'], events: ['close'] },
  // A date field that opens a month popup. `value`, `min` and `max` are YYYY-MM-DD days; `change` carries the picked day.
  'ui-datepicker': { properties: ['value', 'min', 'max', 'ariaLabel'], events: ['change'] },
  // A grid of native emoji in categories. `select` carries the emoji; the emoji data stays host-side.
  'ui-emojipicker': { properties: ['value', 'searchable'], events: ['select'] },
  // A searchable list of time zones. `value` is an IANA zone id or null for the system zone; `change` carries the choice.
  'ui-timezonepicker': { properties: ['value'], events: ['change'] },
} as const satisfies Record<string, UiElementSpec>;

export type UiElementName = keyof typeof UI_ELEMENTS;

export const UI_ELEMENT_NAMES = Object.keys(UI_ELEMENTS) as UiElementName[];

/** Semantic colour tokens an author may name; the host maps them to CSS vars.
 *  No raw color/CSS literals cross the boundary - this keeps theming central. */
export const UI_TONES = [
  'text', 'text-dim', 'text-faded', 'accent', 'accent-deep', 'accent-glow',
  'good', 'warn', 'bad', 'border', 'bg-card', 'currentColor',
] as const;
export type UiTone = (typeof UI_TONES)[number];
/** A tone token, or a raw `#rgb` / `#rrggbb` color (validated host-side). Not accepted by Button, which maps to native variants. */
export type UiColor = UiTone | `#${string}`;

export const SDK_PROTOCOL_VERSION = 2;
