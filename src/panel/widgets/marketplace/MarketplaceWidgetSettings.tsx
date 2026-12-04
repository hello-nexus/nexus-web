import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { WidgetSettingsProps } from '../types';
import {
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsToggle,
} from '../common/SettingsRow/SettingsRow';
import { WidgetSettingsBridge } from '../../../widgets/settingsBridge';
import {
  getMarketplaceListing,
  loadMarketplaceApps,
  marketplaceIdFromType,
  subscribeMarketplaceRegistry,
} from '../../../widgets/marketplaceRegistry';
import { ColorSwatchPicker } from '../../../components/common/ColorSwatchPicker/ColorSwatchPicker';
import { IconLabelButton } from '../../../components/common/IconLabelButton/IconLabelButton';
import {
  Hash, Clock3, ScanLine, RotateCw, CircleDot, FlipHorizontal, Binary,
  LayoutGrid, Sun, Palette, type LucideIcon,
} from 'lucide-react';
import * as monitoringStore from '../../../lib/monitoringStore';
import { flattenFrameForWorker, selectableSensors } from '../../../sandbox/sensorFlatten';
import styles from './MarketplaceWidgetSettings.module.scss';

// Icon names an `icon-select` option may reference (manifest optionIcons).
// Mirrors the native clock design switcher; extend as widgets need glyphs.
const SETTINGS_ICONS: Record<string, LucideIcon> = {
  hash: Hash, 'clock-3': Clock3, 'scan-line': ScanLine, 'rotate-cw': RotateCw,
  'circle-dot': CircleDot, 'flip-horizontal': FlipHorizontal, binary: Binary,
  grid: LayoutGrid, sun: Sun, palette: Palette,
};

type ManifestSettingType =
  | 'sensor'
  | 'rgb-profile'
  | 'color'
  | 'number'
  | 'boolean'
  | 'string'
  | 'select'
  | 'icon-select'
  | 'text';

interface ManifestSetting {
  key: string;
  type: ManifestSettingType;
  label?: string;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  filter?: string;
  options?: string[];
  optionLabels?: string[];
  optionIcons?: string[];
}

const DEBOUNCE_MS = 200;

/**
 * Settings drawer for marketplace widgets. Read-only schema → fixed-shape
 * controls. The widget never draws its own settings UI; the panel host owns
 * the chrome so configuring a marketplace widget is visually identical to
 * configuring any first-party widget (iOS-style locked layout).
 *
 * Storage is via `WidgetSettingsBridge` (nexus-service settings doc), NOT
 * `widget.config` - the Tier 2 worker reads values via `nexus.settings.get()`,
 * and the bridge's `nexus.settings.changed` notification re-runs the widget.
 */
export function MarketplaceWidgetSettings({ widget }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const id = marketplaceIdFromType(widget.type) ?? '';

  const [listing, setListing] = useState(() => (id ? getMarketplaceListing(id) : undefined));
  const [values, setValues] = useState<Record<string, unknown>>({});
  // Bridge is keyed by placement id (per-instance) so two placements of the
  // same marketplace widget keep separate settings.
  const bridge = useMemo(() => (widget.id ? WidgetSettingsBridge.for(widget.id, id || undefined) : null), [widget.id, id]);

  // Sync the listing with the dynamic registry (covers the case where the
  // settings drawer opens before the catalog refresh has landed).
  useEffect(() => {
    if (!id) return;
    if (!getMarketplaceListing(id)) void loadMarketplaceApps();
    const unsub = subscribeMarketplaceRegistry(() => setListing(getMarketplaceListing(id)));
    return unsub;
  }, [id]);

  // Load persisted values + subscribe to changes from anywhere else the
  // settings might be edited.
  // While a local edit is buffered or in flight, incoming documents must not overwrite the optimistic
  // values (the control would snap back mid-drag); the canonical doc is adopted once the patch settles.
  const inFlight = useRef(0);
  const pending = useRef<Record<string, unknown>>({});
  const localEditActive = () => inFlight.current > 0 || Object.keys(pending.current).length > 0;
  useEffect(() => {
    if (!bridge) return;
    const release = bridge.retain();
    bridge.load().then((v) => { if (!localEditActive()) setValues({ ...v }); }).catch(() => { /* panel shows defaults */ });
    const unsub = bridge.onChange((v) => { if (!localEditActive()) setValues({ ...v }); });
    return () => { unsub(); release(); };
  }, [bridge]);

  const sendPatch = (buffered: Record<string, unknown>) => {
    if (!bridge || Object.keys(buffered).length === 0) return;
    inFlight.current++;
    void Promise.resolve(bridge.patch({ set: buffered }))
      .catch(() => { /* keep optimistic values */ })
      .finally(() => {
        inFlight.current--;
        if (!localEditActive()) setValues({ ...bridge.get() });
      });
  };

  const schema: ManifestSetting[] = useMemo(() => {
    const raw = (listing as unknown as { settings?: ManifestSetting[] })?.settings;
    return Array.isArray(raw) ? raw : [];
  }, [listing]);

  // Per-key debounce so a color drag emits one PATCH, not 60.
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = (key: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    pending.current[key] = value;
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null;
      const buffered = pending.current;
      pending.current = {};
      sendPatch(buffered);
    }, DEBOUNCE_MS);
  };
  useEffect(() => () => {
    if (flushTimer.current) {
      clearTimeout(flushTimer.current);
      const buffered = pending.current;
      pending.current = {};
      if (bridge && Object.keys(buffered).length > 0) {
        void bridge.patch({ set: buffered });
      }
    }
  }, [bridge]);

  if (!id) return <div className={styles.empty}>{t('marketplace.settings.missingId')}</div>;
  if (!listing) return <div className={styles.empty}>{t('marketplace.settings.loading')}</div>;
  if (schema.length === 0) return <NoSettings />;

  return (
    <SettingsSection title={listing.name}>
      {schema.map((entry) => (
        <SettingControl
          key={entry.key}
          entry={entry}
          sensorGrants={listing.capabilities?.['sensors.read']}
          value={values[entry.key] ?? entry.default}
          onChange={(v) => queue(entry.key, v)}
          onPreview={(v) => setValues((prev) => ({ ...prev, [entry.key]: v }))}
        />
      ))}
    </SettingsSection>
  );
}

// lucide's sliders-horizontal, whose paths a mask has to reach to cut the gap its "-off" icons leave around the slash.
const SLIDERS = ['M10 5H3', 'M12 19H3', 'M14 3v4', 'M16 17v4', 'M21 12h-9', 'M21 19h-5', 'M21 5h-7', 'M8 10v4', 'M8 12H3'];
const SLASH = 'm2 2 20 20';

/** No settings: a large struck-through sliders glyph above the sentence. */
function NoSettings() {
  const { t } = useTranslation();
  // useId's punctuation is not safe inside a url() reference.
  const mask = `no-settings-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <div className={styles.noSettings}>
      <svg className={styles.noSettingsGlyph} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
        <mask id={mask}>
          <rect width={24} height={24} fill="white" stroke="none" />
          <path d={SLASH} stroke="black" strokeWidth={6} />
        </mask>
        <g mask={`url(#${mask})`}>{SLIDERS.map((d) => <path key={d} d={d} />)}</g>
        <path d={SLASH} />
      </svg>
      <span>{t('marketplace.settings.noSettings')}</span>
    </div>
  );
}

interface ControlProps {
  entry: ManifestSetting;
  /** The app's `sensors.read` globs; a `sensor` setting offers only readings these allow. */
  sensorGrants?: string[];
  value: unknown;
  onChange: (next: unknown) => void;
  /** Mid-drag value: shown locally, never persisted. */
  onPreview: (next: unknown) => void;
}

function SettingControl({ entry, sensorGrants, value, onChange, onPreview }: ControlProps) {
  const label = entry.label ?? entry.key;
  switch (entry.type) {
    case 'boolean':
      return (
        <SettingsToggle
          label={label}
          checked={asBoolean(value)}
          onChange={(b) => onChange(b)}
        />
      );
    case 'select':
      return (
        <SettingsSelect
          label={label}
          value={asString(value)}
          options={(entry.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={(s) => onChange(s)}
        />
      );
    case 'icon-select': {
      // Native-style visual switcher: one IconLabelButton per option, full-width
      // (label on top, buttons below). icon + label come from the manifest's
      // parallel optionIcons / optionLabels.
      const current = asString(value);
      const opts = entry.options ?? [];
      return (
        <div className={styles.iconSelect}>
          <span className={styles.iconSelectLabel}>{label}</span>
          <div className={styles.iconSelectGrid}>
            {opts.map((opt, i) => {
              const Icon = SETTINGS_ICONS[entry.optionIcons?.[i] ?? ''];
              return (
                <IconLabelButton
                  key={opt}
                  active={opt === current}
                  icon={Icon ? <Icon aria-hidden="true" /> : undefined}
                  label={entry.optionLabels?.[i] ?? opt}
                  onPress={() => onChange(opt)}
                />
              );
            })}
          </div>
        </div>
      );
    }
    case 'color':
      return (
        <SettingsRow label={label}>
          <ColorSwatchPicker
            value={normaliseHex(asString(value)) ?? '#ff8800'}
            ariaLabel={label}
            onPreview={onPreview}
            onCommit={onChange}
          />
        </SettingsRow>
      );
    case 'number':
      return (
        <SettingsRow label={label}>
          <input
            type="number"
            className={styles.numberInput}
            value={asNumber(value, entry)}
            min={entry.min}
            max={entry.max}
            step={entry.step ?? 1}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(n);
            }}
            aria-label={label}
          />
        </SettingsRow>
      );
    case 'text':
      return (
        <SettingsRow label={label}>
          <textarea
            className={styles.textArea}
            value={asString(value)}
            rows={3}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
          />
        </SettingsRow>
      );
    case 'sensor':
      return <SensorControl label={label} entry={entry} grants={sensorGrants} value={asString(value)} onChange={onChange} />;
    case 'rgb-profile':
    case 'string':
    default:
      // rgb-profile has no dedicated picker yet: render the string input so
      // the author types the id directly. Manifest defaults work without input.
      return (
        <SettingsRow label={label}>
          <input
            type="text"
            className={styles.stringInput}
            value={asString(value)}
            placeholder={entry.filter}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
          />
        </SettingsRow>
      );
  }
}

/** Readings the user may pick, refreshed when the set of ids changes (not on every value tick). */
function useSelectableSensors(filter: string | undefined, grants: readonly string[]) {
  const compute = () => {
    const frame = monitoringStore.getMonitoringFrame();
    return frame ? selectableSensors(flattenFrameForWorker(frame), filter, grants) : [];
  };
  const [list, setList] = useState(compute);
  const grantKey = grants.join('\n');
  useEffect(() => {
    const refresh = () => {
      const next = compute();
      setList((prev) => (prev.length === next.length && prev.every((r, i) => r.id === next[i].id) ? prev : next));
    };
    refresh();
    monitoringStore.subscribe(refresh);
    return () => monitoringStore.unsubscribe(refresh);
    // compute closes over filter and grantKey only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, grantKey]);
  return list;
}

function SensorControl({ label, entry, grants, value, onChange }: {
  label: string; entry: ManifestSetting; grants?: string[]; value: string; onChange: (next: unknown) => void;
}) {
  const { t } = useTranslation();
  const readings = useSelectableSensors(entry.filter, grants ?? []);
  const options = readings.map((r) => ({ value: r.id, label: `${r.name} (${r.id})` }));
  // A stored id the machine does not report right now, or a glob default, stays selectable as itself.
  if (value && !options.some((o) => o.value === value)) options.unshift({ value, label: value });
  return (
    <SettingsSelect
      label={label}
      value={value}
      options={options}
      placeholder={options.length === 0 ? t('marketplace.settings.noSensors') : undefined}
      onChange={(v) => onChange(v)}
    />
  );
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function asNumber(value: unknown, entry: ManifestSetting): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(n)) return n;
  return typeof entry.default === 'number' ? entry.default : 0;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function normaliseHex(raw: string): string | null {
  if (!raw) return null;
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : null;
}
