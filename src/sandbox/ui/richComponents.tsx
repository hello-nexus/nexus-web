// Blessed composite host components. These render the SAME pure presentational
// components the native widgets/pages use (WorldClockMap + city cards via
// ClockWorldView, the clock designs, the standard ViewHeader) - imported, not
// reimplemented - so an SDK page is pixel-identical to a native page with zero
// duplication. The worker places these (<WorldClock/>, <ViewHeader/>, <ClockFace/>)
// and supplies only serializable inputs; the host owns every pixel, keeping the
// visual-consistency guarantee and giving SDK pages the standard page chrome.

import type { CSSProperties, ReactNode } from 'react';
import { Children, useMemo, useRef, useState } from 'react';
import { safeImageSrc, type HostProps } from './components';
import { lookupIcon } from './icons';
import { toneVar } from './tokens';
import {
  AVATAR_SIZE, BRUSH_HEIGHT, BRUSH_INPUT_INTERVAL_MS, MAX_ACTIONS, MAX_BULLETS, MAX_PROMPT_LENGTH, MAX_ROWS, MAX_TEXT,
  clampNum, epochPair, infoRowTone, monthOf, monthStartOf, noticeLevel, oneOf, parseIsoDay, promptCharsetError,
  silhouettePoints, stringList, swatchColors, toIsoDay, toggleKey,
} from './hostHelpers';
import { useOptimisticValue } from './useOptimisticValue';
import { useDismissable } from './useDismissable';
import { SettingRow } from '../../components/common/SettingRow/SettingRow';
import { StatusRow } from '../../components/common/StatusRow/StatusRow';
import { Badge as NativeBadge } from '../../components/common/Badge/Badge';
import { MiniMonth } from '../../components/common/MiniMonth/MiniMonth';
import { TimelineBrush } from '../../components/common/TimelineBrush/TimelineBrush';
import { PromptModal } from '../../components/common/PromptModal/PromptModal';
import { Popover } from '../../components/common/Popover/Popover';
import { DatePicker } from '../../components/common/DatePicker/DatePicker';
import { useTileBounds } from '../../components/common/TileBounds/TileBounds';
import { EmojiPicker } from '../../panel/widgets/common/EmojiPicker';
import { TimezonePicker } from '../../panel/widgets/clock/TimezonePicker';
import { formatBrushEdgeLabels } from '../../panel/widgets/monitoring/page/metricHistoryHelpers';
import { hour12OptionFor } from '../../lib/units';
import { Select as NativeSelect } from '../../components/common/Select/Select';
import type { SelectOption } from '../../components/common/Select/Select';
import { ChipGroup as NativeChipGroup } from '../../components/common/ChipGroup/ChipGroup';
import type { ChipOption } from '../../components/common/ChipGroup/ChipGroup';
import { ViewHeader } from '../../components/common/ViewHeader/ViewHeader';
import type { TabDef } from '../../components/common/Tabs/Tabs';
import { Toggle } from '../../components/common/Toggle/Toggle';
import { Checkbox } from '../../components/common/Checkbox/Checkbox';
import { Avatar } from '../../components/common/Avatar/Avatar';
import { StatTile } from '../../components/common/StatTile/StatTile';
import { InfoList, InfoRow } from '../../components/common/InfoList/InfoList';
import { SpecList } from '../../components/common/SpecList/SpecList';
import { Pager } from '../../components/common/Pager/Pager';
import { ColorSlots } from '../../components/common/ColorSlots/ColorSlots';
import { InfoTooltip } from '../../components/common/InfoTooltip/InfoTooltip';
import { Notice } from '../../components/common/Notice/Notice';
import { Tabs } from '../../components/common/Tabs/Tabs';
import { Button } from '../../components/common/Button/Button';
import { HsvPicker } from '../../components/common/HsvPicker/HsvPicker';
import { useLongPress } from './useLongPress';
import { Card } from '../../components/common/Card/Card';
import { IconLabelButton } from '../../components/common/IconLabelButton/IconLabelButton';
import { EmptyState } from '../../components/common/EmptyState/EmptyState';
import { SettingsSection } from '../../components/common/SettingsSection/SettingsSection';
import { ClockWorldView } from '../../panel/widgets/clock/ClockWorldView';
import { CLOCK_DESIGNS } from '../../panel/widgets/clock/designs';
import { useUnitPrefs } from '../../hooks/useUiSettings';
import { DEV_TOOLS } from '../../lib/devTools';
import { MediaCropper } from '../../components/common/MediaCropper/MediaCropper';
import type { NormalizedCrop } from '../../components/common/MediaCropper/MediaCropper';
import { serializeCrop } from '../../components/common/MediaCropper/mediaCrop';
import { MediaGrid } from '../../panel/widgets/lighting/effecteditor/MediaGrid';
import type { MediaItem } from '../../api/mediaLibrary';
import { ConfirmModal } from '../../components/common/ConfirmModal/ConfirmModal';
import { CollapsibleSection } from '../../components/common/CollapsibleSection/CollapsibleSection';
import { HoverTooltip } from '../../components/common/HoverTooltip/HoverTooltip';
import { postServiceForm } from '../../api/service';
import { useTranslation } from '../../lib/i18n';
import { useMediaImportAllowlist } from '../mediaImportContext';

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
// Resolve a contract icon name to a node (same lucide table as <ui-icon>), so
// blessed components that take an icon get the identical glyph set.
function iconNode(name: unknown, size = 16): ReactNode | undefined {
  const I = lookupIcon(name);
  return I ? <I size={size} aria-hidden="true" /> : undefined;
}
const fill: CSSProperties = { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, alignItems: 'center', justifyContent: 'center' };

// The full day/night world clock page body (map + scrollable city cards).
// Self-ticks; the worker only supplies an optional tz to highlight.
export function WorldClock(p: HostProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <ClockWorldView highlightTz={str(p.highlightTz)} />
    </div>
  );
}

// A tab list from the worker, narrowed to the native tab shape. Shared by the page
// header and the in-tile `ui-tabs` strip so both read the same fields.
function toTabDefs(raw: unknown): TabDef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const tabs = (raw as Array<Record<string, unknown>>)
    .filter((t) => typeof t?.key === 'string')
    .map((t): TabDef => ({
      key: String(t.key),
      label: String(t.label ?? t.key),
      disabled: !!t.disabled,
      icon: iconNode(t.icon),
      tooltip: str(t.tooltip),
      ariaLabel: str(t.ariaLabel),
    }));
  return tabs.length ? tabs : undefined;
}

// Standard page header (title shown in the top bar; this renders the tab strip).
// Gives SDK pages the same chrome + tabs native pages get.
export function ViewHeaderHost(p: HostProps) {
  return (
    <ViewHeader
      title={str(p.title) ?? ''}
      tabs={toTabDefs(p.tabs)}
      activeTab={str(p.activeTab)}
      onTabChange={(k) => p.__events?.change?.(k)}
    />
  );
}

// A standalone tab strip for switching inside a tile (the native Tabs; it scrolls
// with arrows when narrow). Not a page header: that is `ui-viewheader`.
export function TabsHost(p: HostProps) {
  const { t } = useTranslation();
  return (
    <Tabs
      tabs={toTabDefs(p.tabs) ?? []}
      activeKey={str(p.value) ?? ''}
      fullWidth={!!p.fullWidth}
      ariaLabel={str(p.ariaLabel) ?? t('sdk.tabs.label')}
      onChange={(k) => p.__events?.change?.(k)}
    />
  );
}

export function ClockFace(p: HostProps) {
  const { dateFormat } = useUnitPrefs();
  const ms = num(p.nowMs);
  if (ms === undefined) return null;
  const entry = CLOCK_DESIGNS[str(p.design) ?? 'digital'] ?? CLOCK_DESIGNS['digital'];
  const Design = entry.component;
  return (
    <div style={fill}>
      <Design
        now={new Date(ms)}
        tz={str(p.tz)}
        showSeconds={!!p.showSeconds}
        showDate={p.showDate !== false}
        showTimezone={!!p.showTimezone}
        dateFormat={dateFormat}
        size={str(p.size) ?? '4x2'}
        hour12={!!p.hour12}
        useAccentColor={!!p.useAccentColor}
        layout={str(p.layout) === 'stacked' && entry.stackable ? 'stacked' : 'horizontal'}
      />
    </div>
  );
}

// A boolean switch - the native Toggle. The worker sends `value`; the host
// fires `change` with the next boolean. A `label` is drawn beside the switch
// names it; it is drawn beside the switch only with `showLabel`, so an app
// written when the label was aria-only looks the same.
export function ToggleHost(p: HostProps) {
  const label = str(p.label);
  const toggle = (
    <Toggle
      checked={!!p.value}
      disabled={!!p.disabled}
      ariaLabel={label}
      mixed={!!p.mixed}
      size={p.size === 'sm' ? 'sm' : 'md'}
      onChange={(b) => p.__events?.change?.(b)}
    />
  );
  if (!label || !p.showLabel) return toggle;
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, cursor: p.disabled ? 'default' : 'pointer' }}>
      <span style={{ minWidth: 0, color: 'var(--text, currentColor)', opacity: p.disabled ? 0.5 : undefined }}>{label}</span>
      {toggle}
    </label>
  );
}

// A labelled tick box (the native Checkbox). `label` is its visible and accessible name.
export function CheckboxHost(p: HostProps) {
  return (
    <Checkbox
      checked={!!p.value}
      disabled={!!p.disabled}
      label={str(p.label) ?? ''}
      onChange={(b) => p.__events?.change?.(b)}
    />
  );
}

// A segmented switcher - a row of the native IconLabelButton (the same pill the
// clock design picker uses). `options` is [{ key, label?, icon? }].
export function Segmented(p: HostProps) {
  const opts = Array.isArray(p.options)
    ? (p.options as Array<{ key?: unknown; label?: unknown; icon?: unknown }>)
    : [];
  const active = str(p.value);
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
      {opts.filter((o) => typeof o?.key === 'string').map((o) => {
        const key = String(o.key);
        return (
          <IconLabelButton
            key={key}
            active={key === active}
            disabled={!!p.disabled}
            icon={iconNode(o.icon)}
            label={o.label != null ? String(o.label) : undefined}
            onPress={() => p.__events?.change?.(key)}
          />
        );
      })}
    </div>
  );
}

// One select option from the worker: a choice, or a divider / header row. An icon crosses as a name.
function toSelectOptions(raw: unknown): SelectOption[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectOption[] = [];
  (raw as Array<Record<string, unknown>>).forEach((o, i) => {
    if (o?.divider === true) out.push({ value: `__divider-${i}`, label: '', divider: true });
    else if (o?.header === true) out.push({ value: `__header-${i}`, label: String(o.label ?? ''), header: true });
    else if (typeof o?.value === 'string') {
      out.push({
        value: o.value,
        label: String(o.label ?? o.value),
        disabled: o.disabled === true ? true : undefined,
        icon: iconNode(o.icon, 14),
        description: str(o.description),
      });
    }
  });
  return out;
}

// The native themed dropdown (Select, portaled to <body>). The worker passes a
// flat `options` array of { value, label } objects; the host fires `change` with
// the chosen value string.
export function SelectHost(p: HostProps) {
  return (
    <NativeSelect
      value={str(p.value) ?? ''}
      options={toSelectOptions(p.options)}
      placeholder={str(p.placeholder)}
      disabled={!!p.disabled}
      accentValue={!!p.accentValue}
      triggerIconOnly={!!p.triggerIconOnly}
      ariaLabel={str(p.ariaLabel)}
      onChange={(v) => p.__events?.change?.(v)}
    />
  );
}

// The native chip row (ChipGroup). The worker passes `options` as [{ key, label }]
// and the active `value` key; the host fires `change` with the chosen key. With
// `multiple`, `value` is a key list and `change` carries the new list, in option order.
// `multiple` keeps its own selection until the worker echoes a different one (or the ack window passes, for a refusal): the value round-trips
// the MessagePort, so a second tap inside that window would otherwise start from the stale list.
function ChipGroupMulti({ common, incoming, onChange }: {
  common: { options: ChipOption[]; wrap: boolean; fullWidth: boolean; ariaLabel: string | undefined };
  incoming: string[];
  onChange: ((...args: unknown[]) => void) | undefined;
}) {
  const [current, setCurrent] = useOptimisticValue(incoming, (list) => list.join('\u0000'));
  return (
    <NativeChipGroup
      {...common}
      multiSelect
      activeKeys={new Set(current)}
      onToggleKey={(key) => {
        const next = toggleKey(common.options.map((o) => o.key), current, key);
        setCurrent(next);
        onChange?.(next);
      }}
    />
  );
}

export function ChipGroupHost(p: HostProps) {
  const rawOptions = Array.isArray(p.options)
    ? (p.options as Array<Record<string, unknown>>)
    : [];
  const options: ChipOption[] = rawOptions
    .filter((o) => typeof o?.key === 'string')
    .map((o) => ({
      key: String(o.key),
      label: String(o.label ?? o.key),
      disabled: o.disabled === true ? true : undefined,
      tooltip: str(o.tooltip),
      ariaLabel: str(o.ariaLabel),
    }))
    .map((o) => (p.disabled ? { ...o, disabled: true } : o));
  const common = {
    options,
    wrap: !!p.wrap,
    fullWidth: !!p.fullWidth,
    ariaLabel: str(p.ariaLabel),
  };
  if (p.multiple) {
    return <ChipGroupMulti common={common} incoming={stringList(p.value, MAX_ROWS)} onChange={p.__events?.change} />;
  }
  return (
    <NativeChipGroup
      {...common}
      activeKey={str(p.value) ?? ''}
      onChange={(key) => p.__events?.change?.(key)}
    />
  );
}

// The native free-form HSV colour picker (SV square + hue strip + hex field) -
// the same control lighting uses, rendered identically. `value` is a hex string;
// the host fires `preview` continuously during a drag and `change` once on commit.
export function ColorHost(p: HostProps) {
  return (
    <HsvPicker
      value={str(p.value) ?? '#000000'}
      onPreview={(hex) => p.__events?.preview?.(hex)}
      onCommit={(hex) => p.__events?.change?.(hex)}
    />
  );
}

// A standard Card surface; holds children, optional title/subtitle chrome, and
// is pressable (fires `press`, or `longpress` on a held press) when `interactive`.
// Card only forwards onClick, so the long-press pointer handlers ride a
// layout-neutral display:contents wrapper that the inner card bubbles through.
export function CardHost(p: HostProps) {
  const interactive = !!p.interactive;
  const lp = useLongPress({
    onLongPress: interactive && p.__events?.longpress ? () => p.__events?.longpress?.() : undefined,
    onPress: interactive ? () => p.__events?.press?.() : undefined,
  });
  return (
    <div
      style={{ display: 'contents' }}
      onPointerDown={lp.onPointerDown} onPointerUp={lp.onPointerUp}
      onPointerLeave={lp.onPointerLeave} onPointerCancel={lp.onPointerCancel}
    >
      <Card
        title={str(p.title)}
        subtitle={str(p.subtitle)}
        icon={iconNode(p.icon, 16)}
        compact={!!p.compact}
        selected={!!p.selected}
        pressed={interactive && p.pressed != null ? !!p.pressed : undefined}
        truncateSubtitle={!!p.truncateSubtitle}
        fillHeight={!!p.fillHeight}
        interactive={interactive}
        onClick={interactive ? lp.onClick : undefined}
      >
        {p.children}
      </Card>
    </div>
  );
}

// The native empty state - icon + title + hint, with an optional action button
// (`actionLabel`, fires `press`) and the `hero` page-intro look.
export function EmptyHost(p: HostProps) {
  const actionLabel = str(p.actionLabel);
  return (
    <EmptyState
      title={str(p.title) ?? ''}
      hint={str(p.hint)}
      icon={iconNode(p.icon, 28)}
      compact={!!p.compact}
      hero={!!p.hero}
      action={actionLabel ? <Button size="sm" tone="neutral" onClick={() => p.__events?.press?.()}>{actionLabel}</Button> : undefined}
    />
  );
}

// Presentational stat: a boxed value over a label (the native StatTile).
export function StatHost(p: HostProps) {
  return (
    <StatTile
      label={str(p.label) ?? ''}
      value={p.value != null ? String(p.value) : ''}
      valueColor={p.tone ? toneVar(str(p.tone), '') || undefined : undefined}
    />
  );
}

// Label / value rows from a data array (one message, not a remote node per row).
// `list` is the bordered InfoList; `zebra` is the SpecList, whose long values wrap.
export function InfoRowsHost(p: HostProps) {
  const rows = (Array.isArray(p.rows) ? (p.rows as Array<Record<string, unknown>>) : [])
    .slice(0, MAX_ROWS)
    .filter((r) => r != null && typeof r === 'object' && (r.label != null || r.value != null));
  if (p.variant === 'zebra') {
    return <SpecList rows={rows.map((r, i) => ({ key: String(i), label: String(r.label ?? ''), value: String(r.value ?? '') }))} />;
  }
  return (
    <InfoList>
      {rows.map((r, i) => <InfoRow key={i} label={String(r.label ?? '')} value={String(r.value ?? '')} tone={infoRowTone(r.tone)} />)}
    </InfoList>
  );
}

// Previous / "Page N of M" / Next (the native Pager); renders nothing for one page.
export function PagerHost(p: HostProps) {
  const count = Math.max(0, Math.trunc(num(p.pageCount) ?? 0));
  const page = Math.min(Math.max(0, Math.trunc(num(p.page) ?? 0)), Math.max(0, count - 1));
  return <Pager page={page} pageCount={count} onPageChange={(n) => p.__events?.change?.(n)} />;
}

// A row of colour swatches that picks a slot (the native ColorSlots). The slot's
// accessible name is a host string, since a function cannot cross the boundary.
export function SwatchesHost(p: HostProps) {
  const { t } = useTranslation();
  const index = num(p.activeIndex);
  return (
    <ColorSlots
      colors={swatchColors(p.colors)}
      activeIndex={index !== undefined ? Math.trunc(index) : -1}
      slotLabel={(i) => t('sdk.swatches.slot', { n: String(i + 1) })}
      ariaLabel={str(p.ariaLabel)}
      onSelect={(i) => p.__events?.change?.(i)}
    />
  );
}

// The small info affordance (the native InfoTooltip): hover, focus or tap shows `message`.
export function InfoTipHost(p: HostProps) {
  return (
    <InfoTooltip
      message={str(p.message) ?? ''}
      side={oneOf(p.side, ['top', 'bottom', 'left', 'right'] as const)}
      tone={oneOf(p.tone, ['warning', 'critical'] as const)}
    />
  );
}

// The inline notice block (the native Notice). Children are the message; `actions`
// are small buttons that fire `action` with their key; `dismissible` adds a close
// button that fires `dismiss`.
export function NoticeHost(p: HostProps) {
  const { t } = useTranslation();
  const actions = (Array.isArray(p.actions) ? (p.actions as Array<Record<string, unknown>>) : [])
    .filter((a) => typeof a?.key === 'string' && typeof a?.label === 'string')
    .slice(0, MAX_ACTIONS);
  return (
    <Notice
      tone={noticeLevel(p.tone)}
      role={oneOf(p.role, ['alert', 'status'] as const)}
      actions={actions.length ? actions.map((a) => (
        <Button key={String(a.key)} size="sm" tone="neutral" onClick={() => p.__events?.action?.(String(a.key))}>{String(a.label)}</Button>
      )) : undefined}
      onDismiss={p.dismissible ? () => p.__events?.dismiss?.() : undefined}
      dismissLabel={t('sdk.notice.dismiss')}
    >
      {p.children}
    </Notice>
  );
}

// A circular avatar (the native Avatar). `src` passes the same scheme check as `ui-image`;
// without a usable one it shows the name's initial.
export function AvatarHost(p: HostProps) {
  const size = num(p.size);
  return <Avatar untrusted name={str(p.name) ?? ''} src={safeImageSrc(p.src)} size={clampNum(size, AVATAR_SIZE.min, AVATAR_SIZE.max)} />;
}

export function Section(p: HostProps) {
  return (
    <SettingsSection
      title={str(p.title) ?? ''}
      fill={!!p.grow}
      flush={!!p.grow}
    >
      {p.children}
    </SettingsSection>
  );
}

// Host-mediated file pick + crop + upload. The worker declares the target route
// via `uploadPath`; the host validates it against the app's mediaImport capability
// allowlist before opening the file picker or touching the network. The upload
// uses postServiceForm, which fails closed over the relay tunnel (LAN/desktop only).
export function MediaImportHost(p: HostProps) {
  const { t } = useTranslation();
  const allowlist = useMediaImportAllowlist();
  const uploadPath = str(p.uploadPath);
  const allowed = !!uploadPath && allowlist.includes(uploadPath);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cropState, setCropState] = useState<{ src: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'cropping' | 'uploading'>('idle');

  const label = str(p.label) ?? t('sdk.mediaimport.choose');
  const accept = str(p.accept) ?? 'video/*';

  const aspectRaw = p.aspectRatio;
  let aspect: number | undefined;
  if (typeof aspectRaw === 'number' && Number.isFinite(aspectRaw) && aspectRaw > 0) {
    aspect = aspectRaw;
  } else if (typeof aspectRaw === 'string' && aspectRaw.includes(':')) {
    const [aw, ah] = aspectRaw.split(':').map(Number);
    if (aw && ah) aspect = aw / ah;
  }

  const doUpload = async (file: File, src: string | null, crop: NormalizedCrop) => {
    if (!uploadPath) return;
    setPhase('uploading');
    setBusy(true);
    if (src) URL.revokeObjectURL(src);
    p.__events?.progress?.(0.5);

    const form = new FormData();
    form.append('file', file, file.name);
    form.append('crop', serializeCrop(crop));
    const tw = num(p.targetWidth);
    const th = num(p.targetHeight);
    if (tw) form.append('targetWidth', String(tw));
    if (th) form.append('targetHeight', String(th));

    try {
      const result = await postServiceForm<unknown>(uploadPath, form);
      if (result === null) {
        p.__events?.error?.(t('sdk.mediaimport.errorNetwork'));
        return;
      }
      p.__events?.progress?.(1);
      p.__events?.complete?.(result);
    } finally {
      setBusy(false);
      setPhase('idle');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    p.__events?.progress?.(0.1);
    if (aspect !== undefined) {
      const src = URL.createObjectURL(file);
      setCropState({ src, file });
      setPhase('cropping');
    } else {
      // No aspect ratio: skip the cropper and upload with a full-frame crop.
      void doUpload(file, null, { x: 0, y: 0, w: 1, h: 1 });
    }
  };

  // MediaCropper.onConfirm is typed `() => void`; call doUpload via void so the
  // returned Promise is intentionally discarded - the finally block in doUpload
  // always resets busy/phase regardless of outcome.
  const handleCropConfirm = (crop: NormalizedCrop) => {
    if (!cropState) return;
    const { file, src } = cropState;
    setCropState(null);
    void doUpload(file, src, crop);
  };

  const handleCropCancel = () => {
    if (cropState) URL.revokeObjectURL(cropState.src);
    setCropState(null);
    setPhase('idle');
    p.__events?.progress?.(0);
  };

  const buttonStyle: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    padding: '8px 12px', borderRadius: 10,
    border: '1px solid var(--border, rgba(255,255,255,0.12))',
    background: 'var(--surface, rgba(255,255,255,0.06))',
    color: allowed ? 'var(--text, currentColor)' : 'var(--text-faded, rgba(255,255,255,0.35))',
    opacity: (busy || !allowed) ? 0.5 : 1,
    cursor: (busy || !allowed) ? 'default' : 'pointer',
    font: 'inherit', fontWeight: 600, lineHeight: 1,
  };

  const statusText = phase === 'uploading' ? t('sdk.mediaimport.uploading')
    : phase === 'cropping' ? t('sdk.mediaimport.cropping')
    : null;

  return (
    <>
      {cropState && aspect !== undefined && (
        <MediaCropper
          src={cropState.src}
          kind={cropState.file.type.startsWith('video/') ? 'video' : 'image'}
          aspect={aspect}
          busy={busy}
          onConfirm={handleCropConfirm}
          onCancel={handleCropCancel}
        />
      )}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || !allowed}
          aria-busy={busy}
          onClick={allowed && !busy ? () => fileRef.current?.click() : undefined}
        >
          {statusText ?? label}
        </button>
        {!allowed && uploadPath && (
          <span style={{ fontSize: 11, color: 'var(--bad, #ef4444)' }} role="alert">
            {t('sdk.mediaimport.notAllowed')}
          </span>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={accept}
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
      </div>
    </>
  );
}

// The media library grid - the real MediaGrid the panel-background picker renders
// (grid of EffectCard tiles, hover-X delete, selected state). The worker supplies
// serializable items + a thumbnail-URL map; durationSec > 0 marks an animated clip
// so MediaGrid shows its length, otherwise it reads as a static image.
export function MediaGridHost(p: HostProps) {
  const rawItems = Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : [];
  const items: MediaItem[] = rawItems
    .filter((it) => typeof it?.id === 'string' && typeof it?.name === 'string')
    .map((it) => {
      const dur = num(it.durationSec) ?? 0;
      const animated = dur > 0;
      // MediaGrid renders the duration label as frames/fps; the service reports
      // seconds only, so fps is a fixed synthetic base and frames is derived to match.
      return {
        id: String(it.id),
        name: String(it.name),
        type: animated ? 'animated' : 'static',
        fps: 30,
        frames: animated ? Math.max(1, Math.round(dur * 30)) : 0,
        width: 0,
        height: 0,
        importedAtUnixMs: 0,
      };
    });
  const rawThumbs = (p.thumbs && typeof p.thumbs === 'object') ? (p.thumbs as Record<string, unknown>) : {};
  const thumbs: Record<string, string> = {};
  for (const k of Object.keys(rawThumbs)) {
    const v = rawThumbs[k];
    if (typeof v === 'string') thumbs[k] = v;
  }
  const onDelete = p.__events?.delete;
  return (
    <MediaGrid
      items={items}
      activeId={str(p.activeId) ?? null}
      thumbs={thumbs}
      onPlay={(id) => p.__events?.play?.(id)}
      onDelete={onDelete ? (id) => onDelete(id) : undefined}
      deleteAriaLabel={str(p.deleteAriaLabel)}
      thumbAspect={num(p.thumbAspect)}
    />
  );
}

// The native themed confirm dialog. The worker owns the open flag + the pending
// target; the host fires confirm/cancel.
export function ConfirmHost(p: HostProps) {
  const primaryLabel = str(p.primaryLabel);
  const [shown, dismiss] = useDismissable(!!p.open);
  return (
    <ConfirmModal
      open={shown}
      title={str(p.title) ?? ''}
      message={str(p.message) ?? ''}
      note={str(p.note)}
      noteTone={oneOf(p.noteTone, ['info', 'warning', 'critical'] as const)}
      bullets={stringList(p.bullets, MAX_BULLETS)}
      size={oneOf(p.size, ['default', 'wide', 'wider'] as const)}
      icon={iconNode(p.icon, 20)}
      hideConfirm={!!p.hideConfirm}
      primaryAction={primaryLabel ? { label: primaryLabel, onSelect: () => p.__events?.primary?.() } : undefined}
      confirmLabel={str(p.confirmLabel)}
      cancelLabel={str(p.cancelLabel)}
      destructive={p.destructive !== false}
      onConfirm={() => p.__events?.confirm?.()}
      onCancel={() => { dismiss(); p.__events?.cancel?.(); }}
    />
  );
}

// The canonical collapsible section header. Controlled: the worker holds `open`
// and toggles it from the `toggle` event. `right` is optional non-interactive text.
export function CollapsibleHost(p: HostProps) {
  return (
    <CollapsibleSection
      title={str(p.title) ?? ''}
      open={p.open !== false}
      onToggle={() => p.__events?.toggle?.()}
      right={p.right != null ? String(p.right) : undefined}
      compact={!!p.compact}
    >
      {p.children}
    </CollapsibleSection>
  );
}

// A hover/focus tooltip. HoverTooltip clones its handlers + ref onto a SINGLE
// child element, so wrap the worker's subtree in one inline-flex span (a real box
// for positioning) rather than passing a possibly-multi-node fragment.
export function TooltipHost(p: HostProps) {
  const rawSide = str(p.side);
  const side = rawSide === 'top' || rawSide === 'bottom' || rawSide === 'left' || rawSide === 'right' ? rawSide : undefined;
  return (
    <HoverTooltip title={str(p.title)} body={str(p.body) ?? ''} side={side}>
      <span style={{ display: 'inline-flex', minWidth: 0 }}>{p.children}</span>
    </HoverTooltip>
  );
}

// A settings row: label, description and state chip on the left, the child control on the right.
export function SettingRowHost(p: HostProps) {
  const label = str(p.label);
  const stateLabel = str(p.state && (p.state as { label?: unknown }).label);
  const stateTone = oneOf((p.state as { tone?: unknown } | undefined)?.tone, ['neutral', 'accent', 'good', 'warn'] as const);
  const icon = iconNode(p.icon, 18);
  return (
    <SettingRow
      label={label}
      description={str(p.description)}
      icon={icon}
      iconLeading={icon ? 'subtle' : undefined}
      state={stateLabel ? { label: stateLabel.slice(0, MAX_TEXT), tone: stateTone } : undefined}
      disabled={!!p.disabled}
      stackOnNarrow
    >
      {p.children}
    </SettingRow>
  );
}

// A monitored-thing row. The chip is a Badge and the switch a Toggle; a `press` listener makes the name a button.
export function StatusRowHost(p: HostProps) {
  const name = str(p.name) ?? '';
  const chip = p.chip as { label?: unknown; tone?: unknown } | undefined;
  const chipLabel = str(chip?.label);
  const [on, setOn] = useOptimisticValue(typeof p.toggle === 'boolean' ? p.toggle : undefined);
  return (
    <StatusRow
      name={name}
      subtitle={str(p.subtitle)}
      icon={iconNode(p.icon, 16)}
      value={str(p.value)}
      note={str(p.note)}
      chip={chipLabel ? <NativeBadge label={chipLabel.slice(0, MAX_TEXT)} color={toneVar(str(chip?.tone), 'var(--text)')} compact /> : undefined}
      toggle={on === undefined ? undefined : (
        <Toggle checked={on} ariaLabel={name} onChange={(b) => { setOn(b); p.__events?.toggle?.(b); }} />
      )}
      onSelect={p.__events?.press ? () => p.__events?.press?.() : undefined}
      selected={!!p.selected}
      dimmed={!!p.dimmed}
      danger={!!p.danger}
    />
  );
}

const POPOVER_PLACEMENTS = ['bottom-start', 'bottom-end', 'right-start', 'right-end', 'top-start', 'top-end', 'left-start'] as const;

const localMidnight = (): number => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

// A month grid with the native header arrows and year view. Days cross the worker as YYYY-MM-DD, so
// time zones stay on this side; the shown month and the selected day answer a press at once.
export function CalendarHost(p: HostProps) {
  const [today] = useState(localMidnight);
  const selectedIn = parseIsoDay(p.selected);
  const monthIn = monthStartOf(p.month) ?? (selectedIn !== undefined ? new Date(selectedIn).setDate(1) : new Date(today).setDate(1));
  const [selected, setSelected] = useOptimisticValue(selectedIn);
  const [view, setView] = useOptimisticValue(monthIn);
  const min = parseIsoDay(p.min);
  const max = parseIsoDay(p.max);
  const showMonth = (ms: number) => {
    const first = new Date(new Date(ms).getFullYear(), new Date(ms).getMonth(), 1).getTime();
    setView(first);
    p.__events?.monthchange?.(monthOf(first));
  };
  return (
    <MiniMonth
      month={view}
      selected={selected ?? -1}
      today={today}
      weekStart={p.weekStart === 1 ? 1 : 0}
      isDisabled={min !== undefined || max !== undefined
        ? (day) => (min !== undefined && day < min) || (max !== undefined && day > max)
        : undefined}
      onSelect={(day) => { setSelected(day); p.__events?.pick?.(toIsoDay(day)); }}
      onMonthChange={(delta) => { const d = new Date(view); showMonth(new Date(d.getFullYear(), d.getMonth() + delta, 1).getTime()); }}
      onSelectMonth={showMonth}
    />
  );
}

// A pan and zoom strip over a time domain. The dragged window is local; `input` is throttled while
// dragging and `change` fires once on release.
export function BrushHost(p: HostProps) {
  const { t, language } = useTranslation();
  const { timeFormat, dateFormat } = useUnitPrefs();
  const domain = epochPair(p.domain);
  const rangeIn = epochPair(p.range) ?? domain;
  // While a drag is live the worker's (delayed) echoes of earlier `input` events must not move the window.
  const dragging = useRef(false);
  const [range, setRange] = useOptimisticValue(rangeIn, (r) => (r ? `${r[0]},${r[1]}` : ''), { hold: dragging });
  const lastInput = useRef(0);
  const silhouette = useMemo(() => silhouettePoints(p.silhouette), [p.silhouette]);
  if (!domain || !range) return null;
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: hour12OptionFor(timeFormat) });
  return (
    <TimelineBrush
      domainStart={domain[0]}
      domainEnd={domain[1]}
      from={range[0]}
      to={range[1]}
      onChange={(from, to, phase) => {
        dragging.current = phase === 'drag';
        setRange([from, to]);
        if (phase === 'end') {
          lastInput.current = 0;
          p.__events?.change?.([from, to]);
          return;
        }
        const now = Date.now();
        if (now - lastInput.current >= BRUSH_INPUT_INTERVAL_MS) {
          lastInput.current = now;
          p.__events?.input?.([from, to]);
        }
      }}
      silhouette={silhouette.length ? silhouette : undefined}
      minWindowMs={num(p.minWindowMs)}
      ariaLabel={str(p.ariaLabel) ?? t('sdk.brush.label')}
      ariaValueText={(from, to) => `${clock(from)} - ${clock(to)}`}
      formatEdgeLabels={p.edgeLabels ? (start, end) => formatBrushEdgeLabels(start, end, timeFormat, dateFormat, language) : undefined}
      height={clampNum(p.height, BRUSH_HEIGHT.min, BRUSH_HEIGHT.max)}
    />
  );
}

// The native prompt dialog. Validation is the `charset` enum plus `required`; a rejection the worker
// decides on arrives as `error`, and the dialog stays open until the worker clears `open`.
export function PromptHost(p: HostProps) {
  const { t } = useTranslation();
  const charset = oneOf(p.charset, ['any', 'digits', 'identifier'] as const);
  const [shown, dismiss] = useDismissable(!!p.open);
  return (
    <PromptModal
      open={shown}
      title={str(p.title) ?? ''}
      message={str(p.message)}
      placeholder={str(p.placeholder)}
      initialValue={str(p.initialValue)?.slice(0, MAX_PROMPT_LENGTH)}
      maxLength={clampNum(p.maxLength, 1, MAX_PROMPT_LENGTH, MAX_PROMPT_LENGTH)}
      allowEmpty={p.required === false}
      confirmLabel={str(p.confirmLabel)}
      cancelLabel={str(p.cancelLabel)}
      validate={charset && charset !== 'any' ? (v) => { const k = promptCharsetError(v, charset); return k ? t(k) : null; } : undefined}
      error={str(p.error) || null}
      onValueChange={(v) => p.__events?.input?.(v)}
      onConfirm={(v) => { p.__events?.confirm?.(v); }}
      onCancel={() => { dismiss(); p.__events?.cancel?.(); }}
    />
  );
}

// The first child is the trigger and the second the content; the author component always sends both. The native
// popover is portaled and confined to the tile; the user closes it with an outside press, Escape or a scroll,
// which hides it at once and fires `close` even when the app ignores the event.
export function PopoverHost(p: HostProps) {
  const parts = Children.toArray(p.children);
  const [trigger, content] = parts;
  if (DEV_TOOLS && parts.length > 2) console.warn(`Popover takes a trigger and one content child, got ${parts.length} children; the extra ones are ignored`);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const tileBounds = useTileBounds();
  const [shown, dismiss] = useDismissable(!!p.open);
  return (
    <>
      <span ref={anchorRef} style={{ display: 'flex', minWidth: 0, flex: p.grow ? 1 : '0 1 auto' }}>{trigger}</span>
      <Popover
        open={shown && content !== undefined}
        onClose={() => { dismiss(); p.__events?.close?.(); }}
        anchorRef={anchorRef}
        placement={oneOf(p.placement, POPOVER_PLACEMENTS)}
        ariaLabel={str(p.ariaLabel)}
        portal
        boundsRef={tileBounds ?? undefined}
        shrinkToBounds
        manageFocus
      >
        {content}
      </Popover>
    </>
  );
}

// A date field with the native month popup, confined to the tile. The shown day answers a pick at once, and a
// missing or invalid `value` shows the placeholder.
export function DatePickerHost(p: HostProps) {
  const valueIn = parseIsoDay(p.value);
  const [value, setValue] = useOptimisticValue(valueIn);
  const min = parseIsoDay(p.min);
  const max = parseIsoDay(p.max);
  const { t } = useTranslation();
  return (
    <DatePicker
      value={value === undefined ? '' : toIsoDay(value)}
      placeholder={t('datepicker.placeholder')}
      min={min === undefined ? undefined : toIsoDay(min)}
      max={max === undefined ? undefined : toIsoDay(max)}
      ariaLabel={str(p.ariaLabel)}
      onChange={(iso) => { const ms = parseIsoDay(iso); if (ms !== undefined) setValue(ms); p.__events?.change?.(iso); }}
    />
  );
}

// The native emoji grid. Only emoji from the host's own data cross back; the picked one shows at once.
export function EmojiPickerHost(p: HostProps) {
  const [value, setValue] = useOptimisticValue(str(p.value));
  return (
    <EmojiPicker
      value={value}
      searchable={!!p.searchable}
      onSelect={(emoji) => { setValue(emoji); p.__events?.select?.(emoji); }}
    />
  );
}

// The native searchable time-zone list. `value` null (or unset) follows the system zone.
export function TimezonePickerHost(p: HostProps) {
  const [value, setValue] = useOptimisticValue<string | null>(str(p.value) ?? null);
  return (
    <TimezonePicker
      value={value}
      onChange={(tz) => { setValue(tz); p.__events?.change?.(tz); }}
    />
  );
}
