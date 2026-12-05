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
import { lookupIcon, isKnownIcon, weatherIcon } from './icons';
import { FitLine } from '../../panel/widgets/common/FitLine';
import { StableDigits } from '../../panel/widgets/common/StableDigits';
import { DEV_TOOLS } from '../../lib/devTools';
import { AxisChart } from './AxisChart';
import { prefersReducedMotion } from './motion';
import { clampLines, clampNum, wantsAxisChart, glideMs, sliderFormatter, inputSanitizer, oneOf, SPARKLINE_HEIGHT, SPARKLINE_STROKE, SPARKLINE_SAMPLES } from './hostHelpers';
import { alignValue, justifyValue, weightValue, textToneVar, toneVar, thumbInkVar, cssSize, hexTone, inkOnHex } from './tokens';
import { useLongPress } from './useLongPress';
import { useTranslation } from '../../lib/i18n';
import hostLayout from './hostLayout.module.scss';
import { isExternalHttpsUrl, openExternalUrl } from './openExternal';
import { SdkAppIdContext } from '../appIdContext';
import { getTokenSync } from '../../api/auth';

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
  // A raw fill can be any lightness, so the text tokens inside it re-point at the ink that reads on it.
  const hex = hexTone(p.tone);
  if (hex) {
    const ink = inkOnHex(hex);
    const vars: Record<string, string> = { '--text': ink, '--text-dim': ink === '#000' ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.75)' };
    Object.assign(style, vars);
  }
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

let warnedFitChildren = false;
function warnFitChildrenOnce() {
  if (warnedFitChildren || !DEV_TOOLS) return;
  warnedFitChildren = true;
  console.warn('[nexus-sdk] Text `fit` only works with `value`, not children. It is ignored here.');
}

export function Text(p: HostProps) {
  const appId = useContext(SdkAppIdContext);
  const ls = num(p.letterSpacing);
  const lines = clampLines(p.maxLines);
  const clamped = lines !== undefined && lines > 1;
  const oneLine = !!p.truncate || lines === 1;
  // A link run opens through the system browser like Button `href`: https only, nothing else is a link.
  const href = isExternalHttpsUrl(p.href) ? p.href : undefined;
  const style: CSSProperties = {
    color: textToneVar(str(p.tone) ?? (href ? 'accent' : undefined), 'var(--text, currentColor)'),
    fontSize: cssSize(p.size as number | string | undefined),
    fontWeight: weightValue(str(p.weight)),
    textAlign: TEXT_ALIGN[str(p.align) ?? ''],
    textTransform: str(p.transform) as CSSProperties['textTransform'],
    fontFamily: p.mono ? 'ui-monospace, monospace' : undefined,
    opacity: num(p.opacity),
    letterSpacing: ls != null ? `${ls}em` : undefined,
    lineHeight: num(p.lineHeight),
    // Lexend has no tabular-figures feature, so this alone does nothing for it; the `value` form
    // adds fixed-width digit cells below. It still serves a font that does ship the feature.
    fontVariantNumeric: p.tabular ? 'tabular-nums' : undefined,
    whiteSpace: oneLine ? 'nowrap' : undefined,
    overflow: oneLine || clamped ? 'hidden' : undefined,
    textOverflow: oneLine ? 'ellipsis' : undefined,
    ...(clamped ? { display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical' } : {}),
    ...(href ? { textDecoration: 'underline', cursor: 'pointer' } : {}),
  };
  const raw: ReactNode = p.value != null ? String(p.value) : p.children;
  // One line scaled down to its box instead of wrapping. The host sees children as
  // elements, never as text, so only the `value` form can be measured. A wrapped run
  // (`maxLines` above one) wins over `fit`; digit cells, a link and `copyable` are ignored with it.
  if (p.fit && p.value != null && !clamped) {
    return <FitLine text={String(p.value)} style={style} align={str(p.align) === 'center' ? 'center' : 'start'} />;
  }
  if (p.fit && p.value == null) warnFitChildrenOnce();
  // Digit cells (the clock's StableDigits) only for the `value` form: a monospace or selectable
  // run needs no cells, and they would add break points inside a copyable string.
  const content: ReactNode = p.tabular && p.value != null && !p.mono && !p.copyable
    ? <StableDigits text={String(p.value)} />
    : raw;
  const open = () => { if (href) void openExternalUrl(href, appId); };
  // Selection/copy is disabled globally two ways: the desktop app root
  // (global.scss `body`, opt back in with `.selectable`) and the panel
  // (tokens.scss `.panel-root` + usePanelTextSelectionGuard, opt in with the
  // data attribute). Stamp both so a copyable value works on either surface.
  return (
    <span
      style={style}
      className={p.copyable ? 'selectable' : undefined}
      data-panel-allow-text-selection={p.copyable ? 'true' : undefined}
      role={href ? 'link' : undefined}
      tabIndex={href ? 0 : undefined}
      onClick={href ? open : undefined}
      onKeyDown={href ? (e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } } : undefined}
    >
      {content}
    </span>
  );
}

export function Icon(p: HostProps) {
  // A weather code wins over a name: the host owns the code-to-glyph table.
  const code = num(p.weatherCode);
  const Icn = code !== undefined ? weatherIcon(code, p.night) : lookupIcon(p.name);
  if (!Icn) return null;
  // Only a dev-tools build resolves an unknown name to a glyph; it is tinted so it reads as a mistake.
  const unknown = code === undefined && !isKnownIcon(p.name);
  return (
    <Icn
      size={num(p.size) ?? 18}
      color={unknown ? toneVar('warn') : toneVar(str(p.tone), 'currentColor')}
      aria-hidden="true"
      data-unknown-icon={unknown ? 'true' : undefined}
    />
  );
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
      <UsageBar value={fill} color={color} smooth={p.smooth !== false} />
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
      smooth={p.smooth === true}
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
      smooth={p.smooth === true}
    >
      {p.children}
    </NativeRing>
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
      smooth={p.smooth === true}
    />
  );
}

export function Sparkline(p: HostProps) {
  const values = Array.isArray(p.values) ? (p.values as number[]).filter((v) => Number.isFinite(v)) : [];
  const color = toneVar(str(p.tone), 'var(--accent, currentColor)');
  const min = num(p.min);
  const max = num(p.max);
  const domain: [number, number] | undefined = min != null && max != null ? [min, max] : undefined;
  const rawCount = num(p.sampleCount);
  const sampleCount = rawCount !== undefined && rawCount >= SPARKLINE_SAMPLES.min ? Math.min(SPARKLINE_SAMPLES.max, Math.trunc(rawCount)) : undefined;
  return (
    <NativeSparkline
      values={values}
      width="100%"
      height={clampNum(p.height, SPARKLINE_HEIGHT.min, SPARKLINE_HEIGHT.max, SPARKLINE_HEIGHT.fallback)}
      color={color}
      domain={domain}
      showFill={p.fill !== false}
      strokeWidth={clampNum(p.strokeWidth, SPARKLINE_STROKE.min, SPARKLINE_STROKE.max, SPARKLINE_STROKE.fallback)}
      sampleCount={sampleCount}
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
  const ThumbIcon = lookupIcon(thumbIconName);
  const sliderMarks = toSliderMarks(p.marks);
  const rawBand = Array.isArray(p.band) ? p.band : undefined;
  const band: readonly [number, number] | undefined =
    rawBand && num(rawBand[0]) !== undefined && num(rawBand[1]) !== undefined ? [rawBand[0] as number, rawBand[1] as number] : undefined;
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
      info={str(p.info)}
      editable={!!p.editable}
      showRange={!!p.showRange}
      zeroMarker={!!p.zeroMarker}
      marker={num(p.marker)}
      band={band}
      fillCap={num(p.fillCap)}
      formatValue={sliderFormatter(p.format, p.unit)}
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
      label={str(p.label)}
      orientation={oneOf(p.orientation, ['vertical', 'horizontal'] as const)}
      pad={p.pad !== false}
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
  const IconEl = lookupIcon(iconName);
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
      pill={!!p.pill}
      loading={!!p.loading}
      status={oneOf(p.status, ['online', 'offline'] as const)}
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

/** An https, data:image, blob or app-asset URL ready to load, or undefined for anything else. */
export function safeImageSrc(raw: unknown): string | undefined {
  const src = str(raw);
  if (!src) return undefined;
  if (isAppAsset(src)) return appAssetSrc(src);
  return SAFE_IMG.test(src) ? src : undefined;
}

export function Image(p: HostProps) {
  const src = safeImageSrc(p.src);
  if (!src) return null;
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
    // window.Image: this module's own Image component shadows the DOM constructor.
    const img = new window.Image();
    img.src = src;
    const timer = window.setTimeout(done, Math.max(0, DECODE_HOLD_MS - (Date.now() - since.current)));
    if (typeof img.decode === 'function') img.decode().then(done, done);
    else img.onload = img.onerror = done;
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [src, ready]);
  return src && !ready ? src : ready;
}

// One atlas cell painted at its final size (a scale transform lets the compositor smooth it), scaled about its centre.
export function Sprite(p: HostProps) {
  const want = safeAtlasUrl(str(p.src));
  const shown = useDecodedSrc(want);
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
  const glide = prefersReducedMotion() ? undefined : glideMs(p.glide);
  const g = held.current;
  const w = g.cw * scale;
  const h = g.ch * scale;
  const x = (num(p.x) ?? 0) - (w - g.cw) / 2;
  const y = (num(p.y) ?? 0) - (h - g.ch) / 2;
  const style: CSSProperties = {
    position: 'absolute', left: 0, top: 0,
    width: w, height: h,
    transform: `translate3d(${x}px, ${y}px, 0)${p.flip ? ' scaleX(-1)' : ''}`,
    transformOrigin: 'center center',
    backgroundImage: `url("${shown}")`,
    backgroundSize: `${g.cols * w}px auto`,
    backgroundPosition: `${-(g.frame % g.cols) * w}px ${-Math.floor(g.frame / g.cols) * h}px`,
    backgroundRepeat: 'no-repeat',
    imageRendering: p.pixelated === false ? undefined : 'pixelated',
    opacity: num(p.opacity),
    zIndex: num(p.z),
    willChange: 'transform',
    pointerEvents: 'none',
    // Opt-in: eases a coarse position tick into smooth motion at display rate.
    ...(glide ? { transition: `transform ${glide}ms linear` } : {}),
  };
  return <div style={style} role={p.alt ? 'img' : undefined} aria-label={str(p.alt)} />;
}

const SCROLL_OWNER_ATTR = 'data-scroll-owner';
const scrollOwnerCounts = new WeakMap<HTMLElement, number>();

/** The wrapper between a vertical scroll and the nearest vertical scroll above it, or null when there is none or the scroll is a direct child. */
function scrollOwnerWrapper(el: HTMLElement): HTMLElement | null {
  let wrapper: HTMLElement = el;
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (up.classList.contains(hostLayout.scrollVertical)) return wrapper === el ? null : wrapper;
    wrapper = up;
  }
  return null;
}

function acquireScrollOwner(wrapper: HTMLElement): void {
  scrollOwnerCounts.set(wrapper, (scrollOwnerCounts.get(wrapper) ?? 0) + 1);
  wrapper.setAttribute(SCROLL_OWNER_ATTR, '');
}

function releaseScrollOwner(wrapper: HTMLElement): void {
  const left = (scrollOwnerCounts.get(wrapper) ?? 1) - 1;
  if (left > 0) {
    scrollOwnerCounts.set(wrapper, left);
    return;
  }
  scrollOwnerCounts.delete(wrapper);
  wrapper.removeAttribute(SCROLL_OWNER_ATTR);
}

interface TreeWatch { observer: MutationObserver; subs: Set<() => void> }
const treeWatches = new WeakMap<Node, TreeWatch>();

/** Calls `onChange` when the tree under `root` changes shape. One observer per root serves every scroll in it. */
function watchTree(root: Node, onChange: () => void): () => void {
  let watch = treeWatches.get(root);
  if (!watch) {
    const subs = new Set<() => void>();
    const observer = new MutationObserver(() => { for (const sub of [...subs]) sub(); });
    observer.observe(root, { childList: true, subtree: true });
    watch = { observer, subs };
    treeWatches.set(root, watch);
  }
  watch.subs.add(onChange);
  const own = watch;
  return () => {
    own.subs.delete(onChange);
    if (own.subs.size === 0) {
      own.observer.disconnect();
      treeWatches.delete(root);
    }
  };
}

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
  const ref = useRef<HTMLDivElement>(null);
  const vertical = dir !== 'horizontal';
  // A vertical scroll inside a wrapper (Stack, Frame, Section) of another vertical scroll scrolls its own content, so the
  // wrapper must stay free to shrink: mark it as the owner of that scroll, which the stylesheet leaves alone. Several
  // scrolls can share one wrapper, so the mark is counted, and it is worked out again whenever the tree around the
  // scroll changes (an outer scroll appearing, a wrapper being added or removed), not only when this one renders.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !vertical) return;
    let held: HTMLElement | null = null;
    const sync = () => {
      const next = scrollOwnerWrapper(el);
      if (next === held) return;
      if (held) releaseScrollOwner(held);
      held = next;
      if (held) acquireScrollOwner(held);
    };
    sync();
    const unwatch = watchTree(el.getRootNode(), sync);
    return () => {
      unwatch();
      if (held) releaseScrollOwner(held);
    };
  }, [vertical]);
  return <div ref={ref} className={vertical ? hostLayout.scrollVertical : undefined} style={style}>{p.children}</div>;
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
      invalid={!!p.invalid}
      sanitize={inputSanitizer(p.sanitize)}
      onFocus={() => p.__events?.focus?.()}
      onInput={(v) => p.__events?.input?.(v)}
      onSubmit={(v) => p.__events?.submit?.(v)}
      onBlur={(v) => p.__events?.blur?.(v)}
    />
  );
}

interface RawChartSeries { values: number[]; tone?: string; area?: boolean }
export function Chart(p: HostProps) {
  if (wantsAxisChart(p)) return <AxisChart {...p} />;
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
  const Icn = lookupIcon(p.icon);
  const icon = Icn ? <Icn size={12} aria-hidden="true" /> : undefined;
  const tip = p.tooltip && typeof p.tooltip === 'object' ? (p.tooltip as Record<string, unknown>) : undefined;
  const tipBody = str(tip?.body);
  const onPress = p.__events?.press;
  return (
    <NativeBadge
      label={str(p.label) ?? ''}
      color={color}
      icon={icon}
      iconPosition={p.iconPosition === 'end' ? 'end' : 'start'}
      // Native Badge caps by default; the SDK Badge never has, so it stays opt-in.
      uppercase={p.uppercase === true}
      filled={!!p.filled}
      compact={!!p.compact}
      size={p.size === 'small' ? 'small' : 'caption'}
      tooltip={tipBody ? { title: str(tip?.title), body: tipBody } : undefined}
      onClick={onPress ? () => onPress() : undefined}
    />
  );
}

export function Spinner(p: HostProps) {
  return (
    <NativeSpinner
      size={num(p.size) ?? 20}
      color={toneVar(str(p.tone), 'var(--accent, #2563eb)')}
    />
  );
}
