// Bundles the Preview* components alongside the REGISTRY data array; one
// file per preview to satisfy the fast-refresh rule would be dozens of tiny
// files. Storybook entries reload (not HMR) on edit.
import { useEffect, useRef, useState, type CSSProperties, type FC } from 'react';
import { Monitor, Palette, Sparkles, X, Plus, Settings, Download, AlertTriangle, HardDrive, HardDriveDownload, Heart, Link2Off, Pause, Pin, Pointer, Power, Cpu, Gauge, MemoryStick, Usb } from 'lucide-react';
import { ViewHeader } from '../components/common/ViewHeader/ViewHeader';
import { Sparkline } from '../components/common/Sparkline/Sparkline';
import { SensorCard } from '../components/common/SensorCard/SensorCard';
import { Card } from '../components/common/Card/Card';
import { StatusRow } from '../components/common/StatusRow/StatusRow';
import { groupedRules } from '../components/views/DiagnosticsView/thermalsHelpers';
import { watchlistFixture } from '../components/views/DiagnosticsView/watchlistFixture';
import { Badge } from '../components/common/Badge/Badge';
import { Coachmark } from '../components/common/Coachmark/Coachmark';
import { DomainGlyph } from '../components/common/DomainGlyph/DomainGlyph';
import { InfoList, InfoRow } from '../components/common/InfoList/InfoList';
import { SpecList } from '../components/common/SpecList/SpecList';
import { StatTile } from '../components/common/StatTile/StatTile';
import { SystemSpecsPanel } from '../components/common/SystemSpecsPanel/SystemSpecsPanel';
import { Avatar } from '../components/common/Avatar/Avatar';
import { AppIconTile } from '../components/common/AppIconTile/AppIconTile';
import { Slider } from '../components/common/Slider/Slider';
import { RangeSlider } from '../components/common/Slider/RangeSlider';
import { VerticalSlider } from '../components/common/Slider/VerticalSlider';
import { PaneExpandButton, PaneStrip, PaneTitleButton } from '../components/common/PaneCollapse/PaneCollapse';
import { EditableText } from '../components/common/Editable/EditableText';
import { EditableNumber } from '../components/common/Editable/EditableNumber';
import { HsvPicker } from '../components/common/HsvPicker/HsvPicker';
import { PaletteRing } from '../components/common/PaletteRing/PaletteRing';
import { EffectTemplateSelector } from '../components/common/EffectTemplateSelector/EffectTemplateSelector';
import { DeviceModal } from '../components/common/DeviceModal/DeviceModal';
import { Slideout } from '../components/common/Slideout/Slideout';
import { CardDeleteButton } from '../components/common/CardDeleteButton/CardDeleteButton';
import { EditHint } from '../components/common/EditHint/EditHint';
import { InfoTooltip } from '../components/common/InfoTooltip/InfoTooltip';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import { ChartHoverTooltip, ChartTooltipHeader, ChartTooltipRow, ChartTooltipVal } from '../components/common/ChartHoverTooltip/ChartHoverTooltip';
import { DeviceWarningIcon } from '../components/common/DeviceWarningIcon/DeviceWarningIcon';
import { WarningIcon } from '../components/common/WarningIcon/WarningIcon';
import { DeviceGroupIcon } from '../components/common/DeviceGroupIcon/DeviceGroupIcon';
import { NexusControlOffIcon } from '../components/common/NexusControlOffIcon/NexusControlOffIcon';
import { DeviceUpdateIcon } from '../components/common/DeviceUpdateIcon/DeviceUpdateIcon';
import { RowGlyph } from '../components/common/RowGlyph/RowGlyph';
import { NexusControlCard } from '../components/common/NexusControlCard/NexusControlCard';
import { FeatureDisabled } from '../components/common/FeatureDisabled/FeatureDisabled';
import { PageHero } from '../components/common/PageHero/PageHero';
import { Popover } from '../components/common/Popover/Popover';
import { DatePicker } from '../components/common/DatePicker/DatePicker';
import { MiniMonth } from '../components/common/MiniMonth/MiniMonth';
import { MonthGrid } from '../components/common/MonthGrid/MonthGrid';
import { EffectCard } from '../components/common/EffectCard/EffectCard';
import { PairedPcsContent } from '../components/common/PairedPcs/PairedPcsContent';
import { EffectControls } from '../panel/widgets/lighting/page/EffectControls';
import { Tabs } from '../components/common/Tabs/Tabs';
import { ChipGroup } from '../components/common/ChipGroup/ChipGroup';
import { ViewSwitch } from '../components/common/ViewSwitch/ViewSwitch';
import { ColorSlots } from '../components/common/ColorSlots/ColorSlots';
import { ColorSwatchButton } from '../components/common/ColorSwatchButton/ColorSwatchButton';
import { ColorSwatchPicker } from '../components/common/ColorSwatchPicker/ColorSwatchPicker';
import { ConfirmModal } from '../components/common/ConfirmModal/ConfirmModal';
import { RecoverDeviceModal } from '../components/common/RecoverDeviceModal/RecoverDeviceModal';
import { PromptModal } from '../components/common/PromptModal/PromptModal';
import { KlipyPicker } from '../components/common/KlipyPicker/KlipyPicker';
import { UsageBar } from '../components/common/UsageBar/UsageBar';
import { CapacityBar } from '../components/common/CapacityBar/CapacityBar';
import { SupportedDevicesModal } from '../components/common/SupportedDevicesModal/SupportedDevicesModal';
import { SupportedDevicesList, type SupportedDeviceRow } from '../components/common/SupportedDevicesList/SupportedDevicesList';
import { SupportedBrands } from '../components/common/SupportedBrands/SupportedBrands';
import { SupportedDevicesPager } from '../components/common/SupportedDevicesPager/SupportedDevicesPager';
import { Overlay } from '../components/common/Overlay/Overlay';
import { ColorPickerWithPresets } from '../components/common/ColorPickerWithPresets/ColorPickerWithPresets';
import { SearchInput } from '../components/common/SearchInput/SearchInput';
import { RailSearchButton, RailSearchField, useRailSearch } from '../components/common/RailSearch/RailSearch';
import { Pager } from '../components/common/Pager/Pager';
import { Toggle } from '../components/common/Toggle/Toggle';
import { EmptyState } from '../components/common/EmptyState/EmptyState';
import { Select } from '../components/common/Select/Select';
import { IconLabelButton } from '../components/common/IconLabelButton/IconLabelButton';
import { AdvancedModeCta } from '../components/common/AdvancedModeCta/AdvancedModeCta';
import { ModeMenu } from '../components/common/ModeMenu/ModeMenu';
import { DeviceCountSummary } from '../components/common/DeviceCountSummary/DeviceCountSummary';
import { FirmwareRecoveryBanner } from '../components/common/FirmwareRecoveryBanner/FirmwareRecoveryBanner';
import { ThermalGuardPanel } from '../panel/widgets/cooling/page/ThermalGuardPanel';
import { GuardTripNoticeView } from '../components/views/DiagnosticsView/GuardTripNotice';
import { ThermalGuardSettingView } from '../components/views/SettingsView/ThermalGuardSetting';
import type { GuardResponse } from '../api/cooling';
import { FlashProgress } from '../components/common/FlashProgress/FlashProgress';
import type { FirmwareStatusItem } from '../hooks/useFirmwareStatus';
import { Button } from '../components/common/Button/Button';
import { Notice, NoticeSecondary } from '../components/common/Notice/Notice';
import { Checkbox } from '../components/common/Checkbox/Checkbox';
import { InlineError } from '../components/common/InlineError/InlineError';
import { EndTaskButton } from '../components/common/EndTaskButton/EndTaskButton';
import { ConflictAllClear } from '../components/common/ConflictAllClear/ConflictAllClear';
import { ConflictAppCard } from '../components/common/ConflictAppCard/ConflictAppCard';
import { ConflictServiceHint } from '../components/common/ConflictServiceHint/ConflictServiceHint';
import { OnboardingNote } from '../components/common/OnboardingNote/OnboardingNote';
import { SkipOnboardingButton } from '../components/common/SkipOnboardingButton/SkipOnboardingButton';
import { OnboardingHeader } from '../components/common/OnboardingHeader/OnboardingHeader';
import { OnboardingFooter } from '../components/common/OnboardingFooter/OnboardingFooter';
import { BrightnessScheduleButton } from '../components/common/BrightnessScheduleButton/BrightnessScheduleButton';
import { ToastProvider, useToast } from '../components/common/Toast/Toast';
import { WidgetHeader } from '../components/common/WidgetHeader/WidgetHeader';
import { DEFAULT_ACCENT, PRESET_ACCENTS } from '../lib/settings';
import { defaultStateFor, type EffectState, type EffectTemplateBundle } from '../types/lighting';
import { defaultTemplatesFor } from '../types/lightingTemplates';
import { cachedAnimateDefaults, fetchAnimateDefaults } from '../api/lighting';
import type { HardwareSensor } from '../hooks/useSensors';
import { PanelMixerSliderPreview } from './PanelMixerSliderPreview';
import { TextStyles } from './TextStyles';
import { SurfaceStyles } from './SurfaceStyles';
import { MicroBar } from '../panel/widgets/monitoring/MicroBar';
import { GaugeTrack } from '../panel/widgets/monitoring/gauges/GaugeTrack';
import { GaugeValue } from '../panel/widgets/monitoring/gauges/GaugeValue';
import { ClipboardRow } from '../panel/widgets/clipboard/ClipboardRow';
import { CLIPBOARD_PREVIEW_THUMBNAIL, clipboardPreview } from '../panel/widgets/clipboard/clipboardPreviewData';
import { pairingPreviewQr } from '../components/common/PairingQr/pairingPreviewData';
import { PanelThemeSettings, type PanelThemeSettingsState } from '../panel/editor/PanelThemeSettings';
import { DEFAULT_PANEL_SLIDESHOW_INTERVAL } from '../panel/background/panelBackground';
import { SectionHeader } from '../components/common/SectionHeader/SectionHeader';
import { MenuDivider } from '../components/common/MenuDivider/MenuDivider';
import { CollapsibleSection } from '../components/common/CollapsibleSection/CollapsibleSection';
import { SortableList, type SortableRowArgs } from '../components/common/SortableList/SortableList';
import { GroupedSortableList } from '../components/common/SortableList/GroupedSortableList';
import { type Arrangement } from '../components/common/SortableList/groupedDrag';
import { SettingsBlock, SettingsSection } from '../components/common/SettingsSection/SettingsSection';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../components/common/SettingRow/SettingRow';
import { ServiceLaunchButton } from '../components/common/ServiceLaunchButton/ServiceLaunchButton';
import { DesktopOnlyBadge } from '../components/common/DesktopOnlyBadge/DesktopOnlyBadge';
import { ExperimentalBadge } from '../components/common/ExperimentalBadge/ExperimentalBadge';
import { BuildLogo } from '../components/common/BuildLogo/BuildLogo';
import { ConflictRunningBadge } from '../components/common/ConflictRunningBadge/ConflictRunningBadge';
import { NotRespondingBadge } from '../components/common/NotRespondingBadge/NotRespondingBadge';
import { FixLightingModal } from '../components/common/FixLightingModal/FixLightingModal';
import { TroubleshootLink } from '../components/common/TroubleshootLink/TroubleshootLink';
import { NexusControlConflictModal } from '../components/common/NexusControlConflictModal/NexusControlConflictModal';
import { ExperimentalEnableModal } from '../components/common/ExperimentalEnableModal/ExperimentalEnableModal';
import { PairingQrView } from '../components/common/PairingQr/PairingQrView';
import { AboutModal } from '../components/common/AboutModal/AboutModal';
import { HeartBurst, useHeartBurstTrigger } from '../components/common/HeartBurst/HeartBurst';
import { UpdateBadge } from '../components/common/UpdateBadge/UpdateBadge';
import { TopBarStatusButton } from '../components/common/TopBarStatusButton/TopBarStatusButton';
import { UpdateModal } from '../components/common/UpdateModal/UpdateModal';
import { NexusMark, NexusWordmark } from '../components/icons/NexusBrand';
import { PanelArrowButton } from '../panel/chrome/PanelArrowButton';
import { PanelPageIndicator } from '../panel/chrome/PanelPageIndicator';
import { PanelSwipeHint } from '../panel/chrome/PanelSwipeHint';
import { SWIPE_HINT_VISIBLE_MS } from '../panel/engine/usePanelSwipeOnboarding';
import { WidgetCellLabel } from '../panel/widgets/common/WidgetCellLabel';
import { StableDigits } from '../panel/widgets/common/StableDigits';
import { FitLine } from '../panel/widgets/common/FitLine';
import { WidgetOfflineState } from '../panel/widgets/common/WidgetOfflineState';
import { SIZE_ICONS } from '../panel/widgets/common/SizeIcons';
import { IconPicker } from '../panel/widgets/common/IconPicker';
import { EmojiPicker } from '../panel/widgets/common/EmojiPicker';
import type { DeckIcon, DeckConfig, DeckDial } from '../panel/widgets/deck/types';
import { DndContext } from '@dnd-kit/core';
import type { DeckPresetFull } from '../api/deck';
import { DeckEditor } from '../panel/widgets/deck/DeckEditor';
import { DeckPageStrip } from '../panel/widgets/deck/DeckPageStrip';
import { DeckDevicePreview } from '../panel/widgets/deck/DeckDevicePreview';
import { makePresetDeckTarget } from '../panel/widgets/deck/deckTarget';
import { MediaCropper } from '../components/common/MediaCropper/MediaCropper';
import { SyncConflictModal } from '../components/common/SyncConflictModal/SyncConflictModal';
import { Spinner as StorybookSpinner } from '../components/common/Spinner/Spinner';
import { Stepper as StorybookStepper } from '../components/common/Stepper/Stepper';
import { CurveGraph } from '../panel/widgets/cooling/page/CurveEditor';
import { ChannelLayout, type ChannelNode } from '../components/common/ChannelLayout/ChannelLayout';
import { RangeBar } from '../components/common/RangeBar/RangeBar';
import { GradientStopsEditor } from '../components/common/GradientStopsEditor/GradientStopsEditor';
import { DEFAULT_GAUGE_GRADIENT, MAX_GAUGE_GRADIENT_STOPS, MIN_GAUGE_GRADIENT_STOPS, type GaugeGradientStop } from '../panel/theme/gaugeGradient';
import { Badge as StorybookBadge } from '../components/common/Badge/Badge';
import { LiveFollowControl } from '../components/common/LiveFollowControl/LiveFollowControl';
import { SeriesChart } from '../components/common/SeriesChart/SeriesChart';
import { TimeSeriesChart } from '../components/common/TimeSeriesChart/TimeSeriesChart';
import { TimelineBrush } from '../components/common/TimelineBrush/TimelineBrush';
import { EventTimeline } from '../components/common/EventTimeline/EventTimeline';
import { TextInput } from '../components/common/TextInput/TextInput';
import { Ring as StorybookRing } from '../components/common/Ring/Ring';
import { Gauge as StorybookGauge } from '../components/common/Gauge/Gauge';
import { CanvasNoticeBar } from '../components/common/CanvasNoticeBar';
import { AreaCells } from '../components/common/AreaCells/AreaCells';
// Side-effect: pulls the global `.panel-root { --panel-*: … }` token rules into
// the Storybook bundle so the panel-scoped preview below resolves its vars.
// Idempotent - PanelDevicePage imports the same sheet.
import '../panel/styles/tokens.scss';
import styles from './StorybookModal.module.scss';

/*
 * Component registry. This is the source of truth for the Storybook viewer.
 * Add an entry here whenever a new shared component lands under
 * src/components/ (or a sub-component used by 2+ views). Removing a component
 * means removing its entry here.
 *
 * Entries should have a `Preview` when they can render with stable local stub
 * props. View-level orchestration (whole pages, shells, drawers tied to live
 * state) is intentionally out of scope - this is a primitives catalogue, not a
 * routing map.
 */

export type StorybookCategory =
  | 'foundation'
  | 'inputs' | 'editable' | 'cards' | 'modals' | 'charts'
  | 'navigation' | 'status' | 'panel-kit';

export interface StorybookEntry {
  name: string;
  category: StorybookCategory;
  filePath: string;
  description: string;
  Preview?: FC;
  notes?: string;
  usageCount?: number;
  // Foundation pages (text styles, color tokens) span the full grid width
  // because their previews are wide tables, not small component cards.
  fullWidth?: boolean;
}

/* ── Previews ────────────────────────────────────────────────────────────── */

function PreviewSliderInline() {
  const [v, setV] = useState(75);
  const cap = v > 60 ? 60 : undefined;
  return <Slider label="Sample" value={v} min={0} max={100} onChange={setV} fillCap={cap} marker={cap} />;
}

function PreviewVerticalSlider() {
  const [v, setV] = useState(60);
  return <div style={{ height: 220, display: 'flex' }}><VerticalSlider ariaLabel="Sample vertical slider" value={v} min={0} max={100} onChange={setV} /></div>;
}

function PreviewPaneCollapse() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: collapsed ? 'center' : 'flex-start', gap: 12, width: 120 }}>
      {collapsed
        ? <PaneExpandButton icon={<Usb size={18} />} title="Devices" label="Devices, 4" onExpand={() => setCollapsed(false)} />
        : <PaneTitleButton title="Devices" onCollapse={() => setCollapsed(true)} />}
      {collapsed && <div style={{ height: 160 }}><PaneStrip count={4} /></div>}
    </div>
  );
}

function PreviewSliderStacked() {
  const [v, setV] = useState(0);
  return <Slider orientation="stacked" editable label="Bipolar" value={v} min={-100} max={100} zeroMarker
    onChange={x => setV(x)} />;
}

function PreviewSliderFormatted() {
  const [v, setV] = useState(1.5);
  return <Slider orientation="stacked" label="Response time" value={v} min={0.1} max={10.0} step={0.1}
    formatValue={x => x.toFixed(1) + 's'} onChange={setV} />;
}

function PreviewSliderRange() {
  const [v, setV] = useState(800);
  return <Slider orientation="stacked" label="DPI" value={v} min={100} max={3200} step={50} showRange
    formatValue={x => `${x} DPI`} onChange={setV} />;
}

function PreviewCurveGraphEq() {
  const [bands, setBands] = useState([4, 3, 2, 0, -4, -3, -3, 1, 2, 4]);
  const hz = ['48Hz', '64Hz', '125Hz', '250Hz', '500Hz', '1KHz', '2KHz', '4KHz', '8KHz', '16KHz'];
  const db = (v: number) => `${v > 0 ? '+' : ''}${v}dB`;
  return (
    <CurveGraph
      points={bands.map((speed, temp) => ({ temp, speed }))}
      height={230} tempMin={-0.5} tempMax={9.5} editable easing={'smooth'} keyboardStep={0.5}
      axis={{ xTicks: bands.map((_, i) => i), formatX: v => hz[v] }}
      yAxis={{ min: -20, max: 6, step: 0.5, lines: [0], labels: [{ value: 6, label: db(6) }, { value: -20, label: db(-20) }], formatValue: db }}
      verticalDrag={{ isLocked: () => false, apply: (p, i, v) => p.map((pt, k) => (k === i ? { ...pt, speed: v } : pt)) }}
      onChange={p => setBands(p.map(pt => pt.speed))}
    />
  );
}

function PreviewChannelLayout() {
  const [lit, setLit] = useState<string | null>(null);
  const spots: Record<string, { label: string; x: number; y: number }> = {
    fl: { label: 'Front left', x: -0.5, y: -0.4 }, c: { label: 'Center', x: 0, y: -0.85 }, fr: { label: 'Front right', x: 0.5, y: -0.4 },
    rl: { label: 'Rear left', x: -0.5, y: 0.55 }, rr: { label: 'Rear right', x: 0.5, y: 0.55 },
  };
  const nodes: ChannelNode[] = Object.entries(spots).map(([id, s]) => ({
    id, label: s.label, pos: { x: s.x, y: s.y }, icon: <span aria-hidden>{id.toUpperCase()}</span>,
    control: <StorybookStepper label={`${s.label} volume`} value={10} min={0} max={20} />,
  }));
  return <ChannelLayout nodes={nodes} activeId={lit} ariaLabel="Speakers" hint="Click to select." center={<span>Listener</span>} onActivate={setLit} />;
}

function PreviewEditableText() {
  const [name, setName] = useState('Click to edit');
  return <EditableText value={name} onCommit={setName} />;
}

function PreviewEditableNumber() {
  const [v, setV] = useState(42);
  return <EditableNumber value={v} min={0} max={100} onCommit={setV} />;
}

function PreviewDatePicker() {
  const iso = new Date().toISOString().slice(0, 10);
  const [v, setV] = useState(iso);
  return <DatePicker value={v} max={iso} onChange={setV} />;
}

function PreviewMonthGrid() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [selected, setSelected] = useState(today.getTime());
  return (
    <div style={{ width: 260 }}>
      <MonthGrid
        year={today.getFullYear()}
        month={today.getMonth()}
        weekStart={0}
        isSelected={day => day === selected}
        isToday={day => day === today.getTime()}
        onPick={setSelected}
      />
    </div>
  );
}

function PreviewMiniMonth() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [month, setMonth] = useState(today.getTime());
  const [selected, setSelected] = useState(today.getTime());
  return (
    <div style={{ width: 260 }}>
      <MiniMonth
        month={month}
        selected={selected}
        today={today.getTime()}
        weekStart={0}
        highlightWeek
        onSelect={setSelected}
        onMonthChange={delta => { const d = new Date(month); setMonth(new Date(d.getFullYear(), d.getMonth() + delta, 1).getTime()); }}
        onSelectMonth={setMonth}
      />
    </div>
  );
}

function PreviewHeartBurst() {
  const [active, setActive] = useState(false);
  const burstKey = useHeartBurstTrigger(active);
  return (
    <div className={styles.previewHoverCard} style={{ position: 'relative' }}>
      <span>Anonymous telemetry</span>
      <button type="button" className={styles.previewBtn} onClick={() => setActive(a => !a)}>
        Toggle
      </button>
      <HeartBurst burstKey={burstKey} />
    </div>
  );
}

function PreviewPopover() {
  const [openA, setOpenA] = useState(false);
  const [openB, setOpenB] = useState(false);
  const wrapA = useRef<HTMLDivElement | null>(null);
  const wrapB = useRef<HTMLDivElement | null>(null);
  return (
    <div className={styles.previewStack}>
      <div
        ref={wrapA}
        className={styles.previewHoverCard}
        style={{ position: 'relative', justifyContent: 'space-between' }}
      >
        <span>Bottom-start</span>
        <button type="button" onClick={() => setOpenA(o => !o)}>Toggle</button>
        <Popover open={openA} onClose={() => setOpenA(false)} anchorRef={wrapA} placement="bottom-start">
          <strong>Bottom start</strong>
          <p style={{ margin: 0 }}>Anchored under the trigger, grows right.</p>
        </Popover>
      </div>
      <div
        ref={wrapB}
        className={styles.previewHoverCard}
        style={{ position: 'relative', justifyContent: 'space-between' }}
      >
        <span>Right-start</span>
        <button type="button" onClick={() => setOpenB(o => !o)}>Toggle</button>
        <Popover open={openB} onClose={() => setOpenB(false)} anchorRef={wrapB} placement="right-start">
          <strong>Right start</strong>
          <p style={{ margin: 0 }}>Anchored to the right of the trigger.</p>
        </Popover>
      </div>
    </div>
  );
}

function PreviewInfoTooltip() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>Monitoring</span>
        <InfoTooltip message="Live view of your system's CPU, memory, network, and app-focus activity." side="right" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Cooling</span>
        <InfoTooltip message="Shape how fans respond to temperature. Build curves, assign them to fan channels, and monitor live readings." side="bottom" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Devices</span>
        <InfoTooltip message="Every USB device Nexus can see. Browse the supported-hardware catalogue or inspect the raw USB table." side="top" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>With action</span>
        <InfoTooltip message="This feature was removed." side="right" action={{ label: 'Remove', onClick: () => {} }} />
      </div>
    </div>
  );
}

function PreviewHoverTooltip() {
  return (
    <div className={styles.previewStack}>
      <div className="chip-group" style={{ display: 'flex', gap: '0.3rem' }}>
        <HoverTooltip title="Fixed" body="Hold a constant duty regardless of temperature." side="bottom">
          <button type="button" className="chip-action chip-active" aria-label="Fixed">
            <Monitor size={14} aria-hidden />
          </button>
        </HoverTooltip>
        <HoverTooltip title="Linear" body="Ramp duty smoothly between a min and max temperature." side="bottom">
          <button type="button" className="chip-action" aria-label="Linear">
            <Sparkles size={14} aria-hidden />
          </button>
        </HoverTooltip>
        <HoverTooltip title="Custom" body="Multi-point shape. Drag points to adjust, double-click to add, right-click to remove." side="bottom">
          <button type="button" className="chip-action" aria-label="Custom">
            <Palette size={14} aria-hidden />
          </button>
        </HoverTooltip>
      </div>
      <HoverTooltip body="Single-line variant - just a body, no title." side="right">
        <button type="button" className="chip-action" aria-label="Body only">
          <Settings size={14} aria-hidden />
        </button>
      </HoverTooltip>
      <HoverTooltip
        title="Multi-line variant"
        body={<>Line one<br />Line two<br />Line three</>}
        side="right"
      >
        <button type="button" className="chip-action" aria-label="Multi-line body">
          <AlertTriangle size={14} aria-hidden />
        </button>
      </HoverTooltip>
    </div>
  );
}

function PreviewChartHoverTooltip() {
  return (
    <div style={{ position: 'relative', height: 90 }}>
      <ChartHoverTooltip>
        <ChartTooltipHeader><span>14:32:05</span></ChartTooltipHeader>
        <ChartTooltipRow color="var(--accent)" name="Temperature">
          <ChartTooltipVal>45°C</ChartTooltipVal>
        </ChartTooltipRow>
        <ChartTooltipRow color="var(--accent-glow)" name="Fan duty">
          <ChartTooltipVal>33%</ChartTooltipVal>
        </ChartTooltipRow>
      </ChartHoverTooltip>
    </div>
  );
}

function PreviewDeviceWarningIcon() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>Y70 Touch Display</span>
        <DeviceWarningIcon code="usb-disconnected" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Unknown code</span>
        <DeviceWarningIcon code="some-future-code" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Chip (Devices list)</span>
        <DeviceWarningIcon code="usb-disconnected" chip />
        <DeviceWarningIcon code="access-denied" chip />
        <DeviceWarningIcon code="some-future-code" chip />
      </div>
    </div>
  );
}

function PreviewWarningIcon() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>Fan 1</span>
        <WarningIcon message="Fan 1 is set to a low fixed speed" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Critical tone</span>
        <WarningIcon message="The CPU is over its limit. Cooling needs your attention now." tone="critical" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Bare, inside a button</span>
        <WarningIcon bare message="Hover only, for use inside a button" />
      </div>
    </div>
  );
}

function PreviewDeviceGroupIcon() {
  const rows: Array<[label: string, id: string, iconType?: string]> = [
    ['Motherboard (OpenRGB)', 'openrgb-1', 'motherboard'],
    ['GPU (OpenRGB)', 'openrgb-2', 'gpu'],
    ['RAM (OpenRGB)', 'openrgb-3', 'dram'],
    ['Motherboard headers (cooling)', 'motherboard'],
    ['HYTE NP50', 'np50:ABCD'],
    ['HYTE SmartHub', 'smarthub:1'],
    ['Lian Li hub', 'lianli:hub'],
    ['Philips Hue', 'hue:bridge', 'bulb'],
    ['Unknown device', 'something-else'],
  ];
  return (
    <div className={styles.previewStack}>
      {rows.map(([label, id, iconType]) => (
        <div key={id} className={styles.previewHoverCard}>
          <DeviceGroupIcon id={id} iconType={iconType} />
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function PreviewRowGlyph() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>Dim (default)</span>
        <RowGlyph icon={<Link2Off size={14} aria-hidden />} label="Nexus Control is off" />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Accent</span>
        <RowGlyph icon={<HardDriveDownload size={14} aria-hidden />} label="Update available" tone="accent" />
      </div>
    </div>
  );
}

function PreviewDeviceUpdateIcon() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>HYTE Q60</span>
        <DeviceUpdateIcon />
      </div>
      <div className={styles.previewHoverCard}>
        <span>Chip (Devices list)</span>
        <DeviceUpdateIcon chip />
      </div>
    </div>
  );
}

function PreviewNexusControlOffIcon() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard}>
        <span>Corsair iCUE LINK Hub</span>
        <NexusControlOffIcon />
      </div>
    </div>
  );
}

function PreviewNexusControlCard() {
  const [checked, setChecked] = useState(true);
  return <NexusControlCard checked={checked} onChange={() => setChecked(c => !c)} />;
}

function PreviewPageHero() {
  return <PageHero page="cooling" />;
}

function PreviewFeatureDisabled() {
  return <FeatureDisabled feature="lighting" />;
}

function PreviewCardDeleteButton() {
  const [items, setItems] = useState(['Curve A', 'Media clip']);
  return (
    <div className={styles.previewStack}>
      {items.map(name => (
        <div key={name} className={styles.previewHoverCard}>
          <span>{name}</span>
          <CardDeleteButton onDelete={() => setItems(xs => xs.filter(x => x !== name))}
            ariaLabel={`Delete ${name}`} />
        </div>
      ))}
      {items.length === 0 && <span>All removed</span>}
    </div>
  );
}

function PreviewEditHint() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard} style={{ position: 'relative', minHeight: 90 }}>
        <span>Effect</span>
        <EditHint label="Edit effect" />
      </div>
    </div>
  );
}

function PreviewSparkline() {
  const values = Array.from({ length: 30 }, (_, i) => 30 + Math.sin(i / 3) * 20 + sampleNoise(i, 1));
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <Sparkline values={values} width={140} height={32} />
      <Sparkline values={values} width={140} height={32} fillOnly />
    </div>
  );
}

function PreviewSensorCard() {
  const stub = (id: string, name: string, value: number): HardwareSensor => ({
    id, name, type: 'Temperature', value, units: '°C', formatted: `${value}°C`,
    parent: { id: 'cpu', name: 'CPU' },
  });
  return <SensorCard title="CPU Temperatures" subtitle="Sample" sensors={[
    stub('1', 'CPU Package', 56),
    stub('2', 'CPU Core 0', 54),
    stub('3', 'CPU Core 1', 58),
  ]} />;
}

function PreviewCard() {
  return (
    <Card title="Sample card" subtitle="Compose into bespoke surfaces" icon={<HardDrive size={18} />}>
      <p className={styles.previewText}>Card primitive owns background, border, padding, and the title row.</p>
    </Card>
  );
}

function PreviewSystemSpecsPanel() {
  return (
    <div className={styles.previewStack}>
      <SystemSpecsPanel
        rows={[
          { label: 'Processor', value: 'AMD Ryzen 7 9800X3D' },
          { label: 'Motherboard', value: 'ASUS ROG Crosshair' },
          { label: 'Memory', value: '64 GB DDR5-6000' },
        ]}
        copyLabel="Copy"
        copiedLabel="Copied!"
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
        <SystemSpecsPanel
          variant="tiles"
          rows={[
            { icon: <Monitor size={20} />, label: 'GPU', value: 'RTX 5080' },
            { icon: <Monitor size={20} />, label: 'OS', value: 'Windows 11' },
          ]}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
        <SystemSpecsPanel
          variant="tiles"
          iconInline
          rows={[
            { icon: <Monitor size={16} />, label: 'GPU', value: '42%' },
            { icon: <Monitor size={16} />, label: 'VRAM', value: '3.1 GB' },
          ]}
        />
      </div>
    </div>
  );
}

function PreviewSpecList() {
  return (
    <SpecList
      rows={[
        { key: 'cpu', label: 'Processor', value: 'Sample 8-Core Processor' },
        { key: 'gpu', label: 'Graphics Card', value: 'Sample Graphics 16GB with a model name long enough to wrap onto a second line' },
        { key: 'ram', label: 'Memory', value: '32 GB DDR5-6000 (2 x 16 GB)' },
      ]}
    />
  );
}

function PreviewInfoList() {
  return (
    <InfoList>
      <InfoRow label="Vendor" value="Sample Co." />
      <InfoRow label="Category" value="Mouse" capitalize />
      <InfoRow label="Wireless" value="Yes" tone="accent" />
      <InfoRow label="Firmware" value="1.4.2" tone="dim" />
    </InfoList>
  );
}

function PreviewStatTile() {
  return (
    <div style={{ display: 'flex', gap: '10px' }}>
      <StatTile label="Avg FPS" value="132" />
      <StatTile label="Sessions" value="5" />
    </div>
  );
}

function PreviewViewHeader() {
  const [active, setActive] = useState('one');
  return <ViewHeader title="Sample View" tabs={[
    { key: 'one', label: 'Tab One' }, { key: 'two', label: 'Tab Two' },
  ]} activeTab={active} onTabChange={setActive} />;
}

function PreviewTabs() {
  const [active, setActive] = useState('day');
  const [paused, setPaused] = useState(false);
  return <Tabs
    tabs={[
      { key: 'day', label: 'Day', tooltip: 'Hourly view' },
      { key: 'week', label: 'Week', tooltip: 'Daily view' },
      {
        key: 'month', label: 'Month', tooltip: 'Weekly view',
        // Trailing control demo: only shown on the active tab, mirroring the
        // Lighting page's per-tab pause toggle. Tabs renders this as a
        // sibling of the tab's own button (not nested inside it), so its
        // click never reaches the tab's onChange.
        trailing: active === 'month' ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={paused ? 'Resume' : 'Pause'}
            onClick={e => { e.stopPropagation(); setPaused(p => !p); }}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setPaused(p => !p); }
            }}
            style={{ display: 'inline-flex', cursor: 'pointer', opacity: paused ? 1 : 0.6 }}
          >
            <Pause size={12} />
          </span>
        ) : undefined,
      },
      { key: 'app', label: 'App' },
    ]}
    activeKey={active}
    onChange={setActive}
  />;
}

function PreviewViewSwitch() {
  const [value, setValue] = useState<'2d' | '3d'>('3d');
  return <ViewSwitch ariaLabel="Sample view switch" value={value} onChange={setValue} labels={{ '2d': 'Layout', '3d': 'Desk' }} />;
}

function PreviewChipGroup() {
  const [active, setActive] = useState('balanced');
  return <ChipGroup
    ariaLabel="Sample chip group"
    options={[
      { key: 'quiet', label: 'Quiet', tooltip: 'Prefer quiet' },
      { key: 'balanced', label: 'Balanced', tooltip: 'Prefer balanced' },
      { key: 'turbo', label: 'Turbo', tooltip: 'Prefer turbo' },
    ]}
    activeKey={active}
    onChange={setActive}
  />;
}

function PreviewChipGroupMulti() {
  const [active, setActive] = useState<ReadonlySet<string>>(new Set(['port1', 'port3']));
  return <ChipGroup
    ariaLabel="Sample multi-select chip group"
    multiSelect
    options={[
      { key: 'port1', label: 'Port 1' },
      { key: 'port2', label: 'Port 2' },
      { key: 'port3', label: 'Port 3' },
      { key: 'port4', label: 'Port 4' },
    ]}
    activeKeys={active}
    onToggleKey={key => setActive(prev => {
      const next = new Set(prev);
      if (next.has(key)) { next.delete(key); } else { next.add(key); }
      return next;
    })}
  />;
}

const COACHMARK_PREVIEW_ID = 'storybook-coachmark';
const COACHMARK_PREVIEW_SELECTOR = `[data-coachmark="${COACHMARK_PREVIEW_ID}"]`;

function PreviewCoachmark() {
  const [shown, setShown] = useState(false);
  return (
    <div className={styles.previewStack} style={{ width: 320, height: 150 }}>
      <Button size="sm" data-coachmark={COACHMARK_PREVIEW_ID} onClick={() => setShown(s => !s)}>
        {shown ? 'Hide the hint' : 'Show the hint'}
      </Button>
      {shown && (
        <Coachmark
          hintId={COACHMARK_PREVIEW_ID}
          target={COACHMARK_PREVIEW_SELECTOR}
          title="Calibrate your fans"
          body="Run it once so curves match their real speeds."
          dismissLabel="Dismiss"
          onDismiss={() => setShown(false)}
        />
      )}
    </div>
  );
}

function PreviewNotice() {
  return (
    <div className={styles.previewStack} style={{ width: 560 }}>
      <Notice tone="info" role="status">
        <span>Info: a custom preset is active. Switch to advanced mode to manage it.</span>
      </Notice>
      <Notice tone="warning" role="status" actions={<Button size="sm">Action</Button>}>
        <span>Warning: something may need attention.</span>
        <NoticeSecondary>A dimmer line gives the cause.</NoticeSecondary>
      </Notice>
      <Notice tone="critical" role="alert">
        <span>Critical: all fans are running at full speed.</span>
      </Notice>
    </div>
  );
}

function PreviewCheckbox() {
  const [on, setOn] = useState(false);
  return (
    <div className={styles.previewStack}>
      <Checkbox checked={on} onChange={setOn} label="Don't warn me again" />
      <Checkbox checked disabled onChange={() => {}} label="Disabled and ticked" />
    </div>
  );
}

function PreviewInlineError() {
  return <InlineError>Couldn't change the setting.</InlineError>;
}

function PreviewWideConfirmModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Open wide dialog with warning bullets
      </button>
      <ConfirmModal
        open={open}
        destructive={false}
        size="wide"
        bulletTone="warning"
        title="Cooling may not protect your CPU"
        message="These channels may not cool the CPU enough:"
        bullets={['Fan #1 follows GPU Fan 1, which can stop at idle', 'Fan #4 is set to a low fixed speed']}
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      >
        <Checkbox checked={false} onChange={() => {}} label="Don't warn me again" />
      </ConfirmModal>
    </>
  );
}

function PreviewConfirmModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Delete sample item
      </button>
      <ConfirmModal
        open={open}
        title="Delete item?"
        message={'This cannot be undone.\nThe item will be permanently removed.'}
        note="Only applies to this device. Other profiles are unaffected."
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      >
        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--text-dim)' }}>
          children renders extra content here, e.g. a password field for a destructive confirm.
        </p>
      </ConfirmModal>
    </>
  );
}

// Searches the live service: the catalog runs inside the app, and without a
// Klipy key the picker shows its own unavailable state, which is a state worth
// previewing too.
function PreviewKlipyPicker() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Browse GIFs
      </button>
      {last && <p className={styles.previewNote}>Last pick: <strong>{last}</strong></p>}
      <KlipyPicker
        open={open}
        busySlug={busy}
        onPick={gif => {
          setBusy(gif.slug);
          window.setTimeout(() => { setBusy(null); setLast(gif.title || gif.slug); setOpen(false); }, 600);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function PreviewPromptModal() {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const existing = ['Default', 'Gaming', 'Quiet'];
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        New Profile
      </button>
      {last && <p className={styles.previewNote}>Last submitted: <strong>{last}</strong></p>}
      <PromptModal
        open={open}
        title="New Profile"
        message="Enter a name for the new profile:"
        placeholder="e.g. Streaming"
        maxLength={20}
        validate={(raw) => {
          const trimmed = raw.trim();
          if (!trimmed) return null;
          const dupe = existing.some(n => n.toLowerCase() === trimmed.toLowerCase());
          return dupe ? 'A profile with this name already exists.' : null;
        }}
        onConfirm={(value) => { setLast(value); setOpen(false); }}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

const sampleNoise = (index: number, seed: number) => ((index * 37 + seed * 17) % 11) / 2;

function PreviewTimeSeriesChart() {
  const DAY = 86_400_000;
  const [now] = useState(() => Date.now());
  const points = (base: number, amp: number, seedOffset: number) => Array.from({ length: 48 }, (_, i) => {
    const t = now - (48 - i) * (DAY / 8);
    const avg = base + amp * Math.sin(i / 4 + seedOffset) + sampleNoise(i, seedOffset);
    return { t, avg, max: avg + 4 };
  });
  const tempPoints = Array.from({ length: 48 }, (_, i) => {
    const t = now - (48 - i) * (DAY / 8);
    const avg = 55 + 30 * Math.sin(i / 3) + sampleNoise(i, 4) * 2;
    return { t, avg, max: avg + 5 };
  });
  const rpmPoints = Array.from({ length: 48 }, (_, i) => {
    const t = now - (48 - i) * (DAY / 8);
    const avg = 1200 + 600 * Math.sin(i / 3) + sampleNoise(i, 6) * 30;
    return { t, avg, max: avg + 40 };
  });
  // Covers the event lane: a clustered pair, a plain marker, and a privacy
  // session still in use (endT null), which draws its bar to the right edge.
  const laneEvents = [
    { key: 'e1', id: 1, t: now - DAY * 4, kind: 'app-open' as const, label: 'Chrome', detail: null, custom: false, endT: null },
    { key: 'e2', id: 2, t: now - DAY * 4 + 60_000, kind: 'usb-attach' as const, label: 'Keyboard', detail: '1234:ABCD', custom: false, endT: null },
    { key: 'e3', id: 3, t: now - DAY * 2, kind: 'custom' as const, label: 'Started the render', detail: null, custom: true, endT: null },
    { key: 'e4', id: null, t: now - DAY, kind: 'privacy-webcam' as const, label: 'Zoom', detail: null, custom: false, endT: null },
  ];
  return (
    <TimeSeriesChart
      series={[
        { id: 'cpu', name: 'CPU', color: '#8b5cf6', points: points(55, 12, 0) },
        { id: 'gpu', name: 'GPU', color: '#22d3ee', points: points(48, 18, 2) },
      ]}
      events={laneEvents}
      renderEventTooltip={e => e.label}
      height={220}
      valueFormat={v => `${Math.round(v)}°C`}
      xTickFormat={t => new Date(t).toLocaleDateString(undefined, { weekday: 'short' })}
      avgLabel="Avg"
      maxLabel="Max"
      yAxisSide="right"
      ribbons={[
        { points: tempPoints, fill: 'var(--accent)', valueLabel: `${Math.round(tempPoints[tempPoints.length - 1].avg)}°C` },
        { points: rpmPoints, fill: 'var(--accent)', valueLabel: `${Math.round(rpmPoints[rpmPoints.length - 1].avg)} RPM` },
      ]}
      tooltipExtra={() => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--separator)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: '#8b5cf6', flexShrink: 0 }} />
          <span style={{ fontSize: 'var(--type-small)', color: 'var(--text-dim)' }}>Chrome</span>
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontSize: 'var(--type-mini)' }}>20m</span>
        </div>
      )}
    />
  );
}

function PreviewTimelineBrush() {
  const DAY = 86_400_000;
  const [now] = useState(() => Date.now());
  const domainStart = now - 7 * DAY;
  const [range, setRange] = useState<[number, number]>([now - DAY, now]);
  const silhouette = Array.from({ length: 200 }, (_, i) => ({
    t: domainStart + (i / 199) * (now - domainStart),
    v: 40 + 20 * Math.sin(i / 6) + sampleNoise(i, 1) * 2,
  }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <TimelineBrush
        domainStart={domainStart}
        domainEnd={now}
        from={range[0]}
        to={range[1]}
        onChange={(from, to) => setRange([from, to])}
        silhouette={silhouette}
        ariaLabel="Time range"
        ariaValueText={(from, to) => `${new Date(from).toLocaleString()} to ${new Date(to).toLocaleString()}`}
        formatEdgeLabels={(start, end) => [
          {
            day: new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            time: new Date(start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
          },
          {
            day: new Date(end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            time: new Date(end).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
          },
        ]}
      />
    </div>
  );
}

function PreviewEventTimeline() {
  const [now] = useState(() => Date.now());
  const HOUR = 3_600_000;
  const lanes = [
    { id: 'appCrash', label: 'App crash' },
    { id: 'whea', label: 'WHEA' },
    { id: 'tdr', label: 'GPU reset' },
  ];
  const events = [
    { id: 'e1', laneId: 'appCrash', t: now - 20 * HOUR, color: 'var(--bad)', weight: 2 },
    { id: 'e2', laneId: 'appCrash', t: now - 19.7 * HOUR, color: 'var(--bad)', weight: 2 },
    { id: 'e3', laneId: 'whea', t: now - 12 * HOUR, color: 'var(--warn)', weight: 1 },
    { id: 'e4', laneId: 'whea', t: now - 5 * HOUR, color: 'var(--warn)', weight: 1 },
    { id: 'e5', laneId: 'tdr', t: now - 2 * HOUR, color: 'var(--warn)', weight: 1 },
  ];
  return (
    <EventTimeline
      lanes={lanes}
      events={events}
      domain={[now - 24 * HOUR, now]}
      xTickFormat={t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric' })}
      renderTooltip={cluster => (
        <div style={{ fontSize: 'var(--type-small)' }}>
          {cluster.events.length} event{cluster.events.length > 1 ? 's' : ''} in {cluster.laneId}
        </div>
      )}
    />
  );
}

function PreviewSupportedDevicesModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Browse catalog
      </button>
      <SupportedDevicesModal
        open={open}
        onClose={() => setOpen(false)}
        source="all"
      />
    </>
  );
}

const SUPPORTED_DEVICES_LIST_STUB: SupportedDeviceRow[] = [
  { vendor: 'HYTE', model: 'Keeb TKL', category: 'keyboard', vendorId: '0x3402', productId: '0x0300', capabilities: ['rgb'], source: 'nexus' },
  { vendor: 'Corsair', model: 'iCUE LINK Hub', category: 'lighting', vendorId: '0x1B1C', productId: '0x0C3F', capabilities: ['RGB', 'Fan Control'], source: 'openrgb' },
  { vendor: 'Elgato', model: 'Stream Deck MK.2', category: 'controller', vendorId: '0x0FD9', productId: '0x0080', capabilities: ['keys', 'brightness', 'screen'], source: 'nexus' },
  { vendor: 'NZXT', model: 'Kraken Elite RGB', category: 'cooling', vendorId: '0x1E71', productId: '0x2007', capabilities: ['RGB', 'LCD', 'Pump Speed'], source: 'openrgb' },
];

function PreviewSupportedDevicesList() {
  return (
    <SupportedDevicesList
      devices={SUPPORTED_DEVICES_LIST_STUB}
      detectedVidPids={new Set(['0x1532:0x0290'])}
    />
  );
}

function PreviewSupportedBrands() {
  const [brand, setBrand] = useState('');
  return (
    <div>
      <SupportedBrands onSelect={setBrand} query={brand} />
      <p>{brand}</p>
    </div>
  );
}

function PreviewSupportedDevicesPager() {
  const [page, setPage] = useState(0);
  return <SupportedDevicesPager page={page} pageCount={5} onPrev={() => setPage(p => Math.max(0, p - 1))} onNext={() => setPage(p => Math.min(4, p + 1))} />;
}

function PreviewHsvPicker() {
  const [color, setColor] = useState(DEFAULT_ACCENT);
  return <div className={styles.previewHsv}>
    <HsvPicker value={color} onPreview={setColor} onCommit={setColor} />
  </div>;
}

function PreviewPaletteRing() {
  const [hue, setHue] = useState(0.05);
  const [colorize, setColorize] = useState(0.5);
  return <PaletteRing
    hue={hue}
    colorize={colorize}
    onChange={(h, c) => { setHue(h); setColorize(c); }}
    onCommit={() => { /* no-op for preview */ }}
  />;
}

const EFFECT_TEMPLATE_PREVIEW_EFFECT = 'aurora';

function resolvePreviewEffectState(
  effect: string,
  bundle: EffectTemplateBundle,
  index = bundle.selected,
): EffectState {
  const base = defaultStateFor(effect);
  const slot = bundle.slots[index];
  return slot
    ? { ...base, ...slot, params: { ...base.params, ...slot.params } }
    : base;
}

function mergePreviewEffectState(prev: EffectState, patch: Partial<EffectState>): EffectState {
  return {
    ...prev,
    ...patch,
    params: patch.params ? { ...prev.params, ...patch.params } : prev.params,
  };
}

// Upgrades the preview bundle from the baseline to the canonical defaults once
// the session cache holds them (fetching if a lighting surface hasn't already).
function useAnimateDefaultsBundle(): [EffectTemplateBundle, (b: EffectTemplateBundle) => void] {
  const [bundle, setBundle] = useState(() => defaultTemplatesFor(EFFECT_TEMPLATE_PREVIEW_EFFECT, cachedAnimateDefaults()));
  useEffect(() => {
    if (cachedAnimateDefaults()) return;
    let cancelled = false;
    fetchAnimateDefaults().then(defaults => {
      if (!cancelled && defaults) setBundle(defaultTemplatesFor(EFFECT_TEMPLATE_PREVIEW_EFFECT, defaults));
    });
    return () => { cancelled = true; };
  }, []);
  return [bundle, setBundle];
}

function PreviewEffectTemplateSelector() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [bundle] = useAnimateDefaultsBundle();
  return (
    <EffectTemplateSelector
      className={styles.previewTemplateSelector}
      effect={EFFECT_TEMPLATE_PREVIEW_EFFECT}
      slots={bundle.slots}
      activeIndex={activeIndex}
      onSelect={setActiveIndex}
      ariaLabel="Preset thumbnails preview"
    />
  );
}

function PreviewEffectControls() {
  const [bundle, setBundle] = useAnimateDefaultsBundle();
  const [state, setState] = useState(() => (
    resolvePreviewEffectState(EFFECT_TEMPLATE_PREVIEW_EFFECT, bundle)
  ));
  // Follow the async baseline-to-canonical bundle upgrade into the controls.
  useEffect(() => {
    setState(resolvePreviewEffectState(EFFECT_TEMPLATE_PREVIEW_EFFECT, bundle));
  }, [bundle]);

  const selectTemplate = (index: number) => {
    const selected = Math.min(Math.max(index, 0), bundle.slots.length - 1);
    const next = { ...bundle, selected };
    setBundle(next);
    setState(resolvePreviewEffectState(EFFECT_TEMPLATE_PREVIEW_EFFECT, next));
  };

  const updateState = (patch: Partial<EffectState>) => {
    const next = mergePreviewEffectState(state, patch);
    const slots = [...bundle.slots];
    slots[bundle.selected] = next;
    setState(next);
    setBundle({ ...bundle, slots });
  };

  const reset = () => {
    const next = defaultTemplatesFor(EFFECT_TEMPLATE_PREVIEW_EFFECT, cachedAnimateDefaults());
    setBundle(next);
    setState(resolvePreviewEffectState(EFFECT_TEMPLATE_PREVIEW_EFFECT, next));
  };

  return (
    <div className={styles.previewEffectControls}>
      <EffectControls
        effect={EFFECT_TEMPLATE_PREVIEW_EFFECT}
        state={state}
        bundle={bundle}
        onTemplateSelect={selectTemplate}
        canReset
        onChange={updateState}
        onCommit={() => { /* no-op for preview */ }}
        onReset={reset}
      />
    </div>
  );
}

// Self-contained (no props) - reads real localStorage on mount, so this
// renders whatever paired PCs, if any, actually exist in this browser.
function PreviewPairedPcsContent() {
  return <PairedPcsContent />;
}

function PreviewEffectCard() {
  const [active, setActive] = useState<'overlayA' | 'overlayB' | 'media' | null>('overlayA');
  return (
    <div className={styles.previewStack}>
      {/* Overlay layout: shared by the lighting shader browser and the panel
          Theme animation picker - full-bleed thumbnail, label over the lower
          third. */}
      <div className={styles.previewGridTwo}>
        <EffectCard
          overlay
          label="Aurora"
          thumbUrl={null}
          active={active === 'overlayA'}
          onClick={() => setActive('overlayA')}
        />
        <EffectCard
          overlay
          label="Orange"
          thumbUrl={null}
          active={active === 'overlayB'}
          onClick={() => setActive('overlayB')}
        />
      </div>
      {/* Static placeholder: shown when GPU is unavailable (no thumbnail can
          be generated). Non-animated so it doesn't imply a loading state. */}
      <div className={styles.previewGridTwo}>
        <EffectCard
          overlay
          label="Plasma"
          thumbUrl={null}
          thumbStatic
          active={false}
          onClick={() => {}}
        />
      </div>
      {/* Default (caption-below) layout: media library grid, meta line +
          hover-reveal delete. */}
      <div className={styles.previewGridTwo}>
        <EffectCard
          asDiv
          label="Galaxy loop"
          thumbUrl={null}
          active={active === 'media'}
          onClick={() => setActive('media')}
          meta="3.4s"
          onDelete={() => { /* preview */ }}
          deleteAriaLabel="Delete"
        />
        {/* Disabled while another item talks to the device: dimmed, no hover, clicks and delete ignored. */}
        <EffectCard
          asDiv
          label="Nebula"
          thumbUrl={null}
          active={false}
          disabled
          onClick={() => {}}
          meta="2.1s"
          onDelete={() => { /* preview */ }}
          deleteAriaLabel="Delete"
        />
      </div>
    </div>
  );
}

function PreviewDeviceModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Open sample modal
      </button>
      <DeviceModal open={open} onClose={() => setOpen(false)} title="Sample modal">
        <p className={styles.previewModalBody}>
          DeviceModal wraps the standard escape-to-close + click-outside dismiss + X-button pattern.
        </p>
      </DeviceModal>
    </>
  );
}

function PreviewSlideout() {
  const [side, setSide] = useState<'right' | 'left' | null>(null);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setSide('right')}>
        Open slideout (right)
      </button>
      <button type="button" className={styles.previewBtn} onClick={() => setSide('left')}>
        Open slideout (left)
      </button>
      <Slideout
        open={side !== null}
        onClose={() => setSide(null)}
        side={side ?? 'right'}
        title="Sample slideout"
      >
        <p className={styles.previewModalBody}>
          Edge-anchored slide-in panel matching the panel editor's desktop add-widget drawer look.
          `side` picks the edge it docks to and slides in from.
        </p>
      </Slideout>
    </>
  );
}

function PreviewOverlay() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Open bare overlay
      </button>
      <Overlay open={open} onClose={() => setOpen(false)} variant="dialog" className={styles.previewOverlaySurface}>
        <p className={styles.previewModalBody}>
          Overlay only ships the backdrop + dismiss behavior; the consumer brings the surface chrome.
        </p>
        <button type="button" className={styles.previewBtn} onClick={() => setOpen(false)}>Close</button>
      </Overlay>
    </>
  );
}

function PreviewRangeSliderTemp() {
  const [v, setV] = useState<[number, number]>([35, 75]);
  return (
    <RangeSlider
      orientation="stacked"
      editable
      label="Temperature"
      value={v}
      min={20}
      max={100}
      formatValue={x => `${x}°`}
      onChange={setV}
    />
  );
}

function PreviewRangeSliderSpeed() {
  const [v, setV] = useState<[number, number]>([30, 90]);
  return (
    <RangeSlider
      orientation="stacked"
      editable
      label="Speed"
      value={v}
      min={0}
      max={100}
      formatValue={x => `${x}%`}
      onChange={setV}
    />
  );
}

function PreviewRangeSliderAlert() {
  const [v, setV] = useState<[number, number]>([20, 85]);
  const [lowOn, setLowOn] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setLowOn(on => !on)}>{lowOn ? 'Low bound on' : 'Low bound off'}</button>
      <RangeSlider
        orientation="stacked"
        editable
        softBounds
        label="Temperature"
        value={v}
        min={0}
        max={120}
        lowEnabled={lowOn}
        outsideTone="bad"
        marker={{ value: 62, label: '62°C' }}
        formatValue={x => `${x}°C`}
        onChange={setV}
      />
    </>
  );
}

function PreviewColorPickerWithPresets() {
  const [color, setColor] = useState<string>(PRESET_ACCENTS[0]);
  const [custom, setCustom] = useState('');
  return (
    <ColorPickerWithPresets
      value={color}
      presets={PRESET_ACCENTS}
      onPreview={setColor}
      onCommit={setColor}
      allowCustom
      customColor={custom}
      onCustomCommit={setCustom}
    />
  );
}

function PreviewPager() {
  const [page, setPage] = useState(0);
  return <Pager page={page} pageCount={5} onPageChange={setPage} />;
}

function PreviewSearchInput() {
  const [q, setQ] = useState('');
  return <SearchInput value={q} onChange={setQ} placeholder="Search..." />;
}

function PreviewRailSearch() {
  const search = useRailSearch();
  return (
    <div className={styles.previewStack}>
      <RailSearchButton open={search.open} onToggle={search.toggle} label="Search devices" />
      {search.open && (
        <RailSearchField query={search.query} onChange={search.setQuery} onClose={search.close} placeholder="Name or group..." />
      )}
    </div>
  );
}

function PreviewClipboardRow() {
  const [nowMs] = useState(() => Date.now());
  const items = clipboardPreview(nowMs).items;
  const statuses = ['idle', 'copied', 'failed', 'idle', 'idle', 'idle'] as const;
  return (
    <ul style={{ width: 360, margin: 0, padding: 0, color: 'var(--text)' }}>
      {items.map((item, n) => (
        <ClipboardRow
          key={item.id}
          item={item}
          nowMs={nowMs}
          status={statuses[n]}
          onCopy={() => {}}
          onRemove={() => {}}
          compact={n >= 3}
          loadThumbnail={false}
          thumbnailSrc={item.kind === 'image' ? CLIPBOARD_PREVIEW_THUMBNAIL : undefined}
        />
      ))}
    </ul>
  );
}

function PreviewToggle() {
  const [on, setOn] = useState(true);
  return <Toggle checked={on} onChange={setOn} ariaLabel="Sample toggle" />;
}

function PreviewButtonMatrix() {
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewRow}>
        <Button size="sm">Small</Button>
        <Button size="md">Medium</Button>
        <Button size="lg">Large</Button>
      </div>
      <div className={styles.previewRow}>
        <Button tone="neutral">Neutral</Button>
        <Button tone="accent">Accent</Button>
        <Button tone="danger">Danger</Button>
        <Button tone="danger-solid">Danger solid</Button>
        <Button tone="ghost">Ghost</Button>
      </div>
      <div className={styles.previewRow}>
        <Button icon={<Plus size={16} />}>Add</Button>
        <Button icon={<Download size={16} />} tone="accent">Install</Button>
        <Button icon={<Settings size={16} />} aria-label="Settings" />
        <Button icon={<X size={16} />} aria-label="Close" tone="ghost" />
      </div>
      <div className={styles.previewRow}>
        <Button pill>Pill</Button>
        <Button pill tone="accent">Active</Button>
        <Button loading>Saving</Button>
        <Button loading loadingHidesLabel tone="danger">End task</Button>
        <Button disabled>Disabled</Button>
      </div>
    </div>
  );
}


function PreviewSkipOnboardingButton() {
  return (
    <div className={styles.previewStack}>
      <div style={{ position: 'relative', minHeight: 64 }}>
        <SkipOnboardingButton onSkip={() => { /* preview only */ }} />
      </div>
    </div>
  );
}

function PreviewOnboardingNote() {
  return (
    <div className={styles.previewStack}>
      <OnboardingNote>You can change these settings any time.</OnboardingNote>
    </div>
  );
}

function PreviewOnboardingHeader() {
  return (
    <div className={styles.previewStack}>
      <OnboardingHeader onBack={() => { /* preview only */ }} onSkip={() => { /* preview only */ }} />
    </div>
  );
}

function PreviewOnboardingFooter() {
  return (
    <div className={styles.previewStack}>
      <OnboardingFooter label="Continue" onContinue={() => { /* preview only */ }}>
        <OnboardingNote>You can change these settings any time.</OnboardingNote>
      </OnboardingFooter>
    </div>
  );
}

function PreviewEndTaskButton() {
  // Swallowed in capture phase so the click never reaches EndTaskButton's own
  // handler - it calls the real /conflicts/kill endpoint with no override prop.
  return (
    <div className={styles.previewStack}>
      <div className={styles.previewHoverCard} onClickCapture={e => e.stopPropagation()}>
        <span>iCUE</span>
        <EndTaskButton conflictId="preview-icue" />
      </div>
    </div>
  );
}

function PreviewWatchlistFifty() {
  const [q, setQ] = useState('');
  const sections = groupedRules(watchlistFixture(50)).map(sec => ({ ...sec, rules: sec.rules.filter(r => r.sensor.name.toLowerCase().includes(q.trim().toLowerCase())) })).filter(sec => sec.rules.length > 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
      <SearchInput value={q} onChange={setQ} placeholder="Search sensors" />
      {sections.map(sec => (
        <div key={sec.group} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ opacity: 0.6, fontSize: 11 }}>{sec.group}</span>
          {sec.rules.map(r => (
            <StatusRow key={r.id} name={r.sensor.name} chip={<Badge label="OK" color="var(--good)" />} value="42" dimmed={!r.enabled} onSelect={() => {}} />
          ))}
        </div>
      ))}
    </div>
  );
}

function PreviewStatusRow() {
  return (
    <div className={styles.previewStack}>
      <StatusRow name="AMD Ryzen 7 9800X3D" subtitle="Core (Tctl/Tdie)" value="61 C" chip={<Badge label="OK" color="var(--good)" />} toggle={<Toggle checked onChange={() => {}} ariaLabel="Enabled" />} onSelect={() => {}} />
      <StatusRow name="CPU Package" value="45 C" chip={<Badge label="OK" color="var(--good)" />} toggle={<Toggle checked onChange={() => {}} ariaLabel="Enabled" />} selected onSelect={() => {}} />
      <StatusRow name="GPU Hot Spot" toggle={<Toggle checked={false} onChange={() => {}} ariaLabel="Enabled" />} dimmed onSelect={() => {}} />
      <StatusRow name="NVIDIA GeForce RTX 5080 GPU Core Voltage" value="0.87 V" chip={<Badge label="OK" color="var(--good)" />} toggle={<Toggle checked onChange={() => {}} ariaLabel="Enabled" />} onSelect={() => {}} />
      <StatusRow name="Pump" value="1,108 RPM 31%" chip={<Badge label="Stalled" color="var(--bad)" />} danger toggle={<Toggle checked onChange={() => {}} ariaLabel="Monitor" />} />
    </div>
  );
}

function PreviewConflictAppCard() {
  // Swallowed in capture phase, same as PreviewEndTaskButton - the card's End
  // Task button and its owner switch call the real /conflicts/kill endpoint
  // with no override prop.
  return (
    <div className={styles.previewStack} onClickCapture={e => e.stopPropagation()}>
      <ConflictAppCard conflict={{ id: 'preview-icue', displayName: 'iCUE', category: 'cooling', processName: 'iCUE.exe', pid: 4212 }} />
      <ConflictAppCard
        conflict={{ id: 'preview-icue', displayName: 'iCUE', category: 'cooling', processName: 'iCUE.exe', pid: 4212 }}
        devices={[
          { key: 'device:corsair', name: 'iCUE LINK System Hub', owner: 'app', experimental: true },
          { key: 'lighting:openrgb-s-RAM1', name: 'Vengeance RGB', owner: 'mixed' },
        ]}
        onSetOwner={async () => true}
      />
      <ConflictAppCard
        conflict={{ id: 'preview-icue', displayName: 'iCUE', category: 'cooling', processName: 'iCUE.exe', pid: 4212 }}
        devices={[
          { key: 'device:corsair', name: 'iCUE LINK System Hub', owner: 'nexus' },
          { key: 'lighting:openrgb-s-RAM1', name: 'Vengeance RGB', owner: 'nexus' },
        ]}
        onSetOwner={async () => true}
        terminated
      />
      <ConflictAppCard
        conflict={{ id: 'preview-icue', displayName: 'iCUE', category: 'cooling', processName: 'iCUE.exe', pid: 4212 }}
        autostart={[
          { kind: 'runKeyMachine', entryName: 'Corsair iCUE5 Software' },
          { kind: 'service', entryName: 'CorsairDeviceListerService' },
        ]}
        onDisableAutostart={async () => true}
      />
    </div>
  );
}

function PreviewBrightnessScheduleButton() {
  const sample = { scheduleOn: true, follows: true, onFollowsChange: () => {}, onTurnOn: () => {}, onEdit: () => {}, statusAt: () => 'Now 40%', capPercent: 40 };
  return (
    <div className={styles.previewRow}>
      <BrightnessScheduleButton binding={{ ...sample, follows: true }} />
      <BrightnessScheduleButton binding={{ ...sample, follows: false }} />
    </div>
  );
}

function PreviewToggleOff() {
  const [on, setOn] = useState(false);
  return <Toggle checked={on} onChange={setOn} ariaLabel="Sample toggle" />;
}

function PreviewToggleMixed() {
  const [on, setOn] = useState(false);
  return <Toggle checked={on} mixed onChange={setOn} ariaLabel="Sample mixed toggle" />;
}

function PreviewChipGroupPartial() {
  const [active, setActive] = useState('');
  return <ChipGroup
    ariaLabel="Sample partial chip group"
    options={[
      { key: 'quiet', label: 'Quiet' },
      { key: 'balanced', label: 'Balanced' },
      { key: 'turbo', label: 'Turbo' },
    ]}
    activeKey={active}
    partialKeys={new Set(['quiet', 'turbo'])}
    partialLabel="Mixed"
    onChange={setActive}
  />;
}

function PreviewSliderMixed() {
  const [value, setValue] = useState(50);
  return <Slider label="Brightness" value={value} min={0} max={100} trackFill mixed mixedLabel="Mixed" ariaLabel="Sample mixed slider" onChange={setValue} />;
}

function PreviewHsvPickerMixed() {
  const [color, setColor] = useState(DEFAULT_ACCENT);
  return <div className={styles.previewHsv}>
    <HsvPicker value={color} mixed mixedLabel="Mixed" onPreview={setColor} onCommit={setColor} />
  </div>;
}

function PreviewEmptyState() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <EmptyState
        icon={<Monitor strokeWidth={1.4} />}
        title="No displays detected"
        hint="Plug in a DDC/CI capable monitor to control brightness from here."
      />
      <EmptyState
        hero
        icon={<Gauge />}
        title="See how your PC scores"
        hint="A benchmark runs real workloads on your CPU, GPU, RAM and storage in about 40 seconds."
        points={[
          { icon: <Cpu />, text: 'CPU' },
          { icon: <Monitor />, text: 'GPU' },
          { icon: <MemoryStick />, text: 'RAM' },
          { icon: <HardDrive />, text: 'Storage' },
        ]}
        action={<Button tone="accent">Start benchmark</Button>}
      />
    </div>
  );
}

function PreviewSelect() {
  const [v, setV] = useState('balanced');
  return (
    <Select
      value={v}
      onChange={setV}
      options={[
        // The optional `icon` slot renders before the label in both the trigger
        // and each row (used by the language picker for flags). A `divider`
        // entry renders a thin rule grouping the options around it.
        { value: 'silent', label: 'Silent', icon: '🌙' },
        { value: 'balanced', label: 'Balanced', icon: '⚖️' },
        { value: 'turbo', label: 'Turbo', icon: '🔥' },
        { value: '__sep__', label: '', divider: true },
        { value: 'custom', label: 'Custom...', icon: '⚙️' },
      ]}
      ariaLabel="Profile"
      // leadingAction: a real button drawn inside the box, left of the value, as a
      // sibling of the trigger. Pressing it never opens the list.
      leadingAction={<button type="button" aria-label="Unpin" onClick={() => setV('balanced')} style={{ display: 'inline-flex', padding: 0, border: 'none', background: 'none', color: 'inherit', cursor: 'pointer' }}><Pin size={12} aria-hidden="true" /></button>}
    />
  );
}

function PreviewSdkSelect() {
  const [v, setV] = useState('cpu-temp');
  return (
    <Select
      value={v}
      onChange={setV}
      options={[
        { value: 'cpu-temp', label: 'CPU Temperature' },
        { value: 'gpu-temp', label: 'GPU Temperature' },
        { value: 'mem-util', label: 'Memory Utilization' },
      ]}
      placeholder="Choose a stat"
    />
  );
}

function PreviewSdkChipGroup() {
  const [v, setV] = useState('center');
  return (
    <ChipGroup
      activeKey={v}
      onChange={setV}
      options={[
        { key: 'left', label: 'Left' },
        { key: 'center', label: 'Center' },
        { key: 'right', label: 'Right' },
      ]}
    />
  );
}

function PreviewIconLabelButton() {
  return (
    <div className={styles.previewStack}>
      <span className={styles.previewCaption}>Default: soft accent</span>
      <PreviewIconLabelGroup className={styles.previewIconLabelRow} />
      <span className={styles.previewCaption}>Editor preset: solid accent</span>
      <PreviewIconLabelGroup className={`${styles.previewIconLabelRow} ${styles.previewIconLabelSolid}`} />
    </div>
  );
}

function PreviewIconLabelGroup({ className }: { className: string }) {
  const [active, setActive] = useState('spark');
  return (
    <div className={className}>
      <IconLabelButton
        icon={<Sparkles size={18} />}
        label="Spark"
        active={active === 'spark'}
        onPress={() => setActive('spark')}
      />
      <IconLabelButton
        icon={<Monitor size={18} />}
        label="Panel"
        active={active === 'panel'}
        onPress={() => setActive('panel')}
      />
      <IconLabelButton
        icon={<Palette size={18} />}
        label="Theme"
        active={active === 'theme'}
        onPress={() => setActive('theme')}
      />
    </div>
  );
}

function PreviewAdvancedModeCta() {
  return (
    <div className={styles.previewStack} style={{ width: 520 }}>
      <AdvancedModeCta
        label="More effects, templates and per-device options"
        onPress={() => {}}
      />
    </div>
  );
}

function PreviewModeMenu() {
  // The menu positions itself against its anchor, so the preview supplies the
  // positioned wrapper the lighting / cooling tab row provides in the app.
  const anchorRef = useRef<HTMLDivElement>(null);
  return (
    <div className={styles.previewStack} style={{ width: 520, height: 200 }}>
      <div ref={anchorRef} style={{ position: 'relative' }}>
        <ModeMenu
          open
          onClose={() => {}}
          anchorRef={anchorRef}
          ariaLabel="Page mode"
          entries={[
            {
              key: 'off',
              icon: <Power size={20} />,
              title: 'Off',
              description: 'Stops driving RGB. Devices fall back to their own lighting.',
              active: true,
              onSelect: () => {},
            },
            {
              key: 'simple',
              icon: <Pointer size={20} />,
              title: 'Simple mode',
              description: 'One colour on every device. No effects, patterns or per-device control.',
              onSelect: () => {},
            },
          ]}
        />
      </div>
    </div>
  );
}

const PREVIEW_RECOVERY_ITEM: FirmwareStatusItem = {
  deviceType: 'qseries', firmwareType: 'q60', name: 'HYTE Q60', category: 'cooling',
  currentVersion: '', availableVersion: '1.0.0', updateAvailable: false, availableVersions: [], devImages: [],
  needsRecovery: true, recoveryState: 'ready',
};

function PreviewFirmwareRecoveryBanner() {
  return (
    <div className={styles.previewStack} style={{ width: 560 }}>
      <FirmwareRecoveryBanner item={PREVIEW_RECOVERY_ITEM} status={null} onRecover={() => {}} onChoose={() => {}} />
      <FirmwareRecoveryBanner item={{ ...PREVIEW_RECOVERY_ITEM, recoveryState: 'identifying' }} status={null} onRecover={() => {}} onChoose={() => {}} />
      <FirmwareRecoveryBanner
        item={{
          ...PREVIEW_RECOVERY_ITEM, name: 'HYTE device', firmwareType: '', availableVersion: '', recoveryState: 'choose',
          recoveryCandidates: PREVIEW_RECOVERY_CANDIDATES,
        }}
        status={null}
        onRecover={() => {}}
        onChoose={() => {}}
      />
    </div>
  );
}

const PREVIEW_RECOVERY_CANDIDATES = [
  { firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' },
  { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' },
];

function PreviewRecoverDeviceModal() {
  const [mode, setMode] = useState<'choose' | 'again' | 'error' | null>(null);
  const close = () => setMode(null);
  return (
    <>
      <div className={styles.previewStack}>
        <button type="button" className={styles.previewBtn} onClick={() => setMode('choose')}>Choose device</button>
        <button type="button" className={styles.previewBtn} onClick={() => setMode('again')}>Wrong device? Recover again</button>
        <button type="button" className={styles.previewBtn} onClick={() => setMode('error')}>Service refusal</button>
      </div>
      {mode && (
        <RecoverDeviceModal
          candidates={mode === 'again' ? [...PREVIEW_RECOVERY_CANDIDATES].reverse() : PREVIEW_RECOVERY_CANDIDATES}
          error={mode === 'error' ? 'Another flash is running' : undefined}
          onConfirm={close}
          onCancel={close}
        />
      )}
    </>
  );
}

const PREVIEW_GUARD: GuardResponse = {
  state: 'normal', guardTempC: 58, limitC: 95, limitSource: 'spec', sinceUtcMs: null, lastTrip: null,
  heal: { undoAvailable: false, healedAtUtcMs: null, channels: [] },
};

function PreviewThermalGuardPanel() {
  const trip = (reason: 'limit' | 'cooling-loss', escalated: boolean) => ({ atUtcMs: 1, peakC: 93, reason, escalated });
  const states: GuardResponse[] = [
    { ...PREVIEW_GUARD, state: 'floor', guardTempC: 84 },
    { ...PREVIEW_GUARD, state: 'tripped', guardTempC: 93, lastTrip: trip('limit', false) },
    { ...PREVIEW_GUARD, state: 'tripped', guardTempC: 93, fansNotResponding: true, lastTrip: trip('cooling-loss', false) },
    { ...PREVIEW_GUARD, state: 'escalated', guardTempC: 94, lastTrip: trip('cooling-loss', true) },
    { ...PREVIEW_GUARD, watchdogLatched: true },
    {
      ...PREVIEW_GUARD,
      heal: { undoAvailable: true, healedAtUtcMs: 1, channels: [{ id: 'fan-1', name: 'Fan #1', hazard: 'manual-low' }] },
    },
    PREVIEW_GUARD,
    { ...PREVIEW_GUARD, state: 'off' },
  ];
  return (
    <div className={styles.previewStack} style={{ width: 560 }}>
      {states.map((guard, i) => <ThermalGuardPanel key={i} guard={guard} onUndo={() => {}} onKeep={() => {}} />)}
    </div>
  );
}

const PREVIEW_TRIP_AT = 1_760_000_000_000;

function PreviewGuardTripNotice() {
  const trip = (over: Partial<NonNullable<GuardResponse['lastTrip']>>) => ({
    ...PREVIEW_GUARD,
    lastTrip: { atUtcMs: PREVIEW_TRIP_AT, peakC: 93, reason: 'limit' as const, escalated: false, endedAtUtcMs: PREVIEW_TRIP_AT + 540_000, acknowledged: false, ...over },
  });
  return (
    <div className={styles.previewStack} style={{ width: 560 }}>
      <GuardTripNoticeView guard={trip({})} nowMs={PREVIEW_TRIP_AT + 600_000} error={null} onDismiss={() => {}} />
      <GuardTripNoticeView guard={trip({ reason: 'cooling-loss' })} nowMs={PREVIEW_TRIP_AT + 600_000} error={null} onDismiss={() => {}} />
      <GuardTripNoticeView guard={trip({ endedAtUtcMs: null })} nowMs={PREVIEW_TRIP_AT + 600_000} error={null} onDismiss={() => {}} onOpenCooling={() => {}} />
      <GuardTripNoticeView guard={trip({})} nowMs={PREVIEW_TRIP_AT + 600_000} error="Couldn't dismiss the notice." onDismiss={() => {}} />
    </div>
  );
}

function PreviewThermalGuardSetting() {
  const base = { ...PREVIEW_GUARD, detectedLimitC: 95, detectedLimitSource: 'spec' as const, limitOverrideC: null };
  const states: Array<{ guard: GuardResponse; error?: string }> = [
    { guard: { ...base, limitC: 100, limitSource: 'hardware', detectedLimitC: 100, detectedLimitSource: 'hardware' } },
    { guard: base },
    { guard: { ...base, limitC: 102, limitSource: 'user', limitOverrideC: 102 } },
    { guard: { ...base, limitC: 89, detectedLimitC: 89 } },
    { guard: { ...base, detectedLimitSource: 'default' }, error: "Couldn't change the CPU temperature limit." },
    { guard: { ...base, state: 'inactive', guardTempC: null } },
    { guard: { ...base, state: 'off', enabled: false, limitC: undefined, limitSource: undefined, limitOverrideC: 102 } },
  ];
  return (
    <div className={styles.previewStack} style={{ width: 560 }}>
      {states.map(({ guard, error }, i) => (
        <ThermalGuardSettingView
          key={i} guard={guard} error={error ?? null}
          onToggle={() => {}} onSetLimit={() => {}} onClearLimit={() => {}}
        />
      ))}
    </div>
  );
}

function PreviewFlashProgress() {
  return (
    <FlashProgress status={{ percent: 42, message: 'Downloading' }} />
  );
}

function PreviewDeviceCountSummary() {
  return (
    <div className={styles.previewStack} style={{ width: 420 }}>
      <DeviceCountSummary detected="4/6 lighting devices controlled" action={<Button size="sm" pill>Control all</Button>} />
      <DeviceCountSummary detected="14/14 fans controlled" />
    </div>
  );
}

function PreviewWidgetHeader() {
  return (
    <div className={styles.previewStack}>
      <WidgetHeader title="Monitoring" subtitle="CPU" />
    </div>
  );
}

function PreviewMicroBars() {
  return (
    <div className={styles.previewStack} style={{ gap: 10, width: 220 }}>
      <MicroBar label="CPU TOTAL" formatted="42 %" fillPercent={42} />
      <MicroBar label="TEMP" formatted="68 C" fillPercent={68} />
      <MicroBar label="POWER" formatted="92 W" fillPercent={61} />
      <MicroBar label="TEMP" formatted="68 C" fillPercent={68} design="simple" />
    </div>
  );
}

function PreviewStableDigits() {
  return (
    <div className={styles.previewStack} style={{ gap: 6, fontSize: 28, fontWeight: 800 }}>
      <div><StableDigits text="04:59.17" /></div>
      <div><StableDigits text="11:11.11" /></div>
      <div><StableDigits text="10:08 AM" /></div>
    </div>
  );
}

function PreviewFitLine() {
  return (
    <div className={styles.previewStack} style={{ gap: 10, width: 140, fontSize: 18, color: 'var(--text)' }}>
      <FitLine text="Sep 2026" />
      <FitLine text="September 2026" />
      <FitLine text="septiembre de 2026" align="start" />
    </div>
  );
}

function PreviewWidgetOfflineState() {
  return (
    <div className="panel-root" style={{ display: 'flex', gap: 12 }}>
      <div style={{ width: 90, height: 90, background: 'var(--bg-card)', borderRadius: 12 }}>
        <WidgetOfflineState compact />
      </div>
      <div style={{ width: 186, height: 186, background: 'var(--bg-card)', borderRadius: 12 }}>
        <WidgetOfflineState />
      </div>
    </div>
  );
}

function PreviewSectionHeader() {
  return (
    <div className="panel-root" style={{ width: 280, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <SectionHeader>Widgets</SectionHeader>
        <div style={{ color: 'var(--text)', fontSize: 13 }}>Widget labels - blur - opacity</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <SectionHeader>Theme</SectionHeader>
        <div style={{ color: 'var(--text)', fontSize: 13 }}>Sync with desktop</div>
      </div>
    </div>
  );
}

function PreviewCollapsibleSection() {
  const [open, setOpen] = useState(true);
  const [openCompact, setOpenCompact] = useState(false);
  const [openBoxed, setOpenBoxed] = useState(true);
  return (
    <div style={{ width: 280, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <CollapsibleSection
        title="Philips Hue"
        open={open}
        onToggle={() => setOpen(o => !o)}
        right={<span style={{ fontVariantNumeric: 'tabular-nums' }}>3</span>}
      >
        <div style={{ color: 'var(--text-dim)', padding: '4px 8px' }}>Two paired lights</div>
      </CollapsibleSection>
      <CollapsibleSection
        compact
        title="CPU sensors"
        open={openCompact}
        onToggle={() => setOpenCompact(o => !o)}
        right={<span style={{ fontVariantNumeric: 'tabular-nums' }}>12</span>}
      >
        <div style={{ color: 'var(--text-dim)', padding: '4px 8px' }}>Compact (smaller) variant</div>
      </CollapsibleSection>
      <CollapsibleSection
        boxed
        title="CPU"
        open={openBoxed}
        onToggle={() => setOpenBoxed(o => !o)}
        right={<span style={{ fontVariantNumeric: 'tabular-nums' }}>Intel Core i9</span>}
      >
        <div style={{ color: 'var(--text-dim)' }}>Boxed variant (monitoring Detailed)</div>
      </CollapsibleSection>
    </div>
  );
}

function PreviewSortableList() {
  const [ids, setIds] = useState(['Item 1', 'Item 2', 'Item 3']);
  return (
    <SortableList
      ids={ids}
      onReorder={setIds}
      renderRow={(id, a) => (
        <div
          ref={a.ref}
          role="listitem"
          style={{ ...a.style, padding: '0.5rem', background: 'var(--surface)', borderRadius: 'var(--radius-sm)', cursor: 'grab' }}
          {...a.attributes}
          {...a.listeners}
          className={a.isDragging ? a.placeholderClassName : undefined}
        >
          {id}
        </div>
      )}
    />
  );
}

function PreviewGroupedSortableList() {
  const [arrangement, setArrangement] = useState<Arrangement>({
    rowIds: ['Card 1', 'g1', 'Card 2'],
    groupMembers: { g1: ['Card 3'], g2: [] },
  });
  const row = (id: string, a: SortableRowArgs, tint: string) => (
    <div
      ref={a.ref}
      role="listitem"
      style={{ ...a.style, padding: '0.5rem', background: tint, borderRadius: 'var(--radius-sm)', cursor: 'grab' }}
      {...a.attributes}
      {...a.listeners}
      className={a.isDragging ? a.placeholderClassName : undefined}
    >
      {id}
    </div>
  );
  return (
    <div style={{ width: 260 }}>
      <GroupedSortableList
        arrangement={arrangement}
        onArrange={setArrangement}
        renderBlock={(id, a) => row(id, a, 'var(--surface)')}
        renderGroup={(id, a, children) => (
          <div ref={a.ref} style={{ ...a.style, border: '1px dashed var(--border)', borderRadius: 'var(--radius)', padding: '0.35rem' }} {...a.attributes}>
            <div {...a.listeners} style={{ cursor: 'grab', padding: '0.25rem', color: 'var(--text-dim)', fontSize: 'var(--type-mini)', textTransform: 'uppercase' }}>
              {id === 'g1' ? 'Desk' : 'Empty group'}
            </div>
            {children}
          </div>
        )}
      />
    </div>
  );
}

function PreviewSettingsSection() {
  const row = (label: string) => <div style={{ color: 'var(--text)', fontSize: 14, padding: '0.4rem 0' }}>{label}</div>;
  return (
    <div data-testid="settings-section-stack" style={{ width: 340 }}>
      <SettingsSection
        title="General"
        description="Section-level explanation goes here, under the title and outside the box."
        footer={<span style={{ color: 'var(--text-dim)', fontSize: 12 }}>Footer: controls under the box</span>}
      >
        {row('Language')}
        {row('Show conflict warnings')}
      </SettingsSection>
      <SettingsSection title="Danger zone" titleStyle={{ color: 'var(--bad)' }}>
        {row('Shut down')}
      </SettingsSection>
      <div style={{ display: 'flex', flexDirection: 'column', height: 140 }}>
        <SettingsSection title="Fill, flush" fill flush>
          {row('Grows to the column bottom')}
        </SettingsSection>
      </div>
    </div>
  );
}

function PreviewSettingsBlock() {
  return (
    <div style={{ width: 340 }}>
      <SettingsBlock><Notice tone="warning" role="status">A non-section child of a section stack.</Notice></SettingsBlock>
      <SettingsSection title="Section after the block">
        <div style={{ color: 'var(--text)', fontSize: 14, padding: '0.4rem 0' }}>Row</div>
      </SettingsSection>
    </div>
  );
}

function PreviewPanelThemeSettings() {
  const [theme, setTheme] = useState<PanelThemeSettingsState>({
    appThemeMode: 'dark', appResolvedThemeMode: 'dark', themeSyncWithDesktop: false, themeMode: 'dark',
    appAccentColor: '#8b5cf6', accentSyncWithDesktop: false, accentColor: '#8b5cf6',
    backgroundColor: '', backgroundColorLight: '',
    // Solid keeps the (thumbnail-fetching) animation picker out of the preview.
    backgroundMode: 'solid', backgroundModeBefore: 'solid', backgroundEffect: 'aurora', backgroundTemplate: 0, backgroundTemplates: {},
    backgroundOpacity: 0.4,
    backdrop: 'theme' as const,
    backgroundEffectState: { speed: 0, intensity: 1, hue: 0, colorize: 0, saturation: 1, contrast: 1, params: {} },
    backgroundMediaId: null, backgroundMediaType: null, backgroundMediaAlpha: false,
    backgroundSlideshow: false, backgroundSlideshowInterval: DEFAULT_PANEL_SLIDESHOW_INTERVAL, backgroundSlideshowShuffle: false, backgroundSlideshowFinishVideos: true,
    backgroundMediaOrder: [],
    backgroundFrost: 0,
    immersiveBackdrop: true,
    widgetOpacity: 1, widgetLabels: true, fitToSpace: false, widgetPadding: 50, textColorMode: 'adaptive', textColor: '', font: null, skin: null, skinOverrides: {},
    gaugeGradient: [...DEFAULT_GAUGE_GRADIENT],
  });
  const set = (patch: Partial<PanelThemeSettingsState>) => setTheme(t => ({ ...t, ...patch }));
  return (
    <div className="panel-root" style={{ width: 340, maxWidth: '100%' }}>
      <PanelThemeSettings
        theme={theme}
        resolvedThemeMode="dark"
        onThemeSyncCommit={v => set({ themeSyncWithDesktop: v })}
        onThemeModeCommit={m => set({ themeMode: m })}
        onAccentSyncCommit={v => set({ accentSyncWithDesktop: v })}
        onAccentPreview={hex => set({ accentColor: hex })}
        onAccentCommit={hex => set({ accentColor: hex })}
        onBackgroundPreview={hex => set({ backgroundColor: hex })}
        onBackgroundCommit={hex => set({ backgroundColor: hex })}
        onBackgroundModeCommit={mode => set({ backgroundMode: mode })}
        onBackdropCommit={v => set({ backdrop: v })}
        showBackdropSelector
        onBackgroundEffectCommit={fx => set({ backgroundEffect: fx })}
        onBackgroundTemplateCommit={n => set({ backgroundTemplate: n })}
        onBackgroundEffectStatePreview={s => set({ backgroundEffectState: s })}
        onBackgroundEffectStateCommit={s => set({ backgroundEffectState: s })}
        onBackgroundOpacityPreview={o => set({ backgroundOpacity: o })}
        onBackgroundOpacityCommit={o => set({ backgroundOpacity: o })}
        onBackgroundMediaCommit={() => { /* no media service in Storybook */ }}
        onBackgroundSlideshowCommit={patch => set({
          ...(patch.enabled !== undefined ? { backgroundSlideshow: patch.enabled } : {}),
          ...(patch.interval !== undefined ? { backgroundSlideshowInterval: patch.interval } : {}),
          ...(patch.shuffle !== undefined ? { backgroundSlideshowShuffle: patch.shuffle } : {}),
          ...(patch.finishVideos !== undefined ? { backgroundSlideshowFinishVideos: patch.finishVideos } : {}),
        })}
        onBackgroundMediaOrderCommit={ids => set({ backgroundMediaOrder: ids })}
        onWidgetOpacityPreview={o => set({ widgetOpacity: o })}
        onWidgetOpacityCommit={o => set({ widgetOpacity: o })}
        onWidgetLabelsCommit={v => set({ widgetLabels: v })}
        onBackgroundFrostPreview={v => set({ backgroundFrost: v })}
        onBackgroundFrostCommit={v => set({ backgroundFrost: v })}
        onImmersiveBackdropCommit={v => set({ immersiveBackdrop: v })}
        onWidgetPaddingPreview={v => set({ widgetPadding: v })}
        onWidgetPaddingCommit={v => set({ widgetPadding: v })}
        onTextColorModeCommit={v => set({ textColorMode: v })}
        onTextColorPreview={v => set({ textColor: v })}
        onTextColorCommit={v => set({ textColor: v })}
        onFontCommit={v => set({ font: v })}
        onSkinCommit={v => set({ skin: v })}
        onSkinReset={() => set({ skinOverrides: {} })}
      />
    </div>
  );
}

function PreviewSettingRow() {
  const [startup, setStartup] = useState(true);
  const [beta, setBeta] = useState(false);
  const [mode, setMode] = useState('balanced');
  const [level, setLevel] = useState(60);
  return (
    <div className={styles.previewStack}>
      <SettingToggle label="Run at startup" description="Launch Nexus when you sign in"
        checked={startup} onChange={setStartup} />
      <SettingToggle label="Beta updates" checked={beta} onChange={setBeta} disabled />
      {/* Both leading-icon tiers: the caller passes a bare glyph and the row
          sizes and colours it, so the two never drift apart. */}
      <SettingToggle
        label="Prominent tier" description="First-run and import screens"
        icon={<Heart />} iconLeading
        checked={startup} onChange={setStartup}
      />
      <SettingToggle
        label="Subtle tier" description="Settings lists"
        icon={<Heart />} iconLeading="subtle"
        checked={beta} onChange={setBeta}
      />
      <SettingSelect label="Performance mode" value={mode} onChange={setMode}
        options={[{ value: 'quiet', label: 'Quiet' }, { value: 'balanced', label: 'Balanced' }, { value: 'max', label: 'Max' }]} />
      <SettingSlider label="Brightness" value={level} min={0} max={100} step={1} editable trackFill
        formatValue={v => `${Math.round(v)}%`} onChange={v => setLevel(v)} />
      <SettingSlider label="Frosted glass" value={level} min={0} max={100} step={10} editable trackFill
        description="descriptionBelow: seats under the label, clear of the slider."
        descriptionBelow
        formatValue={v => `${Math.round(v)}%`} onChange={v => setLevel(v)} />
      <SettingRow
        label="Rendering"
        description="Full-width description: the control keeps its place as this text changes length."
        descriptionBelow
      >
        <ChipGroup
          options={[{ key: 'a', label: 'Theme' }, { key: 'b', label: 'Wallpaper' }, { key: 'c', label: 'Desktop' }]}
          activeKey="b"
          onChange={() => {}}
          ariaLabel="Rendering"
        />
      </SettingRow>
      <SettingRow label="Icon color" wrapControl>
        <div className={styles.previewRow}>
          {['#ef4444', '#f97316', '#f59e0b', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6']
            .map(c => <span key={c} className={styles.previewSwatch} style={{ background: c }} />)}
        </div>
      </SettingRow>
    </div>
  );
}

function PreviewServiceLaunchButton() {
  return (
    <div className={styles.previewRow}>
      <ServiceLaunchButton />
      <ServiceLaunchButton iconOnly />
    </div>
  );
}

function PreviewPairingQr() {
  const [now] = useState(() => Date.now());
  // Deterministic decorative QR-look fixture; encodes nothing.
  const qr = pairingPreviewQr(now);
  return <PairingQrView qrDataUrl={qr.qrDataUrl} expiresAt={qr.expiresAt} loading={false} now={now} />;
}

function PreviewAboutModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Open About
      </button>
      <AboutModal open={open} onClose={() => setOpen(false)} onCheckUpdate={() => setOpen(false)} />
    </>
  );
}

function PreviewUpdateBadge() {
  return (
    <div style={{ padding: 8 }}>
      <UpdateBadge updateMode="notify" canAutoInstall downloadUrl="" onOpen={() => {}} onInstall={() => {}} />
    </div>
  );
}

function PreviewTopBarStatusButton() {
  return (
    <div style={{ display: 'flex', gap: '0.35rem', padding: 8 }}>
      <TopBarStatusButton tone="warn" icon={<AlertTriangle size={16} />} label="App conflict" onClick={() => {}} />
      <TopBarStatusButton tone="good" icon={<Download size={16} />} label="Install update" onClick={() => {}} />
    </div>
  );
}

function PreviewUpdateModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Open Update Modal
      </button>
      <UpdateModal
        open={open}
        autoCheck={false}
        onClose={() => setOpen(false)}
        status={{
          currentVersion: '1.0.0',
          latestVersion: '1.1.0',
          updateAvailable: true,
          updateReady: false,
          canAutoInstall: true,
          downloadUrl: '',
          channel: 'production',
          updateMode: 'notify',
          releaseNotes: '## What\'s new\n- Performance improvements\n- Bug fixes',
          lastCheckedUnix: 0,
          lastCheckError: '',
          state: 'idle',
          justUpdatedTo: '',
          publishedAtUnix: 1719619200,
        }}
      />
    </>
  );
}

function PreviewBrand() {
  return (
    <div className={styles.previewRow}>
      <NexusMark size={40} />
      <NexusWordmark height={22} />
    </div>
  );
}

function PreviewDomainGlyph() {
  return (
    <div style={{ position: 'relative', overflow: 'hidden', isolation: 'isolate', height: 120, background: 'var(--surface)', borderRadius: 'var(--radius-lg)' }}>
      <DomainGlyph icon={HardDrive} />
    </div>
  );
}

function PreviewPanelArrowButtons() {
  return (
    <div style={{ position: 'relative', height: 72, width: '100%' }}>
      <PanelArrowButton side="prev" onClick={() => {}} ariaLabel="Previous page" />
      <PanelArrowButton side="next" onClick={() => {}} ariaLabel="Next page" />
    </div>
  );
}

function PreviewPanelSwipeHint() {
  const [run, setRun] = useState(0);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    setShown(true);
    const timer = window.setTimeout(() => setShown(false), SWIPE_HINT_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [run]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <div style={{ position: 'relative', width: 240, height: 260, borderRadius: 12, background: 'var(--panel-background-solid, var(--bg))' }}>
        {shown && <PanelSwipeHint key={run} />}
      </div>
      <button type="button" className={styles.previewBtn} onClick={() => setRun(r => r + 1)}>
        Replay
      </button>
    </div>
  );
}

function PreviewPanelPageIndicator() {
  const [page, setPage] = useState(0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <PanelPageIndicator total={4} active={page} visibilityToken={page} />
      <button type="button" className={styles.previewBtn} onClick={() => setPage(p => (p + 1) % 4)}>
        Next page
      </button>
    </div>
  );
}

function PreviewWidgetCellLabel() {
  return <WidgetCellLabel label="Cooling" />;
}

function PreviewSizeIcons() {
  return (
    <div className={styles.previewRow}>
      {Object.entries(SIZE_ICONS).map(([size, Icon]) => <Icon key={size} aria-label={size} />)}
    </div>
  );
}

function PreviewGaugeTrack() {
  return (
    <div className={styles.previewStack}>
      <GaugeTrack fillPercent={35} />
      <div style={{ '--gauge-track-height': '8px', '--gauge-track-glow': '8px' } as CSSProperties}>
        <GaugeTrack fillPercent={72} />
      </div>
    </div>
  );
}

function PreviewGaugeValue() {
  return (
    <div className={styles.previewStack}>
      <div style={{ fontSize: '1.8em', fontWeight: 800 }}>
        <GaugeValue formatted="2312 RPM" />
      </div>
      <div style={{ fontSize: '1.8em', fontWeight: 800 }}>
        <GaugeValue formatted="2300 RPM" />
      </div>
      <div style={{ width: 90, fontSize: '1.8em', fontWeight: 800, outline: '1px dashed var(--panel-card-border)' }}>
        <GaugeValue formatted="10240.5 MB/s" />
      </div>
    </div>
  );
}

function PreviewIconPicker() {
  const [icon, setIcon] = useState<DeckIcon | undefined>({ kind: 'lucide', value: 'Rocket' });
  return (
    <div style={{ width: '100%', maxWidth: 320 }}>
      <IconPicker value={icon} onChange={setIcon} />
    </div>
  );
}

function PreviewEmojiPicker() {
  const [emoji, setEmoji] = useState<string | undefined>('\u{1F600}');
  return (
    <div style={{ width: '100%', maxWidth: 320 }}>
      <EmojiPicker value={emoji} onSelect={setEmoji} searchable />
    </div>
  );
}

// Uses the real makePresetDeckTarget factory (not a bespoke mock) so the
// story exercises the same code path DeckSettings/StreamDeckDevicePage do:
// a 2x3 Mini-shaped preset, editable in place.
function PreviewDeckEditorPhysical() {
  const [config, setConfig] = useState<DeckConfig>({ pages: [{ slots: [] }] });
  const [page, setPage] = useState(0);
  const [folderPath, setFolderPath] = useState<number[]>([]);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const preset: DeckPresetFull = { id: 'story-preset', name: 'Story preset', cols: 3, rows: 2, pageCount: config.pages.length, deck: config };
  const target = makePresetDeckTarget(preset, { cols: preset.cols, rows: preset.rows }, 'physical', setConfig);
  return (
    <div style={{ width: '100%', maxWidth: 420 }}>
      <DeckEditor
        target={target}
        page={page}
        onPageChange={p => { setPage(p); setFolderPath([]); }}
        folderPath={folderPath}
        onFolderPathChange={setFolderPath}
        selectedSlot={selectedSlot}
        onSelectedSlotChange={setSelectedSlot}
        surface="desktop"
        desktopEditor
      />
    </div>
  );
}

function PreviewDeckDevicePreview() {
  const [selected, setSelected] = useState<number | null>(null);
  const dials: DeckDial[] = [
    { action: { type: 'volume' } },
    { label: 'Screen', action: { type: 'displayBrightness', displayId: 'display' } },
    { stack: [{ action: { type: 'page' } }, { action: { type: 'lightingBrightness' } }] },
    {},
  ];
  return (
    <DndContext>
      <div style={{ width: '100%', maxWidth: 520, containerType: 'inline-size' }}>
        <DeckDevicePreview
          deck={{ encoders: 4, dialPlacement: 'below', screen: { width: 800, height: 100, kind: 'touchStrip' } }}
          dials={dials}
          selectedDial={selected}
          onSelectDial={setSelected}
          grid={{ slots: [], cols: 4, rows: 2, square: true, selectable: false, onCell: () => {} }}
        />
      </div>
    </DndContext>
  );
}

function PreviewDeckPageStrip() {
  const [pageCount, setPageCount] = useState(3);
  const [page, setPage] = useState(0);
  const [hasContent, setHasContent] = useState<Record<number, boolean>>({ 1: true });
  return (
    <div style={{ width: '100%', maxWidth: 420 }}>
      <DeckPageStrip
        pageCount={pageCount}
        currentPage={page}
        onSelectPage={setPage}
        onAddPage={() => { setPageCount(n => n + 1); setPage(pageCount); }}
        onRemoveCurrentPage={() => {
          setPageCount(n => Math.max(1, n - 1));
          setHasContent(prev => { const next = { ...prev }; delete next[page]; return next; });
          setPage(p => Math.max(0, p - 1));
        }}
        currentPageHasContent={!!hasContent[page]}
      />
    </div>
  );
}

function PreviewToastInner() {
  const { push } = useToast();
  return (
    <Button
      onClick={() => push({
        title: 'IMG_0042.jpg from iPhone',
        body: 'Saved to Nexus Inbox',
        action: { label: 'Open folder', onClick: () => {} },
      })}
    >
      Push toast
    </Button>
  );
}

function PreviewToast() {
  return (
    <ToastProvider>
      <PreviewToastInner />
    </ToastProvider>
  );
}

function PreviewDesktopOnlyBadge() {
  return <DesktopOnlyBadge />;
}

function PreviewBuildLogo() {
  return <BuildLogo />;
}

function PreviewExperimentalBadge() {
  return <ExperimentalBadge />;
}

function PreviewConflictRunningBadge() {
  return <ConflictRunningBadge appName="Lian Li L-Connect" />;
}

function PreviewNotRespondingBadge() {
  return <NotRespondingBadge onClick={() => {}} />;
}

function PreviewTroubleshootLink() {
  return (
    <div style={{ display: 'flex', gap: '1.5rem' }}>
      <TroubleshootLink label="Opens a page" href="https://hellonexus.com/docs/troubleshooting/lighting" />
      <TroubleshootLink label="Runs an action" onClick={() => {}} />
    </div>
  );
}

function PreviewFixLightingModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Fix lighting
      </button>
      <FixLightingModal open={open} onClose={() => setOpen(false)} deviceName="UNI FAN SL-INF" />
    </>
  );
}

const PREVIEW_CONTROL_CONFLICT = {
  deviceName: 'UNI FAN SL-INF',
  conflict: { id: 'preview-l-connect', displayName: 'Lian Li L-Connect', category: 'lighting', processName: 'L-Connect 3.exe', pid: 4212 },
  enable: () => {},
};

function PreviewNexusControlConflictModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Turn on Nexus Control
      </button>
      <NexusControlConflictModal
        pending={open ? PREVIEW_CONTROL_CONFLICT : null}
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

function PreviewExperimentalEnableModal() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.previewBtn} onClick={() => setOpen(true)}>
        Turn on Nexus Control
      </button>
      <ExperimentalEnableModal open={open} onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />
    </>
  );
}

// Inline SVG sample image (160x90) for the cropper preview.
// Provides a visible still without loading a remote asset.
const SAMPLE_CROP_SRC = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTYwIiBoZWlnaHQ9IjkwIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxyZWN0IHdpZHRoPSIxNjAiIGhlaWdodD0iOTAiIGZpbGw9IiMzMzM2NTMiLz48dGV4dCB4PSI4MCIgeT0iNTAiIGZvbnQtc2l6ZT0iMTQiIGZpbGw9IiM5OTkiIHRleHQtYW5jaG9yPSJtaWRkbGUiPnNhbXBsZTwvdGV4dD48L3N2Zz4=';

function PreviewMediaCropper() {
  const [open, setOpen] = useState(true);
  const [lastCrop, setLastCrop] = useState<string | null>(null);
  if (!open) {
    return (
      <div style={{ padding: 16, color: 'var(--text-dim)', fontSize: 13 }}>
        {lastCrop ? `Crop: ${lastCrop}` : 'Cancelled'}
        <button type="button" style={{ marginLeft: 12, fontSize: 12 }} onClick={() => setOpen(true)}>
          Reopen
        </button>
      </div>
    );
  }
  return (
    <MediaCropper
      src={SAMPLE_CROP_SRC}
      aspect={16 / 9}
      onConfirm={c => { setLastCrop(`${c.x.toFixed(3)},${c.y.toFixed(3)},${c.w.toFixed(3)},${c.h.toFixed(3)}`); setOpen(false); }}
      onCancel={() => setOpen(false)}
    />
  );
}

function PreviewMenuDivider() {
  return (
    <div style={{ width: 200, background: 'var(--bg-elevated)', padding: '0.35rem', borderRadius: 'var(--radius-sm)' }}>
      <div style={{ padding: '0.4rem 0.6rem', color: 'var(--text-dim)', fontSize: 'var(--type-small)' }}>Row above</div>
      <MenuDivider />
      <div style={{ padding: '0.4rem 0.6rem', color: 'var(--text-dim)', fontSize: 'var(--type-small)' }}>Row below</div>
    </div>
  );
}

function PreviewSpinner() {
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <StorybookSpinner size={16} />
      <StorybookSpinner size={20} />
      <StorybookSpinner size={28} />
    </div>
  );
}

const PREVIEW_APP_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2f6fb3"/><ellipse cx="34" cy="30" rx="14" ry="8" fill="#f5b52e"/><path d="M20 30l-9-7v14z" fill="#f5b52e"/><rect y="52" width="64" height="12" fill="#8a6a3d"/></svg>')}`;

function PreviewAppIconTile() {
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <AppIconTile src={PREVIEW_APP_ICON} size={40} />
      <AppIconTile src={PREVIEW_APP_ICON} size={64} />
      <AppIconTile src={PREVIEW_APP_ICON} size={112} />
      <AppIconTile src={null} size={64} />
    </div>
  );
}

function PreviewAvatar() {
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <Avatar name="Nova" size={28} />
      <Avatar name="Kestrel" size={36} />
      <Avatar name="Ryder" size={96} />
    </div>
  );
}

function PreviewCanvasNoticeBar() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ position: 'relative', width: '100%', height: 56, background: '#111', borderRadius: 6, overflow: 'hidden' }}>
        <CanvasNoticeBar visible tone="wait" message="Setting up the graphics card for lighting - your devices stay dark until it finishes." />
      </div>
      <div style={{ position: 'relative', width: '100%', height: 56, background: '#111', borderRadius: 6, overflow: 'hidden' }}>
        <CanvasNoticeBar
          visible
          message="No usable GPU on this PC, so this effect previews here but won't light your devices."
          action={{ label: 'Choose GPU', onClick: () => {} }}
        />
      </div>
    </div>
  );
}

function PreviewAreaCells() {
  return (
    <div style={{ position: 'relative', width: '100%', height: 96, background: '#222', borderRadius: 6 }}>
      <AreaCells
        cells={[[0, 0, 0.5, 0, 0.4, 1, 0, 1], [0.5, 0, 1, 0, 1, 1, 0.4, 1]]}
        style={{ left: 0, top: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}

function PreviewStepper() {
  const [v, setV] = useState(12);
  return (
    <div style={{ display: 'flex', gap: 24, alignItems: 'center' }}>
      <StorybookStepper value={v} min={0} max={59} onChange={setV} />
      <StorybookStepper orientation="horizontal" pad={false} value={v} min={0} max={59} onChange={setV} />
    </div>
  );
}

function PreviewColorSlots() {
  const [active, setActive] = useState(0);
  return (
    <ColorSlots
      colors={['#000000', '#ff0000', '#00ff00', '#0000ff']}
      activeIndex={active}
      onSelect={setActive}
      slotLabel={i => `Color ${i + 1}`}
    />
  );
}

function PreviewColorSwatchButton() {
  const [open, setOpen] = useState(false);
  return <ColorSwatchButton color="#22c55e" ariaLabel="Color" open={open} onClick={() => setOpen(o => !o)} />;
}

function PreviewColorSwatchPicker() {
  const [color, setColor] = useState('#ff8800');
  return <ColorSwatchPicker value={color} ariaLabel="Color" onPreview={setColor} onCommit={setColor} />;
}

function PreviewGradientStopsEditor() {
  const [stops, setStops] = useState<GaugeGradientStop[]>([...DEFAULT_GAUGE_GRADIENT]);
  return (
    <div style={{ width: 360 }}>
      <GradientStopsEditor
        stops={stops}
        accent={DEFAULT_ACCENT}
        onPreview={setStops}
        onCommit={setStops}
        minStops={MIN_GAUGE_GRADIENT_STOPS}
        maxStops={MAX_GAUGE_GRADIENT_STOPS}
      />
    </div>
  );
}

function PreviewRangeBar() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <RangeBar lo={0.2} hi={0.7} gradient="temp" glow />
      <RangeBar lo={0.3} hi={0.9} gradient="accent" />
      <RangeBar lo={0} hi={0.5} height={8} />
    </div>
  );
}

function PreviewBadge() {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <StorybookBadge label="Accent" color="var(--accent)" />
      <StorybookBadge label="Good" color="var(--good, #22c55e)" />
      <StorybookBadge label="Bad" color="var(--bad, #ef4444)" />
      {/* minWidth reserves a fixed pill width so a live numeric readout
          (e.g. the monitoring tab chips) doesn't resize as its digits change. */}
      <StorybookBadge label="9%" minWidth="2.75rem" />
      <StorybookBadge label="100%" minWidth="2.75rem" />
      {/* compact trims the horizontal padding for a badge sized tightly
          around its own reserved minWidth - the monitoring tab chips. */}
      <StorybookBadge label="99%" minWidth="2.5rem" compact />
      <StorybookBadge label="999.9 MB/s" minWidth="4.75rem" compact />
    </div>
  );
}

function PreviewLiveFollowControl() {
  const [following, setFollowing] = useState(true);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      <LiveFollowControl following={following} detachedLabel="3:45:22 PM" onBackToLive={() => setFollowing(true)} />
      <button type="button" onClick={() => setFollowing(f => !f)}>Toggle</button>
    </div>
  );
}

function PreviewSeriesChart() {
  const s1 = { values: [10, 40, 30, 70, 55, 90, 60], color: 'var(--accent)', area: true };
  const s2 = { values: [50, 20, 60, 40, 80, 30, 75], color: 'var(--warn, #f59e0b)' };
  return <SeriesChart series={[s1, s2]} height={80} gridlines />;
}

function PreviewTextInput() {
  const [v, setV] = useState('');
  return <TextInput value={v} placeholder="Type here..." onInput={setV} ariaLabel="Sample text input" />;
}

const SYNC_CONFLICT_PREVIEW = [
  {
    profileId: 'profile-1',
    name: 'Gaming',
    localUpdatedAt: '2026-06-30T18:04:00.000Z',
    localHostname: 'HYTEY70',
    cloudRevision: 4,
    cloudUpdatedAt: '2026-06-30T20:11:00.000Z',
    cloudName: 'Gaming',
    cloudHostname: 'HYTEY70',
    updatedByInstallId: 'install-abc',
  },
];

function PreviewSyncConflictModal() {
  const [open, setOpen] = useState(true);
  const [conflicts, setConflicts] = useState(SYNC_CONFLICT_PREVIEW);
  if (!open || conflicts.length === 0) {
    return (
      <button type="button" className={styles.previewBtn} onClick={() => { setConflicts(SYNC_CONFLICT_PREVIEW); setOpen(true); }}>
        Reopen
      </button>
    );
  }
  return (
    <SyncConflictModal
      open={open}
      conflicts={conflicts}
      onResolve={(profileId) => { setConflicts(prev => prev.filter(c => c.profileId !== profileId)); }}
      onClose={() => setOpen(false)}
    />
  );
}

function PreviewRing() {
  return (
    <div style={{ display: 'flex', gap: 16 }}>
      <StorybookRing value={25} label="25" sublabel="%" />
      <StorybookRing value={60} label="60" sublabel="%" color="var(--accent)" />
      <StorybookRing value={90} label="90" sublabel="%" color="var(--bad, #ef4444)" />
    </div>
  );
}

function PreviewGauge() {
  return <StorybookGauge value={65} min={0} max={100} label="65%" sublabel="CPU" />;
}

/* ── Registry ────────────────────────────────────────────────────────────── */

export const REGISTRY: StorybookEntry[] = [
  // ── Foundation ───────────────────────────────────────────────────────
  {
    name: 'Text styles', category: 'foundation',
    filePath: 'src/styles/_text.scss',
    description: 'The 8 canonical text mixins. Tiered usage: @include text-* when the whole bundle fits; var(--type-*) / var(--weight-*) when only one metric differs; raw literals are drift (flagged by audit:text-styles, capped by the ratchet test). Panel widgets that scale with cell size use em on purpose. Use the matrix to pick the right style x color.',
    Preview: TextStyles,
    fullWidth: true,
  },
  {
    name: 'Surfaces', category: 'foundation',
    filePath: 'src/styles/variables.scss',
    description: 'Canonical spacing, radius, shadow, blur, and opacity tokens. Reach for these instead of raw px/rem or one-off rgba alphas. Five opacity tiers cover ~80% of the literal alphas the codebase used to scatter.',
    Preview: SurfaceStyles,
    fullWidth: true,
  },
  {
    name: 'Brand (NexusMark / NexusWordmark / GithubGlyph)', category: 'foundation',
    filePath: 'src/components/icons/NexusBrand.tsx',
    description: 'The interlocking-N mark and NEXUS wordmark as currentColor SVGs traced from the brand art. size / height props govern rendered dimensions directly (viewBoxes are tight to the visible bbox). Also exports GithubGlyph - the GitHub mark SVG (fills with currentColor) for use wherever a GitHub link appears.',
    Preview: PreviewBrand,
  },
  // ── Inputs ────────────────────────────────────────────────────────────
  {
    name: 'ColorSlots', category: 'inputs',
    filePath: 'src/components/common/ColorSlots/ColorSlots.tsx',
    description: 'Row of filled color swatches that picks which slot of a multi-color effect an editor is working on. The active swatch carries a ring; arrow keys move between slots.',
    Preview: PreviewColorSlots,
  },
  {
    name: 'ColorSwatchButton', category: 'inputs',
    filePath: 'src/components/common/ColorSwatchButton/ColorSwatchButton.tsx',
    description: 'The standard trigger for a picked color on a setting row: a small filled rectangle, never a dot. Border brightens on hover and takes the text color while its picker is open.',
    Preview: PreviewColorSwatchButton,
  },
  {
    name: 'ColorSwatchPicker', category: 'inputs',
    filePath: 'src/components/common/ColorSwatchPicker/ColorSwatchPicker.tsx',
    description: 'ColorSwatchButton that opens the shared HSV picker in a popover. Preview fires during a drag, commit on release.',
    Preview: PreviewColorSwatchPicker,
  },
  {
    name: 'Stepper', category: 'inputs',
    filePath: 'src/components/common/Stepper/Stepper.tsx',
    description: 'Compact vertical chevron stepper: up/down buttons flanking a zero-padded value display. Supports min/max clamping, disabled state and a label that names it for assistive tech, a horizontal form (minus, value, plus) and an option to show plain numbers instead of zero-padded ones. Host-renderer bridge for the SDK Stepper element.',
    Preview: PreviewStepper,
  },
  {
    name: 'TextInput', category: 'inputs',
    filePath: 'src/components/common/TextInput/TextInput.tsx',
    description: 'Single-line text input. Programmatic value sync via ref (preserves cursor). Supports sm/md padding, mono font, alignment, and optional tone color. Host-renderer bridge for the SDK Input element.',
    Preview: PreviewTextInput,
    notes: 'id / name / autoComplete / ariaLabel / invalid are optional pass-through props for form fields that need password-manager hints (autoComplete) or an inline error border (invalid).',
  },
  {
    name: 'Slider (inline)', category: 'inputs',
    filePath: 'src/components/common/Slider/Slider.tsx',
    description: 'Inline label | track | value layout. Default orientation. Every slider now paints the accent fill track + bright (white-on-dark) thumb - there is no un-filled variant. The optional marker prop draws a caret at a secondary value and markerLabel stacks a node (e.g. an info affordance) above it; fillCap dims the fill past a cap value (shown here past 60) to signal a level the device is set above but cannot exceed.', Preview: PreviewSliderInline,
  },
  {
    name: 'Slider (stacked, editable, zero marker)', category: 'inputs',
    filePath: 'src/components/common/Slider/Slider.tsx',
    description: 'Vertical layout with click-to-edit value and an optional tick at zero. Drives every animate-mode shader uniform in the Lighting drawer.', Preview: PreviewSliderStacked,
    notes: 'Click the value to type a precise number. Drag updates live; pointer release fires onCommit.',
  },
  {
    name: 'Slider (vertical)', category: 'inputs',
    filePath: 'src/components/common/Slider/VerticalSlider.tsx',
    description: 'Vertical track, bottom is the minimum, with a click-to-edit value above it. A role=slider element rather than a rotated range input, so it works on the kiosk Chromium 83. Arrow keys, PageUp/PageDown, Home and End step it.', Preview: PreviewVerticalSlider,
  },
  {
    name: 'Pane collapse', category: 'navigation',
    filePath: 'src/components/common/PaneCollapse/PaneCollapse.tsx',
    description: 'A column collapses from its title button to a slim strip; the pane icon button in the title row expands it again. The strip holds a count over per-item squares, each a button that picks its item.', Preview: PreviewPaneCollapse,
  },
  {
    name: 'Slider (formatted)', category: 'inputs',
    filePath: 'src/components/common/Slider/Slider.tsx',
    description: 'Same Slider with a formatValue function for non-integer or unit-suffixed display. Used for response time, percent labels, etc.', Preview: PreviewSliderFormatted,
  },
  {
    name: 'Slider (showRange)', category: 'inputs',
    filePath: 'src/components/common/Slider/Slider.tsx',
    description: 'Stacked slider with min and max printed under the track. Used by any range-bound control where the user needs to see the bounds.', Preview: PreviewSliderRange,
  },
  {
    name: 'CurveGraph (fixed grid, eased)', category: 'inputs',
    filePath: 'src/panel/widgets/cooling/page/CurveEditor.tsx',
    description: 'The cooling fan-curve graph on a fixed grid, as the G560 equalizer uses it. Opt-in props: easing="smooth" draws a monotone cubic through the points (purely visual, values stay linear); axis.xTicks puts grid lines and labels on exact x values; yAxis sets another range, step, horizontal lines, edge labels and the value text; verticalDrag makes points move vertically only; keyboardStep makes each point focusable with up and down arrows (Shift for five steps). Without them the graph is the 0-100 duty curve.', Preview: PreviewCurveGraphEq,
  },
  {
    name: 'ChannelLayout', category: 'inputs',
    filePath: 'src/components/common/ChannelLayout/ChannelLayout.tsx',
    description: 'Labeled nodes placed around a center, such as speakers around a listener. Positions run from -1 to 1 on each axis from the center. A click on a node reports onActivate; activeId lights one node. Every node stacks a round button (the icon), its label and an optional control such as a Stepper.', Preview: PreviewChannelLayout,
  },
  {
    name: 'RangeSlider (temperature)', category: 'inputs',
    filePath: 'src/components/common/Slider/RangeSlider.tsx',
    description: 'Dual-knob slider. Two thumbs with an accent band painted between them. Used in the cooling fan-curve linear band for temperature.', Preview: PreviewRangeSliderTemp,
    notes: 'The knob gap defaults to a fixed share of the span on the step grid; minGap can only raise it. Active knob clamps at the gap; the other knob is not pushed. Track-click-to-snap is disabled in dual-knob mode.',
  },
  {
    name: 'RangeSlider (speed)', category: 'inputs',
    filePath: 'src/components/common/Slider/RangeSlider.tsx',
    description: 'Same RangeSlider primitive with a percent formatter. Used in the cooling fan-curve linear band for speed.', Preview: PreviewRangeSliderSpeed,
  },
  {
    name: 'RangeSlider (one-sided, live marker)', category: 'inputs',
    filePath: 'src/components/common/Slider/RangeSlider.tsx',
    description: 'RangeSlider with lowEnabled / highEnabled (a disabled side hides its knob and the band runs to that edge), outsideTone (shades the track outside the band), marker (a live reading pointed at under the track) and softBounds (a typed value may widen the track). Used for sensor alert bounds.', Preview: PreviewRangeSliderAlert,
    notes: 'All four props are optional and leave the dual-knob behavior unchanged. A one-sided band cannot be dragged as a unit.',
  },
  {
    name: 'SensorAlertRuleSettings', category: 'cards',
    filePath: 'src/components/views/DiagnosticsView/SensorAlertRuleSettings.tsx',
    description: 'The alert settings of one tracked sensor, shown beside the Watchlist list: the sensor picker, an open-ended RangeSlider for the normal range (a knob on its track end means no limit), the raise delay with a one-line legend, the Urgent switch, the desktop notification switch, an Open Cooling button for a fan built-in when the page can open Cooling, and Delete or Restore default. The panel opens with the alerts switch for the entry (the list rows carry no switch). Switching alerts off only stops the alerting: every setting stays visible and editable, and the sensor keeps its reading and its line on the chart.',
    notes: 'No live preview - it reads live sensors through useSensorLookup and writes through useSensorAlerts.',
  },
  {
    name: 'SearchInput', category: 'inputs',
    filePath: 'src/components/common/SearchInput/SearchInput.tsx',
    description: 'Themed text input with a leading search icon and a clear button when non-empty. Replaces the duplicate inline implementations in SupportedDevicesModal, AppPicker, and the panel add-widget filter.', Preview: PreviewSearchInput,
  },
  {
    name: 'RailSearch', category: 'inputs',
    filePath: 'src/components/common/RailSearch/RailSearch.tsx',
    description: 'Looking-glass filter for a page device rail (lighting devices, cooling fans): RailSearchButton sits in the rail header, RailSearchField opens a focused SearchInput above the list, useRailSearch holds the state. Closing (button or Escape) clears the query. Pages match with matchesAllWords and pass the active flag down to switch off rail drag while filtered.', Preview: PreviewRailSearch,
  },
  {
    name: 'BrightnessScheduleButton', category: 'inputs',
    filePath: 'src/components/common/BrightnessScheduleButton/BrightnessScheduleButton.tsx',
    description: 'The sun button beside every brightness label (master brightness, panel and display sliders). Accented while the control follows the one universal brightness schedule; opens the shared brightness settings. Left: following. Right: not following. Click opens a popover with the follow switch for the control it sits on, the schedule status and an Edit schedule action.', Preview: PreviewBrightnessScheduleButton,
  },
  {
    name: 'Toggle', category: 'inputs',
    filePath: 'src/components/common/Toggle/Toggle.tsx',
    description: 'Switch-style on/off toggle. 40x22 pill, 16x16 white knob, accent fill on checked. Replaces the duplicate device-modal-toggle global class, panel themeToggle, settings ToggleRow, and panel SettingsRow toggle.', Preview: PreviewToggle,
  },
  {
    name: 'Toggle (off)', category: 'inputs',
    filePath: 'src/components/common/Toggle/Toggle.tsx',
    description: 'Same Toggle primitive in the unchecked state.', Preview: PreviewToggleOff,
  },
  {
    name: 'Toggle (mixed)', category: 'inputs',
    filePath: 'src/components/common/Toggle/Toggle.tsx',
    description: 'Indeterminate Toggle for a multi-target edit whose targets disagree: muted-accent track, ghosted gray knob centered, a checkbox role with aria-checked="mixed". A click sets every target on.', Preview: PreviewToggleMixed,
  },
  {
    name: 'ChipGroup (partial)', category: 'inputs',
    filePath: 'src/components/common/ChipGroup/ChipGroup.tsx',
    description: 'Single-select ChipGroup for a multi-target edit whose targets disagree. No chip is active; chips named in partialKeys get the muted-accent mixed fill (between idle and active) and a spoken partialLabel suffix. A click applies that option to every target.', Preview: PreviewChipGroupPartial,
  },
  {
    name: 'Slider (mixed)', category: 'inputs',
    filePath: 'src/components/common/Slider/Slider.tsx',
    description: 'Slider for a multi-target edit whose targets disagree: muted-accent track, ghosted gray thumb, the value slot reads mixedLabel and aria-valuetext announces it. A drag sets one value on every target.', Preview: PreviewSliderMixed,
  },
  {
    name: 'HsvPicker (mixed)', category: 'editable',
    filePath: 'src/components/common/HsvPicker/HsvPicker.tsx',
    description: 'HsvPicker for a multi-target edit whose targets hold different colors: striped square, no cursors, hex field reads mixedLabel. Picking a color sets it on every target.', Preview: PreviewHsvPickerMixed,
  },
  {
    name: 'ChipGroup', category: 'inputs',
    filePath: 'src/components/common/ChipGroup/ChipGroup.tsx',
    description: 'Single-select chip row reusing the cooling curve/mode .chip-action buttons (.chip-active fills the selected one with the accent, labelled in the contrast-paired --accent-text). Single-select renders a radiogroup: one tab stop on the checked chip, arrows move focus without selecting, Space/Enter commits - callers write firmware and device settings on change, so selection must not follow focus. multiSelect keeps aria-pressed toggle buttons. fullWidth stretches the row so it reads as a segmented control; wrap reflows onto further lines for a data-length chip list (the lighting preset app bindings) instead of widening its container.', Preview: PreviewChipGroup,
  },
  {
    name: 'ViewSwitch', category: 'inputs',
    filePath: 'src/components/common/ViewSwitch/ViewSwitch.tsx',
    description: 'The 2D / 3D canvas switch on the Lighting and Cooling headers: a ChipGroup whose segments start with a small 2D or 3D pill, then the view name.', Preview: PreviewViewSwitch,
  },
  {
    name: 'ChipGroup (multi-select)', category: 'inputs',
    filePath: 'src/components/common/ChipGroup/ChipGroup.tsx',
    description: 'Same ChipGroup in multi-select mode (multiSelect: true). Each chip toggles independently via onToggleKey; activeKeys is a ReadonlySet. Used by the hub composition port picker.', Preview: PreviewChipGroupMulti,
  },
  {
    name: 'Select', category: 'inputs',
    filePath: 'src/components/common/Select/Select.tsx',
    description: 'Custom select: a button trigger plus a listbox portaled to <body> and clamped to the viewport, not the native <select> popup, which renders off-screen on the Y70 kiosk WebView. One control across desktop, phone, and Y70. Pass options for flat lists or <option> children (value + text, optional disabled/className/icon); optgroups are unsupported. Each option takes an optional `icon` ReactNode shown before the label in the trigger and the row (the language picker uses it for flags). On a keyboard/pointer desktop (not touch), a list of 8+ entries grows an auto-focused in-menu search field that substring-filters the options while the arrow keys still walk the filtered results. An optional `leadingAction` ReactNode is drawn inside the box left of the value as a sibling of the trigger (so it can be a real button that does not open the list); the cooling fan card uses it for its pin. Used by SettingsView, CoolingView FanCard + CurveEditor, LightingView ModeControls, and the panel widget settings rows.', Preview: PreviewSelect,
    notes: 'One size and one box across the app - a surface that needs its own palette (deck inspector, monitoring settings, cooling fan / curve rows) sets --select-bg / --select-border / --select-border-hover / --select-text on the wrapper rather than framing the trigger a second time. triggerIconOnly collapses the trigger to just the selected option icon (no label or chevron; the label moves to a hover tooltip) for compact icon controls like a header language flag - the open menu keeps the full icon + label rows. Long lists (8+) get an in-menu search on keyboard/pointer devices; the preview here is below that threshold.',
  },
  {
    name: 'ui-select (SDK dropdown)', category: 'inputs',
    filePath: 'src/sandbox/ui/richComponents.tsx',
    description: 'SDK host-renderer bridge for the ui-select element. Wraps the native Select; the worker passes value (string), options ({value,label}[]), placeholder, and disabled; the host fires change with the chosen value string.',
    Preview: PreviewSdkSelect,
  },
  {
    name: 'ui-chipgroup (SDK chip row)', category: 'inputs',
    filePath: 'src/sandbox/ui/richComponents.tsx',
    description: 'SDK host-renderer bridge for the ui-chipgroup element. Wraps the native ChipGroup (single-select); the worker passes value (the active key string), options ({key,label}[]), and disabled; the host fires change with the chosen key string.',
    Preview: PreviewSdkChipGroup,
  },
  {
    name: 'IconLabelButton', category: 'inputs',
    filePath: 'src/components/common/IconLabelButton/IconLabelButton.tsx',
    description: 'Compact icon-over-label button with an active state and touch-up press handling. Styled through --icon-label-button-* tokens set on a container.', Preview: PreviewIconLabelButton,
    notes: 'Two selected treatments. The default soft accent fill is what bare consumers get (keyboard page direction, layer and macro buttons, cooling presets, deck page numbers, lighting and media widget controls). Editor surfaces set the solid preset: accent fill and accent text, via the edit-sheet-icon-buttons mixin or the same tokens (widget edit sheet, monitoring and clock settings, deck inspector, panel device page, Type reactive effects).',
  },
  {
    name: 'TypeReactiveEditor', category: 'inputs',
    filePath: 'src/components/common/TypeReactiveEditor/TypeReactiveEditor.tsx',
    description: 'Type reactive editor for one per-key keyboard: effect picker (IconLabelButton, solid preset), colour, background, speed and size, beside a live LED map of the board. Hosts own the config through useTypeReactiveConfig. Used by the lighting page modal and the keyboard page Passive lighting section.',
    notes: 'No live preview - the board layout comes from the service\'s /lighting/key-reactive preview route and its colours from the lighting output stream, and every edit PUTs the card\'s stored config.',
  },
  {
    name: 'Button', category: 'inputs',
    filePath: 'src/components/common/Button/Button.tsx',
    description: 'Canonical button. Replaces every ad-hoc button SCSS class across views. Three sizes (sm/md/lg) x five tones (neutral/accent/danger/danger-solid/ghost), optional pill shape, an optional leading icon (there is no trailing slot), optional loading + disabled states. Icon-only buttons render square automatically when no children are passed.',
    Preview: PreviewButtonMatrix,
    fullWidth: true,
    notes: 'Reach for size="md" tone="neutral" for tertiary actions. tone="accent" for primary CTAs. tone="danger" for destructive. tone="danger-solid" for a destructive modal confirm, where the outline reads too quietly. tone="ghost" when bordered chrome would compete with adjacent UI. accent and danger-solid carry a raised bottom edge, which is what separates a primary action from a selected chip on the same fill.',
  },
  {
    name: 'EndTaskButton', category: 'inputs',
    filePath: 'src/components/common/EndTaskButton/EndTaskButton.tsx',
    description: 'Danger Button wired to kill a detected conflicting app by catalog id (POST /conflicts/kill). Keeps its spinner up after a successful kill until the watcher clears the row and it unmounts; resets on failure, and when the app comes back under a new pid - an Automatic service the SCM restarts keeps the row and its React key, so without that the spinner would never clear. `busy` spins it while another control runs the same kill; `onKilled` + `terminated` hand the ended state to a surface that keeps the row listed, where it renders a green Terminated marker. Used by ConflictAppCard, so by the device-page NexusControlOff gate and its guarded-enable prompt.',
    Preview: PreviewEndTaskButton,
  },
  {
    name: 'SkipOnboardingButton', category: 'inputs',
    filePath: 'src/components/common/SkipOnboardingButton/SkipOnboardingButton.tsx',
    description: 'Low-emphasis escape hatch pinned to the top-right of every onboarding screen after the welcome step, where there is finally something to skip. Absolutely positioned, so its host needs position: relative.',
    Preview: PreviewSkipOnboardingButton,
  },
  {
    name: 'OnboardingNote', category: 'inputs',
    filePath: 'src/components/common/OnboardingNote/OnboardingNote.tsx',
    description: 'The closing "you can change this any time" line of an onboarding page, centered and muted at the bottom below the content. Onboarding-only: a settings section explains itself with its description prop instead.',
    Preview: PreviewOnboardingNote,
  },
  {
    name: 'OnboardingHeader', category: 'inputs',
    filePath: 'src/components/common/OnboardingHeader/OnboardingHeader.tsx',
    description: 'Top bar shared by every onboarding screen after the welcome step: Back in the left corner when a handler is given, the Skip escape hatch in the right. Spans the surface edges; an absent side keeps its slot so the other stays put.',
    Preview: PreviewOnboardingHeader,
  },
  {
    name: 'OnboardingFooter', category: 'inputs',
    filePath: 'src/components/common/OnboardingFooter/OnboardingFooter.tsx',
    description: 'Bottom block shared by every onboarding screen: an optional closing note (children), an optional error line, then the large accent primary action with an optional secondary action beside it. Content-column width with fixed-width actions.',
    Preview: PreviewOnboardingFooter,
  },

  {
    name: 'SettingRow / SettingToggle / SettingSelect / SettingSlider', category: 'inputs',
    filePath: 'src/components/common/SettingRow/SettingRow.tsx',
    description: 'Canonical settings row: label (+ optional description / icon) left, control right. wrapControl lets a control too wide for the space beside the label (a swatch grid) shrink and wrap there instead of squeezing the label; stackOnNarrow drops the control under the description below 480px. The one settings row for the whole app (Settings pages, lighting/keeb pages, panel editor sheet, device Settings tab); the panel SettingsRow re-exports it. SettingToggle, SettingSelect, and SettingSlider (a right-aligned inline slider bar) bundle the matching control. iconLeading renders the icon as a leading column instead of inline before the label, in one of two tiers: true is the prominent tier used by first-run and import screens, "subtle" the dense tier for settings lists. The row owns both size and colour, so pass a bare glyph with no size prop.',
    Preview: PreviewSettingRow,
    notes: 'Token fallbacks (--panel-* → app globals) keep it correct inside .panel-root and on the dashboard. No per-row divider - rules belong to SectionHeader.',
  },

  // ── Editable text ─────────────────────────────────────────────────────
  {
    name: 'EditableText', category: 'editable',
    filePath: 'src/components/common/Editable/EditableText.tsx',
    description: 'Click-to-edit string. Enter commits, Escape reverts, blur commits. 20 char default cap. Used by fan/curve rename and profile rename.', Preview: PreviewEditableText,
  },
  {
    name: 'EditableNumber', category: 'editable',
    filePath: 'src/components/common/Editable/EditableNumber.tsx',
    description: 'Click-to-edit number, clamped to [min, max] and snapped to step. Composed inside Slider when `editable` is set; standalone for any tabular numeric edit.', Preview: PreviewEditableNumber,
  },
  {
    name: 'DatePicker', category: 'inputs',
    filePath: 'src/components/common/DatePicker/DatePicker.tsx',
    description: 'Themed date input - trigger + month-grid popup. Replaces native `<input type="date">` whose popup ignored app chrome. Used in Screen Time browse (day nav, custom-range clear). Respects min / max bounds.', Preview: PreviewDatePicker,
    notes: 'Click outside or Escape closes. "Today" button jumps to today if within bounds. Disabled cells are past / future out of range.',
  },
  {
    name: 'MonthGrid', category: 'inputs',
    filePath: 'src/components/common/MonthGrid/MonthGrid.tsx',
    description: 'Weekday header and day cells of one month: the shared grid under DatePicker\'s popup and MiniMonth. Days are local-midnight epoch ms; the caller defines selected, today and disabled.', Preview: PreviewMonthGrid,
    notes: 'Optional `highlightWeek` tints a whole week row. Cells are buttons with `aria-pressed` for the selected day.',
  },
  {
    name: 'MiniMonth', category: 'inputs',
    filePath: 'src/components/common/MiniMonth/MiniMonth.tsx',
    description: 'An always-open month with arrow navigation and a year drill-up, for a side rail that picks a day (the Calendar page). Built on the same MonthGrid as DatePicker.', Preview: PreviewMiniMonth,
    notes: 'Controlled: the caller owns the shown month and the selected day. The title opens a year view of twelve months (arrows step a year, Escape or the title returns); a picked month goes to `onSelectMonth`. `highlightWeek` tints the selected day\'s whole row for week-based views.',
  },
  {
    name: 'InfoTooltip', category: 'status',
    filePath: 'src/components/common/InfoTooltip/InfoTooltip.tsx',
    description: 'Subtle info affordance rendered next to section titles. Hover (pointer) or click (touch) reveals a one-sentence explanation in an elevated-surface tooltip matching the app chrome. An optional action prop adds a button under the message; the bubble stays open while the pointer or focus is inside it and Tab from the icon reaches the button. Used by ViewHeader (via titleTooltip prop) and inline next to Cooling section h3s.', Preview: PreviewInfoTooltip,
    notes: 'Hover, or Tab into the icon, or click to toggle. Esc closes. Auto-positions via the `side` prop (top/bottom/left/right).',
  },
  {
    name: 'HoverTooltip', category: 'status',
    filePath: 'src/components/common/HoverTooltip/HoverTooltip.tsx',
    description: 'Instant hover tooltip that wraps any trigger element. Optional bold title line above a muted body line, portal\'d to document.body so curve-card overflow / scroll containers can\'t clip it. Companion to InfoTooltip - use this when the trigger is the surrounding content (chip button, icon-only control) rather than an (i) icon. Used by the cooling curve-type chips so each chip surfaces its description on hover with zero open delay.', Preview: PreviewHoverTooltip,
    notes: 'Opens on pointerenter and keyboard focus, closes on leave / blur. Tooltip itself is pointer-events: none so the trigger keeps ownership of the cursor. Pass `title` for the bold first line plus `body` for the description, or just `body` for a single-line variant. `body` accepts any ReactNode, so a multi-line list (e.g. session lines separated by <br />) works too - used by the monitoring privacy-access indicators.',
  },
  {
    name: 'DeviceWarningIcon', category: 'status',
    filePath: 'src/components/common/DeviceWarningIcon/DeviceWarningIcon.tsx',
    description: 'Device warning shown whenever the service reports a device-level issue via DeviceListItem.warning: a right-aligned glyph on sidebar rows, or with `chip` a short labelled Badge on the Devices-page cards whose tooltip carries the full message. Code-driven - the code maps to localized strings, so any handler can flag a problem without new UI per device family.',
    Preview: PreviewDeviceWarningIcon,
    notes: 'Renders the raw code as a fallback tooltip if it has no mapped i18n key, so an unmapped code fails visibly instead of silently.',
  },
  {
    name: 'WarningIcon', category: 'status',
    filePath: 'src/components/common/WarningIcon/WarningIcon.tsx',
    description: 'Warning triangle that explains the problem in a tooltip. Sits next to the element it flags (the cooling FanCard name) instead of a banner or dialog. Two tones match the Notice standard: warning (default, --warn) and critical (--bad, only for what the user must act on).',
    Preview: PreviewWarningIcon,
    notes: 'The default is a focusable InfoTooltip trigger: it opens on mouse hover and on focus, toggles on tap or click, and a click does not reach a clickable ancestor, so it works on touch panels and for keyboard users. Pass `bare` for a non-focusable, hover-only span with role="img" that can sit inside a button or card that is itself the control (DeviceWarningIcon does).',
  },
  {
    name: 'DeviceGroupIcon', category: 'status',
    filePath: 'src/components/common/DeviceGroupIcon/DeviceGroupIcon.tsx',
    description: 'The glyph before a hardware group\'s name on the lighting and cooling rails: curated device art for a known device-id prefix (NP50, SmartHub, Lian Li, Corsair, keeb, Q-series, Kraken, CNVS), a generic board / GPU / RAM / fan / bulb mark for an OpenRGB or smart-light iconType, else the generic device. User-made groups carry no icon.',
    Preview: PreviewDeviceGroupIcon,
    notes: 'Curated art is the same /assets/devices/*.svg the Devices page shows, drawn as a currentColor mask so it matches the lucide glyphs beside it. Sized to the compact CollapsibleSection chevron.',
  },
  {
    name: 'DeviceUpdateIcon', category: 'status',
    filePath: 'src/components/common/DeviceUpdateIcon/DeviceUpdateIcon.tsx',
    description: 'Firmware or panel-app update indicator (useFirmwareUpdates): a RowGlyph on sidebar rows, or with `chip` a labelled Badge on the Devices-page cards.',
    Preview: PreviewDeviceUpdateIcon,
  },
  {
    name: 'RowGlyph', category: 'status',
    filePath: 'src/components/common/RowGlyph/RowGlyph.tsx',
    description: 'Right-aligned status glyph with a hover label on a device or nav row; non-focusable by default so it can sit inside a row button; with `onActivate` it becomes a focusable role="button" that does not trigger the row click. tone="dim" (default) or "accent". NexusControlOffIcon and DeviceUpdateIcon wrap it.',
    Preview: PreviewRowGlyph,
  },
  {
    name: 'NexusControlOffIcon', category: 'status',
    filePath: 'src/components/common/NexusControlOffIcon/NexusControlOffIcon.tsx',
    description: 'Right-aligned glyph on a sidebar device row when Nexus Control is off for that device (supportsNexusControl true, nexusControlEnabled false). A bare non-focusable icon, same pattern as DeviceWarningIcon.',
    Preview: PreviewNexusControlOffIcon,
  },
  {
    name: 'NexusControlCard', category: 'cards',
    filePath: 'src/components/common/NexusControlCard/NexusControlCard.tsx',
    description: 'Label + toggle in a card: the "Nexus Control" on/off switch. Used by DevicePage\'s NexusControlOff full-page gate, shown for both a curated device and a promoted monitor with Nexus Control off - the row-level toggle for both lives on the Devices-page device row instead.',
    Preview: PreviewNexusControlCard,
  },
  {
    name: 'HeartBurst', category: 'status',
    filePath: 'src/components/common/HeartBurst/HeartBurst.tsx',
    description: 'Burst of small red hearts rising and drifting apart, then unmounting - fired from the telemetry consent toggle on an off-to-on flip. Pure CSS transform/opacity keyframes, each heart self-removes on its own animationend. useHeartBurstTrigger derives the required burstKey from a boolean so the burst never fires on mount.', Preview: PreviewHeartBurst,
    notes: 'Caller wraps the anchor in a position:relative container - HeartBurst anchors to its top-right corner. Hearts render in a document.body portal on the --z-particles layer, so they are never clipped by a scrolling ancestor or covered by other stacking contexts.',
  },
  {
    name: 'Popover', category: 'modals',
    filePath: 'src/components/common/Popover/Popover.tsx',
    description: 'Inline-anchored floating panel. Consumer wraps trigger + Popover in a position:relative container and passes the wrapper as anchorRef; Popover handles click-outside dismiss, Escape, and corner-anchored placement (bottom-start, bottom-end, right-start, right-end, top-start, left-start). Used by the sidebar Status Shield (Connected / Limited mode) popover.',
    Preview: PreviewPopover,
    notes: 'Renders nothing when `open` is false. Place inside a positioned wrapper so the popover is positioned relative to it. Pass `placement` to control which corner sits next to the anchor.',
  },
  {
    name: 'CardDeleteButton', category: 'inputs',
    filePath: 'src/components/common/CardDeleteButton/CardDeleteButton.tsx',
    description: 'Shared circular X overlay for "delete this card" actions. Hover-reveal by default via a data-attribute the parent container opts into (`:hover [data-card-delete="hover"] { opacity: 1 }`). Used by lighting effect cards and media library thumbnails. Cooling curve cards now use a bottom-anchored "Remove curve" affordance instead so the top-right slot can hold the live output % chip + wire nub.', Preview: PreviewCardDeleteButton,
    notes: 'Hover the item row to reveal the X. Keyboard focus also reveals it. Set revealOnHover={false} for always-visible variants.',
  },
  {
    name: 'EditHint', category: 'inputs',
    filePath: 'src/components/common/EditHint/EditHint.tsx',
    description: 'Shared click-to-edit hover hint: a scrim over the host with a centered pencil and an optional label. Shared by the panel editor widgets and the lighting effect tiles. The host is position: relative and reveals it via `:hover [data-edit-hint-overlay] { opacity: 1 }`.', Preview: PreviewEditHint,
    notes: 'Hidden until the host reveals it; the overlay is click-through and aria-hidden, so the host carries the accessible name.',
  },
  {
    name: 'HsvPicker', category: 'editable',
    filePath: 'src/components/common/HsvPicker/HsvPicker.tsx',
    description: 'SV square + hue slider + hex input. Live preview during drag, commit on release. Used for the accent color picker; reusable for any color control.', Preview: PreviewHsvPicker,
  },
  {
    name: 'ColorPickerWithPresets', category: 'editable',
    filePath: 'src/components/common/ColorPickerWithPresets/ColorPickerWithPresets.tsx',
    description: 'Fixed 10-column swatch grid for theming surfaces (app accent, panel accent, panel background). Click commits immediately; allowCustom adds a trailing slot that commits the colour it shows and opens an HsvPicker popover for any off-palette colour.', Preview: PreviewColorPickerWithPresets,
    notes: 'Pass a 20-entry preset list to render two rows. Row 2 should be a vertically paired darker / more saturated sibling of row 1 by hue family; the selected swatch gets a text-colour ring (not accent - on a grid of colours an accent ring vanishes on the swatch that IS the accent). Swatches stretch to 1/10 of the container width and cap at ~36px on desktop, so the grid fills phone-sheet widths edge-to-edge; in a host wider than that cap the picker right-aligns itself, like the control of a settings row, so a colour row puts it under its label rather than in the control slot of the row (where it shrinks). With allowCustom the grid gains a column for the full-height custom slot, which opens an HsvPicker popover. The slot shows the current value whenever that value is off-palette (so it tracks a drag preview); pass customColor + onCustomCommit and it keeps showing the saved pick after a preset is selected, and clicking it re-applies that pick as it opens.',
  },
  {
    name: 'PaletteRing', category: 'editable',
    filePath: 'src/components/common/PaletteRing/PaletteRing.tsx',
    description: 'Radial hue + palette-width picker. Drag the arc body to rotate (hue), drag a handle to resize (colorize). At mono the single handle becomes a ring showing the selected hue inside it. Optional saturation/contrast props grade the ring colours as a live preview of those sliders. Handles use var(--text) so they flip dark in light theme. Used as the hero control in the Lighting animate drawer.', Preview: PreviewPaletteRing,
    notes: 'Colorize caps at 0.75 so even the tightest arc still shows a touch of palette variation.',
  },
  {
    name: 'EffectTemplateSelector', category: 'inputs',
    filePath: 'src/components/common/EffectTemplateSelector/EffectTemplateSelector.tsx',
    description: 'Shared row of four preset buttons, each showing the real generated thumbnail for that universal slot, across desktop lighting, panel quick lighting, and the panel theme background sheet.', Preview: PreviewEffectTemplateSelector,
    notes: 'Styling is driven by --effect-template-* custom properties so app and panel surfaces share markup without sharing chrome tokens.',
  },
  {
    name: 'EffectControls', category: 'inputs',
    filePath: 'src/panel/widgets/lighting/page/EffectControls.tsx',
    description: 'Animate effect editor shared by the Lighting right-pane Effect tab and fullscreen drawer. Combines EffectTemplateSelector, PaletteRing, shader sliders, and reset behavior for a selected effect.', Preview: PreviewEffectControls,
    notes: 'View-level component intentionally cataloged because it has two live mount points and is the canonical animate preset/editor composition.',
  },

  // ── Cards / surfaces ──────────────────────────────────────────────────
  {
    name: 'Card', category: 'cards',
    filePath: 'src/components/common/Card/Card.tsx',
    description: 'Canonical card surface (background, border, radius, padding) with optional icon / title / subtitle / actions header. Compose for any panel. `icon` renders a leading glyph before the title; `interactive` adds a hover state; `compact` tightens padding for dense layouts (tile grids); `fillHeight` fills the parent height and scrolls the body on its own instead of content-sizing (an inline detail sidebar); `selected` is the rail selected-item treatment (accent border + accent-soft fill, the lighting / cooling device cards); `role`/`ariaLabel` name the root as a landmark.', Preview: PreviewCard,
  },
  {
    name: 'StatusRow', category: 'cards',
    filePath: 'src/components/common/StatusRow/StatusRow.tsx',
    description: 'List row for a monitored thing, built on Card: name on the left, the reading with its status chip stacked beneath it and right-aligned, then the on/off switch at the far right. An optional dim `subtitle` line (the sensor behind the name) keeps the name to one line. The reading never wraps; a long name takes the squeeze (two lines, then an ellipsis with the full name in a tooltip). A row with no reading (switched off) shows name and switch only. Used by the Diagnostics Sensors watchlist (no switch there; the switch lives in the sensor settings panel) and its fans list.', Preview: PreviewStatusRow,
  },
  {
    name: 'Watchlist (50 entries)', category: 'cards',
    filePath: 'src/components/views/DiagnosticsView/watchlistFixture.ts',
    description: 'The Sensors watchlist at its 50-entry cap: six unit groups with a heading each, built-ins first, filtered by the search box above.', Preview: PreviewWatchlistFifty,
  },
  {
    name: 'DomainGlyph', category: 'cards',
    filePath: 'src/components/common/DomainGlyph/DomainGlyph.tsx',
    description: 'Large faint icon silhouette bled off a card edge, behind its content. Pass any LucideIcon; size defaults to 136. The host card supplies position: relative; overflow: hidden; isolation: isolate so the glyph paints above the card surface but beneath its text.', Preview: PreviewDomainGlyph,
  },
  {
    name: 'SensorCard', category: 'cards',
    filePath: 'src/components/common/SensorCard/SensorCard.tsx',
    description: 'Sensor display: title + optional subtitle + name/value rows. Composes Card for the chrome.', Preview: PreviewSensorCard,
  },
  {
    name: 'SpecList', category: 'cards',
    filePath: 'src/components/common/SpecList/SpecList.tsx',
    description: "A PC's hardware as zebra label/value rows; long values wrap to a second line instead of truncating. The one listing for a machine's parts (profile and account device cards, benchmark entry hardware).", Preview: PreviewSpecList,
  },
  {
    name: 'InfoList / InfoRow', category: 'cards',
    filePath: 'src/components/common/InfoList/InfoList.tsx',
    description: 'Bounded widget of label/value rows. Use for compact device meta, status keys, or any vertical key/value listing. Tones: accent / good / warn / bad / dim.', Preview: PreviewInfoList,
  },
  {
    name: 'StatTile', category: 'cards',
    filePath: 'src/components/common/StatTile/StatTile.tsx',
    description: 'A boxed value + label pair for a stat-tile row or grid - the Steam per-game drilldown and the Frames game detail both render their avg/1% low/99th/sessions/hours stats through this.', Preview: PreviewStatTile,
  },
  {
    name: 'SystemSpecsPanel', category: 'cards',
    filePath: 'src/components/common/SystemSpecsPanel/SystemSpecsPanel.tsx',
    description: 'The one component every system-specs surface renders through: Devices > System Specs, Benchmark\'s pre-run summary and per-run results tile, the Diagnostics Summary tab, and the monitoring process-detail usage tiles. `variant="list"` is a copyable label:value sheet; `variant="tiles"` renders bare icon+value Card tiles with no owning grid, so a caller can drop a single tile into its own grid or lay out a whole grid of them. `iconInline` (tiles only) pairs the icon and label on one row instead of stacking icon/label/value each on their own line.',
    Preview: PreviewSystemSpecsPanel,
    notes: 'Rows are pre-translated by the caller - the component owns no i18n keys. loading blanks every list-variant value instead of showing a "-" placeholder, for a stable row count while the first fetch is in flight. copyLabel/copiedLabel are omitted together to hide the copy toolbar (Benchmark\'s tiles never show one).',
  },
  {
    name: 'PairedPcsContent', category: 'cards',
    filePath: 'src/components/common/PairedPcs/PairedPcsContent.tsx',
    description: 'The phone panel\'s remembered-PCs list (swipe-up tray, phone surface only): Card + CardDeleteButton rows for every PC this phone has claimed, independent of current LAN reachability. Connect applies the record\'s token and navigates into /panel/phone; a needsRepair record offers a re-pair link instead.',
    Preview: PreviewPairedPcsContent,
  },
  {
    name: 'EffectCard', category: 'cards',
    filePath: 'src/components/common/EffectCard/EffectCard.tsx',
    description: 'The one shared thumbnail card: lighting shader browser, panel Theme animation picker, media library, and the lighting widget tile all use it. overlay=true gives a full-bleed thumbnail with the label stroked over the lower third (both shader pickers); default layout is thumbnail-above-caption with optional meta line + hover-reveal delete X (media library).', Preview: PreviewEffectCard,
    notes: 'Pass overlay for the full-bleed label-on-thumbnail shader-picker layout. Pass asDiv when the card contains a nested button (CardDeleteButton) - nested buttons are invalid HTML. Pass nonInteractive for a display-only card (plain div, no hover ring / cursor) - the lighting widget tile. Pass disabled to dim the card and ignore its clicks and delete while the device is busy - the DeepCool Mystique media tiles. thumbUrl=null renders a shimmer skeleton.',
  },
  {
    name: 'AdvancedModeCta', category: 'cards',
    filePath: 'src/components/common/AdvancedModeCta/AdvancedModeCta.tsx',
    description: 'Wide card-button at the bottom of the simple-mode lighting/cooling pages: "Advanced mode" eyebrow over a page-specific line describing what the full page adds, with a chevron affordance. Pressing it flips that page\'s ui.*DashboardMode field to advanced (the page passes the flip as onPress).',
    Preview: PreviewAdvancedModeCta,
  },
  {
    name: 'ModeMenu', category: 'cards',
    filePath: 'src/components/common/ModeMenu/ModeMenu.tsx',
    description: 'The lighting / cooling page-mode menu, dropped from the first mode tab: large rows carrying a glyph, a title and one line saying what the choice does. Off is always offered; the second row is whichever of simple / advanced the page is not in, and picking it flips that page\'s ui.*DashboardMode field. usePageModeMenu (same folder) builds the entries plus the tab\'s own glyph + caret label.',
    Preview: PreviewModeMenu,
  },
  {
    name: 'FirmwareRecoveryBanner', category: 'cards',
    filePath: 'src/components/common/FirmwareRecoveryBanner/FirmwareRecoveryBanner.tsx',
    description: 'Warning shown on the Cooling and Firmware Updates pages when a device is stuck in update mode after an interrupted firmware update. Carries the Recover action, a Choose device action with a dimmer second line when the service cannot tell which device it is, a checking line while the service identifies the device, flash progress while recovering, and a contact-support line when the device cannot be recovered in-app. Pairs with useFirmwareRecoveryFlow / useRecoverConfirm for the confirm dialog.',
    Preview: PreviewFirmwareRecoveryBanner,
  },
  {
    name: 'RecoverDeviceModal', category: 'modals',
    filePath: 'src/components/common/RecoverDeviceModal/RecoverDeviceModal.tsx',
    description: 'Choose-the-device dialog for a HYTE device stuck in update mode that Nexus cannot identify: a warning notice, a Device select with the first candidate preselected, and a required checkbox that keeps Recover disabled until ticked. The same dialog backs "Wrong device? Recover again" on the Firmware Updates row after a manual pick, with the other candidates. A service refusal shows as a critical notice. Opened by useRecoverConfirm.requestChoose; mount it only while open.',
    Preview: PreviewRecoverDeviceModal,
    notes: 'The Wrong device? Recover again link and the Choose device link live in the Firmware Updates table rows (DevicesPage), which is bound to live firmware status and has no catalog preview.',
  },
  {
    name: 'ThermalGuardPanel', category: 'cards',
    filePath: 'src/panel/widgets/cooling/page/ThermalGuardPanel.tsx',
    description: 'Cooling page block for the CPU thermal guard: a banner while the guard is raising fans (floor), has forced them to 100% (tripped) or held them at full speed after the CPU kept heating (escalated), a banner when the engine watchdog latched cooling mode (all fans at full speed), and the post-heal notice with Undo and Keep (Keep is the primary action). The switch lives in Settings. With the guard off the block shows nothing (last row).',
    Preview: PreviewThermalGuardPanel,
  },
  {
    name: 'GuardTripNotice', category: 'cards',
    filePath: 'src/components/views/DiagnosticsView/GuardTripNotice.tsx',
    description: 'Notice at the top of the Diagnostics Thermals tab for a thermal guard trip nobody has dismissed. An ended trip shows when it happened, the peak and the cause with a Dismiss button; a trip still in progress shows an Open Cooling link and no Dismiss; a failed dismissal shows an inline error. Gone once acknowledged.',
    Preview: PreviewGuardTripNotice,
  },
  {
    name: 'ThermalGuardSetting', category: 'cards',
    filePath: 'src/components/views/SettingsView/ThermalGuardSetting.tsx',
    description: 'Settings > Cooling rows for the CPU thermal guard: the on/off switch and the temperature limit. The limit is always a stacked slider (90 to 110, widened to include a lower detected value such as 89; pointer release commits at once, keyboard steps after a short wait) preset to the detected value, with the Slider marker at the CPU throttle point labelled by an info tooltip, the detected value and its source (read from the CPU, CPU spec or default), a Reset to detected action while an override is set, and a note about shutdown above about 105 degrees. Shown for hardware, spec, override set, the 89 degree bar, error, inactive and off (the limit row greys out, keeping the detected line and marker). The hazard-warnings switch beneath is independent of the guard switch and stays enabled when the guard is off.',
    Preview: PreviewThermalGuardSetting,
  },
  {
    name: 'FlashProgress', category: 'cards',
    filePath: 'src/components/common/FlashProgress/FlashProgress.tsx',
    description: 'Inline firmware flash progress: a thin bar plus the service\'s phase message and percent. Used in the Firmware Updates status cell and the recovery banner.',
    Preview: PreviewFlashProgress,
  },
  {
    name: 'DeviceCountSummary', category: 'cards',
    filePath: 'src/components/common/DeviceCountSummary/DeviceCountSummary.tsx',
    description: 'One-line "what am I driving" summary at the top of the simple-mode lighting/cooling pages: how many of the devices the service found Nexus actually controls, plus an optional trailing action (the one-click "control all"). The line arrives translated - the page owns the plural key and the noun (devices on lighting, fans on cooling).',
    Preview: PreviewDeviceCountSummary,
  },
  {
    name: 'DeviceCanvas', category: 'cards',
    filePath: 'src/components/common/DeviceCanvas/DeviceCanvas.tsx',
    description: 'Free-arrange device canvas for the Lighting view: drag-position device tiles, marquee multi-select, per-device LED preview driven by the live shader effect, right-click DeviceContextMenu (a menu row may carry a `description`, a dim second line under its label). Device names render in a layer above every frame, de-collided vertically so they never overlap; clicking a name selects (and drags) that device whatever the frame stacking.',
    notes: 'No live preview - needs live device geometry, LED maps, and shader state.',
  },
  {
    name: 'ConflictAppCard', category: 'cards',
    filePath: 'src/components/common/ConflictAppCard/ConflictAppCard.tsx',
    description: 'Detected-conflict row: app name, executable / PID meta line, and an EndTaskButton. With `devices` (from useConflictDevices) it also lists the hardware Nexus recognizes that the app drives too, each tagged with who drives it now and an ExperimentalBadge after the name of any device whose support is experimental, under an all-or-none "Nexus controls these / <app> controls these" switch; choosing Nexus flips every device on and then ends the app, spinning the End task button while it runs. `terminated` keeps the row of an ended app listed with its devices, swapping the button for a green Terminated marker and dropping the switch. With `autostart` (from useConflictAutostart) a "Disable auto start" button sits under End task, over a line naming each Windows startup entry or service it will turn off - only for the apps the service holds a hand-verified recipe for, and only while one is still armed; ending the task does not stop the next boot, so a terminated row keeps it. A partial or failed disable leaves the button up under a warning. Used by the device-page NexusControlOff gate and NexusControlConflictModal; the conflict warning and onboarding screens use ConflictOutcomePanel.',
    Preview: PreviewConflictAppCard,
  },
  {
    name: 'ConflictServiceHint', category: 'cards',
    filePath: 'src/components/common/ConflictServiceHint/ConflictServiceHint.tsx',
    description: 'Dim hint under a conflict whose only match is a background service: says the app background service still holds the device with no window open, and to stop it from that row. Used by ConflictAppCard and ConflictOutcomePanel.',
    Preview: () => <ConflictServiceHint appName="L-Connect" />,
  },

  // ── Modals ────────────────────────────────────────────────────────────
  {
    name: 'Overlay', category: 'modals',
    filePath: 'src/components/common/Overlay/Overlay.tsx',
    description: 'Canonical modal/sheet base. Owns the backdrop, escape-to-close, and click-outside dismiss; the consumer brings the surface chrome via className. Variants: dialog (centred), alert (alertdialog role + Enter-to-confirm), sheet (transparent backdrop for slide drawers).', Preview: PreviewOverlay,
    notes: 'DeviceModal, ConfirmModal, and SupportedDevicesModal compose Overlay - reach for those existing wrappers before using Overlay directly. Internally registers with useModalA11y (src/components/common/Overlay/useModalA11y.ts): traps Tab within the surface, locks background scroll, restores focus to the trigger on close, and joins a shared open-stack so Escape/Enter only reach the topmost of several stacked modals.',
  },
  {
    name: 'DeviceModal', category: 'modals',
    filePath: 'src/components/common/DeviceModal/DeviceModal.tsx',
    description: 'Reusable modal shell built on Overlay. Title + close button + standard escape/click-outside dismiss. medium / wide / fullscreen variants.', Preview: PreviewDeviceModal,
  },
  {
    name: 'Slideout', category: 'modals',
    filePath: 'src/components/common/Slideout/Slideout.tsx',
    description: 'Edge-anchored slide-in panel built on Overlay\'s sheet variant, matching the panel editor\'s desktop add-widget drawer look (translucent scrim, backdrop-base surface, border on the docked edge, slide-in animation). `side` docks it right (default) or left; width and inner padding are set through the --slideout-* custom properties. Title + optional icon + optional headerRight + close button. Esc and a backdrop click both dismiss.', Preview: PreviewSlideout,
    notes: 'Use for a dashboard detail/inspector drawer outside the panel editor (e.g. the monitoring process-detail slideout) - PanelEditorSheet stays the widget-grid editor\'s own component.',
  },
  {
    name: 'ExperimentalEnableModal', category: 'modals',
    filePath: 'src/components/common/ExperimentalEnableModal/ExperimentalEnableModal.tsx',
    description: 'ConfirmModal held in front of every Nexus Control "on" for experimental hardware (the guard in useConflictGuardedEnable, the device page switch, and the conflict card\'s Nexus choice). Title and body reuse the Experimental badge tooltip; the confirm reads "I understand, continue".',
    Preview: PreviewExperimentalEnableModal,
  },
  {
    name: 'NexusControlConflictModal', category: 'modals',
    filePath: 'src/components/common/NexusControlConflictModal/NexusControlConflictModal.tsx',
    description: 'Prompt held in front of a Nexus Control "on" while the device\'s competing app runs (driven by useConflictGuardedEnable). Conflict-popup chrome: DeviceModal with the warn icon, an intro, a plain ConflictAppCard whose End task is the yes, and Cancel. A kill that sticks, or the app exiting on its own after the prompt saw it live, turns control on and closes.',
    Preview: PreviewNexusControlConflictModal,
    notes: 'Preview End task posts the stub id to /conflicts/kill, which the service rejects as unknown, so the spinner resets.',
  },
  {
    name: 'FixLightingModal', category: 'modals',
    filePath: 'src/components/common/FixLightingModal/FixLightingModal.tsx',
    description: 'The Fix lighting flow in DeviceModal chrome: an intro (naming the device when opened from a not-responding card), then three numbered Card steps. 1 lists the running conflicting apps as ConflictAppCard rows (End task, Disable auto start) or the ConflictAllClear line; 2 restarts Nexus through restartService and waits for the service to go down and answer again; 3 explains a full power-off. The footer is a TroubleshootLink to the lighting troubleshooting page. Opened from NotRespondingBadge, the not-responding ControlledByStrip and the Lighting page link.',
    Preview: PreviewFixLightingModal,
    notes: 'Preview reads the live conflict list; Restart Nexus restarts the real service.',
  },
  {
    name: 'Notice', category: 'cards',
    filePath: 'src/components/common/Notice/Notice.tsx',
    description: 'The one inline notice block, in three levels that share one layout: a soft fill, a border and an icon in the level colour, primary text, an optional dimmer line (NoticeSecondary) and an actions slot on the right. info is neutral guidance (never the accent, so a red accent cannot read as an error), warning uses the warn colour, critical the bad colour. Pages use it for every notice instead of building their own banner. Use role alert for something that interrupts and status for something that merely appears. FirmwareRecoveryBanner, the thermal guard banners and errors, and the Diagnostics trip notice are built on it.', Preview: PreviewNotice,
  },
  {
    name: 'Coachmark', category: 'cards',
    filePath: 'src/components/common/Coachmark/Coachmark.tsx',
    description: 'The standard way to show a one-time onboarding hint: a floating bubble with an arrow pointing at a real control, a ring around that control and an X. Give it a target (a selector, usually a data-coachmark attribute on the control, or a ref), a hintId, a title, an optional one-line body, a preferred placement and an optional boundary it must stay inside (it hides rather than overlap what lies outside). It floats, so it never shifts layout; follows the target on resize and scroll; flips to the opposite side when the preferred one has no room and stays inside the viewport; sits below menus, popovers and modals, and shows nothing while the target is missing, unsized, scrolled out of view or clipped, or a modal is open. Escape does nothing here; the X is the only control. Pair it with useOnboardingHint(hintId), which keeps the dismissed flag on the service: mount it only while dismissed is false, and call dismiss from onDismiss and from the target own action. Never build a banner or a one-off bubble for a hint. Used by the cooling page calibrate hint.', Preview: PreviewCoachmark,
  },
  {
    name: 'Checkbox', category: 'inputs',
    filePath: 'src/components/common/Checkbox/Checkbox.tsx',
    description: 'A labelled native checkbox for dialogs and forms (Toggle is for a setting that applies at once). The label is the accessible name; it dims when disabled.', Preview: PreviewCheckbox,
  },
  {
    name: 'InlineError', category: 'inputs',
    filePath: 'src/components/common/InlineError/InlineError.tsx',
    description: 'A short failure message in the error colour (role alert), for beside or under a control. A boxed warning belongs in Notice.', Preview: PreviewInlineError,
  },
  {
    name: 'PillarNotice', category: 'inputs',
    filePath: 'src/components/common/PillarNotice/PillarNotice.tsx',
    description: 'One info row that stands in for a settings group whose feature pillar is off, naming where to turn it on. Carries the hidden rows\' search anchors so a search hit lands here.',
    notes: 'No live preview - it only makes sense inside a settings section whose pillar switch is off.',
  },
  {
    name: 'ConfirmModal (wide, warning bullets)', category: 'modals',
    filePath: 'src/components/common/ConfirmModal/ConfirmModal.tsx',
    description: 'size wide widens the modal for lines of prose, and bulletTone warning colours the list markers in the warning tone. Used by the save-time cooling lint dialog, which also carries a Checkbox as children.', Preview: PreviewWideConfirmModal,
  },
  {
    name: 'ConfirmModal', category: 'modals',
    filePath: 'src/components/common/ConfirmModal/ConfirmModal.tsx',
    description: 'Native-in-app confirmation modal with title + body + optional note + confirm/cancel actions. Esc cancels, Enter confirms, click-outside cancels. Cancel autofocused so destructive intent must be explicit. Used instead of window.confirm so the dialog matches app chrome.', Preview: PreviewConfirmModal,
    notes: 'destructive defaults to true (red confirm button). Pass destructive={false} for non-destructive confirmations like "save changes?". Optional children render after the note, before the actions row - e.g. a current-password field for delete-account. confirmDisabled disables the confirm button and suppresses Enter-to-confirm while an async action is in flight.',
  },
  {
    name: 'PrivilegedImportDialog', category: 'modals',
    filePath: 'src/components/common/PrivilegedImportDialog/PrivilegedImportDialog.tsx',
    description: 'Asks whether the machine-specific Deck actions in an imported preset come along: lists each kind in plain words, then Cancel, Import without them, or Import with them. Built on ConfirmModal.',
    notes: 'No live preview. Callers use usePrivilegedImport, which sends the import, opens this dialog on a refusal and sends it again with the answer; a remote page drops the actions without asking. Used by the Deck, panel and dashboard preset imports.',
  },
  {
    name: 'LibraryDecisionDialog', category: 'modals',
    filePath: 'src/components/common/LibraryDecisionDialog/LibraryDecisionDialog.tsx',
    description: 'Asked once when a cloud account signs in on a PC whose profiles belong to another account: keep them in this account, or start from its cloud profiles. Built on ConfirmModal; a refused answer shows its reason in the note.',
    notes: 'No live preview - answering calls the local service. Closing without answering leaves the question open. It stays closed until accountLabel is known.',
  },
  {
    name: 'KlipyPicker', category: 'modals',
    filePath: 'src/components/common/KlipyPicker/KlipyPicker.tsx',
    description: 'Search-and-pick modal over the Klipy GIF catalog: trending on open, debounced search, infinite scroll, one tap hands the pick to the caller. Thumbnails and search go through the service (a panel has no route to Klipy), and the required KLIPY attribution sits in the footer.',
    notes: 'busySlug marks the card that is importing and locks the grid. Pass thumbAspect so the cards preview the crop the consuming surface will make (16:9 for the lighting canvas, the panel aspect for backgrounds). A refused import is shown through importError while the picker stays open.',
    Preview: PreviewKlipyPicker,
  },
  {
    name: 'PromptModal', category: 'modals',
    filePath: 'src/components/common/PromptModal/PromptModal.tsx',
    description: 'Native-in-app text-input modal. Replaces window.prompt with a themed dialog so the input experience is consistent across macOS / Linux / Windows (WKWebView, Edge kiosk, browsers all suppress or restyle native prompts). Autofocuses the input, Enter submits, Esc cancels, click-outside cancels. Supports a sync validator that displays its error inline and disables the submit button.', Preview: PreviewPromptModal,
    notes: 'Use the validate callback for live duplicate-name checks. The submit button is disabled while the value is empty or invalid, so the caller does not need to defensively re-validate.',
  },
  {
    name: 'SupportedDevicesModal', category: 'modals',
    filePath: 'src/components/common/SupportedDevicesModal/SupportedDevicesModal.tsx',
    description: 'Fullscreen device catalogue browser with search + pagination + highlight of currently-detected VID/PIDs. Used by the Devices view to surface the full supported-hardware list (peripherals + lighting merged). Composes SupportedDevicesList for the rows.', Preview: PreviewSupportedDevicesModal,
    notes: 'source="peripherals" | "lighting" selects which catalogue to load. Pass detectedVidPids to mark already-connected devices.',
  },
  {
    name: 'SupportedDevicesList', category: 'cards',
    filePath: 'src/components/common/SupportedDevicesList/SupportedDevicesList.tsx',
    description: 'Presentational device-catalog table: source badge, brand, model, type, VID:PID, capabilities. Odd rows carry a subtle greyscale wash instead of row-separator lines. No fetch, no provider hooks - the caller supplies the rows, so this also mounts cleanly outside the app tree (SupportedDevicesModal in-app; the marketing site elsewhere) and renders via react-dom/server for SEO.', Preview: PreviewSupportedDevicesList,
    notes: 'Zebra and hover backgrounds ride --devices-row-alt / --devices-row-hover custom properties with dark-friendly defaults, so a host page can override either without touching the component. detectedVidPids is optional - omit it entirely when the host has no notion of "connected", and the status column is not rendered.',
  },
  {
    name: 'SupportedBrands', category: 'inputs',
    filePath: 'src/components/common/SupportedBrands/SupportedBrands.tsx',
    description: 'Brand logo grid for the marketing site\'s /devices page, rendered there to static HTML; the page script fills the search from data-brand and sets aria-current on the brand the search leads with. Not shown in the in-app Supported Devices modal.', Preview: PreviewSupportedBrands,
  },
  {
    name: 'SupportedDevicesPager', category: 'navigation',
    filePath: 'src/components/common/SupportedDevicesPager/SupportedDevicesPager.tsx',
    description: 'Prev / "Page X of Y" / Next row under the Supported Devices table. Shared by SupportedDevicesModal and the static /devices page.', Preview: PreviewSupportedDevicesPager,
  },
  {
    name: 'AboutModal', category: 'modals',
    filePath: 'src/components/common/AboutModal/AboutModal.tsx',
    description: 'Lightweight "About Nexus" dialog opened from the top-bar "..." menu. Brand mark + wordmark, build version, link to hellonexus.com. Composes Overlay (alert variant, Enter/Esc close).',
    Preview: PreviewAboutModal,
  },
  {
    name: 'WelcomeScreen', category: 'modals',
    filePath: 'src/components/common/WelcomeScreen/WelcomeScreen.tsx',
    description: 'Non-dismissable first-run gate mounted on the desktop Dashboard: brand mark + heading, a start-with-OS toggle (platform-aware label) and an anonymous-telemetry toggle, and an Enter button that writes both plus /onboarding/complete before dismissing.',
    notes: 'No live preview - the Enter button posts real /telemetry/consent, /start, and /onboarding/complete requests to the connected service, so opening it here would mutate the running install\'s actual first-run state.',
  },
  {
    name: 'FeaturesOnboardingScreen', category: 'modals',
    filePath: 'src/components/common/FeaturesOnboardingScreen/FeaturesOnboardingScreen.tsx',
    description: 'Non-dismissable onboarding gate, queued right after WelcomeScreen: a 2x2 grid of feature-pillar cards (Lighting, Cooling, Monitoring, Diagnostics), all on on a fresh install and starting from the current pillars on a replay, and a Continue button that saves all four pillar values before writing /onboarding/features-complete.',
    notes: 'No live preview - Continue posts real /preferences and /onboarding/features-complete requests (and /onboarding/lighting-complete when Lighting is switched off), so opening it here would mutate the running install\'s feature switches.',
  },
  {
    name: 'HyteOnboardingScreen', category: 'modals',
    filePath: 'src/components/common/HyteOnboardingScreen/HyteOnboardingScreen.tsx',
    description: 'Informational onboarding step between WelcomeScreen and FeaturesOnboardingScreen, shown only while HYTE Nexus 2 is installed: HYTE plus Nexus marks, a thank-you with two intro paragraphs, a What\'s new list of four static rows, and a Continue button. No controls besides Back, Skip onboarding and Continue.',
    notes: 'No live preview - it mounts as a full-viewport non-dismissable overlay that would cover the Storybook modal.',
  },
  {
    name: 'Nexus2ImportSection', category: 'modals',
    filePath: 'src/components/common/Nexus2WelcomeScreen/Nexus2ImportSection.tsx',
    description: 'Grouped Nexus 2 import flow: previews on open, two consolidated checkboxes (Y70 panel personalization, Q-Series panel personalization) each expanding to their wire categories, apply (always replacing the current personalization), and per-group results in an internally scrolling box. Hosted by ImportCenter, which the onboarding gate and the Settings entry both open.',
    notes: 'No live preview - it posts real /migration/nexus2/preview and /apply requests on open/submit, so opening it here would mutate the running install\'s panel layouts.',
  },
  {
    name: 'ImportOnboardingScreen', category: 'modals',
    filePath: 'src/components/common/ImportOnboarding/ImportOnboardingScreen.tsx',
    description: 'The one onboarding gate for bringing a previous setup over. Hosts ImportCenter with every app found on this PC (Nexus 2 first, then FanControl). It never closes an app or touches its autostart - ConflictOnboardingScreen does that, per app, on an explicit click.',
    notes: 'No live preview - continuing posts real apply and dismiss requests for every detected app, so opening it here would overwrite the running install\'s configuration.',
  },
  {
    name: 'ConflictAllClear', category: 'status',
    filePath: 'src/components/common/ConflictAllClear/ConflictAllClear.tsx',
    description: 'All-clear row for the conflict surfaces: dashed box, green check, "nothing is competing with Nexus". Shared so ConflictWarningModal and ConflictOnboardingScreen state it identically.',
    Preview: () => <ConflictAllClear />,
  },
  {
    name: 'PageHero', category: 'status',
    filePath: 'src/components/common/PageHero/PageHero.tsx',
    description: 'One intro per page (icon, title, intro, points) from a single registry, so a copy change lands everywhere at once. The state adds its own control under the points through `action`: ServiceRequired\'s launch card, the my. gate\'s download card, FeatureDisabled\'s switch, Benchmark\'s start button. heroForView maps a routed view to its hero; views without one share the Nexus hero.',
    Preview: PreviewPageHero,
  },
  {
    name: 'FeatureDisabled', category: 'status',
    filePath: 'src/components/common/FeatureDisabled/FeatureDisabled.tsx',
    description: 'Full-page disabled shell for a feature pillar (Lighting/Cooling/Monitoring/Diagnostics) switched off in Settings: the pillar\'s PageHero with a re-enable NexusControlCard under it. FeatureGate mounts this instead of the page\'s real content while the pillar is off, so the page\'s data hooks never run.',
    Preview: PreviewFeatureDisabled,
    notes: 'The re-enable toggle writes through useUiSettingsUpdateSafe, which no-ops outside a UiSettingsProvider - safe to click here.',
  },
  {
    name: 'ConflictOnboardingScreen', category: 'modals',
    filePath: 'src/components/common/ConflictOnboardingScreen/ConflictOnboardingScreen.tsx',
    description: 'The last onboarding gate: apps already driving the lighting, fans or peripherals Nexus is taking over. A full screen like the gates before it, not the sidebar badge\'s ConflictWarningModal. Hosts ConflictOutcomePanel: nothing is applied until a footer button is pressed.',
    notes: 'No live preview - the footer buttons post real /conflicts/kill requests, so a click here would end a running app.',
  },
  {
    name: 'ConflictOutcomePanel', category: 'cards',
    filePath: 'src/components/common/ConflictOutcomePanel/ConflictOutcomePanel.tsx',
    description: 'Shared body of ConflictOnboardingScreen and ConflictWarningModal: one selectable Card per detected app whose click toggles Will terminate against Keeps running, with the device owner switch coupled to the card (until the switch is clicked by hand), a Remove from startup checkbox, and a Keep all running / terminate footer. The onboarding variant adds a HYTE Nexus 2 uninstall card. Nothing is applied until a footer button is pressed.',
    notes: 'No live preview - it reads the conflict hooks and the footer posts real /conflicts requests.',
  },
  {
    name: 'FanControlImportSection', category: 'modals',
    filePath: 'src/components/common/FanControlImport/FanControlImportSection.tsx',
    description: 'FanControl import flow: picks one of that app\'s saved configurations, previews what maps onto this PC (curves with their target mode, fans with how each was matched, and what is being left behind), and applies the selected categories - curves, calibration, fan names, offsets, fixed speeds. Hosted by ImportCenter, which the onboarding gate, the cooling page\'s preset dropdown and the Settings entry all open.',
    notes: 'No live preview - it posts real /migration/fancontrol/preview and /apply requests, so opening it here would overwrite the running install\'s fan curves.',
  },
  {
    name: 'ImportCenter', category: 'modals',
    filePath: 'src/components/common/ImportCenter/ImportCenter.tsx',
    description: 'The one import surface: every app a setup can come from listed on the left, each with a switch deciding whether it is included, and the highlighted app\'s own flow on the right. An app that is not installed still gets a row, greyed, with the reason. Hosted by ImportDialog (the cooling page\'s preset dropdown and the Settings entry) and by both onboarding gates, which drive the import from their own footer.',
    notes: 'No live preview - each source posts real preview/apply requests, so opening it here would overwrite the running install\'s fan curves and panel layouts.',
  },
  {
    name: 'ImportDialog', category: 'modals',
    filePath: 'src/components/common/ImportCenter/ImportDialog.tsx',
    description: 'Modal host for ImportCenter, used by the on-demand entry points: the cooling page\'s preset dropdown (FanControl) and the Privacy & Data tab\'s Nexus 2 row. The modal body is the single scroller, so a tall preview scrolls as one page.',
    notes: 'No live preview - hosts ImportCenter, which posts real preview/apply requests.',
  },
  {
    name: 'LightingOnboardingScreen', category: 'modals',
    filePath: 'src/components/common/LightingOnboardingScreen/LightingOnboardingScreen.tsx',
    description: 'Non-dismissable second onboarding gate, queued behind WelcomeScreen: a grid of the lighting page\'s ZoneCards in whole-card toggle mode (controlled/ignored, all controlled by default), a conflicting-apps warning when any are detected, and a Continue button that writes /onboarding/lighting-complete before dismissing.',
    notes: 'No live preview - device toggles post real /devices/lighting-devices/controlled writes and Continue posts /onboarding/lighting-complete, so opening it here would mutate the running install\'s lighting state.',
  },
  {
    name: 'UpdateBadge', category: 'status',
    filePath: 'src/components/common/UpdateBadge/UpdateBadge.tsx',
    description: 'Top-bar green status button shown when a software update is available. Renders a TopBarStatusButton whose tooltip + action follow the update mode: notify opens the UpdateModal (release notes), staged installs immediately. On platforms with no staging/install flow (canAutoInstall=false), always opens the release asset URL in a new tab instead.',
    Preview: PreviewUpdateBadge,
  },
  {
    name: 'TopBarStatusButton', category: 'status',
    filePath: 'src/components/common/TopBarStatusButton/TopBarStatusButton.tsx',
    description: 'Tinted icon-only alert button for the top bar\'s right cluster. Shares the bar\'s 32px icon-button footprint but stays coloured in its tone (warn = amber conflicts, good = green updates) to flag an active state; hover washes the same tone and the label shows as a bottom tooltip. Used by ConflictWarningBadge and UpdateBadge.',
    Preview: PreviewTopBarStatusButton,
  },
  {
    name: 'UpdateModal', category: 'modals',
    filePath: 'src/components/common/UpdateModal/UpdateModal.tsx',
    description: 'OTA update dialog. Shows release notes with an "Update now" / "Later" choice in the notes view; switches to a progress bar while downloading/verifying; shows a spinner while the installer relaunches the service. On platforms with no staging/install flow (canAutoInstall=false) the primary action instead opens the release asset URL in a new tab.',
    Preview: PreviewUpdateModal,
  },
  {
    name: 'MediaCropper', category: 'modals',
    filePath: 'src/components/common/MediaCropper/MediaCropper.tsx',
    description: 'Aspect-locked image cropper modal. Drag to pan, corner handles to resize. Emits NormalizedCrop { x, y, w, h } in 0..1 of the source image. Used when importing lighting media, selecting a background media item for a panel device, and cropping the account avatar (aspect={1}).',
    Preview: PreviewMediaCropper,
  },
  {
    name: 'SyncConflictModal', category: 'modals',
    filePath: 'src/components/common/SyncConflictModal/SyncConflictModal.tsx',
    description: 'Steam-cloud-style keep-local/take-cloud prompt for profile sync conflicts. Lists each conflicting profile with a this-machine-vs-cloud comparison (name + updated time) and Keep local / Use cloud actions. Auto-shown by SyncConflictGate at the app layout root; also opened manually from the Account page\'s sync section.',
    Preview: PreviewSyncConflictModal,
  },

  // ── Charts ────────────────────────────────────────────────────────────
  {
    name: 'Sparkline', category: 'charts',
    filePath: 'src/components/common/Sparkline/Sparkline.tsx',
    description: 'Tiny SVG sparkline. Auto-scales or accepts a fixed domain. Flat alpha fill (color, fillOpacity) plus optional separate strokeColor / strokeWidth. Pass sampleCount to lock a window length and left-pad shorter buffers. fillOnly drops the stroke line for a seek-bar-style silhouette (right example above), bumping the default fillOpacity to match its weight. Used by Monitoring CPU/GPU/Network and panel widgets (SparklineGauge, LineGauge, CoolingWidget); fillOnly is used by the Monitoring process-list row minigraphs.', Preview: PreviewSparkline,
  },
  {
    name: 'ChartHoverTooltip', category: 'charts',
    filePath: 'src/components/common/ChartHoverTooltip/ChartHoverTooltip.tsx',
    description: 'The hover value box shared by chart surfaces: an absolutely-positioned card with an optional bordered header row plus dot/name/value series rows. TimeSeriesChart renders its timestamp + per-series avg/max rows in it; the cooling curve editor shows a hovered or dragged handle\'s exact temperature and duty. Placement is the caller\'s job - pair the ref with useChartHoverTooltip inside a position:relative wrapper: anchor \'top\' pins it to the top of the chart while following the cursor horizontally (the monitoring charts), anchor \'follow\' centers it vertically on a trackPoint-fed anchor so it rides a specific element (the curve editor\'s handle).', Preview: PreviewChartHoverTooltip,
    notes: 'Compose with ChartTooltipHeader, ChartTooltipRow (color dot omitted when no color is given) and ChartTooltipVal children - a row accepts multiple vals (e.g. avg + max). The box is pointer-events: none so it never steals the hover from the chart under it.',
  },
  {
    name: 'TimeSeriesChart', category: 'charts',
    filePath: 'src/components/common/TimeSeriesChart/TimeSeriesChart.tsx',
    description: 'Multi-series line chart over a real date/time domain (not a fixed live-seconds window). Tracks container width via ResizeObserver. A gap wider than 1.5x the actual median point spacing (derived from the data, not a nominal bucket size) breaks the line instead of interpolating across it, and an isolated point renders as a dot. `activeSeriesId` highlights one line and `onSeriesSelect` turns the legend items into buttons that report their series. Used by the Diagnostics Thermals tab\'s temperature history and the Monitoring page\'s persistent history chart.', Preview: PreviewTimeSeriesChart,
    notes: 'Points carry {t, avg, max}; only avg is plotted, both are shown in the hover tooltip. xTickFormat/valueFormat let the caller pick range-appropriate label granularity and unit formatting. Optional bands prop draws translucent spans (e.g. sustained-high episodes). Optional tooltipExtra(t) appends caller content after the series rows (e.g. the Cooling tab\'s per-bucket app breakdown) - renders nothing when it returns null. yAxisSide flips the tick-label lane to the right edge (the Monitoring history chart\'s convention). ribbons renders fixed-height, opacity-modulated bands (e.g. temperature) INSIDE the plot, stacked under the line and sharing its own x-domain/pixel mapping - each segment\'s opacity maps linearly from that ribbon\'s own window-observed min/max, and each ribbon carries its own points, fill, optional icon, and optional right-edge valueLabel.',
  },
  {
    name: 'TimelineBrush', category: 'charts',
    filePath: 'src/components/common/TimelineBrush/TimelineBrush.tsx',
    description: 'Minimap scrub bar for panning/zooming a time window within a larger domain: drag the highlighted box to pan, drag either edge to resize (floored at a minimum window), click the track to recenter, drag the right edge within 6px of the domain end to snap onto it. Optional amplitude-only silhouette backdrop and live from/to edge labels. Backs the monitoring tabs\' history chart brush.', Preview: PreviewTimelineBrush,
    notes: 'Pure geometry lives in timelineBrushUtils.ts. onChange(from, to, phase) fires phase "drag" for every intermediate move and "end" on commit (pointer up or a keyboard action) - callers debounce on drag and fetch immediately on end. Keyboard: role="slider", arrows pan 10% of the window, Shift+arrows resize it (right edge anchored), Home/End jump to the domain start/end (End re-touches the live edge).',
  },
  {
    name: 'EventTimeline', category: 'charts',
    filePath: 'src/components/common/EventTimeline/EventTimeline.tsx',
    description: 'Swimlane timeline of discrete events: one lane per category, dots plotted at each event\'s exact time and colored by the caller (e.g. severity). Tracks container width via ResizeObserver; near-coincident same-lane events collapse into one counted dot so wide ranges stay legible. Used by the Diagnostics System tab\'s incident timeline.', Preview: PreviewEventTimeline,
    notes: 'Events carry {laneId, t, color, weight?}; a mixed cluster takes its highest-weight event\'s color. Hover shows an anchored tooltip (renderTooltip(cluster)); click fires onSelect(cluster) and the caller-controlled selectedKey draws a persistent highlight. domain sets the x window (never squished to the data); xTickFormat picks label granularity.',
  },
  {
    name: 'UsageBar', category: 'charts',
    filePath: 'src/components/common/UsageBar/UsageBar.tsx',
    description: 'Simple single-color usage bar. Accepts a 0-1 fraction and an optional color override. Used in the Monitoring dashboard for RAM and storage utilization.',
    Preview: () => (
      <div className={styles.previewBarStack}>
        <UsageBar value={0.62} />
        <UsageBar value={0.88} color="var(--warn)" />
        <UsageBar value={0.95} color="var(--bad)" />
      </div>
    ),
    notes: 'Value is clamped to [0, 1]. Color defaults to var(--accent) when omitted.',
  },

  {
    name: 'CapacityBar', category: 'charts',
    filePath: 'src/components/common/CapacityBar/CapacityBar.tsx',
    description: 'Three-segment capacity bar: other usage (muted border-strong), accent slice (accent color), available (track background).',
    Preview: () => (
      <CapacityBar
        total={1_000_000_000_000}
        other={400_000_000_000}
        accent={8_900_000_000}
      />
    ),
    notes: 'Proportional rendering. When total=0 renders an empty track. accent segment is clamped so other+accent never exceeds 100%.',
  },
  {
    name: 'SeriesChart', category: 'charts',
    filePath: 'src/components/common/SeriesChart/SeriesChart.tsx',
    description: 'Multi-series SVG line/area chart. Accepts pre-resolved color strings per series; preserveAspectRatio="none" so it fills any container. Optional gridlines at 25/50/75%. Host-renderer bridge for the SDK Chart element.',
    Preview: PreviewSeriesChart,
  },
  {
    name: 'GradientStopsEditor', category: 'editable',
    filePath: 'src/components/common/GradientStopsEditor/GradientStopsEditor.tsx',
    description: 'Touch-first gradient editor: drag a handle to move a stop, drag it out past either end to remove it, tap it to recolour through the shared preset picker, tap empty bar to add one. Backs the per-panel monitoring gauge gradient.',
    Preview: PreviewGradientStopsEditor,
  },
  {
    name: 'RangeBar', category: 'charts',
    filePath: 'src/components/common/RangeBar/RangeBar.tsx',
    description: 'Horizontal range indicator: a colored segment [lo, hi] on a faint track. Two built-in gradients (temp, accent). Optional glow. Host-renderer bridge for the SDK Range element.',
    Preview: PreviewRangeBar,
  },
  {
    name: 'Ring', category: 'charts',
    filePath: 'src/components/common/Ring/Ring.tsx',
    description: 'Full-donut arc meter (72x72 fixed). Stroke-dasharray fill with optional center label/sublabel. Host-renderer bridge for the SDK Ring element.',
    Preview: PreviewRing,
  },
  {
    name: 'Gauge', category: 'charts',
    filePath: 'src/components/common/Gauge/Gauge.tsx',
    description: '270-degree open arc meter. SVG viewBox 0 0 100 100, max-width 170px. Optional center label and sublabel. Host-renderer bridge for the SDK Gauge element.',
    Preview: PreviewGauge,
  },

  // ── Navigation ────────────────────────────────────────────────────────
  {
    name: 'ViewHeader', category: 'navigation',
    filePath: 'src/components/common/ViewHeader/ViewHeader.tsx',
    description: 'Page heading + integrated tab bar. Canonical header for every primary view.', Preview: PreviewViewHeader,
  },
  {
    name: 'Tabs', category: 'navigation',
    filePath: 'src/components/common/Tabs/Tabs.tsx',
    description: 'Segmented tab group, flat at rest - the active tab carries the --bg pill (the immersive editors override it through --tab-active-bg). Supports optional leading icons through TabDef.icon, an optional hover tooltip through TabDef.tooltip (also on a tab with a trailing control), per-tab disable via TabDef.disabled, and an optional right-aligned trailing control via TabDef.trailing (shown here on Month) - rendered as a sibling of the tab\'s own button sharing one pill, never nested inside it, so its clicks are shielded from the tab\'s onChange without creating an invalid nested-interactive-control. Used inside ViewHeader for page-level tabs and standalone for in-page toggles (panel theme settings, icon picker).', Preview: PreviewTabs,
    notes: 'Pairs with ViewHeader - do not roll your own tab bars. Disabled tabs get opacity 0.4 + not-allowed cursor.',
  },
  {
    name: 'Sidebar', category: 'navigation',
    filePath: 'src/components/common/Sidebar/Sidebar.tsx',
    description: 'Main app navigation column: drag-to-reorder pinned nav rows, compact (icon-only) mode, service status shield, bottom-pinned Settings. Under the pinned rows sit the last unpinned app opened and a More row: More opens a menu beside the sidebar listing the other unpinned apps as icon + label rows, drag-to-reorder, and wears the active state while the current page is one of them.',
    notes: 'No live preview - needs DnD context, service state, and profile store.',
  },
  {
    name: 'ProfileDropdown', category: 'navigation',
    filePath: 'src/components/common/ProfileDropdown/ProfileDropdown.tsx',
    description: 'Profile picker grouped into an Account section (log in / signed-in account) and a Profiles section (switch list + create + manage). sidebar and avatar variants; compact mode collapses to the avatar disc. Import/export live on the Profiles settings page.',
    notes: 'No live preview - bound to the profiles store and save API.',
  },
  {
    name: 'Pager', category: 'navigation',
    filePath: 'src/components/common/Pager/Pager.tsx',
    description: 'Previous / "Page N of M" / Next for a server-paged list. Zero-based page; renders nothing for a single page. Used by the benchmark leaderboard.',
    Preview: PreviewPager,
  },
  {
    name: 'MenuDivider', category: 'navigation',
    filePath: 'src/components/common/MenuDivider/MenuDivider.tsx',
    description: 'Thin rule separating groups of rows in a dropdown or menu popover. Used by ProfileDropdown to split Account / Profiles / actions.',
    Preview: PreviewMenuDivider,
  },
  // ── Status ────────────────────────────────────────────────────────────
  {
    name: 'Spinner', category: 'status',
    filePath: 'src/components/common/Spinner/Spinner.tsx',
    description: 'Indeterminate loading spinner: rotating arc over faint track, SMIL-animated. Size (default 20px) and color are props. Host-renderer bridge for the SDK Spinner element.',
    Preview: PreviewSpinner,
  },
  {
    name: 'AppIconTile', category: 'status',
    filePath: 'src/components/common/AppIconTile/AppIconTile.tsx',
    description: 'A Marketplace app icon at any px size: no border, corners rounded in proportion to the edge. An app without an icon, or whose image fails to load, gets a placeholder glyph on a surface tile. Used by the Marketplace page and Account > Purchased apps.',
    Preview: PreviewAppIconTile,
  },
  {
    name: 'Avatar', category: 'status',
    filePath: 'src/components/common/Avatar/Avatar.tsx',
    description: 'Circular avatar. Renders the src image when present; falls back to the first letter of name over an accent-filled circle when src is absent or fails to load. size is a px diameter (default 36, matching the control-avatar size token). Used by the account header and the public profile page on the Build portal.',
    Preview: PreviewAvatar,
  },
  {
    name: 'Badge', category: 'status',
    filePath: 'src/components/common/Badge/Badge.tsx',
    description: 'Status pill with tone-tinted color and color-mixed background. Caps by default (`uppercase={false}` keeps a value such as an executable name or a unit readout in its own case). Accepts an optional icon ReactNode, an optional `onClick` that makes it a button, and an optional `tooltip` ({ title?, body }) that also becomes its accessible name. Host-renderer bridge for the SDK Badge element.',
    Preview: PreviewBadge,
  },
  {
    name: 'LiveFollowControl', category: 'status',
    filePath: 'src/components/common/LiveFollowControl/LiveFollowControl.tsx',
    description: 'Live / back-to-live toggle for a metric history header: a Live badge (dot to the right of the label) while following, or the caller-formatted viewed-frame time (arrow to its right) once detached - clicking it calls onBackToLive. Both stay mounted in the same reserved slot so toggling never shifts the row. Shared by the monitoring page and Diagnostics > Cooling.',
    Preview: PreviewLiveFollowControl,
  },
  {
    name: 'EmptyState', category: 'status',
    filePath: 'src/components/common/EmptyState/EmptyState.tsx',
    description: 'Centered icon + title + optional hint + optional action. Used by panel widgets when their data source has no entries (no displays, no media playing) and by app views to convey "nothing here yet". Pass `compact` for tight panel widget contexts. Pass `hero` (+ optional `points`) for a page that opens with nothing to show: the feature intro with a haloed icon, heading, what-it-does points and one next step.', Preview: PreviewEmptyState,
  },
  {
    name: 'DesktopOnlyBadge', category: 'status',
    filePath: 'src/components/common/DesktopOnlyBadge/DesktopOnlyBadge.tsx',
    description: 'Pill badge shown below a field or control that is unavailable on keyboard-less surfaces (touch screens, streamed glass). Monitor icon + caption from common.desktopOnly. No props required; usable anywhere a feature is gated on useCanEditFreeText returning false.',
    Preview: PreviewDesktopOnlyBadge,
  },
  {
    name: 'BuildLogo', category: 'status',
    filePath: 'src/components/common/BuildLogo/BuildLogo.tsx',
    description: 'The BUILD logo: the name in the label style inside a rounded outline, the same as the Cooling widget\'s SILENT label. Primary text color by default, with contrast (pure white on dark, pure black on light) and muted tones on request, never the accent. fontSize sizes the type, and the padding, corner radius and stroke scale with it so every size has the same proportions. The Build widget shows it muted, a step smaller, in the top-right corner of its wide tiles, with the specs kept clear of it; the Build site header, footer and the in-app open-in-browser button use the same component.',
    Preview: PreviewBuildLogo,
  },
  {
    name: 'ExperimentalBadge', category: 'status',
    filePath: 'src/components/common/ExperimentalBadge/ExperimentalBadge.tsx',
    description: 'Pill badge flagging a device whose support is experimental (non-HYTE/iBUYPOWER hardware). Composes Badge inside a HoverTooltip that spells out the caveat. Shown left of the Nexus Control switch on the Devices list and under the on/off switch on the device page.',
    Preview: PreviewExperimentalBadge,
  },
  {
    name: 'ConflictRunningBadge', category: 'status',
    filePath: 'src/components/common/ConflictRunningBadge/ConflictRunningBadge.tsx',
    description: 'Warn pill naming a detected third-party app that also drives the device ("<app> running"), with a HoverTooltip explaining that turning Nexus Control on ends it. Shown beside ExperimentalBadge on the Devices list whenever the device\'s conflictAppId is in the live conflicts list, whatever the Nexus Control state or whitelist.',
    Preview: PreviewConflictRunningBadge,
  },
  {
    name: 'NotRespondingBadge', category: 'status',
    filePath: 'src/components/common/NotRespondingBadge/NotRespondingBadge.tsx',
    description: 'Warn pill ("Not responding") for a device Nexus controls but cannot write lighting to, with a HoverTooltip. A Badge with onClick, so it is a real button that opens the Fix lighting flow. Shown on the Devices list only while the device reports writeHealth failing and its Nexus Control is on.',
    Preview: PreviewNotRespondingBadge,
  },
  {
    name: 'TroubleshootLink', category: 'status',
    filePath: 'src/components/common/TroubleshootLink/TroubleshootLink.tsx',
    description: 'Dim text link with the external-link glyph for a troubleshooting destination. With `href` it opens that page in a new tab; with `onClick` it is a button for an in-app fix flow. Used by the Q-series panel empty states, the Lighting page "Lighting doesn\'t match?" link and the Fix lighting footer.',
    Preview: PreviewTroubleshootLink,
  },
  {
    name: 'Toast', category: 'status',
    filePath: 'src/components/common/Toast/Toast.tsx',
    description: 'Transient notifications stacked bottom-right (ToastProvider + useToast().push). Auto-dismiss after 6s, click dismisses, optional accent action button. Used for incoming phone→PC transfer notices at the dashboard root.', Preview: PreviewToast,
    notes: 'The pushed toast portals to the viewport corner, not inside this card.',
  },
  {
    name: 'ServiceLaunchButton', category: 'status',
    filePath: 'src/components/common/ServiceLaunchButton/ServiceLaunchButton.tsx',
    description: 'Launch-the-local-service button with a shared module-level launching state: clicking any instance spins them all and tightens the status poll until the service binds the port (10s timeout). iconOnly variant for the compact sidebar wraps itself in HoverTooltip.',
    Preview: PreviewServiceLaunchButton,
    notes: 'Clicking in Storybook triggers a real launch attempt against the local service endpoint.',
  },
  {
    name: 'PairingQrView', category: 'status',
    filePath: 'src/components/common/PairingQr/PairingQrView.tsx',
    description: 'Shared pairing-QR pane: white QR square with a fade-from-white reveal on each re-mint, plus a countdown that flashes in the final 5s. Pure presentation - the caller owns minting the QR token. Used by the Pair-remote modal QR tab and the 2x2 pairing widget so both render identically. PairingOffState is the companion "pairing disabled" pane.',
    Preview: PreviewPairingQr,
    notes: 'Preview is frozen (static now prop), so the countdown does not tick. variant="card" renders the smaller in-widget layout.',
  },
  {
    name: 'OpenInAppBanner', category: 'status',
    filePath: 'src/components/common/OpenInAppBanner/OpenInAppBanner.tsx',
    description: 'Mobile-only banner offering to open the current page in the native app via the hellonexus:// scheme. Detects platform, remembers dismissal per version suffix.',
    notes: 'No live preview - renders null outside a mobile browser context.',
  },
  {
    name: 'CanvasNoticeBar', category: 'status',
    filePath: 'src/components/common/CanvasNoticeBar/CanvasNoticeBar.tsx',
    description: 'Bottom-docked translucent notice bar overlaid on a preview canvas. Click-through except for the optional action button. tone="wait" is the self-resolving state (GPU still initializing); the default fault tone warns that a shader effect previews in the browser but won\'t run on the service.',
    Preview: PreviewCanvasNoticeBar,
  },
  {
    name: 'AreaCells', category: 'status',
    filePath: 'src/components/common/AreaCells/AreaCells.tsx',
    description: 'Outlines of the cells Area sampling gives each LED, as one SVG over the unit square of the box it fills. Fixed-width stroke in the LED mark color; a locked LED outline wears its color. Non-interactive.',
    Preview: PreviewAreaCells,
  },

  // ── Panel kit ─────────────────────────────────────────────────────────
  {
    name: 'WidgetHeader', category: 'panel-kit',
    filePath: 'src/components/common/WidgetHeader/WidgetHeader.tsx',
    description: 'Shared panel widget header matching Monitoring cards.',
    Preview: PreviewWidgetHeader,
  },
  {
    name: 'MicroBar', category: 'panel-kit',
    filePath: 'src/panel/widgets/monitoring/MicroBar.tsx',
    description: 'Single horizontal-progress row used by the Micro monitoring layout (count = 3 on 2x2 / 4x2). Label-left, value-right above a thin progress track. Stack 3 of these + a centered category/model label to compose the Micro tile. The simple design drops the track for a label over a value, aligned left, center, or right.',
    Preview: PreviewMicroBars,
  },
  {
    name: 'PanelWidgetChrome', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/PanelWidgetChrome.tsx',
    description: 'Standard widget shell: card surface + status dot + setup-state + empty-state slots used by every panel widget. PanelWidgetEmpty composes EmptyState (compact). Reach for this shell before adding new widget chrome.',
    notes: 'No live preview - render context requires the panel surface and widget config.',
  },
  {
    name: 'PanelMixerSlider', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/PanelMixerSlider.tsx',
    description: 'Panel vertical mixer control with an optional uppercase top label and a single draggable pill-shaped track that fills from the bottom. The brightness/volume icon (or icon-button) sits inside the pill at the bottom. An optional `meter` (0-1) paints a live signal level inside the fill and `showValue` renders the value in the badge slot. Used by display brightness, media volume, and the volume mixer widgets.',
    Preview: PanelMixerSliderPreview,
    notes: 'The root is marked data-panel-scrollable so vertical drags yield the panel action tray gesture. `meter` is clamped to the fill height, so it reads as signal rather than as a second value.',
  },
  {
    name: 'WidgetContextMenu', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/WidgetContextMenu.tsx',
    description: 'Long-press / right-click context menu for widgets. Resize, edit, remove. Renders as a positioned popover with theme tokens applied via the panel surface.',
    notes: 'No live preview - needs widget identity + theme context.',
  },
  {
    name: 'PanelCatalogCell', category: 'panel-kit',
    filePath: 'src/panel/dnd/PanelDragCells.tsx',
    description: 'Tile shown in the add-widget catalog. Reuses the live panel cell (card + content scaler + label strip) so the catalog renders a widget identically to the panel grid. Used by the panel add-widget search. `selected` rings the card (single-widget surfaces); `disabled` dims it and drops it from the tab order when the target grid has no room for its size.',
    notes: 'No live preview - the cell instantiates a real panel widget at panel scale.',
  },
  {
    name: 'AppPicker', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/AppPicker.tsx',
    description: 'Searchable list of installed shortcuts. Used by widget settings to pick which app a button or screentime row points at, and by the lighting preset app-binding modal. Composes SearchInput. `selectedIds` makes it multi-select; `showRunning` prepends a "Running now" group from the processes topic so an app missing from the Start menu can still be picked - a running process the installed list also carries is shown once there, under the installed entry\'s id and name. `unavailableIds` dims rows that are spoken for, matched on id or resolved process name so the same app reads as taken from either list.',
    notes: 'No live preview - needs the local service /shortcuts response.',
  },
  {
    name: 'SettingsRow / SettingsToggle / SettingsSelect / SettingsSection', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/SettingsRow/SettingsRow.tsx',
    description: 'Form-row primitives every panel widget settings pane composes. SettingsToggle wraps the canonical Toggle; SettingsSelect wraps Select. Section titles and a base SettingsRow handle layout.',
    notes: 'No live preview - the panel widget settings panes are widget-specific.',
  },
  {
    name: 'SectionHeader', category: 'panel-kit',
    filePath: 'src/components/common/SectionHeader/SectionHeader.tsx',
    description: 'Canonical settings header: a muted body-type label (no underline). Usually rendered by SettingsSection, which sits it above a surface box. Uses var(--text-dim) so it reads correctly inside .panel-root and on the dashboard.',
    Preview: PreviewSectionHeader,
  },
  {
    name: 'CollapsibleSection', category: 'panel-kit',
    filePath: 'src/components/common/CollapsibleSection/CollapsibleSection.tsx',
    description: 'Canonical collapsible group header: chevron + title on the left, optional values/buttons on the right, a hover background bar, no borders. The one treatment for paired smart lights, monitoring detail, and lighting/cooling device groups. compact is the smaller uppercase variant the lighting/cooling groups use. boxed wraps the whole section in the standard surface/border/radius card chrome for a standalone full-width section (monitoring Detailed). titleBefore slots a glyph between the chevron and the title (the hardware group icon on the device rails).',
    Preview: PreviewCollapsibleSection,
  },
  {
    name: 'SortableList', category: 'panel-kit' as StorybookCategory,
    filePath: 'src/components/common/SortableList/SortableList.tsx',
    description: 'Shared vertical drag-to-reorder list built on @dnd-kit. Rows slide apart during drag, a floating clone follows the cursor, and a drop ring pulses at the resting slot. Consumers render each row via renderRow, spreading the supplied args. Mark interactive children with data-no-dnd to prevent drag hijack.',
    Preview: PreviewSortableList,
  },
  {
    name: 'GroupedSortableList', category: 'panel-kit' as StorybookCategory,
    filePath: 'src/components/common/SortableList/GroupedSortableList.tsx',
    description: 'Two-level drag list: top-level rows plus one nested list per group, all under ONE DndContext so a row can be dragged into, out of and between groups. Used by the lighting and cooling rails for user-made device groups. SortableList stays the choice for a flat list - it owns its own context, so two of them can never exchange rows. A group\'s members may name another group, which renders nested; by default a group row never enters another group, and with nestGroups it can enter a top-level group and no deeper (groupBlock / holdsGroup let a block that is itself a group, or holds one, obey the same depth rule).',
    Preview: PreviewGroupedSortableList,
  },
  {
    name: 'SettingsSection', category: 'panel-kit',
    filePath: 'src/components/common/SettingsSection/SettingsSection.tsx',
    description: 'Canonical settings group: a muted header (optional description) above a surface box holding the rows. Sections own the gap below them, so never add a parent gap or margin between sections. Section-level explanatory text is `description`, never a hint row inside the box (guarded by a test); under-box controls are `footer`, a column-ending section takes `fill` and `flush`, and non-section children of a stack are wrapped in SettingsBlock. titleStyle recolors the header; boxClassName tunes the box.',
    notes: 'Rule: sections own the gap below them; no parent gap/margin between sections. explanatory text = description (outside the box, never a first-row hint), footer = controls, SettingsBlock = non-section stack children.',
    Preview: PreviewSettingsSection,
  },
  {
    name: 'SettingsBlock', category: 'panel-kit',
    filePath: 'src/components/common/SettingsSection/SettingsSection.tsx',
    description: 'Wraps a non-section child of a section stack (a notice, a card, a toolbar) so it carries the same gap below as a SettingsSection. Use it instead of a parent gap or margin.',
    Preview: PreviewSettingsBlock,
  },
  {
    name: 'PanelThemeSettings', category: 'panel-kit',
    filePath: 'src/panel/editor/PanelThemeSettings.tsx',
    description: 'Per-panel theme editor (Widgets / Theme / Text / Accent / Background) shown stacked in the Y70 touch editor sheet and split by `sections` across the device page\'s Theme and Background tabs. Section headers match the Y70 device Settings (.device-modal-section): uppercase, --type-small / --weight-heading, with a full-width rule underneath.',
    Preview: PreviewPanelThemeSettings,
    notes: 'Preview is in solid background mode; switching to Animations hits the live thumbnail service, so the grid is empty in Storybook.',
  },
  {
    name: 'PanelBackgroundMedia', category: 'panel-kit',
    filePath: 'src/panel/background/PanelBackgroundMedia.tsx',
    description: 'Full-bleed background layer rendered in the panel kiosk when backgroundMode is "media". Renders <img> (static) or <video autoPlay loop muted playsInline> (animated) based on the type prop; URL carries the session token for auth. PanelBackgroundSlideshow stacks two of these to crossfade through the library.',
    notes: 'No live preview - requires a running service with background-media items and a device deviceId.',
  },
  {
    name: 'GaugeTrack', category: 'panel-kit',
    filePath: 'src/panel/widgets/monitoring/gauges/GaugeTrack.tsx',
    description: 'Shared accent fill track composed by MicroBar rows and the BarGauge tile. Clamps to 0-100; sized via --gauge-track-width/height/glow custom props on the caller\'s wrapper.',
    Preview: PreviewGaugeTrack,
  },
  {
    name: 'GaugeValue', category: 'panel-kit',
    filePath: 'src/panel/widgets/monitoring/gauges/GaugeValue.tsx',
    description: 'Sensor value + unit line shared by every gauge design and MicroBar. Fixed-width digit cells keep a ticking reading from reflowing, the unit can never wrap to its own line, and an over-wide reading scales down to fit.',
    Preview: PreviewGaugeValue,
    notes: 'Pass the design\'s own value class - this component IS the value element, so the width clamp lands on the box the design positions. Its container must clamp to the gauge width (max-width: 100%; min-width: 0) or the fit can never see an overflow.',
  },
  {
    name: 'PanelArrowButton', category: 'panel-kit',
    filePath: 'src/panel/chrome/PanelArrowButton.tsx',
    description: 'Naked chevron nav arrow shared by the cooling/lighting widgets and the panel device-page preview. Absolutely positioned by data-side; the caller\'s container must be position: relative.',
    Preview: PreviewPanelArrowButtons,
    notes: 'Pass a caller class for per-surface size/position tweaks - the base look stays in the shared module.',
  },
  {
    name: 'PanelPageIndicator', category: 'panel-kit',
    filePath: 'src/panel/chrome/PanelPageIndicator.tsx',
    description: 'Fading dot page indicator. Un-fades for 1.5s whenever visibilityToken or the active page changes, then fades back out. Renders nothing when total <= 1.',
    Preview: PreviewPanelPageIndicator,
    notes: 'Click "Next page" to bump the token and watch the un-fade cycle.',
  },
  {
    name: 'PanelSwipeHint', category: 'panel-kit',
    filePath: 'src/panel/chrome/PanelSwipeHint.tsx',
    description: 'Swipe-up hand a touch panel shows periodically until its actions tray has been opened once: repeated upward flicks along a long up arrow, then it unmounts. Pointer-transparent.',
    Preview: PreviewPanelSwipeHint,
    notes: 'Click "Replay" to run the cycle again. Period, cycle length and count come from usePanelSwipeOnboarding.',
  },
  {
    name: 'PanelPager', category: 'panel-kit',
    filePath: 'src/panel/chrome/PanelPager.tsx',
    description: 'Horizontal swipeable pager container: edge-swipe gesture handling, per-page render callback, momentum snapping. Hosts the panel page grid and the immersive overlay pages.',
    notes: 'No live preview - owns pointer-gesture state and needs page content to mean anything.',
  },
  {
    name: 'WidgetCellLabel', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/WidgetCellLabel.tsx',
    description: 'iOS-style centered label rendered below a widget cell or catalog tile. Strip height is owned by the panel root via --panel-widget-label-strip so cells and labels stay aligned on both surfaces.',
    Preview: PreviewWidgetCellLabel,
  },
  {
    name: 'StableDigits', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/StableDigits.tsx',
    description: 'Renders a numeric string with every digit in a fixed-width cell so ticking values (clock, timer, stopwatch) keep a constant width. Lexend has no tabular-figures feature, so font-variant-numeric: tabular-nums silently does nothing - use this for any centered readout whose digits change over time.',
    Preview: PreviewStableDigits,
  },
  {
    name: 'FitLine', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/FitLine.tsx',
    description: 'One line of text that scales down to its container width instead of wrapping or ellipsizing (clock date, calendar month). className goes on the box so font rules inherit; align="start" keeps a shrunk line on the left edge.',
    Preview: PreviewFitLine,
  },
  {
    name: 'WidgetOfflineState', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/WidgetOfflineState.tsx',
    description: 'Shared no-connection face for widgets that need the internet (weather, stocks). Rendered once a fetch settles with no data at all - a stale reading stays on screen instead. compact drops the label for a 1x1 cell.',
    Preview: PreviewWidgetOfflineState,
  },
  {
    name: 'SizeIcons', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/SizeIcons.tsx',
    description: 'SIZE_ICONS record: one glyph per widget size (1x1 ... 4x4) used by the size selector in widget settings and the context menu resize row.',
    Preview: PreviewSizeIcons,
  },
  {
    name: 'IconPicker', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/IconPicker.tsx',
    description: 'Auto / Icons / Emoji / Custom tabbed picker for deck-button glyphs. Searches the lucide deck set, browses the emoji categories, Custom uploads (client-resized to a square target) and stores an image server-side, Auto derives from the action or app. Returns a DeckIcon or undefined (auto).',
    Preview: PreviewIconPicker,
  },
  {
    name: 'EmojiPicker', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/EmojiPicker.tsx',
    description: 'Category-tab-and-grid emoji browser shared by the Emoji widget and the IconPicker emoji tab. searchable renders a search input above the tabs and swaps the grid to keyword-matched results while a query is present; value highlights the matching emoji.',
    Preview: PreviewEmojiPicker,
  },
  {
    name: 'StaticDeviceSelect', category: 'panel-kit',
    filePath: 'src/panel/widgets/lighting/effecteditor/StaticDeviceSelect.tsx',
    description: 'Devices tab of the immersive lighting editor, shown in Static mode only. Static assigns a colour per device, so a pick needs a target; this supplies one. Renders the lighting page\'s own ZoneCards in selectOnly mode (checkbox and card-tap selection, no per-card actions or context menu) over a Select all / Clear selection row. The selection is the page\'s - same localStorage key - so it is shared between the two surfaces.',
    notes: 'No live preview - reads the running install\'s lighting devices, and selecting one repoints the real Static assignment.',
  },
  {
    name: 'ImmersiveLayout / ImmersiveCell', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/ImmersiveLayout.tsx',
    description: 'Layout grid for a widget\'s fullscreen immersive page: cellsPerPage adapts to the panel grid (2 stacked on a 4x6/4x8 phone portrait, 2 side-by-side on landscape, 3 on Y70 portrait). ImmersiveCell wraps each region.',
    notes: 'No live preview - sized by the immersive overlay surface.',
  },
  {
    name: 'WidgetTouchView (makeWidgetTouchView)', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/WidgetTouchView.tsx',
    description: 'Generic immersive wrapper for widgets without a custom fullscreen layout: renders the widget at 4x4 inside a single ImmersiveLayout cell, centered in portrait, column-filling in landscape.',
    notes: 'No live preview - HOC over a live widget component.',
  },
  {
    name: 'WidgetControlGroup', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/WidgetControlGroup.tsx',
    description: 'Bordered group frame for related controls inside a widget (e.g. media transport cluster). Pure layout chrome over panel tokens.',
    notes: 'No live preview - composition shell; see PanelMixerSlider for the framed-control look.',
  },
  {
    name: 'AdvancedModeSettings', category: 'panel-kit',
    filePath: 'src/panel/widgets/common/AdvancedModeSettings.tsx',
    description: 'Per-widget "advanced mode" toggle used by the lighting + cooling widgets. widget.config.advancedMode overrides the global ui.widgetAdvancedMode; resolveAdvancedMode handles the fallback.',
    notes: 'No live preview - reads and writes live widget config.',
  },
  {
    name: 'BenchmarkWidget', category: 'panel-kit',
    filePath: 'src/panel/widgets/benchmark/BenchmarkWidget.tsx',
    description: 'Benchmark tile widget (2x2 / 4x2). 2x2: composite score + relative time or empty prompt. 4x2: adds per-axis chips (CPU / GPU / RAM / Storage). Read-only tile -- click opens the tabbed Benchmark page.',
    notes: 'No live preview -- reads useBenchmarkHistory which requires localStorage data from a completed run.',
  },
  {
    name: 'BenchmarkPage', category: 'panel-kit',
    filePath: 'src/panel/widgets/benchmark/BenchmarkPage.tsx',
    description: 'Tabbed desktop page for the Benchmark app: Run (hardware detection + start/progress/cancel), Results (scorecard + history sparkline), Leaderboards (public board with version filter). Tab state drives the URL subtab via onTabChange.',
    notes: 'No live preview -- requires a running service for the Run tab and cloud API for Leaderboards.',
  },
  {
    name: 'PresetAppsModal', category: 'panel-kit',
    filePath: 'src/panel/widgets/lighting/page/PresetAppsModal.tsx',
    description: 'Picks which apps auto-activate a lighting preset when they take focus. Composes DeviceModal + ChipGroup (wrap variant, one removable chip per bound app, plus Clear all) + AppPicker (multi-select, running-apps group); selection is local until Save. An app triggers exactly one preset: rows another preset already claims are dimmed, and picking one shows an inline alert naming the owner instead of stealing it (the service refuses the save with a 409 as the backstop).',
    notes: 'No live preview -- needs the local service /shortcuts response and a saved layout preset.',
  },
  {
    name: 'PresetToolbar', category: 'inputs',
    filePath: 'src/components/common/PresetToolbar/PresetToolbar.tsx',
    description: 'Generic named-preset manager: dropdown (with Rename/Delete when active; Rename without Delete when none is and a capped New preset... entry, plus an optional capped Import preset... entry via onImport and an optional Trigger with apps... entry via onManageApps), optionally paired with Undo / Redo icon buttons via showHistory, plus a Reset button when onReset is supplied. A preset with `hasApps` carries an app glyph, marking it as one an app in focus activates. Used by the lighting canvas layout toolbar (full history controls) and the Stream Deck page (dropdown + onImport opening the Elgato import modal).',
    notes: 'No live preview -- bound to live preset state via useLayoutPresets / useDeckInstance and requires a running service. With no preset active (or a built-in marked live), Rename, Trigger with apps and Export save the live setup first, unless the caller passes noLiveSetup. presetsHeader puts a group header over the presets, and reservedNames blocks names the caller lists itself (the G560 EQ passes both, with a built-in Manual entry marked live).',
  },
  {
    name: 'CorsairDevicePage', category: 'panel-kit',
    filePath: 'src/components/views/DevicePage/CorsairDevicePage.tsx',
    description: 'Device settings page for the Corsair iCUE LINK Hub. Shows auto-detected connected devices (channel position badge, name, LED count, live RPM, live temperature) and navigation hints to the Cooling and Lighting pages.',
    notes: 'No live preview - requires a running service with a connected Corsair iCUE LINK Hub.',
  },
  {
    name: 'ClipboardRow', category: 'panel-kit',
    filePath: 'src/panel/widgets/clipboard/ClipboardRow.tsx',
    description: 'One clipboard-history row: kind icon or image thumbnail, one-line text preview, file names (first name plus a count), relative time and a small remove button (the narrow-tile rows, the last three here, drop it and the time and let Copied or Copy failed replace the preview). Tapping the row copies it; the time slot swaps to Copied or Copy failed without moving the row. An unavailable item (missing files, oversize image) is dimmed, not tappable, and says why. The widget holds three rows at 2x2 and 4x2, six at 4x4 and about one and a half rows per grid row beyond that, up to ten. The list shows every state: idle, copied, failed, an image, files, and both unavailable reasons.', Preview: PreviewClipboardRow,
  },
  {
    name: 'ClipboardSettings', category: 'panel-kit',
    filePath: 'src/panel/widgets/clipboard/ClipboardSettings.tsx',
    description: 'Edit section of the Clipboard widget: the Save history switch (pauses or resumes recording) and a Clear all button, both shown on the standard settings rows. They moved out of the widget body so the tile body stays a plain list.',
    notes: 'No live preview - reads and changes the PC clipboard history through the service.',
  },
  {
    name: 'HomeAssistantWidget', category: 'panel-kit',
    filePath: 'src/panel/widgets/home-assistant/HomeAssistantWidget.tsx',
    description: 'Home Assistant tile widget (2x2 / 4x2): connection status dot, on/off count of visible lights and switches, or the picked dashboard\'s title. Settings pick the room view or an HA dashboard (and optionally one of its views) per widget; the fullscreen view renders that choice. Click opens the Home Assistant page on the same source.',
    notes: 'No live preview -- requires a running service with Home Assistant configured.',
  },
  {
    name: 'HomeAssistantPage', category: 'panel-kit',
    filePath: 'src/panel/widgets/home-assistant/HomeAssistantPage.tsx',
    description: 'Home Assistant page: setup form (URL + long-lived access token), then a source picker. Rooms: lights and switches grouped by area with search, remembered collapsed rooms, and unavailable/HA-hidden entities left out. Dashboards: an HA Lovelace dashboard flattened into titled tile groups with docked view tabs, covering lights, switches, fans, helpers, scenes, scripts, buttons, covers, locks and sensors.',
    notes: 'No live preview -- requires a running service with Home Assistant configured.',
  },
  {
    name: 'DeckEditor (physical target)', category: 'panel-kit',
    filePath: 'src/panel/widgets/deck/DeckEditor.tsx',
    description: 'Shared grid + inspector for one Deck target. The touch widget renders its own grid elsewhere (the live tile) so DeckEditor only adds the inspector there; a physical Stream Deck has no other tile, so DeckEditor renders the live key grid (drag-reorder, reserved Back key inside a folder) too. This story drives it against a real physical target (makePresetDeckTarget) shaped like a Mini (2x3).',
    Preview: PreviewDeckEditorPhysical,
    notes: 'Pick a key, set an action, then use "Folder" + "Edit folder" to see the reserved Back key.',
  },
  {
    name: 'DeckDevicePreview', category: 'panel-kit',
    filePath: 'src/panel/widgets/deck/DeckDevicePreview.tsx',
    description: 'Model-shaped preview of a physical Stream Deck on its device page: the keys grid plus, by model, touch strip segments and knobs below (Plus, Plus XL), a dial screen with a knob each side above the keys (Galleon), knobs flanking non-square keys (Studio), or an info screen with touch keys (Neo). A segment shows the service\'s own render once a frame arrives and a CSS stand-in before. Selecting a segment or knob reports the dial index; segments drag to reorder and segments and knobs accept dropped dial actions.',
    Preview: PreviewDeckDevicePreview,
    notes: 'Stub of a Plus: four dials, the third a two-entry stack, the fourth empty. Needs a DndContext ancestor.',
  },
  {
    name: 'DeckPageStrip', category: 'panel-kit',
    filePath: 'src/panel/widgets/deck/DeckPageStrip.tsx',
    description: 'Page strip for a deck\'s pagination: a Tabs row switching between pages (or, with the `numbered` prop, plain page-number chips matching the Keeb device page\'s layer chips), an add-page control, and a remove-current-page control guarded against dropping the last page and confirmed when the page has content. Shared by the touch widget settings sheet (DeckEditor, Tabs) and the physical Stream Deck Customize tab (StreamDeckDevicePage, numbered chips).',
    Preview: PreviewDeckPageStrip,
    notes: 'Page 2 (index 1) starts marked as having content, so removing it while selected opens the confirm modal; other pages remove instantly.',
  },
];
