# Components

Import every component from `@hello-nexus/sdk/ui` (Path A) or read it from `globalThis.__nexusRuntime.UI` (Path B).

Rules:

1. Use only the components below. An element Nexus does not know renders nothing, and a misspelled component name throws a minified React error (see [Gotchas](gotchas.md)).
2. Components take semantic props (`tone`, `size`, `weight`, `variant`). There is no `style` and no `className`.
3. Numbers for `gap`, `padding`, `radius` and `size` are pixels. `Text` `size` also accepts a CSS length string such as `"2.4em"`.
4. Event props receive the value or payload directly (a number, a string, a boolean, a point list, a `{ x, y }` object), never a DOM event object.
5. Interactive components fire their handlers asynchronously. A drag is a series of round trips, so keep optimistic local state for sliders.
6. `Input` is not a controlled binding: typing is local, and `value` only sets the text programmatically (a reset or a computed result). Read what the user typed from `onValueChange`.
7. Hold the value of every other input (`Slider`, `Select`, `Toggle`, ...) in `useLocalState` and pass it back in.
8. Render text with `Text`.
9. A raw color is `"#rgb"` or `"#rrggbb"` as the `tone` of any component except `Button`. Anything else (`red`, `rgb(...)`, a stray character) is ignored and the component falls back to its default, so validate on your side if you build the string.

<!-- gen:components -->
Tone tokens (the `tone` prop): `text`, `text-dim`, `text-faded`, `accent`, `accent-deep`, `accent-glow`, `good`, `warn`, `bad`, `border`, `bg-card`, `currentColor`. Every `tone` prop except `Button`'s also accepts a raw `#rgb` or `#rrggbb` colour such as `#ff8800` (typed `UiColor`); the host ignores any other string, so a named color or `rgb()` does nothing. Text inside a `Frame` with a raw color that names no tone of its own switches to black or white, whichever reads better on it. `Button` takes the tokens only.

Shared prop types: `GlideSpeed` = `'fast' \| 'normal' \| 'slow'`; `Align` = `'start' \| 'center' \| 'end' \| 'baseline' \| 'stretch'`; `Justify` = `'start' \| 'center' \| 'end' \| 'between' \| 'around'`; `Weight` = `'light' \| 'regular' \| 'medium' \| 'semibold' \| 'bold' \| 'black'`; `Transform` = `'none' \| 'uppercase' \| 'lowercase' \| 'capitalize'`.

### Layout

#### `Stack`

Flexbox row or column. The basic layout container. Host element: `ui-stack`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `direction` | `'row' \| 'column'` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `wrap` | `boolean` | no |  |
| `grow` | `boolean` | no |  |
| `flex` | `number` | no |  |
| `basis` | `string` | no |  |
| `children` | `ReactNode` | no |  |

#### `Grid`

CSS grid container. Host element: `ui-grid`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `columns` | `number` | no |  |
| `rows` | `number` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Frame`

A box with a tone background, border, radius and optional cover image. Host element: `ui-frame`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `padding` | `number` | no |  |
| `gap` | `number` | no |  |
| `direction` | `'row' \| 'column'` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `tone` | `UiColor` | no |  |
| `radius` | `number` | no |  |
| `border` | `boolean` | no |  |
| `grow` | `boolean` | no |  |
| `image` | `string` | no | https:, data:image/, blob: or app-asset URL painted cover-fit under the children, over the tone. |
| `children` | `ReactNode` | no |  |

#### `Spacer`

Empty space. With `size` a fixed gap in pixels, without it flexible space that fills the remainder. Host element: `ui-spacer`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `size` | `number` | no |  |

#### `Divider`

A horizontal rule. Host element: `ui-divider`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tone` | `UiColor` | no |  |

#### `Scroll`

A scrollable container. Use it for any list longer than the tile. Host element: `ui-scroll`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `direction` | `'vertical' \| 'horizontal' \| 'both'` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Layer`

A clipped, positioned stage. `Sprite` and `Manipulable` children place themselves freely and may overlap. `onPress` reports a layer-local `{ x, y }`. With `gestures`, drag, pinch and twist edit `Manipulable` children. Host element: `ui-layer`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `grow` | `boolean` | no | Fill the available space (the usual case for a stage). |
| `padding` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `radius` | `number` | no |  |
| `interactive` | `boolean` | no | Make the stage tappable; onPress reports layer-local { x, y }. |
| `gestures` | `boolean` | no | Manipulation stage: a drag, pinch or twist that starts on an editable `Manipulable` child edits it, and a second finger anywhere on the layer joins the gesture. Implies `interactive` (a tap on empty stage still fires onPress, the usual "deselect"). |
| `onPress` | `(at: { x: number; y: number }) => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `Animate`

Plays an enter animation on its children, and an exit animation when `show` turns false. Host element: `ui-animate`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `kind` | `'fade' \| 'slide-up' \| 'slide-down' \| 'scale'` | no | `fade` (default), `slide-up`, `slide-down` or `scale`. |
| `duration` | `'fast' \| 'normal' \| 'slow'` | no | `fast`, `normal` (default) or `slow`. |
| `delay` | `number` | no | Wait before the enter animation starts, in milliseconds (see Limits). |
| `show` | `boolean` | no | False plays the exit, then draws nothing. Default true. |
| `trigger` | `string \| number` | no | Change this value to replay the enter animation. |
| `grow` | `boolean` | no | Fill the remaining space of a `Stack`, like `Stack` `grow`. |
| `children` | `ReactNode` | no |  |

### Content

#### `Text`

One run of text. Pass `value` or children. Nest `Text` runs (and `Icon`s) inside one `Text` to mix weight, color and glyphs in a single wrapping line; each nested run is inline. `href` makes a link run. `tabular` keeps ticking digits from reflowing, `fit` scales one line to its box and `maxLines` clamps a wrapped run. Host element: `ui-text`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `size` | `number \| string` | no |  |
| `weight` | `Weight` | no |  |
| `align` | `Align` | no |  |
| `transform` | `Transform` | no |  |
| `mono` | `boolean` | no |  |
| `opacity` | `number` | no |  |
| `letterSpacing` | `number` | no |  |
| `lineHeight` | `number` | no |  |
| `tabular` | `boolean` | no |  |
| `truncate` | `boolean` | no |  |
| `copyable` | `boolean` | no |  |
| `fit` | `boolean` | no | Scale one line down to fit its box instead of wrapping. Works with `value` only, not children (ignored, with a console warning in a developer build). Start or center aligned. Ignored with `maxLines` above one; `href`, `copyable` and digit cells do not apply to it. |
| `maxLines` | `number` | no | Clamp a wrapped run to this many lines with an ellipsis (see Limits). The run then becomes a block, so use it on the outer run, not a nested one. |
| `href` | `string` | no | Makes the run a link. An `https:` URL opens in the system browser like `Button` `href`; anything else is ignored. |
| `children` | `ReactNode` | no |  |

#### `Icon`

A glyph by lowercase name from the list under Icon names, or a weather glyph from a WMO code with `weatherCode`. Host element: `ui-icon`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | no | A glyph name (see the Icon names list). An unknown name logs a console warning and, in a dev-tools build, draws a visible placeholder. |
| `size` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `weatherCode` | `number` | no | A WMO weather code. The host picks the glyph, so it wins over `name`. |
| `night` | `boolean` | no | With `weatherCode`, swap the sun for the moon. |

#### `Image`

An image from an `https:`, `data:` or `blob:` URL, or an app asset. Host element: `ui-image`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes |  |
| `alt` | `string` | no |  |
| `fit` | `'cover' \| 'contain' \| 'fill' \| 'none'` | no |  |
| `radius` | `number` | no |  |
| `width` | `number` | no |  |
| `height` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `pixelated` | `boolean` | no | Nearest-neighbour scaling, for pixel art authored at its native grid. |

#### `Video`

A looping, muted, inline video from an `https:`, `data:` or `blob:` URL. Host element: `ui-video`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes |  |
| `fit` | `'cover' \| 'contain' \| 'fill' \| 'none'` | no |  |
| `radius` | `number` | no |  |
| `width` | `number` | no |  |
| `height` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `loop` | `boolean` | no | Loop playback (default true). Always muted + autoplay + inline. |

#### `Sprite`

One cell of a sprite atlas, placed inside a `Layer`. Ship the atlas once as a `data:` URL and animate by changing `frame`. Host element: `ui-sprite`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes | The atlas, shipped once as an https/data/blob URL. |
| `frame` | `number` | no | Cell index into the atlas, row-major. |
| `cols` | `number` | no | Cells per atlas row. |
| `cw` | `number` | no | Cell size in atlas pixels (defaults to 32x32). |
| `ch` | `number` | no |  |
| `x` | `number` | no | Position within the parent Layer, in CSS pixels. |
| `y` | `number` | no |  |
| `z` | `number` | no |  |
| `scale` | `number` | no |  |
| `flip` | `boolean` | no | Mirror horizontally - the usual way to face a sprite the other way. |
| `opacity` | `number` | no |  |
| `pixelated` | `boolean` | no | Nearest-neighbour scaling. On by default; pass false for smooth art. |
| `alt` | `string` | no |  |
| `glide` | `GlideSpeed` | no | Eases each position change over a short fixed time (`fast`, `normal` or `slow`), so a coarse `useTick` update moves smoothly at display rate. Off unless set, and off under reduced motion. Do not combine it with fast frame-by-frame movement of your own. |

#### `Badge`

A small status pill. With `onPress` it is a button. Host element: `ui-badge`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `UiColor` | no |  |
| `icon` | `string` | no |  |
| `filled` | `boolean` | no | Solid fill in the tone with contrasting text. |
| `uppercase` | `boolean` | no | Capital letters (off unless set). |
| `compact` | `boolean` | no | Less horizontal padding. |
| `size` | `'caption' \| 'small'` | no |  |
| `iconPosition` | `'start' \| 'end'` | no | Which side of the label the icon sits on (start unless `end`). |
| `tooltip` | `{ title?: string; body: string }` | no | Hover explanation, also the badge's accessible name. |
| `onPress` | `() => void` | no | Makes the badge a button. |

#### `Empty`

An empty-state block with a title, a hint and an icon, and an optional action button. Host element: `ui-empty`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `hint` | `string` | no |  |
| `icon` | `string` | no |  |
| `compact` | `boolean` | no |  |
| `hero` | `boolean` | no | The page-intro look: the icon in a halo and the title as a heading. |
| `actionLabel` | `string` | no | Adds a button with this label; it fires `onPress`. |
| `onPress` | `() => void` | no |  |

#### `Section`

A titled group of children. Host element: `ui-section`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Card`

A surface with an optional title and subtitle. With `interactive` it is pressable. Host element: `ui-card`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | no |  |
| `subtitle` | `string` | no |  |
| `interactive` | `boolean` | no |  |
| `icon` | `string` | no | Icon name before the title. |
| `compact` | `boolean` | no | Tighter padding. |
| `selected` | `boolean` | no | The selected look: accent border and fill. |
| `pressed` | `boolean` | no | For an interactive card that toggles a choice: announces its pressed state. |
| `truncateSubtitle` | `boolean` | no | One-line subtitle with an ellipsis. |
| `fillHeight` | `boolean` | no | Fill the parent's height and scroll the body under a pinned header. |
| `onPress` | `() => void` | no |  |
| `onLongPress` | `() => void` | no | Fires on a press held past the long-press threshold (interactive cards). |
| `children` | `ReactNode` | no |  |

#### `YouTube`

A YouTube embed player by video id, 16:9 and as wide as its parent. Host element: `ui-youtube`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `videoId` | `string` | yes |  |
| `autoplay` | `boolean` | no | Muted autoplay (default true). |
| `title` | `string` | no | Accessible frame title. |
| `radius` | `number` | no |  |

#### `Avatar`

A circular picture, or the name's initial when there is none. Host element: `ui-avatar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | yes | Display name: the initial shows when there is no usable `src`, and it is the accessible name. |
| `src` | `string` | no | An `https:`, `data:image/`, `blob:` or app-asset URL. |
| `size` | `number` | no | Diameter in pixels (see Limits). |

#### `Stat`

A boxed value over a label. Put several in a `Grid`. Host element: `ui-stat`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `value` | `string \| number` | yes |  |
| `tone` | `UiColor` | no |  |

#### `InfoRows`

Label and value rows from a data array. `list` is a bordered list, `zebra` wraps long values. Host element: `ui-inforows`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `rows` | `InfoRow[]` | yes | The rows (see Limits). |
| `variant` | `'list' \| 'zebra'` | no | `list` is a bordered list with one line per row; `zebra` stripes the rows and wraps long values. |

#### `Notice`

An inline notice block with a level, a message, optional action buttons and an optional close button. Host element: `ui-notice`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tone` | `'info' \| 'warning' \| 'critical'` | yes | `info` is neutral guidance, `warning` needs attention, `critical` is something that went wrong. |
| `role` | `'alert' \| 'status'` | no | `alert` interrupts, `status` merely appears. |
| `actions` | `NoticeAction[]` | no | Small buttons on the right (see Limits). |
| `dismissible` | `boolean` | no | Adds a close button; you decide when the notice may return. |
| `onAction` | `(key: string) => void` | no |  |
| `onDismiss` | `() => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `InfoTip`

A small info glyph; its message shows on hover, focus or tap. Keep it to one sentence. Host element: `ui-infotip`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `message` | `string` | yes | One sentence, shown on hover, focus or tap. |
| `side` | `'top' \| 'bottom' \| 'left' \| 'right'` | no |  |
| `tone` | `'warning' \| 'critical'` | no | Colors the glyph as a flag. |

#### `SettingRow`

A settings row: label, description and state chip on the left, a child control on the right. Host element: `ui-settingrow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | no |  |
| `description` | `string` | no |  |
| `icon` | `string` | no | An icon name drawn before the label. |
| `state` | `SettingRowState` | no | A short chip beside the control, for a row whose control is an action button. |
| `disabled` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `StatusRow`

One list row for a monitored thing: name, status chip, reading and an optional switch. Host element: `ui-statusrow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | yes |  |
| `subtitle` | `string` | no | A dim line under the name. |
| `icon` | `string` | no | An icon name drawn before the name. |
| `value` | `string` | no | The reading, a dim line under the chip. |
| `note` | `string` | no | A small extra line under the reading. |
| `chip` | `StatusRowChip` | no |  |
| `toggle` | `boolean` | no | Draws a switch at this state; fires `onToggle`. The switch flips at once, and returns to this value if you do not change it within a short wait (see Limits). Omit for none. |
| `selected` | `boolean` | no |  |
| `dimmed` | `boolean` | no | Dims the name and reading, for a thing that is switched off. |
| `danger` | `boolean` | no | Draws the danger border. |
| `onPress` | `() => void` | no | With this set the name is a button that selects the row. |
| `onToggle` | `(value: boolean) => void` | no |  |

#### `Markdown`

Markdown text drawn by the host: paragraphs, headings, lists, bold, italic, code and https links. No HTML, no images. Host element: `ui-markdown`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The markdown source (see Limits). |
| `tone` | `UiColor` | no |  |
| `size` | `number \| string` | no | Base text size; headings scale from it. |

### Data visualization

#### `Ring`

A circular progress ring with a centered label. Children draw in the center as well. Host element: `ui-ring`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `label` | `string` | no |  |
| `sublabel` | `string` | no |  |
| `tone` | `UiColor` | no |  |
| `thickness` | `number` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping. Off unless set. |
| `children` | `ReactNode` | no |  |

#### `Bar`

A horizontal progress bar. Host element: `ui-bar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping (on unless false). |

#### `Range`

A bar that shows a low-to-high span on a scale, for example a temperature range. Host element: `ui-range`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `lo` | `number` | yes |  |
| `hi` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `gradient` | `'temp' \| 'accent'` | no |  |
| `glow` | `boolean` | no |  |
| `height` | `number` | no |  |
| `radius` | `number` | no |  |
| `smooth` | `boolean` | no | Ease to a new span instead of jumping. Off unless set. |

#### `Gauge`

A 270 degree arc meter. Host element: `ui-gauge`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `sublabel` | `string` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping. Off unless set. |

#### `Sparkline`

A bare single-series polyline. Host element: `ui-sparkline`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `values` | `number[]` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `height` | `number` | no | Height in pixels (see Limits). |
| `fill` | `boolean` | no | Draw the area under the line (on unless false). |
| `strokeWidth` | `number` | no | Line width (see Limits). |
| `sampleCount` | `number` | no | Draw exactly this many of the newest samples; a shorter history is padded on the left. |

#### `Chart`

A multi-series line and area chart. Set `axes` (or a bar `mode`) for axes, a hover tooltip, a legend, thresholds, bands and bars. Host element: `ui-chart`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `series` | `ChartSeriesInput[]` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `height` | `number` | no |  |
| `gridlines` | `boolean` | no |  |
| `tone` | `UiColor` | no |  |
| `axes` | `boolean` | no | Switches to the axis chart: axes, hover tooltip, legend, thresholds and bands. A chart without `axes` (and without bars) draws the plain chart. Everything below applies to the axis chart only. |
| `mode` | `'line' \| 'bar'` | no | `bar` draws columns from `baseline` and implies `axes`. Grouped side by side when several series are bars. |
| `legend` | `boolean` | no | The legend. On by default with several series. |
| `xFormat` | `'time' \| 'date' \| 'datetime' \| 'number'` | no | How x values print on the axis and in the tooltip: `time` (follows the user's clock setting), `date`, `datetime` or `number`. `time` is the default when series have `x`, else `number`. |
| `unit` | `string` | no | A suffix for y values: `%`, `C`, `F`, `W`, `RPM`, `B/s`, `FPS`, `none`, or a short literal. |
| `decimals` | `number` | no | Decimal places for y values (see Limits). Trailing zeros are dropped. |
| `xTicks` | `number` | no | Target label counts for the x and y axes (see Limits). |
| `yTicks` | `number` | no |  |
| `yDomain` | `[number \| null, number \| null]` | no | Force one or both y bounds; `null` leaves that side to the data, as `[0, null]`. |
| `thresholds` | `ChartThreshold[]` | no | Dashed horizontal lines at fixed y values (see Limits). |
| `bands` | `ChartBand[]` | no | Shaded vertical spans between two x values (see Limits). |
| `yAxisSide` | `'left' \| 'right'` | no |  |
| `fillGradient` | `boolean` | no | Fill each line series with a fading gradient. |
| `selectedT` | `number` | no | A persistent vertical marker at this x. |
| `baseline` | `number` | no | The y value bars grow from. |
| `onPointClick` | `(x: number) => void` | no | A plain click on the plot, with the x under the pointer. |
| `onRangeSelect` | `(range: [number, number]) => void` | no | A horizontal drag on the plot, with the selected `[from, to]` x range. |

### Input

#### `Slider`

A value slider. `onInput` fires continuously while dragging, `onChange` on release. Host element: `ui-slider`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `step` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `trackFill` | `boolean \| number` | no |  |
| `orientation` | `'inline' \| 'stacked' \| 'bare'` | no |  |
| `thumbIcon` | `string` | no | Icon name drawn on the track at the value in place of the knob, tinted by `tone`. |
| `marks` | `SliderMark[]` | no | Labelled points on the scale, placed with the knob's travel and kept inside the track; `bare` and `stacked` layouts. |
| `info` | `string` | no | One sentence shown behind an info affordance beside the label. |
| `editable` | `boolean` | no | Click the value to type an exact number. |
| `showRange` | `boolean` | no | Print the min and max under the track. |
| `zeroMarker` | `boolean` | no | Draw a tick at 0 when the range straddles it. |
| `marker` | `number` | no | A pointer drawn at this value on the track, for a second level such as a cap. |
| `band` | `[number, number]` | no | A [from, to] span of the scale drawn on the track. |
| `fillCap` | `number` | no | Past this value the fill is drawn dimmed. Needs `trackFill`. |
| `format` | `'percent' \| 'int' \| 'decimal1' \| 'decimal2'` | no | How the value reads. Functions cannot cross to the host, so this is a closed set. |
| `unit` | `string` | no | Suffix after the value, e.g. `"ms"` (see Limits). |
| `onInput` | `(value: number) => void` | no |  |
| `onChange` | `(value: number) => void` | no |  |

#### `Button`

A button. With `href` it also opens an `https:` link in the system browser on press. Host element: `ui-button`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | no |  |
| `tone` | `UiTone` | no |  |
| `variant` | `'solid' \| 'soft' \| 'ghost'` | no |  |
| `disabled` | `boolean` | no |  |
| `icon` | `string` | no |  |
| `size` | `'sm' \| 'md' \| 'lg'` | no |  |
| `href` | `string` | no | https URL the host opens in the system browser on press (press still fires). |
| `loading` | `boolean` | no | Disables the button and shows a spinner in place of the icon. |
| `pill` | `boolean` | no | Fully rounded ends. |
| `status` | `'online' \| 'offline'` | no | A trailing green or red dot for a live state. |
| `onPress` | `() => void` | no |  |
| `onLongPress` | `() => void` | no | Fires on a press held past the long-press threshold (touch + mouse). |
| `children` | `ReactNode` | no |  |

#### `Stepper`

A numeric up and down control. Host element: `ui-stepper`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `step` | `number` | no |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `orientation` | `'vertical' \| 'horizontal'` | no | `vertical` (default) stacks up, value, down; `horizontal` is minus, value, plus. |
| `pad` | `boolean` | no | Zero-pad the value to two digits (on unless false). |
| `onChange` | `(value: number) => void` | no |  |

#### `Input`

A text input. Typing is local; read it through `onValueChange`. `value` only sets it programmatically. Host element: `ui-input`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no | A value to SET programmatically (reset / computed result). Not a controlled binding - typing is local + reported via onValueChange, so the cursor stays put. |
| `placeholder` | `string` | no |  |
| `type` | `'text' \| 'number' \| 'search' \| 'password'` | no |  |
| `disabled` | `boolean` | no |  |
| `maxLength` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `align` | `Align` | no |  |
| `size` | `'sm' \| 'md'` | no |  |
| `mono` | `boolean` | no |  |
| `invalid` | `boolean` | no | Error-state border. Pair it with a message of your own. |
| `sanitize` | `'digits' \| 'integer' \| 'decimal'` | no | Reduces what is typed or pasted: `digits`, `integer` (optional leading minus) or `decimal`. |
| `onValueChange` | `(value: string) => void` | no |  |
| `onEnter` | `(value: string) => void` | no |  |
| `onLeave` | `(value: string) => void` | no |  |
| `onFocused` | `() => void` | no | Fires when the field gains focus. |

#### `Toggle`

A boolean switch; `showLabel` draws its label beside it. Use it for every on and off setting. Host element: `ui-toggle`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `boolean` | no |  |
| `disabled` | `boolean` | no |  |
| `label` | `string` | no | The switch's accessible name. |
| `showLabel` | `boolean` | no | Also draw `label` beside the switch. Without it the label is for assistive tech only. |
| `size` | `'md' \| 'sm'` | no | `sm` is a compact pill. |
| `mixed` | `boolean` | no | The targets this switch controls disagree: an indeterminate knob. A press sets it on. |
| `onChange` | `(value: boolean) => void` | no |  |

#### `Checkbox`

A labelled tick box, for a choice inside a form or dialog. Use `Toggle` for a setting that applies at once. Host element: `ui-checkbox`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `boolean` | no |  |
| `disabled` | `boolean` | no |  |
| `label` | `string` | yes | The visible label and the accessible name. |
| `onChange` | `(value: boolean) => void` | no |  |

#### `Segmented`

A row of icon and label pills, one active at a time. Host element: `ui-segmented`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `options` | `SegmentedOption[]` | yes |  |
| `value` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `Select`

A dropdown of `{ value, label }` options. Host element: `ui-select`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no |  |
| `options` | `SelectOption[]` | yes |  |
| `placeholder` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `accentValue` | `boolean` | no | Tint the selected label with the accent. |
| `triggerIconOnly` | `boolean` | no | Show only the selected option's icon in the trigger. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(value: string) => void` | no |  |

#### `ChipGroup`

A row of selectable chips: one active at a time, or several with `multiple`. Host element: `ui-chipgroup`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| string[]` | no | The active key, or with `multiple` the list of active keys. |
| `options` | `ChipGroupOption[]` | yes |  |
| `disabled` | `boolean` | no |  |
| `multiple` | `boolean` | no | Chips toggle independently; `value` is a key list and `onChangeMultiple` fires. |
| `wrap` | `boolean` | no | Reflow onto further lines instead of growing the row. |
| `fullWidth` | `boolean` | no | Stretch the row, each chip sharing the width. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(key: string) => void` | no | Single select: fires with the chosen key. |
| `onChangeMultiple` | `(keys: string[]) => void` | no | With `multiple`: fires with the new key list, in option order. |

#### `Tabs`

A tab strip for switching between views inside a tile. It scrolls with arrows when narrow. For a page header use `ViewHeader`. Host element: `ui-tabs`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tabs` | `TabsTab[]` | yes |  |
| `value` | `string` | yes | The active tab key. |
| `fullWidth` | `boolean` | no |  |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `Pager`

Previous, "Page N of M" and Next. Renders nothing for a single page. Host element: `ui-pager`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `page` | `number` | yes | Zero-based. |
| `pageCount` | `number` | yes |  |
| `onChange` | `(page: number) => void` | no |  |

#### `Swatches`

A row of color swatches that picks a slot, for example one of a palette. Host element: `ui-swatches`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `colors` | `string[]` | yes | Colors as `#rgb` or `#rrggbb` (see Limits); an invalid entry draws gray. |
| `activeIndex` | `number` | no | The selected slot; omit for none. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(index: number) => void` | no |  |

#### `Color`

The native HSV color picker with a hex field. Host element: `ui-color`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The selected colour as a hex string (e.g. "#ff8800"). |
| `onPreview` | `(hex: string) => void` | no | Fires continuously while dragging (live preview, no persist). |
| `onChange` | `(hex: string) => void` | no | Fires once on commit (drag release / valid hex entry). |

#### `Curve`

A draggable X and Y curve editor. Drag a point, double-click to add, right-click to remove. Host element: `ui-curve`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `points` | `CurvePoint[]` | yes |  |
| `xmin` | `number` | no |  |
| `xmax` | `number` | no |  |
| `ymin` | `number` | no |  |
| `ymax` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `onPreview` | `(points: CurvePoint[]) => void` | no | Fires continuously while dragging a point (live, cheap - no persist). |
| `onChange` | `(points: CurvePoint[]) => void` | no | Fires on a commit: drag release, add (double-click), or remove (right-click). |

#### `CopyButton`

A ghost icon button that copies `value` to the clipboard on press. Host element: `ui-copybutton`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes |  |
| `size` | `'sm' \| 'md'` | no |  |

#### `Spinner`

A loading arc. Host element: `ui-spinner`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `size` | `number` | no |  |
| `tone` | `UiColor` | no |  |

#### `Manipulable`

A child of a `Layer` with `gestures` that the user can drag, pinch and twist. Reports its normalized transform. Host element: `ui-manipulable`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `string` | yes | Stable id, echoed in events. |
| `size` | `number` | no | Unscaled size as a fraction of the layer's shorter side (default 0.24). |
| `z` | `number` | no |  |
| `minScale` | `number` | no |  |
| `maxScale` | `number` | no |  |
| `editable` | `boolean` | no | Lets the layer's gestures move it (the layer needs `gestures` too). |
| `selected` | `boolean` | no | Draws the selection outline. |
| `alt` | `string` | no |  |
| `onPress` | `() => void` | no | A tap on it (editable or not). |
| `onChange` | `(t: ManipulableTransform) => void` | no | The settled transform after a drag, pinch or twist. |
| `onRemove` | `() => void` | no | Set it and the host draws a remove handle at the top-right corner while `selected`; fires on tap. |
| `glide` | `GlideSpeed` | no | Eases position, scale and rotation changes that come from your own updates (not the user's gesture) over a short fixed time. Off unless set, and off under reduced motion. |
| `children` | `ReactNode` | no |  |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |
| `scale` | `number` | yes |  |
| `rotation` | `number` | yes |  |

#### `Calendar`

A month grid with header arrows and a year view. Days are `YYYY-MM-DD` strings. Host element: `ui-calendar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `month` | `CalendarMonth` | no | The month to show. Defaults to the month of `selected`, else the current one. The grid also changes month by itself when the user moves it; set this to move it from code. |
| `selected` | `string` | no | The selected day. A day the user picks shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `weekStart` | `0 \| 1` | no | `0` weeks start on Sunday (default), `1` on Monday. |
| `min` | `string` | no | Days before this one cannot be picked. |
| `max` | `string` | no | Days after this one cannot be picked. |
| `onPick` | `(day: string) => void` | no |  |
| `onMonthChange` | `(month: CalendarMonth) => void` | no |  |

#### `Brush`

A strip to pan, resize and zoom a window of a time domain. Pairs with a `Chart` in axis mode. Host element: `ui-brush`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `domain` | `[number, number]` | yes | The whole span the strip covers, `[start, end]`. |
| `range` | `[number, number]` | no | The selected window, `[from, to]`. Defaults to the whole domain. The strip follows the user at once, and returns to this value if you do not change it within a short wait (see Limits). |
| `silhouette` | `BrushPoint[]` | no | A faint outline of the data behind the strip (see Limits). |
| `minWindowMs` | `number` | no | The narrowest window the user can make, in milliseconds. |
| `ariaLabel` | `string` | no | The accessible name. |
| `edgeLabels` | `boolean` | no | Draw the start and end times at the strip's edges. |
| `height` | `number` | no | Strip height in pixels. |
| `onInput` | `(range: [number, number]) => void` | no | Fires while dragging, throttled. |
| `onChange` | `(range: [number, number]) => void` | no | Fires once on release. |

#### `DatePicker`

A date field with a month popup, kept inside the tile. Days are `YYYY-MM-DD` strings. Host element: `ui-datepicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The chosen day. An empty or invalid string means no date: the field shows a placeholder and the popup opens on the current month. The picked day shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `min` | `string` | no | Days before this one cannot be picked. |
| `max` | `string` | no | Days after this one cannot be picked. |
| `ariaLabel` | `string` | no | The accessible name of the field. |
| `onChange` | `(day: string) => void` | no |  |

#### `EmojiPicker`

A grid of native emoji in categories, with optional search. Host element: `ui-emojipicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no | The chosen emoji, highlighted. It follows the user at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `searchable` | `boolean` | no | Adds a search field above the categories. |
| `onSelect` | `(emoji: string) => void` | no |  |

#### `TimezonePicker`

A searchable list of IANA time zones, with a system zone entry. Host element: `ui-timezonepicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| null` | yes | An IANA zone id such as `Europe/Berlin`, or `null` to follow the system zone. The choice shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `onChange` | `(timezone: string \| null) => void` | no | Gets the chosen zone id, or `null` for the system zone. |

### Composites hosted natively

#### `Canvas`

A GPU canvas drawn by your own renderer module. See the Canvas renderers page. Host element: `ui-canvas`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `renderer` | `string` | yes | Bundle-relative path of the renderer module, e.g. "renderer.mjs". |
| `props` | `Record<string, unknown>` | no | JSON-serializable object handed to the renderer on start and on every change. |
| `share` | `string` | no | Mounts of this app with the same `renderer` and `share` key share ONE renderer worker and canvas, which moves to the newest mount. Omit for one renderer per mount. |
| `interactive` | `boolean` | no | Forward pointer and wheel input to the renderer. Applies only while this mount holds the canvas; inside a Layer it is also held back while one of the layer's Manipulable gestures is live. |
| `onMessage` | `(data: unknown) => void` | no | Fires with the structured-clone data the renderer posts. |

#### `ClockFace`

The native clock designs. Host element: `ui-clockface`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `nowMs` | `number` | yes |  |
| `design` | `string` | no |  |
| `tz` | `string` | no |  |
| `showSeconds` | `boolean` | no |  |
| `showDate` | `boolean` | no |  |
| `showTimezone` | `boolean` | no |  |
| `hour12` | `boolean` | no |  |
| `useAccentColor` | `boolean` | no |  |
| `size` | `string` | no |  |
| `layout` | `'horizontal' \| 'stacked'` | no |  |

#### `WorldClock`

The native day and night world map with a city list. Host element: `ui-worldclock`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `highlightTz` | `string` | no |  |

#### `ViewHeader`

The native page header: a title and a tab strip. Use it on a page surface. Host element: `ui-viewheader`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `tabs` | `ViewHeaderTab[]` | no |  |
| `activeTab` | `string` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `MediaImport`

Host-mediated file pick, crop and upload to a service route listed in `capabilities.mediaImport`. Desktop and LAN only. Host element: `ui-mediaimport`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `uploadPath` | `string` | yes | Service route to POST the file to, e.g. "/mydevice/media". Must be in the manifest's capabilities.mediaImport allowlist or the button is inert. |
| `accept` | `string` | no | MIME type filter for the file picker (default "video/*"). |
| `aspectRatio` | `number \| string` | no | Target aspect ratio as a number (width/height) or "W:H" string. When set, the host shows the crop dialog before uploading. |
| `minWidth` | `number` | no |  |
| `minHeight` | `number` | no |  |
| `maxWidth` | `number` | no |  |
| `maxHeight` | `number` | no |  |
| `targetWidth` | `number` | no |  |
| `targetHeight` | `number` | no |  |
| `label` | `string` | no | Button label (falls back to the locale's "Choose video" string). |
| `onProgress` | `(fraction: number) => void` | no | Fires with a fraction 0..1 during the import flow. |
| `onComplete` | `(result: unknown) => void` | no | Fires with the parsed service response JSON on success. |
| `onError` | `(message: string) => void` | no | Fires with an error message string on failure. |

#### `MediaGrid`

The media library grid the panel background picker uses. Host element: `ui-mediagrid`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `items` | `MediaGridItem[]` | yes |  |
| `thumbs` | `Record<string, string>` | yes |  |
| `activeId` | `string` | no |  |
| `thumbAspect` | `number` | no |  |
| `deleteAriaLabel` | `string` | no |  |
| `onPlay` | `(id: string) => void` | no |  |
| `onDelete` | `(id: string) => void` | no |  |

#### `ConfirmDialog`

The native confirm dialog. `open` is controlled by the app. Host element: `ui-confirm`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `title` | `string` | yes |  |
| `message` | `string` | yes |  |
| `note` | `string` | no |  |
| `confirmLabel` | `string` | no |  |
| `cancelLabel` | `string` | no |  |
| `destructive` | `boolean` | no |  |
| `bullets` | `string[]` | no | A bulleted list under the message (see Limits). |
| `noteTone` | `'info' \| 'warning' \| 'critical'` | no | The note's level. |
| `size` | `'default' \| 'wide' \| 'wider'` | no | `wide` fits a line of prose or a list of sentences. |
| `icon` | `string` | no | Icon name left of the title. |
| `hideConfirm` | `boolean` | no | Drop the confirm button, leaving only Cancel (relabel it with `cancelLabel`). |
| `primaryLabel` | `string` | no | A third action drawn as the accent button, with confirm demoted beside it. Fires `onPrimary`. |
| `onConfirm` | `() => void` | no |  |
| `onCancel` | `() => void` | no |  |
| `onPrimary` | `() => void` | no |  |

#### `PromptDialog`

The native one-line text prompt. `open` is controlled by the app; set `error` to reject a confirm. Host element: `ui-prompt`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `title` | `string` | yes |  |
| `message` | `string` | no |  |
| `placeholder` | `string` | no |  |
| `initialValue` | `string` | no | The text the field starts with each time the dialog opens. |
| `maxLength` | `number` | no | Longest entry (see Limits). |
| `confirmLabel` | `string` | no |  |
| `cancelLabel` | `string` | no |  |
| `required` | `boolean` | no | An empty entry cannot be confirmed unless this is false. Default true. |
| `charset` | `'any' \| 'digits' \| 'identifier'` | no | What the field accepts: `any` (default), `digits`, or `identifier` (letters, digits, hyphen and underscore). Enforced by the host; there is no pattern option. |
| `error` | `string` | no | An error message shown under the field. It blocks confirming; clear it from `onValueChange`. |
| `onValueChange` | `(value: string) => void` | no | Fires on every edit. |
| `onConfirm` | `(value: string) => void` | no |  |
| `onCancel` | `() => void` | no |  |

#### `Collapsible`

A collapsible section header. Controlled: hold `open` and flip it from `onToggle`. Host element: `ui-collapsible`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `open` | `boolean` | yes |  |
| `right` | `string` | no |  |
| `compact` | `boolean` | no |  |
| `onToggle` | `() => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `Tooltip`

A hover and focus tooltip around one child. Host element: `ui-tooltip`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `body` | `string` | yes |  |
| `title` | `string` | no |  |
| `side` | `'top' \| 'bottom' \| 'left' \| 'right'` | no |  |
| `children` | `ReactNode` | no |  |

#### `Popover`

A card shown beside a trigger while `open`, kept inside the tile. Two children: the trigger, then the content. Host element: `ui-popover`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `trigger` | `ReactNode` | yes | The element the card opens beside, usually a `Button` that flips `open`. |
| `children` | `ReactNode` | no | The card content. |
| `placement` | `'bottom-start' \| 'bottom-end' \| 'right-start' \| 'right-end' \| 'top-start' \| 'top-end' \| 'left-start'` | no | Where the card opens: `bottom-start` (default), `bottom-end`, `right-start`, `right-end`, `top-start`, `top-end` or `left-start`. It flips or shifts when there is no room. |
| `ariaLabel` | `string` | no | The accessible name of the card. |
| `grow` | `boolean` | no | Lets the trigger grow in a row or column, as `grow` does on `Stack`. |
| `onClose` | `() => void` | no |  |

### Supporting types

#### `SliderMark`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes | Position on the scale, in [min, max]. |
| `label` | `string` | yes |  |
| `detail` | `string` | no |  |
| `tone` | `UiColor` | no |  |
| `side` | `'above' \| 'below'` | no | 'above' sits over the track with no pointer; default 'below', pointing up at the value. |
| `large` | `boolean` | no | Larger detail text, for a headline figure. |

#### `ManipulableTransform`

The transform of a `Manipulable`: centre as 0..1 of the layer box, scale multiplier, rotation in degrees.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |
| `scale` | `number` | yes |  |
| `rotation` | `number` | yes |  |

#### `ChartCandle`

One candle of a `mode: 'candle'` series. `t` is epoch milliseconds; give it on every candle or on none, since one candle without it makes the index the x of all of them. A swapped `h` and `l` are put right, and both are widened to hold `o` and `c`. A close at or above the open draws in the good tone, a lower close in the bad tone.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `t` | `number` | no |  |
| `o` | `number` | yes |  |
| `h` | `number` | yes |  |
| `l` | `number` | yes |  |
| `c` | `number` | yes |  |

#### `ChartSeriesInput`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `values` | `number[]` | no | The y values. Not used by a candle series, which sends `candles` instead. |
| `candles` | `ChartCandle[]` | no | Axis mode, candle series: the candles (see Limits). |
| `tone` | `UiColor` | no |  |
| `area` | `boolean` | no |  |
| `x` | `number[]` | no | Axis mode: the time of each value, in epoch milliseconds. Without it the index is the x. |
| `name` | `string` | no | Axis mode: the legend and tooltip name. |
| `mode` | `'line' \| 'bar' \| 'candle'` | no | Axis mode: draw this series as `line`, `bar` or `candle`; overrides the chart `mode`. A candle series reads `candles`, ignores `tone`, and implies `axes`. |

#### `ChartThreshold`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `ChartBand`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `from` | `number` | yes |  |
| `to` | `number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `ViewHeaderTab`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |
| `disabled` | `boolean` | no |  |
| `icon` | `string` | no |  |
| `tooltip` | `string` | no |  |
| `ariaLabel` | `string` | no |  |

#### `SegmentedOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | no |  |
| `icon` | `string` | no |  |

#### `SelectOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes |  |
| `label` | `string` | yes |  |
| `icon` | `string` | no | Icon name drawn before the label. |
| `description` | `string` | no | A dimmer second line under the label in the menu. |
| `disabled` | `boolean` | no |  |
| `divider` | `boolean` | no | A thin rule between groups. `value` and `label` are ignored. |
| `header` | `boolean` | no | A non-selectable section heading drawn from `label`. |

#### `ChipGroupOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `tooltip` | `string` | no | Hover explanation. Not for a disabled chip: it cannot take focus. |
| `ariaLabel` | `string` | no | Accessible name for a chip whose label is only a glyph. |

#### `CurvePoint`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |

#### `MediaGridItem`

The media library grid - the real MediaGrid the panel-background picker uses. `thumbs` maps an item id to a thumbnail URL; `durationSec` (when > 0) marks an animated clip so the tile shows its length.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `string` | yes |  |
| `name` | `string` | yes |  |
| `durationSec` | `number` | no |  |

#### `InfoRow`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `value` | `string \| number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `NoticeAction`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |

#### `TabsTab`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |
| `icon` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `tooltip` | `string` | no |  |
| `ariaLabel` | `string` | no |  |

#### `SettingRowState`

The state chip a `SettingRow` can carry beside its control.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `'neutral' \| 'accent' \| 'good' \| 'warn'` | no |  |

#### `StatusRowChip`

The chip on a `StatusRow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `UiColor` | no |  |

#### `CalendarMonth`

A month shown by `Calendar`: `month` runs 1 to 12.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `year` | `number` | yes |  |
| `month` | `number` | yes |  |

#### `BrushPoint`

A point of the silhouette behind a `Brush`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `t` | `number` | yes |  |
| `v` | `number` | yes |  |
<!-- /gen:components -->

## Limits and newer components

The host clamps these author values. Anything outside is held to the nearest limit.

| Value | Limit |
| --- | --- |
| `Text` `maxLines` | 1 to 20 |
| `Sparkline` `height` | 8 to 200 pixels (24 by default) |
| `Sparkline` `strokeWidth` | 0.5 to 6 (1.5 by default) |
| `Sparkline` `sampleCount` | 2 to 500 |
| `Slider` `unit` | 8 characters |
| `Avatar` `size` | 12 to 128 pixels (36 by default) |
| `InfoRows` `rows` | 100 |
| `Swatches` `colors` | 24 |
| `Notice` `actions` | 3 |
| `ConfirmDialog` `bullets` | 20 lines |
| `Chart` (axis mode) series | 8 series, 2000 points each |
| `Chart` `decimals` | 0 to 4 (2 by default) |
| `Chart` `xTicks`, `yTicks` | 2 to 12 |
| `Chart` `thresholds`, `bands` | 8 and 16 entries |
| `Chart` candle series | 500 candles |
| `Brush` `silhouette` | 200 points |
| `Chart` (axis mode) `height` | 40 to 600 pixels (160 by default) |
| `Brush` `height` | 24 to 120 pixels |
| `StatusRow` `toggle`, `Calendar` `selected` and `month`, `DatePicker` `value`, `EmojiPicker` `value`, `TimezonePicker` `value`, `Brush` `range`, `ChipGroup` `multiple` | a change you do not apply reverts after 2000 milliseconds |
| `Brush` `onInput` | at most one event per 100 milliseconds while dragging |
| `Markdown` `value` | 20000 characters, 200 blocks, 300 list items |
| `Markdown` links | `https:` only, at most 2048 characters; anything else shows its label as plain text |
| `PromptDialog` `maxLength` | 1 to 200 characters |
| `Animate` `delay` | 0 to 2000 milliseconds |
| `Animate` `duration` | `fast` 150, `normal` 250, `slow` 400 milliseconds |
| `Sprite`, `Manipulable` `glide` | `fast` 80, `normal` 140, `slow` 240 milliseconds |

Components and props added in the last two rounds (`Checkbox`, `Avatar`, `Stat`, `InfoRows`, `Pager`, `Swatches`, `InfoTip`, `Notice`, `Tabs`, `SettingRow`, `StatusRow`, `Calendar`, `Brush`, `PromptDialog`, `Markdown`, `Animate`, `Popover`, `DatePicker`, `EmojiPicker`, `TimezonePicker`, the axis mode, bars and candles of `Chart`, and the new props on existing components) do not exist in an older Nexus host: the runtime it loads lacks them, so they render nothing. An app that uses them should set `min_nexus_version` in its manifest to the first release that has them.

`Text` `tabular` draws fixed-width digit cells only for the `value` form, and not with `mono` or `copyable`; with children it only asks the font for tabular figures. `fit` also works with `value` only.

## Icon names

`Icon`, and every `icon` prop (`Button`, `Badge`, `Card`, `Empty`, `Select` options, `Tabs` tabs and others), take one of these lowercase names. An unknown name is never silent: it logs a console warning once, and a developer build draws a visible `?` placeholder in place of the glyph (a release build draws nothing). For weather, pass a WMO code to `Icon` as `weatherCode` (with `night` after dark) and the host picks the glyph.

<!-- gen:icon-names -->
147 names: `activity`, `alert-circle`, `app-window`, `arrow-down`, `arrow-down-right`, `arrow-left`, `arrow-right`, `arrow-up`, `arrow-up-right`, `battery`, `battery-charging`, `battery-low`, `bell`, `bitcoin`, `bluetooth`, `bookmark`, `calendar`, `camera`, `cart`, `chart`, `check`, `check-circle`, `chevron-down`, `chevron-left`, `chevron-right`, `chevron-up`, `clock`, `cloud`, `cloud-drizzle`, `cloud-fog`, `cloud-lightning`, `cloud-moon`, `cloud-rain`, `cloud-rain-wind`, `cloud-snow`, `cloud-sun`, `coffee`, `coins`, `copy`, `cpu`, `dollar`, `download`, `droplet`, `dumbbell`, `edit`, `external-link`, `eye`, `eye-off`, `fan`, `file`, `film`, `filter`, `flag`, `flame`, `folder`, `gamepad`, `gauge`, `globe`, `hand-helping`, `hard-drive`, `hash`, `headphones`, `heart`, `help-circle`, `home`, `hourglass`, `image`, `info`, `key`, `laptop`, `leaf`, `life-buoy`, `lightbulb`, `line-chart`, `link`, `list`, `lock`, `mail`, `map-pin`, `memory`, `menu`, `message-circle`, `mic`, `mic-off`, `minus`, `monitor`, `monitor-pc`, `moon`, `more`, `music`, `navigation`, `news`, `package-open`, `palette`, `pause`, `phone`, `pie-chart`, `play`, `plug`, `plus`, `power`, `radio`, `refresh`, `rocket`, `rotate-ccw`, `save`, `search`, `server`, `settings`, `share`, `shield`, `skip-back`, `skip-forward`, `smartphone`, `snowflake`, `sparkles`, `square`, `star`, `sticker`, `sun`, `sunrise`, `sunset`, `tag`, `thermometer`, `timer`, `trash`, `trending-down`, `trending-up`, `trophy`, `tv`, `umbrella`, `unlock`, `upload`, `user`, `users`, `video`, `volume`, `volume-off`, `warning`, `wifi`, `wifi-off`, `wind`, `wrench`, `x`, `x-circle`, `zap`, `zoom-in`.
<!-- /gen:icon-names -->

## Chart, bars and a brush

`Chart` draws the plain chart until you set `axes` (or a bar `mode`). Axis mode adds axes, a hover tooltip, a legend, thresholds and bands. Formatters cannot cross the worker, so the readout is `unit`, `decimals` and `xFormat`, and the host follows the user's clock and date settings.

```tsx
<Chart
  axes
  height={180}
  unit="C"
  decimals={0}
  yDomain={[0, null]}
  thresholds={[{ value: 85, tone: 'bad' }]}
  series={[{ name: 'CPU', x: times, values: temps, tone: 'accent' }]}
/>
```

Bars take `mode="bar"` on the chart or on a series, and sit side by side when there are several. A `Brush` under the chart picks the window; `onInput` is throttled while dragging and `onChange` fires on release, so refetch on `onChange`:

```tsx
<Chart axes series={[{ x: times, values: loads, mode: 'bar' }]} />
<Brush domain={[start, end]} range={window} onChange={setWindow} edgeLabels />
```

A series with `mode: 'candle'` sends `candles` of `{ t, o, h, l, c }` instead of `values`. Give `t` on every candle or on none: one candle without it makes the index the x of all of them. A close at or above the open draws in the good tone and a lower close in the bad tone; the tooltip lists open, high, low and close. Candles and bars in one chart share each point's width. Candles are opt-in and need no other prop:

```tsx
<Chart height={200} unit="W" series={[{ name: 'Power', mode: 'candle', candles }]} />
```

## Popups stay inside the tile

`Select` menus, `Tooltip` and `InfoTip` bubbles, `Popover` and the `DatePicker` popup are kept inside the tile that hosts them: they shift, flip or shrink instead of drawing over neighboring tiles. A popup bigger than the tile shrinks to it and scrolls its content, so keep `Popover` content small enough to be useful on the smallest tile you support.

`Popover` takes the trigger as the `trigger` prop and the card content as children. Flip `open` from the trigger and set it to false in `onClose`:

```tsx
<Popover
  open={open}
  placement="bottom-end"
  onClose={() => setOpen(false)}
  trigger={<Button label="Options" onPress={() => setOpen(!open)} />}
>
  <Stack gap={8}><Text value="Refresh every" /><Stepper value={sec} min={1} max={60} onChange={setSec} /></Stack>
</Popover>
```

The user can always close a `Popover`: an outside press, Escape or a scroll of the page hides it at once and fires `onClose`, whether or not you act on it, and it shows again only when `open` goes from false to true. Focus moves into the card when it opens and back to the trigger when it closes. With one `Popover` inside another, Escape closes the inner one first. `DatePicker` takes `value`, `min` and `max` as `YYYY-MM-DD` days; an empty or invalid `value` shows a placeholder. `EmojiPicker` sends no emoji list; the host owns the data and `onSelect` carries the chosen emoji. `TimezonePicker` takes an IANA zone id, or `null` for the system zone.

## Markdown, rows and dialogs

`Markdown` renders text an LLM or a feed produced without opening an HTML path: a link opens in the system browser only when it is `https:`, and an image or raw tag shows as plain text. `SettingRow` puts a control (`Toggle`, `Select`, `Slider`) beside a label the way native settings pages do, and `StatusRow` is the list row for a monitored thing. `PromptDialog` asks for a line of text: validate with `charset` and `required`, and reject a confirm by setting `error` while `open` stays true.

```tsx
<PromptDialog
  open={asking}
  title="Rename"
  initialValue={name}
  charset="identifier"
  error={taken ? 'That name is taken' : undefined}
  onValueChange={() => setTaken(false)}
  onConfirm={(v) => (exists(v) ? setTaken(true) : save(v))}
  onCancel={() => setAsking(false)}
/>
```

Controls that answer at once (the `StatusRow` switch, a `Calendar` day or month, a `Brush` window, a multi-select `ChipGroup`) keep the user's value while your app catches up. If your app does not change the matching prop within the wait in the Limits table, because it refused the change, the control reverts to your value. `ConfirmDialog` and `PromptDialog` can always be dismissed: Cancel, Escape or a click outside hides them at once and fires `onCancel`, whether or not you act on it, and they show again only when `open` goes from false to true.

`Animate` plays an enter animation when it mounts; set `show` to false to play the exit before it disappears, and change `trigger` to replay the enter. `glide` on `Sprite` and `Manipulable` eases a coarse position update.

## Common patterns

Mixed styles in one line (nested runs are inline and wrap together):

```tsx
<Text size={14}>
  Today is <Text weight="bold" tone="accent" value="sunny" /> and <Text tone="text-dim" value="24 C" tabular />
  <Icon name="sun" size={14} />
</Text>
```

A link run (https only; it opens in the system browser):

```tsx
<Text href="https://example.com/docs" value="Read the docs" />
```

Several chips at once:

```tsx
<ChipGroup multiple value={s.picked} options={opts} onChangeMultiple={(picked) => set({ picked })} />
```

Pressable tile with a long press:

```tsx
<Card interactive title="Hold me" onPress={() => set({ busy: true })} onLongPress={() => set({ busy: false })}>
  <Text value="tap to start, hold to stop" tone="text-dim" size={12} />
</Card>
```

Slider with optimistic local state:

```tsx
const [s, set] = useLocalState({ level: 50 });
<Slider value={s.level} min={0} max={100} step={1} label="Level" onInput={(v) => set({ level: v })} onChange={(v) => dispatch('displays.setBrightness', { id, value: Math.round(v) })} />
```

A list that scrolls:

```tsx
<Scroll grow gap={8} padding={12}>
  {items.map((item) => <Text key={item.id} value={item.name} />)}
</Scroll>
```

Link that opens in the system browser (the host must allow the host name in `net.fetch`):

```tsx
<Button label="Open docs" href="https://example.com/docs" />
```
