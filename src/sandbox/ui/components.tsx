// Blessed host components (React 19) - the real, panel-themed widgets the host
// renders for each SDK element. These are pure (props + children); the RemoteTree
// feeds them synced properties + event listeners. An author can ONLY cause one of
// these to render, which is the structural visual-consistency guarantee.

import { type CSSProperties, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Spinner as NativeSpinner } from '../../components/common/Spinner/Spinner';
import { Stepper as NativeStepper } from '../../components/common/Stepper/Stepper';
import { RangeBar as NativeRangeBar } from '../../components/common/RangeBar/RangeBar';
import { Badge as NativeBadge } from '../../components/common/Badge/Badge';
import { SeriesChart as NativeSeriesChart } from '../../components/common/SeriesChart/SeriesChart';
import { TextInput as NativeTextInput } from '../../components/common/TextInput/TextInput';
import { Ring as NativeRing } from '../../components/common/Ring/Ring';
import { Gauge as NativeGauge } from '../../components/common/Gauge/Gauge';
import { Slider as NativeSlider } from '../../components/common/Slider/Slider';
import type { SliderMark } from '../../components/common/Slider/SliderMarks';
import { Button as NativeButton } from '../../components/common/Button/Button';
import type { ButtonTone } from '../../components/common/Button/Button';
import { UsageBar } from '../../components/common/UsageBar/UsageBar';
import { Sparkline as NativeSparkline } from '../../components/common/Sparkline/Sparkline';
import { ICON_TABLE } from './icons';
import { alignValue, justifyValue, weightValue, textToneVar, toneVar, thumbInkVar, cssSize } from './tokens';
import { useLongPress } from './useLongPress';
import { useTranslation } from '../../lib/i18n';
import { isExternalHttpsUrl, openExternalUrl } from './openExternal';
import { SdkAppIdContext } from '../appIdContext';
import { getTokenSync } from '../../api/auth';
import { isRemembered, rememberDecoded, touchDecoded } from './decodedImages';
import { counters, diagBegin, diagEnd, timedRender, toggles } from '../../diag/frameProbe';
import { cachedCell, cellKey, cellSource, requestCell, sheetImage } from './spriteCell';

export interface HostProps {
  children?: ReactNode;
  /** Event listeners synced from the worker (keyed by contract event name). */
  __events?: Record<string, ((...args: unknown[]) => void) | undefined>;
  [key: string]: unknown;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const TEXT_ALIGN: Record<string, CSSProperties['textAlign']> = { start: 'left', center: 'center', end: 'right' };

export function Stack(p: HostProps) {
  const style: CSSProperties = {
    display: 'flex',
    flexDirection: p.direction === 'row' ? 'row' : 'column',
    gap: num(p.gap),
    alignItems: alignValue(str(p.align), 'stretch'),
    justifyContent: justifyValue(str(p.justify), 'flex-start'),
    padding: num(p.padding),
    flexWrap: p.wrap ? 'wrap' : undefined,
    flex: p.grow ? 1 : (typeof p.basis === 'string' ? `0 0 ${p.basis}` : num(p.flex)),
    minWidth: 0, minHeight: 0,
  };
  return <div style={style}>{p.children}</div>;
}

export function Grid(p: HostProps) {
  const cols = num(p.columns);
  const rows = num(p.rows);
  const style: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: cols ? `repeat(${cols}, minmax(0, 1fr))` : undefined,
    gridTemplateRows: rows ? `repeat(${rows}, minmax(0, 1fr))` : undefined,
    gap: num(p.gap),
    padding: num(p.padding),
    alignItems: alignValue(str(p.align), 'stretch'),
    justifyItems: alignValue(str(p.justify), 'stretch'),
    flex: p.grow ? 1 : undefined,
    minWidth: 0, minHeight: 0,
  };
  return <div style={style}>{p.children}</div>;
}

export function Frame(p: HostProps) {
  const color = p.tone ? toneVar(str(p.tone)) : 'var(--surface, rgba(255,255,255,0.05))';
  const image = frameImageSrc(p.image);
  const style: CSSProperties = {
    display: 'flex',
    flexDirection: p.direction === 'row' ? 'row' : 'column',
    gap: num(p.gap),
    padding: num(p.padding) ?? 12,
    alignItems: alignValue(str(p.align), 'stretch'),
    justifyContent: justifyValue(str(p.justify), 'flex-start'),
    background: image ? `center / cover no-repeat url("${image}"), ${color}` : color,
    borderRadius: num(p.radius) ?? 12,
    border: p.border ? '1px solid var(--border, rgba(255,255,255,0.10))' : undefined,
    flex: p.grow ? 1 : undefined,
    minWidth: 0, minHeight: 0,
  };
  return <div style={style}>{p.children}</div>;
}

// Same scheme allowlist as Image and the same url() breakout guard as Sprite.
function frameImageSrc(v: unknown): string | undefined {
  const src = str(v);
  if (!src || CSS_URL_UNSAFE.test(src)) return undefined;
  if (isAppAsset(src)) return appAssetSrc(src);
  return SAFE_IMG.test(src) ? src : undefined;
}

export function Spacer(p: HostProps) {
  const size = num(p.size);
  return <div style={{ flex: size ? undefined : 1, width: size, height: size }} />;
}

export function Divider(p: HostProps) {
  return <div style={{ alignSelf: 'stretch', height: 1, background: toneVar(str(p.tone), 'var(--border, rgba(255,255,255,0.12))') }} />;
}

export function Text(p: HostProps) {
  const ls = num(p.letterSpacing);
  const style: CSSProperties = {
    color: textToneVar(str(p.tone), 'var(--text, currentColor)'),
    fontSize: cssSize(p.size as number | string | undefined),
    fontWeight: weightValue(str(p.weight)),
    textAlign: TEXT_ALIGN[str(p.align) ?? ''],
    textTransform: str(p.transform) as CSSProperties['textTransform'],
    fontFamily: p.mono ? 'ui-monospace, monospace' : undefined,
    opacity: num(p.opacity),
    letterSpacing: ls != null ? `${ls}em` : undefined,
    lineHeight: num(p.lineHeight),
    fontVariantNumeric: p.tabular ? 'tabular-nums' : undefined,
    whiteSpace: p.truncate ? 'nowrap' : undefined,
    overflow: p.truncate ? 'hidden' : undefined,
    textOverflow: p.truncate ? 'ellipsis' : undefined,
  };
  const content: ReactNode = p.value != null ? String(p.value) : p.children;
  // Selection/copy is disabled globally two ways: the desktop app root
  // (global.scss `body`, opt back in with `.selectable`) and the panel
  // (tokens.scss `.panel-root` + usePanelTextSelectionGuard, opt in with the
  // data attribute). Stamp both so a copyable value works on either surface.
  return (
    <span
      style={style}
      className={p.copyable ? 'selectable' : undefined}
      data-panel-allow-text-selection={p.copyable ? 'true' : undefined}
    >
      {content}
    </span>
  );
}

export function Icon(p: HostProps) {
  const Icn = ICON_TABLE[(str(p.name) ?? '').toLowerCase()];
  if (!Icn) return null;
  return <Icn size={num(p.size) ?? 18} color={toneVar(str(p.tone), 'currentColor')} aria-hidden="true" />;
}

function pctOf(value: unknown, min: unknown, max: unknown): number {
  const v = num(value) ?? 0; const lo = num(min) ?? 0; const hi = num(max) ?? 100;
  if (hi === lo) return 0;
  return Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
}

export function Bar(p: HostProps) {
  const fill = pctOf(p.value, p.min, p.max);
  const color = p.tone ? toneVar(str(p.tone)) : undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      {p.label != null && <span style={{ fontSize: 11, color: 'var(--text-dim, currentColor)' }}>{String(p.label)}</span>}
      <UsageBar value={fill} color={color} />
    </div>
  );
}

export function Range(p: HostProps) {
  return (
    <NativeRangeBar
      lo={num(p.lo) ?? (num(p.min) ?? 0)}
      hi={num(p.hi) ?? (num(p.max) ?? 1)}
      min={num(p.min) ?? 0}
      max={num(p.max) ?? 1}
      gradient={(str(p.gradient) === 'accent' ? 'accent' : 'temp')}
      glow={!!p.glow}
      height={num(p.height) ?? 5}
      radius={num(p.radius) ?? 999}
    />
  );
}

export function Ring(p: HostProps) {
  return (
    <NativeRing
      value={num(p.value) ?? 0}
      min={num(p.min) ?? 0}
      max={num(p.max) ?? 100}
      label={p.label != null ? String(p.label) : undefined}
      sublabel={p.sublabel != null ? String(p.sublabel) : undefined}
      color={toneVar(str(p.tone), 'var(--accent, currentColor)')}
      thickness={num(p.thickness) ?? 8}
    />
  );
}

export function Gauge(p: HostProps) {
  return (
    <NativeGauge
      value={num(p.value)}
      min={num(p.min) ?? 0}
      max={num(p.max) ?? 100}
      label={p.label != null ? String(p.label) : undefined}
      sublabel={p.sublabel != null ? String(p.sublabel) : undefined}
      color={toneVar(str(p.tone), 'var(--accent, currentColor)')}
    />
  );
}

export function Sparkline(p: HostProps) {
  const values = Array.isArray(p.values) ? (p.values as number[]).filter((v) => Number.isFinite(v)) : [];
  const color = toneVar(str(p.tone), 'var(--accent, currentColor)');
  const min = num(p.min);
  const max = num(p.max);
  const domain: [number, number] | undefined = min != null && max != null ? [min, max] : undefined;
  return (
    <NativeSparkline
      values={values}
      width="100%"
      height={24}
      color={color}
      domain={domain}
    />
  );
}

// An app supplies the marks, so their count and text length are capped.
const MAX_SLIDER_MARKS = 8;
const MAX_MARK_TEXT = 48;

function toSliderMarks(raw: unknown): SliderMark[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const marks: SliderMark[] = [];
  for (const m of (raw as Array<Record<string, unknown>>).slice(0, MAX_SLIDER_MARKS)) {
    const value = num(m?.value);
    const label = str(m?.label);
    if (value === undefined || label === undefined) continue;
    marks.push({
      value, label: label.slice(0, MAX_MARK_TEXT), detail: str(m.detail)?.slice(0, MAX_MARK_TEXT),
      color: m.tone ? toneVar(str(m.tone), '') || undefined : undefined,
      side: m.side === 'above' ? 'above' : 'below',
      large: m.large === true,
    });
  }
  return marks;
}

export function Slider(p: HostProps) {
  const emit = (key: 'input' | 'change', value: number) => p.__events?.[key]?.(value);
  // The worker's `value` round-trips through the MessagePort, so a controlled
  // thumb lags the finger; the drag's own value drives it until the worker
  // echoes that value back, or the control goes away under it.
  const [live, setLive] = useState<number | null>(null);
  const incoming = num(p.value) ?? 0;
  useEffect(() => {
    if (live !== null && (live === incoming || p.disabled)) setLive(null);
  }, [live, incoming, p.disabled]);
  const rawFill = p.trackFill;
  const trackFill: boolean | number | undefined =
    typeof rawFill === 'number' ? rawFill : (rawFill != null ? !!rawFill : undefined);
  const sliderTone = str(p.tone);
  // An unknown tone resolves to '' so a typo leaves the slider as it was.
  const sliderFill = sliderTone ? toneVar(sliderTone, '') : '';
  const thumbIconName = str(p.thumbIcon);
  const ThumbIcon = thumbIconName ? ICON_TABLE[thumbIconName.toLowerCase()] : undefined;
  const sliderMarks = toSliderMarks(p.marks);
  const rawOrientation = str(p.orientation);
  const orientation: 'inline' | 'stacked' | 'bare' | undefined =
    rawOrientation === 'inline' || rawOrientation === 'stacked' || rawOrientation === 'bare'
      ? rawOrientation : undefined;
  return (
    <NativeSlider
      label={str(p.label) ?? ''}
      value={live ?? incoming}
      min={num(p.min) ?? 0}
      max={num(p.max) ?? 100}
      step={num(p.step)}
      disabled={!!p.disabled}
      trackFill={trackFill}
      orientation={orientation}
      fillColor={sliderFill || undefined}
      thumbInk={thumbInkVar(sliderTone)}
      marks={sliderMarks}
      thumbNode={ThumbIcon ? <ThumbIcon size={14} color="currentColor" aria-hidden="true" /> : undefined}
      onChange={(v, commit) => {
        setLive(v);
        emit(commit ? 'change' : 'input', v);
      }}
      onCommit={(v) => { setLive(v); emit('change', v); }}
    />
  );
}

export function Stepper(p: HostProps) {
  return (
    <NativeStepper
      value={num(p.value) ?? 0}
      step={num(p.step) ?? 1}
      min={num(p.min)}
      max={num(p.max)}
      disabled={!!p.disabled}
      onChange={(v) => p.__events?.change?.(v)}
    />
  );
}

function sdkToneToNative(sdkTone: unknown, variant: unknown): ButtonTone {
  const t = str(sdkTone) ?? '';
  const v = str(variant) ?? 'soft';
  if (v === 'ghost') return 'ghost';
  if (t === 'bad') return v === 'solid' ? 'danger-solid' : 'danger';
  if (t === 'accent' && v === 'solid') return 'accent';
  if (v === 'solid') return 'accent';
  return 'neutral';
}

export function Button(p: HostProps) {
  const disabled = !!p.disabled;
  const label = str(p.label);
  const nativeTone = sdkToneToNative(p.tone, p.variant);
  const size = (str(p.size) ?? 'md') as 'sm' | 'md' | 'lg';
  const iconName = str(p.icon);
  const IconEl = iconName ? ICON_TABLE[iconName.toLowerCase()] : undefined;
  const iconNode: ReactNode = IconEl ? <IconEl size={size === 'sm' ? 12 : 16} aria-hidden="true" /> : undefined;
  // `href` opens in the system browser on press; the worker still gets its
  // press event so it can record the tap. Non-https values are ignored.
  const href = isExternalHttpsUrl(p.href) ? p.href : undefined;
  const appId = useContext(SdkAppIdContext);
  const lp = useLongPress({
    onLongPress: p.__events?.longpress ? () => p.__events?.longpress?.() : undefined,
    onPress: () => {
      p.__events?.press?.();
      if (href) void openExternalUrl(href, appId);
    },
    disabled,
  });
  return (
    <NativeButton
      tone={nativeTone}
      size={size}
      disabled={disabled}
      icon={iconNode}
      aria-label={label ?? undefined}
      onPointerDown={lp.onPointerDown}
      onPointerUp={lp.onPointerUp}
      onPointerLeave={lp.onPointerLeave}
      onPointerCancel={lp.onPointerCancel}
      onClick={lp.onClick}
    >
      {p.children ?? (label != null ? label : null)}
    </NativeButton>
  );
}

// The worker can't reach the clipboard, so `value` crosses as a prop and the host
// performs the write. The hover tooltip (native Button `title`) flips to a copied
// confirmation and reverts after a beat.
export function CopyButton(p: HostProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const resetRef = useRef<number | null>(null);
  useEffect(() => () => { if (resetRef.current) window.clearTimeout(resetRef.current); }, []);
  const value = str(p.value) ?? '';
  const size: 'sm' | 'md' = str(p.size) === 'md' ? 'md' : 'sm';
  const label = copied ? t('sdk.copybutton.copied') : t('sdk.copybutton.copy');
  // Confirm only once the write resolves: the panel WebView served over plain
  // HTTP has no async clipboard (navigator.clipboard is undefined) and a write
  // can be denied - a false "Copied" in either case would lie.
  const onCopy = async () => {
    const clip = navigator.clipboard;
    if (!value || !clip) return;
    try {
      await clip.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    if (resetRef.current) window.clearTimeout(resetRef.current);
    resetRef.current = window.setTimeout(() => setCopied(false), 1600);
  };
  const Glyph = copied ? Check : Copy;
  return (
    <NativeButton
      tone="ghost"
      size={size}
      title={label}
      aria-label={label}
      disabled={!value || !navigator.clipboard}
      icon={<Glyph size={size === 'sm' ? 14 : 16} aria-hidden="true" />}
      onClick={onCopy}
    />
  );
}

// Only these schemes load - never a bare http: or javascript: URL from a worker.
const SAFE_IMG = /^(https:|data:image\/|blob:)/i;
// The app's own bundled assets are the one same-origin source an image may
// use; an <img> cannot carry the Bearer header that route wants, so the
// session token rides the query string, as the app icon's does.
const APP_ASSET_PREFIX = '/apps-api/installed/';
// A dot segment or a backslash (raw or encoded) would let the browser
// normalise the path onto another same-origin route with the token attached.
function isAppAsset(src: string): boolean {
  return src.startsWith(APP_ASSET_PREFIX)
    && !/\.\.|\\|%2e|%5c/i.test(src)
    && new URL(src, 'http://x').pathname.startsWith(APP_ASSET_PREFIX);
}
function appAssetSrc(src: string): string {
  const tok = getTokenSync();
  return tok ? `${src}${src.includes('?') ? '&' : '?'}token=${encodeURIComponent(tok)}` : src;
}

export function Image(p: HostProps) {
  let src = str(p.src);
  if (!src) return null;
  if (isAppAsset(src)) src = appAssetSrc(src);
  else if (!SAFE_IMG.test(src)) return null;
  const style: CSSProperties = {
    objectFit: (str(p.fit) ?? 'cover') as CSSProperties['objectFit'],
    width: num(p.width) ?? '100%', height: num(p.height),
    aspectRatio: p.aspect != null ? String(p.aspect) : undefined,
    borderRadius: num(p.radius) ?? 0,
    background: p.tone ? toneVar(str(p.tone)) : undefined,
    imageRendering: p.pixelated ? 'pixelated' : undefined,
    display: 'block', minWidth: 0,
  };
  return <img src={src} alt={str(p.alt) ?? ''} style={style} loading="lazy" referrerPolicy="no-referrer" draggable={false} />;
}

// Same-origin (/...) is allowed in addition to https/blob: the worker only ever
// points this at our own service media route; arbitrary http: is still rejected.
const SAFE_VIDEO = /^(https:|blob:|\/)/i;
export function Video(p: HostProps) {
  let src = str(p.src);
  if (!src || !SAFE_VIDEO.test(src)) return null;
  // A <video> GET can't carry the SPA's Authorization header, so a same-origin
  // media URL is authenticated with the desktop session's query token instead.
  if (src.startsWith('/')) {
    let tok: string | null = null;
    try { tok = localStorage.getItem('nexus_token'); } catch { tok = null; }
    if (tok) src += (src.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(tok);
  }
  const style: CSSProperties = {
    objectFit: (str(p.fit) ?? 'cover') as CSSProperties['objectFit'],
    width: num(p.width) ?? '100%', height: num(p.height),
    aspectRatio: p.aspect != null ? String(p.aspect) : undefined,
    borderRadius: num(p.radius) ?? 0,
    background: p.tone ? toneVar(str(p.tone)) : undefined,
    display: 'block', minWidth: 0,
  };
  return <video src={src} style={style} autoPlay loop={p.loop !== false} muted playsInline preload="auto" />;
}

// A sprite atlas crosses the boundary as a CSS `url()`, not an <img src>, so the
// scheme check is not enough on its own: a quote, backslash, or paren in the
// string could break out of the url() and inject a declaration. Require the
// scheme AND reject every character that could terminate the url() token.
const CSS_URL_UNSAFE = /["'()\\\s]/;
function safeAtlasUrl(src: string | undefined): string | undefined {
  if (!src || !SAFE_IMG.test(src) || CSS_URL_UNSAFE.test(src)) return undefined;
  return src;
}

/** A changed image source may paint blank until the browser decodes it; a sprite keeps its last image this long at most. */
const DECODE_HOLD_MS = 300;

// The last source this sprite can paint without a blank frame: a new source is decoded first.
function useDecodedSrc(src: string | undefined): string | undefined {
  const [ready, setReady] = useState(src);
  if (src && src !== ready && isRemembered(src)) {
    counters.imgHit += 1;
    touchDecoded(src);
    setReady(src);
  }
  // When the current hold began, so a source replaced faster than it decodes still gives up on time.
  const since = useRef<number | null>(null);
  useEffect(() => {
    if (!src || src === ready) {
      since.current = null;
      return;
    }
    if (since.current === null) since.current = Date.now();
    let live = true;
    const done = () => { if (live) setReady(src); };
    const t0 = diagBegin();
    counters.imgChg += 1;
    counters.imgNew += 1;
    const img = sheetImage(src);
    const decoded = () => { rememberDecoded(src, img); done(); };
    const tStart = performance.now();
    const timer = window.setTimeout(() => { counters.imgTimeout += 1; done(); }, Math.max(0, DECODE_HOLD_MS - (Date.now() - since.current)));
    if (typeof img.decode === 'function') {
      img.decode().then(
        () => { counters.decN += 1; counters.decMs += performance.now() - tStart; decoded(); },
        () => { counters.decFail += 1; done(); },
      );
    } else { img.onload = decoded; img.onerror = done; }
    diagEnd('img', t0);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [src, ready]);
  return src && !ready ? src : ready;
}


// Draws one atlas cell at device resolution. A CSS background would paint the whole atlas scaled up by the cell's zoom, which a
// WebView can spend its entire frame on; here only the cell's own source rectangle is ever sampled. The canvas is as many
// device pixels wide as it is shown, including any scale the page puts on the sprite (the panel fits a widget to its tile).
function SpriteCanvas({ src, cols, frame, w, h }: { src: string; cols: number; frame: number; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const img = sheetImage(src);
    const draw = () => {
      if (!img.naturalWidth) return;
      const shown = canvas.getBoundingClientRect().width;
      const scale = (w > 0 && shown > 0 ? shown / w : 1) * (window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(w * scale));
      const ch = Math.max(1, Math.round(h * scale));
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cw, ch);
      const r = cellSource(img.naturalWidth, cols, w, h, frame);
      ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, cw, ch);
    };
    if (img.complete) draw();
    else img.addEventListener('load', draw, { once: true });
    return () => img.removeEventListener('load', draw);
  }, [src, cols, frame, w, h]);
  return <canvas ref={ref} style={{ display: 'block', width: w, height: h, imageRendering: 'pixelated' }} />;
}

// Diagnostic candidate: each cell cropped once into its own small image, so a frame step swaps a cached image.
function CellImg({ src, cols, frame, w, h, pixelated }: { src: string; cols: number; frame: number; w: number; h: number; pixelated: boolean }) {
  const [, bump] = useState(0);
  const last = useRef<string | undefined>(undefined);
  const img = sheetImage(src);
  const key = cellKey(img, cols, frame, w, h);
  const hit = cachedCell(key);
  if (hit) last.current = hit;
  useEffect(() => {
    if (hit) return undefined;
    let live = true;
    void requestCell(img, cols, frame, w, h).then(() => { if (live) bump((n) => n + 1); });
    return () => { live = false; };
  }, [img, key, hit, cols, frame, w, h]);
  const url = hit ?? last.current;
  if (!url) return null;
  return <img src={url} alt="" draggable={false} style={{ display: 'block', width: w, height: h, maxWidth: 'none', imageRendering: pixelated ? 'pixelated' : undefined }} />;
}

// One atlas cell painted at its final size (a scale transform lets the compositor smooth it), scaled about its centre.
export const Sprite = timedRender('spr', 'nSpr', function Sprite(p: HostProps) {
  const first = useRef(safeAtlasUrl(str(p.src)));
  const live = safeAtlasUrl(str(p.src));
  const want = toggles.has('freezesrc') ? first.current : live;
  const decoded = useDecodedSrc(toggles.has('nodecode') ? undefined : want);
  const shown = toggles.has('nodecode') ? want : decoded;
  const cw = num(p.cw) ?? 32;
  const ch = num(p.ch) ?? 32;
  const cols = Math.max(1, Math.trunc(num(p.cols) ?? 1));
  const frame = Math.max(0, Math.trunc(num(p.frame) ?? 0));
  // While a new source decodes, the old one keeps the cell it was drawn with.
  const held = useRef({ cw, ch, cols, frame });
  if (shown === want) held.current = { cw, ch, cols, frame };
  if (!want || !shown) return null;
  // A sprite is placed by transform, so one that has not received a position
  // yet would paint at the layer's origin for a frame - a visible flash in the
  // top-left corner whenever the worker inserts a new sprite. Draw nothing
  // until it is positioned; an intentional (0,0) still passes, since those
  // arrive as real numbers.
  if (num(p.x) === undefined && num(p.y) === undefined) return null;
  const scale = num(p.scale) ?? 1;
  const g = held.current;
  const w = g.cw * scale;
  const h = g.ch * scale;
  const x = (num(p.x) ?? 0) - (w - g.cw) / 2;
  const y = (num(p.y) ?? 0) - (h - g.ch) / 2;
  const style: CSSProperties = {
    position: 'absolute', left: 0, top: 0,
    width: w, height: h,
    transform: `${toggles.has('noflat') ? `translate(${x}px, ${y}px)` : `translate3d(${x}px, ${y}px, 0)`}${p.flip ? ' scaleX(-1)' : ''}`,
    transformOrigin: 'center center',
    backgroundImage: toggles.has('nobg') ? undefined : `url("${shown}")`,
    backgroundSize: `${g.cols * w}px auto`,
    backgroundPosition: `${-(g.frame % g.cols) * w}px ${-Math.floor(g.frame / g.cols) * h}px`,
    backgroundRepeat: 'no-repeat',
    imageRendering: p.pixelated === false || toggles.has('nopixelated') ? undefined : 'pixelated',
    opacity: toggles.has('noopacity') ? undefined : num(p.opacity),
    zIndex: num(p.z),
    willChange: toggles.has('nowillchange') ? undefined : 'transform',
    pointerEvents: 'none',
  };
  if ((toggles.has('xfscale') || toggles.has('bgnative')) && scale !== 1) {
    const xh = num(p.x) ?? 0;
    const yh = num(p.y) ?? 0;
    style.width = g.cw;
    style.height = g.ch;
    style.transform = `translate3d(${xh}px, ${yh}px, 0)${toggles.has('bgnative') ? '' : ` scale(${scale})`}${p.flip ? ' scaleX(-1)' : ''}`;
    style.backgroundSize = `${g.cols * g.cw}px auto`;
    style.backgroundPosition = `${-(g.frame % g.cols) * g.cw}px ${-Math.floor(g.frame / g.cols) * g.ch}px`;
  }
  if (toggles.has('nosprite')) return null;
  if (toggles.has('nobig') || toggles.has('nosmall')) {
    const big = w * h > (window.innerWidth * window.innerHeight) / 4;
    if (toggles.has('nobig') ? big : !big) return null;
  }
  const role = p.alt ? 'img' : undefined;
  const bgPath = toggles.has('bgsprite') || toggles.has('bgnative') || toggles.has('xfscale') || p.pixelated === false;
  if (!bgPath) {
    const { backgroundImage, backgroundSize, backgroundPosition, backgroundRepeat, imageRendering, ...box } = style;
    void backgroundImage; void backgroundSize; void backgroundPosition; void backgroundRepeat; void imageRendering;
    return (
      <div style={box} role={role} aria-label={str(p.alt)}>
        {toggles.has('nobg') ? null : toggles.has('cellimg') ? <CellImg src={shown} cols={g.cols} frame={g.frame} w={w} h={h} pixelated /> : <SpriteCanvas src={shown} cols={g.cols} frame={g.frame} w={w} h={h} />}
      </div>
    );
  }
  return <div style={style} role={role} aria-label={str(p.alt)} />;
});

export function Scroll(p: HostProps) {
  const dir = str(p.direction) ?? 'vertical';
  const style: CSSProperties = {
    display: 'flex', flexDirection: dir === 'horizontal' ? 'row' : 'column',
    gap: num(p.gap), padding: num(p.padding),
    overflowX: dir === 'horizontal' || dir === 'both' ? 'auto' : 'hidden',
    overflowY: dir === 'vertical' || dir === 'both' ? 'auto' : 'hidden',
    // Never wider than the parent: a centred column gives its children their
    // fit-content width, which for a row of thumbs is the whole strip.
    flex: p.grow ? 1 : undefined, minWidth: 0, minHeight: 0, maxWidth: '100%',
  };
  return <div style={style}>{p.children}</div>;
}

export function Input(p: HostProps) {
  const rawAlign = str(p.align);
  const align: 'left' | 'center' | 'right' | undefined =
    rawAlign === 'center' ? 'center' : rawAlign === 'end' ? 'right' : rawAlign === 'start' ? 'left' : undefined;
  const rawType = str(p.type);
  const type: 'text' | 'number' | 'search' | 'password' =
    rawType === 'number' || rawType === 'search' || rawType === 'password' ? rawType : 'text';
  const rawSize = str(p.size);
  const size: 'sm' | 'md' = rawSize === 'sm' ? 'sm' : 'md';
  return (
    <NativeTextInput
      value={str(p.value) ?? ''}
      placeholder={str(p.placeholder)}
      type={type}
      disabled={!!p.disabled}
      maxLength={num(p.maxLength)}
      size={size}
      mono={!!p.mono}
      align={align}
      color={toneVar(str(p.tone), undefined)}
      onInput={(v) => p.__events?.input?.(v)}
      onSubmit={(v) => p.__events?.submit?.(v)}
      onBlur={(v) => p.__events?.blur?.(v)}
    />
  );
}

interface RawChartSeries { values: number[]; tone?: string; area?: boolean }
export function Chart(p: HostProps) {
  const rawSeries: RawChartSeries[] = Array.isArray(p.series)
    ? (p.series as RawChartSeries[]).filter((s) => Array.isArray(s?.values))
    : [];
  const series = rawSeries.map((s) => ({
    values: s.values,
    color: toneVar(s.tone ?? str(p.tone), 'var(--accent, currentColor)'),
    area: !!s.area,
  }));
  return (
    <NativeSeriesChart
      series={series}
      min={num(p.min)}
      max={num(p.max)}
      height={num(p.height) ?? 80}
      gridlines={!!p.gridlines}
    />
  );
}

export function Badge(p: HostProps) {
  const color = toneVar(str(p.tone), 'var(--text)');
  const Icn = ICON_TABLE[(str(p.icon) ?? '').toLowerCase()];
  const icon = Icn ? <Icn size={12} aria-hidden="true" /> : undefined;
  return <NativeBadge label={str(p.label) ?? ''} color={color} icon={icon} uppercase={false} />;
}

export function Spinner(p: HostProps) {
  return (
    <NativeSpinner
      size={num(p.size) ?? 20}
      color={toneVar(str(p.tone), 'var(--accent, #2563eb)')}
    />
  );
}
