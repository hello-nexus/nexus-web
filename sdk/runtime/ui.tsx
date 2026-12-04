// @hellonexus/ui - the author-facing component vocabulary (worker face, react@18).
//
// Each component is a thin @remote-dom wrapper around a registered RemoteElement.
// Authors compose ONLY these; props are semantic (tone/size/variant) and theme
// through host tokens - there is no raw style/className escape, which is what
// keeps every SDK widget visually consistent with native ones. The host renders
// the matching real component; an element the host doesn't know renders nothing.

import { createElement, forwardRef, useRef, type ReactNode } from 'react';
import { createRemoteComponent } from '@remote-dom/react';
import { ELEMENT_CTORS, registerElements } from './elements';
import type { UiColor, UiTone } from '../../src/sandbox/contract/elements';

registerElements();

// @remote-dom delivers a RemoteEvent to the listener (the value is in `.detail`),
// so a bare createRemoteComponent hands authors an event object, not the value.
// This wraps each event prop to pass `event.detail` through, with a STABLE listener
// identity (reads the latest author fn from a ref) so there's no per-render
// add/removeEventListener churn while typing.
/* eslint-disable @typescript-eslint/no-explicit-any */
function eventComponent<P>(tag: string, ctor: any, events: ReadonlyArray<readonly [string, string]>): React.FC<P> {
  const Raw = createRemoteComponent(tag as any, ctor, {
    eventProps: Object.fromEntries(events.map(([prop, ev]) => [prop, { event: ev }])),
  } as any);
  const Wrapped = forwardRef(function Wrapped(props: any, ref: any) {
    const latest = useRef<Record<string, any>>({});
    const stable = useRef<Record<string, (e: any) => void> | null>(null);
    if (!stable.current) {
      stable.current = {};
      for (const [prop] of events) stable.current[prop] = (e: any) => latest.current[prop]?.(e?.detail);
    }
    const next: any = { ...props, ref };
    for (const [prop] of events) {
      latest.current[prop] = props[prop];
      next[prop] = props[prop] ? stable.current[prop] : undefined;
    }
    return createElement(Raw as any, next);
  });
  return Wrapped as unknown as React.FC<P>;
}

/** Easing length tokens for `glide`. */
export type GlideSpeed = 'fast' | 'normal' | 'slow';
type Align = 'start' | 'center' | 'end' | 'baseline' | 'stretch';
type Justify = 'start' | 'center' | 'end' | 'between' | 'around';
type Weight = 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'black';
type Transform = 'none' | 'uppercase' | 'lowercase' | 'capitalize';

interface WithChildren { children?: ReactNode }

export interface StackProps extends WithChildren {
  direction?: 'row' | 'column';
  gap?: number; padding?: number;
  align?: Align; justify?: Justify;
  wrap?: boolean; grow?: boolean; flex?: number;
  basis?: string;
}
export interface GridProps extends WithChildren {
  columns?: number; rows?: number; gap?: number; padding?: number;
  align?: Align; justify?: Justify; grow?: boolean;
}
export interface FrameProps extends WithChildren {
  padding?: number; gap?: number; direction?: 'row' | 'column';
  align?: Align; justify?: Justify; tone?: UiColor; radius?: number;
  border?: boolean; grow?: boolean;
  /** https:, data:image/, blob: or app-asset URL painted cover-fit under the children, over the tone. */
  image?: string;
}
export interface SpacerProps { size?: number }
export interface DividerProps { tone?: UiColor }
export interface TextProps extends WithChildren {
  value?: string | number; tone?: UiColor;
  size?: number | string; weight?: Weight; align?: Align;
  transform?: Transform; mono?: boolean; opacity?: number;
  letterSpacing?: number; lineHeight?: number; tabular?: boolean; truncate?: boolean;
  // Opt this value out of the panel's global no-select rule so it can be
  // selected + copied (e.g. a serial number or product key).
  copyable?: boolean;
  /** Scale one line down to fit its box instead of wrapping. Works with `value` only, not children (ignored, with a console warning in a developer build). Start or center aligned. Ignored with `maxLines` above one; `href`, `copyable` and digit cells do not apply to it. */
  fit?: boolean;
  /** Clamp a wrapped run to this many lines with an ellipsis (see Limits). The run then becomes a block, so use it on the outer run, not a nested one. */
  maxLines?: number;
  /** Makes the run a link. An `https:` URL opens in the system browser like `Button` `href`; anything else is ignored. */
  href?: string;
}
export interface IconProps {
  /** A glyph name (see the Icon names list). An unknown name logs a console warning and, in a dev-tools build, draws a visible placeholder. */
  name?: string; size?: number; tone?: UiColor;
  /** A WMO weather code. The host picks the glyph, so it wins over `name`. */
  weatherCode?: number;
  /** With `weatherCode`, swap the sun for the moon. */
  night?: boolean;
}
export interface RingProps extends WithChildren {
  value: number; min?: number; max?: number;
  label?: string; sublabel?: string; tone?: UiColor; thickness?: number;
  /** Ease to a new value instead of jumping. Off unless set. */
  smooth?: boolean;
}
export interface BarProps {
  value: number; min?: number; max?: number; tone?: UiColor; label?: string;
  /** Ease to a new value instead of jumping (on unless false). */
  smooth?: boolean;
}
export interface RangeProps {
  lo: number; hi: number; min?: number; max?: number;
  gradient?: 'temp' | 'accent'; glow?: boolean; height?: number; radius?: number;
  /** Ease to a new span instead of jumping. Off unless set. */
  smooth?: boolean;
}
export interface GaugeProps {
  value: number; min?: number; max?: number; tone?: UiColor; label?: string; sublabel?: string;
  /** Ease to a new value instead of jumping. Off unless set. */
  smooth?: boolean;
}
export interface SparklineProps {
  values: number[]; min?: number; max?: number; tone?: UiColor;
  /** Height in pixels (see Limits). */
  height?: number;
  /** Draw the area under the line (on unless false). */
  fill?: boolean;
  /** Line width (see Limits). */
  strokeWidth?: number;
  /** Draw exactly this many of the newest samples; a shorter history is padded on the left. */
  sampleCount?: number;
}
export interface SpinnerProps { size?: number; tone?: UiColor }
export interface SliderMark {
  /** Position on the scale, in [min, max]. */
  value: number;
  label: string;
  detail?: string;
  tone?: UiColor;
  /** 'above' sits over the track with no pointer; default 'below', pointing up at the value. */
  side?: 'above' | 'below';
  /** Larger detail text, for a headline figure. */
  large?: boolean;
}
export interface SliderProps {
  value: number; min?: number; max?: number; step?: number;
  tone?: UiColor; label?: string; disabled?: boolean;
  trackFill?: boolean | number;
  orientation?: 'inline' | 'stacked' | 'bare';
  /** Icon name drawn on the track at the value in place of the knob, tinted by `tone`. */
  thumbIcon?: string;
  /** Labelled points on the scale, placed with the knob's travel and kept inside the track; `bare` and `stacked` layouts. */
  marks?: SliderMark[];
  /** One sentence shown behind an info affordance beside the label. */
  info?: string;
  /** Click the value to type an exact number. */
  editable?: boolean;
  /** Print the min and max under the track. */
  showRange?: boolean;
  /** Draw a tick at 0 when the range straddles it. */
  zeroMarker?: boolean;
  /** A pointer drawn at this value on the track, for a second level such as a cap. */
  marker?: number;
  /** A [from, to] span of the scale drawn on the track. */
  band?: [number, number];
  /** Past this value the fill is drawn dimmed. Needs `trackFill`. */
  fillCap?: number;
  /** How the value reads. Functions cannot cross to the host, so this is a closed set. */
  format?: 'percent' | 'int' | 'decimal1' | 'decimal2';
  /** Suffix after the value, e.g. `"ms"` (see Limits). */
  unit?: string;
  onInput?: (value: number) => void; onChange?: (value: number) => void;
}
export interface ButtonProps extends WithChildren {
  label?: string; tone?: UiTone; variant?: 'solid' | 'soft' | 'ghost';
  disabled?: boolean; icon?: string; size?: 'sm' | 'md' | 'lg';
  /** https URL the host opens in the system browser on press (press still fires). */
  href?: string;
  /** Disables the button and shows a spinner in place of the icon. */
  loading?: boolean;
  /** Fully rounded ends. */
  pill?: boolean;
  /** A trailing green or red dot for a live state. */
  status?: 'online' | 'offline';
  onPress?: () => void;
  /** Fires on a press held past the long-press threshold (touch + mouse). */
  onLongPress?: () => void;
}
export interface StepperProps {
  value: number; min?: number; max?: number; step?: number;
  label?: string; disabled?: boolean;
  /** `vertical` (default) stacks up, value, down; `horizontal` is minus, value, plus. */
  orientation?: 'vertical' | 'horizontal';
  /** Zero-pad the value to two digits (on unless false). */
  pad?: boolean;
  onChange?: (value: number) => void;
}
export interface ImageProps {
  src: string; alt?: string; fit?: 'cover' | 'contain' | 'fill' | 'none';
  radius?: number; width?: number; height?: number; aspect?: string | number; tone?: UiColor;
  /** Nearest-neighbour scaling, for pixel art authored at its native grid. */
  pixelated?: boolean;
}
export interface VideoProps {
  src: string; fit?: 'cover' | 'contain' | 'fill' | 'none';
  radius?: number; width?: number; height?: number; aspect?: string | number; tone?: UiColor;
  /** Loop playback (default true). Always muted + autoplay + inline. */
  loop?: boolean;
}
export interface LayerProps extends WithChildren {
  /** Fill the available space (the usual case for a stage). */
  grow?: boolean; padding?: number; aspect?: string | number;
  tone?: UiColor; radius?: number;
  /** Make the stage tappable; onPress reports layer-local { x, y }. */
  interactive?: boolean;
  /**
   * Manipulation stage: a drag, pinch or twist that starts on an editable
   * `Manipulable` child edits it, and a second finger anywhere on the layer
   * joins the gesture. Implies `interactive` (a tap on empty stage still
   * fires onPress, the usual "deselect").
   */
  gestures?: boolean;
  onPress?: (at: { x: number; y: number }) => void;
}
/** The transform of a `Manipulable`: centre as 0..1 of the layer box, scale
 *  multiplier, rotation in degrees. */
export interface ManipulableTransform { x: number; y: number; scale: number; rotation: number }
export interface ManipulableProps extends WithChildren, ManipulableTransform {
  /** Stable id, echoed in events. */
  id: string;
  /** Unscaled size as a fraction of the layer's shorter side (default 0.24). */
  size?: number;
  z?: number;
  minScale?: number; maxScale?: number;
  /** Lets the layer's gestures move it (the layer needs `gestures` too). */
  editable?: boolean;
  /** Draws the selection outline. */
  selected?: boolean;
  alt?: string;
  /** A tap on it (editable or not). */
  onPress?: () => void;
  /** The settled transform after a drag, pinch or twist. */
  onChange?: (t: ManipulableTransform) => void;
  /** Set it and the host draws a remove handle at the top-right corner while `selected`; fires on tap. */
  onRemove?: () => void;
  /** Eases position, scale and rotation changes that come from your own updates (not the user's gesture) over a short fixed time. Off unless set, and off under reduced motion. */
  glide?: GlideSpeed;
}
/** A YouTube embed player by video id; 16:9, full width of its parent. */
export interface YouTubeProps {
  videoId: string;
  /** Muted autoplay (default true). */
  autoplay?: boolean;
  /** Accessible frame title. */
  title?: string;
  radius?: number;
}
export interface SpriteProps {
  /** The atlas, shipped once as an https/data/blob URL. */
  src: string;
  /** Cell index into the atlas, row-major. */
  frame?: number;
  /** Cells per atlas row. */
  cols?: number;
  /** Cell size in atlas pixels (defaults to 32x32). */
  cw?: number; ch?: number;
  /** Position within the parent Layer, in CSS pixels. */
  x?: number; y?: number; z?: number;
  scale?: number;
  /** Mirror horizontally - the usual way to face a sprite the other way. */
  flip?: boolean;
  opacity?: number;
  /** Nearest-neighbour scaling. On by default; pass false for smooth art. */
  pixelated?: boolean;
  alt?: string;
  /** Eases each position change over a short fixed time (`fast`, `normal` or `slow`), so a coarse `useTick` update moves smoothly at display rate. Off unless set, and off under reduced motion. Do not combine it with fast frame-by-frame movement of your own. */
  glide?: GlideSpeed;
}
export interface ScrollProps extends WithChildren {
  direction?: 'vertical' | 'horizontal' | 'both'; gap?: number; padding?: number; grow?: boolean;
}
export interface InputProps {
  /** A value to SET programmatically (reset / computed result). Not a controlled
   *  binding - typing is local + reported via onValueChange, so the cursor stays put. */
  value?: string; placeholder?: string; type?: 'text' | 'number' | 'search' | 'password';
  disabled?: boolean; maxLength?: number; tone?: UiColor; align?: Align; size?: 'sm' | 'md'; mono?: boolean;
  /** Error-state border. Pair it with a message of your own. */
  invalid?: boolean;
  /** Reduces what is typed or pasted: `digits`, `integer` (optional leading minus) or `decimal`. */
  sanitize?: 'digits' | 'integer' | 'decimal';
  // Non-DOM names on purpose: onInput/onBlur collide with React-18 synthetic
  // events in the worker and would deliver an event object instead of the value.
  onValueChange?: (value: string) => void; onEnter?: (value: string) => void; onLeave?: (value: string) => void;
  /** Fires when the field gains focus. */
  onFocused?: () => void;
}
/** One candle of a `mode: 'candle'` series. `t` is epoch milliseconds; give it on every candle or on none, since one candle without it makes the index the x of all of them. A swapped `h` and `l` are put right, and both are widened to hold `o` and `c`. A close at or above the open draws in the good tone, a lower close in the bad tone. */
export interface ChartCandle { t?: number; o: number; h: number; l: number; c: number }
export interface ChartSeriesInput {
  /** The y values. Not used by a candle series, which sends `candles` instead. */
  values?: number[];
  /** Axis mode, candle series: the candles (see Limits). */
  candles?: ChartCandle[];
  tone?: UiColor;
  area?: boolean;
  /** Axis mode: the time of each value, in epoch milliseconds. Without it the index is the x. */
  x?: number[];
  /** Axis mode: the legend and tooltip name. */
  name?: string;
  /** Axis mode: draw this series as `line`, `bar` or `candle`; overrides the chart `mode`. A candle series reads `candles`, ignores `tone`, and implies `axes`. */
  mode?: 'line' | 'bar' | 'candle';
}
export interface ChartThreshold { value: number; tone?: UiTone }
export interface ChartBand { from: number; to: number; tone?: UiTone }
export interface ChartProps {
  series: ChartSeriesInput[]; min?: number; max?: number; height?: number; gridlines?: boolean; tone?: UiColor;
  /** Switches to the axis chart: axes, hover tooltip, legend, thresholds and bands. A chart without `axes` (and without bars) draws the plain chart. Everything below applies to the axis chart only. */
  axes?: boolean;
  /** `bar` draws columns from `baseline` and implies `axes`. Grouped side by side when several series are bars. */
  mode?: 'line' | 'bar';
  /** The legend. On by default with several series. */
  legend?: boolean;
  /** How x values print on the axis and in the tooltip: `time` (follows the user's clock setting), `date`, `datetime` or `number`. `time` is the default when series have `x`, else `number`. */
  xFormat?: 'time' | 'date' | 'datetime' | 'number';
  /** A suffix for y values: `%`, `C`, `F`, `W`, `RPM`, `B/s`, `FPS`, `none`, or a short literal. */
  unit?: string;
  /** Decimal places for y values (see Limits). Trailing zeros are dropped. */
  decimals?: number;
  /** Target label counts for the x and y axes (see Limits). */
  xTicks?: number; yTicks?: number;
  /** Force one or both y bounds; `null` leaves that side to the data, as `[0, null]`. */
  yDomain?: [number | null, number | null];
  /** Dashed horizontal lines at fixed y values (see Limits). */
  thresholds?: ChartThreshold[];
  /** Shaded vertical spans between two x values (see Limits). */
  bands?: ChartBand[];
  yAxisSide?: 'left' | 'right';
  /** Fill each line series with a fading gradient. */
  fillGradient?: boolean;
  /** A persistent vertical marker at this x. */
  selectedT?: number;
  /** The y value bars grow from. */
  baseline?: number;
  /** A plain click on the plot, with the x under the pointer. */
  onPointClick?: (x: number) => void;
  /** A horizontal drag on the plot, with the selected `[from, to]` x range. */
  onRangeSelect?: (range: [number, number]) => void;
}
// Blessed composites - the host renders the real native component (the day/night
// world clock page body, the clock designs, the standard page header). Lets an
// SDK page be a first-class native page with zero duplication.
export interface WorldClockProps { highlightTz?: string }
export interface ClockFaceProps {
  nowMs: number; design?: string; tz?: string;
  showSeconds?: boolean; showDate?: boolean; showTimezone?: boolean; hour12?: boolean;
  useAccentColor?: boolean; size?: string;
  // 'stacked' puts each unit on its own line; ignored by a design that cannot
  // split the time into lines (analog). Defaults to 'horizontal'.
  layout?: 'horizontal' | 'stacked';
}
/** A GPU canvas drawn by an app-supplied renderer module (see \`@hello-nexus/sdk/renderer\`). */
export interface CanvasProps {
  /** Bundle-relative path of the renderer module, e.g. "renderer.mjs". */
  renderer: string;
  /** JSON-serializable object handed to the renderer on start and on every change. */
  props?: Record<string, unknown>;
  /**
   * Mounts of this app with the same \`renderer\` and \`share\` key share ONE
   * renderer worker and canvas, which moves to the newest mount. Omit for one
   * renderer per mount.
   */
  share?: string;
  /**
   * Forward pointer and wheel input to the renderer. Applies only while this
   * mount holds the canvas; inside a Layer it is also held back while one of
   * the layer's Manipulable gestures is live.
   */
  interactive?: boolean;
  /** Fires with the structured-clone data the renderer posts. */
  onMessage?: (data: unknown) => void;
}
export interface ViewHeaderTab { key: string; label: string; disabled?: boolean; icon?: string; tooltip?: string; ariaLabel?: string }
export interface ViewHeaderProps {
  title: string;
  tabs?: ViewHeaderTab[];
  activeTab?: string;
  onChange?: (key: string) => void;
}
export interface ToggleProps {
  value?: boolean; disabled?: boolean;
  /** The switch's accessible name. */
  label?: string;
  /** Also draw `label` beside the switch. Without it the label is for assistive tech only. */
  showLabel?: boolean;
  /** `sm` is a compact pill. */
  size?: 'md' | 'sm';
  /** The targets this switch controls disagree: an indeterminate knob. A press sets it on. */
  mixed?: boolean;
  onChange?: (value: boolean) => void;
}
export interface SegmentedOption { key: string; label?: string; icon?: string }
export interface SegmentedProps {
  options: SegmentedOption[]; value?: string; disabled?: boolean;
  onChange?: (key: string) => void;
}
export interface SelectOption {
  value: string; label: string;
  /** Icon name drawn before the label. */
  icon?: string;
  /** A dimmer second line under the label in the menu. */
  description?: string;
  disabled?: boolean;
  /** A thin rule between groups. `value` and `label` are ignored. */
  divider?: boolean;
  /** A non-selectable section heading drawn from `label`. */
  header?: boolean;
}
export interface SelectProps {
  value?: string;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  /** Tint the selected label with the accent. */
  accentValue?: boolean;
  /** Show only the selected option's icon in the trigger. */
  triggerIconOnly?: boolean;
  ariaLabel?: string;
  onChange?: (value: string) => void;
}
export interface ChipGroupOption {
  key: string; label?: string; disabled?: boolean;
  /** Hover explanation. Not for a disabled chip: it cannot take focus. */
  tooltip?: string;
  /** Accessible name for a chip whose label is only a glyph. */
  ariaLabel?: string;
}
export interface ChipGroupProps {
  /** The active key, or with `multiple` the list of active keys. */
  value?: string | string[];
  options: ChipGroupOption[];
  disabled?: boolean;
  /** Chips toggle independently; `value` is a key list and `onChangeMultiple` fires. */
  multiple?: boolean;
  /** Reflow onto further lines instead of growing the row. */
  wrap?: boolean;
  /** Stretch the row, each chip sharing the width. */
  fullWidth?: boolean;
  ariaLabel?: string;
  /** Single select: fires with the chosen key. */
  onChange?: (key: string) => void;
  /** With `multiple`: fires with the new key list, in option order. */
  onChangeMultiple?: (keys: string[]) => void;
}
export interface ColorProps {
  /** The selected colour as a hex string (e.g. "#ff8800"). */
  value: string;
  /** Fires continuously while dragging (live preview, no persist). */
  onPreview?: (hex: string) => void;
  /** Fires once on commit (drag release / valid hex entry). */
  onChange?: (hex: string) => void;
}
export interface CardProps extends WithChildren {
  title?: string; subtitle?: string; interactive?: boolean;
  /** Icon name before the title. */
  icon?: string;
  /** Tighter padding. */
  compact?: boolean;
  /** The selected look: accent border and fill. */
  selected?: boolean;
  /** For an interactive card that toggles a choice: announces its pressed state. */
  pressed?: boolean;
  /** One-line subtitle with an ellipsis. */
  truncateSubtitle?: boolean;
  /** Fill the parent's height and scroll the body under a pinned header. */
  fillHeight?: boolean;
  onPress?: () => void;
  /** Fires on a press held past the long-press threshold (interactive cards). */
  onLongPress?: () => void;
}
export interface CurvePoint { x: number; y: number }
export interface CurveProps {
  points: CurvePoint[];
  xmin?: number; xmax?: number; ymin?: number; ymax?: number; tone?: UiColor;
  /** Fires continuously while dragging a point (live, cheap - no persist). */
  onPreview?: (points: CurvePoint[]) => void;
  /** Fires on a commit: drag release, add (double-click), or remove (right-click). */
  onChange?: (points: CurvePoint[]) => void;
}
export interface BadgeProps {
  label: string; tone?: UiColor; icon?: string;
  /** Solid fill in the tone with contrasting text. */
  filled?: boolean;
  /** Capital letters (off unless set). */
  uppercase?: boolean;
  /** Less horizontal padding. */
  compact?: boolean;
  size?: 'caption' | 'small';
  /** Which side of the label the icon sits on (start unless `end`). */
  iconPosition?: 'start' | 'end';
  /** Hover explanation, also the badge's accessible name. */
  tooltip?: { title?: string; body: string };
  /** Makes the badge a button. */
  onPress?: () => void;
}
export interface EmptyProps {
  title: string; hint?: string; icon?: string; compact?: boolean;
  /** The page-intro look: the icon in a halo and the title as a heading. */
  hero?: boolean;
  /** Adds a button with this label; it fires `onPress`. */
  actionLabel?: string;
  onPress?: () => void;
}
export interface SectionProps extends WithChildren { title: string; grow?: boolean }

/** Host-mediated file pick + crop + upload. The app must declare each uploadPath
 *  in its manifest capabilities.mediaImport list; the host refuses to open the
 *  file picker or touch the network for unlisted paths. */
export interface MediaImportProps {
  /** Service route to POST the file to, e.g. "/mydevice/media". Must be in the
   *  manifest's capabilities.mediaImport allowlist or the button is inert. */
  uploadPath: string;
  /** MIME type filter for the file picker (default "video/*"). */
  accept?: string;
  /** Target aspect ratio as a number (width/height) or "W:H" string. When set,
   *  the host shows the crop dialog before uploading. */
  aspectRatio?: number | string;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  targetWidth?: number;
  targetHeight?: number;
  /** Button label (falls back to the locale's "Choose video" string). */
  label?: string;
  /** Fires with a fraction 0..1 during the import flow. */
  onProgress?: (fraction: number) => void;
  /** Fires with the parsed service response JSON on success. */
  onComplete?: (result: unknown) => void;
  /** Fires with an error message string on failure. */
  onError?: (message: string) => void;
}

/** The media library grid - the real MediaGrid the panel-background picker uses.
 *  `thumbs` maps an item id to a thumbnail URL; `durationSec` (when > 0) marks an
 *  animated clip so the tile shows its length. */
export interface MediaGridItem { id: string; name: string; durationSec?: number }
export interface MediaGridProps {
  items: MediaGridItem[];
  thumbs: Record<string, string>;
  activeId?: string;
  thumbAspect?: number;
  deleteAriaLabel?: string;
  onPlay?: (id: string) => void;
  onDelete?: (id: string) => void;
}
/** The native themed confirm dialog. The user can always close it: Cancel, Escape or a click outside hides it at once and fires `onCancel`, even if you ignore the event. It shows again only when `open` changes from false to true. */
export interface ConfirmDialogProps {
  open: boolean; title: string; message: string;
  note?: string; confirmLabel?: string; cancelLabel?: string; destructive?: boolean;
  /** A bulleted list under the message (see Limits). */
  bullets?: string[];
  /** The note's level. */
  noteTone?: 'info' | 'warning' | 'critical';
  /** `wide` fits a line of prose or a list of sentences. */
  size?: 'default' | 'wide' | 'wider';
  /** Icon name left of the title. */
  icon?: string;
  /** Drop the confirm button, leaving only Cancel (relabel it with `cancelLabel`). */
  hideConfirm?: boolean;
  /** A third action drawn as the accent button, with confirm demoted beside it. Fires `onPrimary`. */
  primaryLabel?: string;
  onConfirm?: () => void; onCancel?: () => void; onPrimary?: () => void;
}
/** The canonical collapsible section header. Controlled: hold `open` and flip it
 *  from onToggle. `right` is optional non-interactive text. */
export interface CollapsibleProps extends WithChildren {
  title: string; open: boolean; right?: string; compact?: boolean;
  onToggle?: () => void;
}
/** A hover/focus tooltip wrapping a single child trigger. */
export interface TooltipProps extends WithChildren {
  body: string; title?: string; side?: 'top' | 'bottom' | 'left' | 'right';
}
/** A ghost icon button that copies `value` to the clipboard on press. The host
 *  writes to the clipboard and shows a hover tooltip that confirms "Copied". */
export interface CopyButtonProps {
  value: string; size?: 'sm' | 'md';
}

/** A labelled tick box. Use `Toggle` for a setting that applies immediately. */
export interface CheckboxProps {
  value?: boolean; disabled?: boolean;
  /** The visible label and the accessible name. */
  label: string;
  onChange?: (value: boolean) => void;
}
/** A circular avatar. */
export interface AvatarProps {
  /** Display name: the initial shows when there is no usable `src`, and it is the accessible name. */
  name: string;
  /** An `https:`, `data:image/`, `blob:` or app-asset URL. */
  src?: string;
  /** Diameter in pixels (see Limits). */
  size?: number;
}
export interface StatProps {
  label: string; value: string | number; tone?: UiColor;
}
export interface InfoRow { label: string; value: string | number; tone?: UiTone }
export interface InfoRowsProps {
  /** The rows (see Limits). */
  rows: InfoRow[];
  /** `list` is a bordered list with one line per row; `zebra` stripes the rows and wraps long values. */
  variant?: 'list' | 'zebra';
}
export interface PagerProps {
  /** Zero-based. */
  page: number; pageCount: number;
  onChange?: (page: number) => void;
}
export interface SwatchesProps {
  /** Colors as `#rgb` or `#rrggbb` (see Limits); an invalid entry draws gray. */
  colors: string[];
  /** The selected slot; omit for none. */
  activeIndex?: number;
  ariaLabel?: string;
  onChange?: (index: number) => void;
}
export interface InfoTipProps {
  /** One sentence, shown on hover, focus or tap. */
  message: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  /** Colors the glyph as a flag. */
  tone?: 'warning' | 'critical';
}
export interface NoticeAction { key: string; label: string }
export interface NoticeProps extends WithChildren {
  /** `info` is neutral guidance, `warning` needs attention, `critical` is something that went wrong. */
  tone: 'info' | 'warning' | 'critical';
  /** `alert` interrupts, `status` merely appears. */
  role?: 'alert' | 'status';
  /** Small buttons on the right (see Limits). */
  actions?: NoticeAction[];
  /** Adds a close button; you decide when the notice may return. */
  dismissible?: boolean;
  onAction?: (key: string) => void;
  onDismiss?: () => void;
}
export interface TabsTab { key: string; label: string; icon?: string; disabled?: boolean; tooltip?: string; ariaLabel?: string }
export interface TabsProps {
  tabs: TabsTab[];
  /** The active tab key. */
  value: string;
  fullWidth?: boolean;
  ariaLabel?: string;
  onChange?: (key: string) => void;
}

/** The state chip a `SettingRow` can carry beside its control. */
export interface SettingRowState { label: string; tone?: 'neutral' | 'accent' | 'good' | 'warn' }
/** A settings row: a label with an optional description on the left, the child control (a `Toggle`, `Select`, `Slider`, `Segmented`) on the right. */
export interface SettingRowProps extends WithChildren {
  label?: string;
  description?: string;
  /** An icon name drawn before the label. */
  icon?: string;
  /** A short chip beside the control, for a row whose control is an action button. */
  state?: SettingRowState;
  disabled?: boolean;
}
/** The chip on a `StatusRow`. */
export interface StatusRowChip { label: string; tone?: UiColor }
/** One list row for a monitored thing: name and subtitle, a status chip with a reading under it, and an optional switch. */
export interface StatusRowProps {
  name: string;
  /** A dim line under the name. */
  subtitle?: string;
  /** An icon name drawn before the name. */
  icon?: string;
  /** The reading, a dim line under the chip. */
  value?: string;
  /** A small extra line under the reading. */
  note?: string;
  chip?: StatusRowChip;
  /** Draws a switch at this state; fires `onToggle`. The switch flips at once, and returns to this value if you do not change it within a short wait (see Limits). Omit for none. */
  toggle?: boolean;
  selected?: boolean;
  /** Dims the name and reading, for a thing that is switched off. */
  dimmed?: boolean;
  /** Draws the danger border. */
  danger?: boolean;
  /** With this set the name is a button that selects the row. */
  onPress?: () => void;
  onToggle?: (value: boolean) => void;
}
/** A month shown by `Calendar`: `month` runs 1 to 12. */
export interface CalendarMonth { year: number; month: number }
/** A month grid with header arrows and a year view. Days are `YYYY-MM-DD` strings in the user's local time zone. */
export interface CalendarProps {
  /** The month to show. Defaults to the month of `selected`, else the current one. The grid also changes month by itself when the user moves it; set this to move it from code. */
  month?: CalendarMonth;
  /** The selected day. A day the user picks shows at once, and reverts to this value if you do not change it within a short wait (see Limits). */
  selected?: string;
  /** `0` weeks start on Sunday (default), `1` on Monday. */
  weekStart?: 0 | 1;
  /** Days before this one cannot be picked. */
  min?: string;
  /** Days after this one cannot be picked. */
  max?: string;
  onPick?: (day: string) => void;
  onMonthChange?: (month: CalendarMonth) => void;
}
/** A point of the silhouette behind a `Brush`. */
export interface BrushPoint { t: number; v: number }
/** A strip the user drags, resizes and wheel-zooms to choose a window of a time domain. Times are epoch milliseconds. */
export interface BrushProps {
  /** The whole span the strip covers, `[start, end]`. */
  domain: [number, number];
  /** The selected window, `[from, to]`. Defaults to the whole domain. The strip follows the user at once, and returns to this value if you do not change it within a short wait (see Limits). */
  range?: [number, number];
  /** A faint outline of the data behind the strip (see Limits). */
  silhouette?: BrushPoint[];
  /** The narrowest window the user can make, in milliseconds. */
  minWindowMs?: number;
  /** The accessible name. */
  ariaLabel?: string;
  /** Draw the start and end times at the strip's edges. */
  edgeLabels?: boolean;
  /** Strip height in pixels. */
  height?: number;
  /** Fires while dragging, throttled. */
  onInput?: (range: [number, number]) => void;
  /** Fires once on release. */
  onChange?: (range: [number, number]) => void;
}
/** A modal asking for one line of text. Confirming does not close it, so you can show an `error` after a rejected confirm and set `open` to false when done. The user can always close it: Cancel, Escape or a click outside hides it at once and fires `onCancel`, even if you ignore the event. It shows again only when `open` changes from false to true. */
export interface PromptDialogProps {
  open: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  /** The text the field starts with each time the dialog opens. */
  initialValue?: string;
  /** Longest entry (see Limits). */
  maxLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  /** An empty entry cannot be confirmed unless this is false. Default true. */
  required?: boolean;
  /** What the field accepts: `any` (default), `digits`, or `identifier` (letters, digits, hyphen and underscore). Enforced by the host; there is no pattern option. */
  charset?: 'any' | 'digits' | 'identifier';
  /** An error message shown under the field. It blocks confirming; clear it from `onValueChange`. */
  error?: string;
  /** Fires on every edit. */
  onValueChange?: (value: string) => void;
  onConfirm?: (value: string) => void;
  onCancel?: () => void;
}
/** Markdown text, rendered by the host. Supported: paragraphs, headings, bullet and numbered lists, `**bold**`, `*italic*`, `code` spans, and `[label](https://...)` links that open in the system browser. Anything else, including raw HTML and images, shows as plain text. */
export interface MarkdownProps {
  /** The markdown source (see Limits). */
  value: string;
  tone?: UiColor;
  /** Base text size; headings scale from it. */
  size?: number | string;
}
/** Plays an enter animation on its children when it mounts, and an exit animation when `show` turns false. Opacity and position only; skipped under reduced motion. */
export interface AnimateProps extends WithChildren {
  /** `fade` (default), `slide-up`, `slide-down` or `scale`. */
  kind?: 'fade' | 'slide-up' | 'slide-down' | 'scale';
  /** `fast`, `normal` (default) or `slow`. */
  duration?: 'fast' | 'normal' | 'slow';
  /** Wait before the enter animation starts, in milliseconds (see Limits). */
  delay?: number;
  /** False plays the exit, then draws nothing. Default true. */
  show?: boolean;
  /** Change this value to replay the enter animation. */
  trigger?: string | number;
  /** Fill the remaining space of a `Stack`, like `Stack` `grow`. */
  grow?: boolean;
}

// One host `change` event carries a key (single select) or a key list (`multiple`); this routes
// it to the matching author handler, so each handler keeps a precise type.
function splitChipChange(Inner: React.FC<ChipGroupProps>): React.FC<ChipGroupProps> {
  return function ChipGroup({ onChange, onChangeMultiple, ...rest }: ChipGroupProps) {
    const route = (v: unknown) => (Array.isArray(v) ? onChangeMultiple?.(v as string[]) : onChange?.(v as string));
    return createElement(Inner, { ...rest, onChange: route as ChipGroupProps['onChange'] });
  };
}

// The host reads the first child as the trigger and the second as the card content. Wrapping each in its own
// element means a conditional trigger or empty content can never shift the other into its place.
function splitPopoverParts(Inner: React.FC<PopoverProps>): React.FC<PopoverProps> {
  return function Popover({ trigger, children, ...rest }: PopoverProps) {
    return createElement(Inner as unknown as React.FC<Omit<PopoverProps, 'trigger'>>, rest, createElement(Stack, null, trigger), createElement(Stack, null, children));
  };
}

/** Shows its children in a card beside `trigger` while `open`. The card stays inside the tile and shrinks to it, scrolling when its content is bigger. The user can always close it: an outside press, Escape or a scroll hides it at once and fires `onClose`, even if you ignore the event. It shows again only when `open` changes from false to true. Set `open` to false in `onClose`. Focus moves into the card on open and back to the trigger on close. */
export interface PopoverProps {
  open: boolean;
  /** The element the card opens beside, usually a `Button` that flips `open`. */
  trigger: ReactNode;
  /** The card content. */
  children?: ReactNode;
  /** Where the card opens: `bottom-start` (default), `bottom-end`, `right-start`, `right-end`, `top-start`, `top-end` or `left-start`. It flips or shifts when there is no room. */
  placement?: 'bottom-start' | 'bottom-end' | 'right-start' | 'right-end' | 'top-start' | 'top-end' | 'left-start';
  /** The accessible name of the card. */
  ariaLabel?: string;
  /** Lets the trigger grow in a row or column, as `grow` does on `Stack`. */
  grow?: boolean;
  onClose?: () => void;
}
/** A date field that opens a month popup inside the tile. Days are `YYYY-MM-DD` strings in the user's local time zone, shown in the user's date format. */
export interface DatePickerProps {
  /** The chosen day. An empty or invalid string means no date: the field shows a placeholder and the popup opens on the current month. The picked day shows at once, and reverts to this value if you do not change it within a short wait (see Limits). */
  value: string;
  /** Days before this one cannot be picked. */
  min?: string;
  /** Days after this one cannot be picked. */
  max?: string;
  /** The accessible name of the field. */
  ariaLabel?: string;
  onChange?: (day: string) => void;
}
/** A grid of emoji in categories. The emoji come from the host, so you send no list. */
export interface EmojiPickerProps {
  /** The chosen emoji, highlighted. It follows the user at once, and reverts to this value if you do not change it within a short wait (see Limits). */
  value?: string;
  /** Adds a search field above the categories. */
  searchable?: boolean;
  onSelect?: (emoji: string) => void;
}
/** A searchable list of time zones. */
export interface TimezonePickerProps {
  /** An IANA zone id such as `Europe/Berlin`, or `null` to follow the system zone. The choice shows at once, and reverts to this value if you do not change it within a short wait (see Limits). */
  value: string | null;
  /** Gets the chosen zone id, or `null` for the system zone. */
  onChange?: (timezone: string | null) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const Stack = createRemoteComponent('ui-stack' as any, ELEMENT_CTORS['ui-stack']) as unknown as React.FC<StackProps>;
export const Grid = createRemoteComponent('ui-grid' as any, ELEMENT_CTORS['ui-grid']) as unknown as React.FC<GridProps>;
export const Frame = createRemoteComponent('ui-frame' as any, ELEMENT_CTORS['ui-frame']) as unknown as React.FC<FrameProps>;
export const Spacer = createRemoteComponent('ui-spacer' as any, ELEMENT_CTORS['ui-spacer']) as unknown as React.FC<SpacerProps>;
export const Divider = createRemoteComponent('ui-divider' as any, ELEMENT_CTORS['ui-divider']) as unknown as React.FC<DividerProps>;
export const Text = createRemoteComponent('ui-text' as any, ELEMENT_CTORS['ui-text']) as unknown as React.FC<TextProps>;
export const Icon = createRemoteComponent('ui-icon' as any, ELEMENT_CTORS['ui-icon']) as unknown as React.FC<IconProps>;
export const Ring = createRemoteComponent('ui-ring' as any, ELEMENT_CTORS['ui-ring']) as unknown as React.FC<RingProps>;
export const Bar = createRemoteComponent('ui-bar' as any, ELEMENT_CTORS['ui-bar']) as unknown as React.FC<BarProps>;
export const Range = createRemoteComponent('ui-range' as any, ELEMENT_CTORS['ui-range']) as unknown as React.FC<RangeProps>;
export const Gauge = createRemoteComponent('ui-gauge' as any, ELEMENT_CTORS['ui-gauge']) as unknown as React.FC<GaugeProps>;
export const Sparkline = createRemoteComponent('ui-sparkline' as any, ELEMENT_CTORS['ui-sparkline']) as unknown as React.FC<SparklineProps>;
export const Spinner = createRemoteComponent('ui-spinner' as any, ELEMENT_CTORS['ui-spinner']) as unknown as React.FC<SpinnerProps>;
export const Slider = eventComponent<SliderProps>('ui-slider', ELEMENT_CTORS['ui-slider'], [['onInput', 'input'], ['onChange', 'change']]);
export const Button = eventComponent<ButtonProps>('ui-button', ELEMENT_CTORS['ui-button'], [['onPress', 'press'], ['onLongPress', 'longpress']]);
export const Stepper = eventComponent<StepperProps>('ui-stepper', ELEMENT_CTORS['ui-stepper'], [['onChange', 'change']]);
export const Image = createRemoteComponent('ui-image' as any, ELEMENT_CTORS['ui-image']) as unknown as React.FC<ImageProps>;
export const Video = createRemoteComponent('ui-video' as any, ELEMENT_CTORS['ui-video']) as unknown as React.FC<VideoProps>;
export const Layer = eventComponent<LayerProps>('ui-layer', ELEMENT_CTORS['ui-layer'], [['onPress', 'press']]);
export const Manipulable = eventComponent<ManipulableProps>('ui-manipulable', ELEMENT_CTORS['ui-manipulable'], [['onPress', 'press'], ['onChange', 'change'], ['onRemove', 'remove']]);
export const YouTube = createRemoteComponent('ui-youtube' as any, ELEMENT_CTORS['ui-youtube']) as unknown as React.FC<YouTubeProps>;
export const Sprite = createRemoteComponent('ui-sprite' as any, ELEMENT_CTORS['ui-sprite']) as unknown as React.FC<SpriteProps>;
export const Scroll = createRemoteComponent('ui-scroll' as any, ELEMENT_CTORS['ui-scroll']) as unknown as React.FC<ScrollProps>;
export const Input = eventComponent<InputProps>('ui-input', ELEMENT_CTORS['ui-input'], [['onValueChange', 'input'], ['onEnter', 'submit'], ['onLeave', 'blur'], ['onFocused', 'focus']]);
export const Chart = eventComponent<ChartProps>('ui-chart', ELEMENT_CTORS['ui-chart'], [['onPointClick', 'pointclick'], ['onRangeSelect', 'rangeselect']]);
export const WorldClock = createRemoteComponent('ui-worldclock' as any, ELEMENT_CTORS['ui-worldclock']) as unknown as React.FC<WorldClockProps>;
export const ClockFace = createRemoteComponent('ui-clockface' as any, ELEMENT_CTORS['ui-clockface']) as unknown as React.FC<ClockFaceProps>;
export const Canvas = eventComponent<CanvasProps>('ui-canvas', ELEMENT_CTORS['ui-canvas'], [['onMessage', 'message']]);
export const ViewHeader = eventComponent<ViewHeaderProps>('ui-viewheader', ELEMENT_CTORS['ui-viewheader'], [['onChange', 'change']]);
export const Toggle = eventComponent<ToggleProps>('ui-toggle', ELEMENT_CTORS['ui-toggle'], [['onChange', 'change']]);
export const Segmented = eventComponent<SegmentedProps>('ui-segmented', ELEMENT_CTORS['ui-segmented'], [['onChange', 'change']]);
export const Select = eventComponent<SelectProps>('ui-select', ELEMENT_CTORS['ui-select'], [['onChange', 'change']]);
export const ChipGroup = splitChipChange(eventComponent<ChipGroupProps>('ui-chipgroup', ELEMENT_CTORS['ui-chipgroup'], [['onChange', 'change']]));
export const Color = eventComponent<ColorProps>('ui-color', ELEMENT_CTORS['ui-color'], [['onPreview', 'preview'], ['onChange', 'change']]);
export const Card = eventComponent<CardProps>('ui-card', ELEMENT_CTORS['ui-card'], [['onPress', 'press'], ['onLongPress', 'longpress']]);
export const Curve = eventComponent<CurveProps>('ui-curve', ELEMENT_CTORS['ui-curve'], [['onPreview', 'preview'], ['onChange', 'change']]);
export const Badge = eventComponent<BadgeProps>('ui-badge', ELEMENT_CTORS['ui-badge'], [['onPress', 'press']]);
export const Empty = eventComponent<EmptyProps>('ui-empty', ELEMENT_CTORS['ui-empty'], [['onPress', 'press']]);
export const Section = createRemoteComponent('ui-section' as any, ELEMENT_CTORS['ui-section']) as unknown as React.FC<SectionProps>;
export const MediaImport = eventComponent<MediaImportProps>('ui-mediaimport', ELEMENT_CTORS['ui-mediaimport'], [['onProgress', 'progress'], ['onComplete', 'complete'], ['onError', 'error']]);
export const MediaGrid = eventComponent<MediaGridProps>('ui-mediagrid', ELEMENT_CTORS['ui-mediagrid'], [['onPlay', 'play'], ['onDelete', 'delete']]);
export const ConfirmDialog = eventComponent<ConfirmDialogProps>('ui-confirm', ELEMENT_CTORS['ui-confirm'], [['onConfirm', 'confirm'], ['onCancel', 'cancel'], ['onPrimary', 'primary']]);
export const Collapsible = eventComponent<CollapsibleProps>('ui-collapsible', ELEMENT_CTORS['ui-collapsible'], [['onToggle', 'toggle']]);
export const Tooltip = createRemoteComponent('ui-tooltip' as any, ELEMENT_CTORS['ui-tooltip']) as unknown as React.FC<TooltipProps>;
export const CopyButton = createRemoteComponent('ui-copybutton' as any, ELEMENT_CTORS['ui-copybutton']) as unknown as React.FC<CopyButtonProps>;
export const Checkbox = eventComponent<CheckboxProps>('ui-checkbox', ELEMENT_CTORS['ui-checkbox'], [['onChange', 'change']]);
export const Avatar = createRemoteComponent('ui-avatar' as any, ELEMENT_CTORS['ui-avatar']) as unknown as React.FC<AvatarProps>;
export const Stat = createRemoteComponent('ui-stat' as any, ELEMENT_CTORS['ui-stat']) as unknown as React.FC<StatProps>;
export const InfoRows = createRemoteComponent('ui-inforows' as any, ELEMENT_CTORS['ui-inforows']) as unknown as React.FC<InfoRowsProps>;
export const Pager = eventComponent<PagerProps>('ui-pager', ELEMENT_CTORS['ui-pager'], [['onChange', 'change']]);
export const Swatches = eventComponent<SwatchesProps>('ui-swatches', ELEMENT_CTORS['ui-swatches'], [['onChange', 'change']]);
export const InfoTip = createRemoteComponent('ui-infotip' as any, ELEMENT_CTORS['ui-infotip']) as unknown as React.FC<InfoTipProps>;
export const Notice = eventComponent<NoticeProps>('ui-notice', ELEMENT_CTORS['ui-notice'], [['onAction', 'action'], ['onDismiss', 'dismiss']]);
export const Tabs = eventComponent<TabsProps>('ui-tabs', ELEMENT_CTORS['ui-tabs'], [['onChange', 'change']]);
export const SettingRow = createRemoteComponent('ui-settingrow' as any, ELEMENT_CTORS['ui-settingrow']) as unknown as React.FC<SettingRowProps>;
export const StatusRow = eventComponent<StatusRowProps>('ui-statusrow', ELEMENT_CTORS['ui-statusrow'], [['onPress', 'press'], ['onToggle', 'toggle']]);
export const Calendar = eventComponent<CalendarProps>('ui-calendar', ELEMENT_CTORS['ui-calendar'], [['onPick', 'pick'], ['onMonthChange', 'monthchange']]);
export const Brush = eventComponent<BrushProps>('ui-brush', ELEMENT_CTORS['ui-brush'], [['onInput', 'input'], ['onChange', 'change']]);
export const PromptDialog = eventComponent<PromptDialogProps>('ui-prompt', ELEMENT_CTORS['ui-prompt'], [['onValueChange', 'input'], ['onConfirm', 'confirm'], ['onCancel', 'cancel']]);
export const Markdown = createRemoteComponent('ui-markdown' as any, ELEMENT_CTORS['ui-markdown']) as unknown as React.FC<MarkdownProps>;
export const Animate = createRemoteComponent('ui-animate' as any, ELEMENT_CTORS['ui-animate']) as unknown as React.FC<AnimateProps>;
export const Popover = splitPopoverParts(eventComponent<PopoverProps>('ui-popover', ELEMENT_CTORS['ui-popover'], [['onClose', 'close']]));
export const DatePicker = eventComponent<DatePickerProps>('ui-datepicker', ELEMENT_CTORS['ui-datepicker'], [['onChange', 'change']]);
export const EmojiPicker = eventComponent<EmojiPickerProps>('ui-emojipicker', ELEMENT_CTORS['ui-emojipicker'], [['onSelect', 'select']]);
export const TimezonePicker = eventComponent<TimezonePickerProps>('ui-timezonepicker', ELEMENT_CTORS['ui-timezonepicker'], [['onChange', 'change']]);
/* eslint-enable @typescript-eslint/no-explicit-any */
