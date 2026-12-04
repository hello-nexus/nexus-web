import { useScheduleSliderProps, type BrightnessScheduleBinding } from '../BrightnessScheduleButton/BrightnessScheduleButton';
import type { ReactNode } from 'react';
import { Badge } from '../Badge/Badge';
import { Toggle } from '../Toggle/Toggle';
import { Select, type SelectOption } from '../Select/Select';
import { Slider } from '../Slider/Slider';
import styles from './SettingRow.module.scss';

/**
 * Which leading-icon treatment a row uses. `true` is the prominent tier, for
 * first-run and import screens; 'subtle' is the dense tier for settings
 * lists. Both size and colour live in the stylesheet, so a caller passes a
 * bare `<Icon />` and cannot drift the treatment.
 */
export type LeadingIconTone = boolean | 'subtle';

/**
 * The state chip a row can carry beside its control, for a row whose control
 * is an action button rather than the value itself. One or two words: it does
 * not wrap. `tone` colours it: 'neutral' (dim) for off/idle, 'accent' for
 * on/active, 'good' for ready, 'warn' for a problem.
 */
export interface SettingState {
  label: string;
  tone?: 'neutral' | 'accent' | 'good' | 'warn';
}

const STATE_COLORS: Record<NonNullable<SettingState['tone']>, string> = {
  neutral: 'var(--text-dim)',
  accent: 'var(--accent)',
  good: 'var(--good)',
  warn: 'var(--warn)',
};

/**
 * Canonical settings row: a label (+ optional description) on the left and a
 * control on the right (no per-row divider - the rule belongs under section
 * headers, via SectionHeader). The one settings row for the whole app (main
 * Settings pages, lighting/keeb pages, panel editor sheet, panel Theme page,
 * device Settings tab), so they read identically. The panel `SettingsRow` name
 * re-exports this primitive.
 *
 * Uses `--text`, `--text-dim`, and `--border` so the row themes correctly
 * inside `.panel-root` (kiosk) and on the desktop dashboard.
 */
export function SettingRow({
  label,
  labelSuffix,
  description,
  icon,
  iconLeading,
  children,
  state,
  disabled,
  anchorId,
  align,
  wrapControl,
  stackOnNarrow,
  sliderRow,
  descriptionBelow,
  selected,
  nested,
}: {
  label?: ReactNode;
  // Inline content after the label text, e.g. a chip naming what the row belongs to.
  labelSuffix?: ReactNode;
  description?: ReactNode;
  // Optional accent glyph rendered inline before the label text.
  icon?: ReactNode;
  // Renders `icon` as a leading column beside label+description (vertically
  // centered against the whole row) instead of the small inline glyph before
  // the label text. The stylesheet sizes and colours it per tier.
  iconLeading?: LeadingIconTone;
  // Omit for a pure status row (label/description only, no control).
  children?: ReactNode;
  // State chip rendered in the control slot ahead of `children`, so every
  // "state + action button" row places and styles it the same way.
  state?: SettingState;
  disabled?: boolean;
  // Search deep-link target: stamps the row so the command palette can scroll
  // to + shine it. Optional; nothing else reads it.
  anchorId?: string;
  // Vertical alignment of label vs control. Default center; 'start' top-aligns
  // for a tall control (e.g. a color picker).
  align?: 'center' | 'start';
  // Opt-in: let the control shrink into the space left beside the label and
  // wrap there, for a control wider than that space whose own content wraps (a
  // swatch grid). `.control` otherwise never shrinks, so it holds its
  // max-content width and squeezes the label into a wrapped column instead.
  // The control's own children still need `flex-wrap: wrap` to use it.
  wrapControl?: boolean;
  // Opt-in: below the narrow-viewport breakpoint, stack the control under the
  // description instead of squeezing both onto one line. Off by default so
  // the many fixed-width call sites (lighting pages, panel sheets, device
  // tabs) keep their side-by-side layout unchanged; set this on rows whose
  // description is long enough to wrap hard against a wide control (e.g. the
  // account username/password/privacy rows).
  stackOnNarrow?: boolean;
  // The control slot takes the shared inline slider width, a share of the row (global.scss). SettingSlider sets it.
  sliderRow?: boolean;
  // Opt-in: render the description on its own full-width line under the
  // label+control line instead of beside the control. For rows whose
  // description changes with the control's value - inline, its height drives
  // the row's, so the control jogs up and down as the text rewraps. 'tight'
  // seats the description against the label instead (SettingSlider).
  descriptionBelow?: boolean | 'tight';
  // The row the user is currently on (e.g. the active profile): accent outline and fill.
  selected?: boolean;
  // Refines the row above it (indented, secondary label); place both in a SettingGroup.
  nested?: boolean;
}) {
  const cls = [
    styles.row,
    disabled && styles.disabled,
    align === 'start' && styles.alignStart,
    wrapControl && styles.wrapControl,
    stackOnNarrow && styles.stackNarrow,
    sliderRow && styles.sliderRow,
    descriptionBelow && styles.descBelow,
    descriptionBelow === 'tight' && styles.descBelowTight,
    icon && iconLeading && styles.hasLeadingIcon,
    selected && styles.selected,
    nested && styles.nested,
  ].filter(Boolean).join(' ');
  return (
    <div id={anchorId} data-search-anchor={anchorId} className={cls}>
      {icon && iconLeading && (
        <span
          className={iconLeading === 'subtle' ? `${styles.leadingIcon} ${styles.leadingIconSubtle}` : styles.leadingIcon}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      {(label || (description && !descriptionBelow)) && (
        <div className={styles.info}>
          {label && (
            <span className={styles.label}>
              {icon && !iconLeading && <span className={styles.labelIcon} aria-hidden="true">{icon}</span>}
              {label}
              {labelSuffix && <span className={styles.labelSuffix}>{labelSuffix}</span>}
            </span>
          )}
          {description && !descriptionBelow && <span className={styles.desc}>{description}</span>}
        </div>
      )}
      <div className={styles.control}>
        {state && <Badge label={state.label} color={STATE_COLORS[state.tone ?? 'neutral']} />}
        {children}
      </div>
      {description && descriptionBelow && <span className={styles.desc}>{description}</span>}
    </div>
  );
}

export function SettingToggle({
  label,
  description,
  icon,
  iconLeading,
  checked,
  onChange,
  disabled,
  anchorId,
  ariaLabel,
  stackOnNarrow,
  mixed,
  labelSuffix,
  nested,
}: {
  label: string;
  description?: ReactNode;
  icon?: ReactNode;
  iconLeading?: LeadingIconTone;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  anchorId?: string;
  ariaLabel?: string;
  stackOnNarrow?: boolean;
  /** The controlled targets disagree; see Toggle. */
  mixed?: boolean;
  labelSuffix?: ReactNode;
  /** Refines the row above it (indented, secondary label); place both in a SettingGroup. */
  nested?: boolean;
}) {
  return (
    <SettingRow
      label={label}
      labelSuffix={labelSuffix}
      description={description}
      icon={icon}
      iconLeading={iconLeading}
      disabled={disabled}
      anchorId={anchorId}
      stackOnNarrow={stackOnNarrow}
      nested={nested}
    >
      <Toggle checked={checked} onChange={onChange} disabled={disabled} ariaLabel={ariaLabel ?? label} mixed={mixed} />
    </SettingRow>
  );
}

export function SettingSelect({
  label,
  value,
  options,
  onChange,
  disabled,
  description,
  descriptionBelow,
  icon,
  iconLeading,
  anchorId,
  placeholder,
  menuAlign,
}: {
  label?: string;
  value: string;
  /** Shown while `value` matches no option, e.g. "Mixed" for a multi-target edit. */
  placeholder?: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  description?: ReactNode;
  descriptionBelow?: boolean | 'tight';
  icon?: ReactNode;
  iconLeading?: LeadingIconTone;
  anchorId?: string;
  /** Lines the open menu up with the trigger's right edge, for a row whose control sits at the container's edge. */
  menuAlign?: 'start' | 'end';
}) {
  return (
    <SettingRow
      label={label}
      description={description}
      descriptionBelow={descriptionBelow}
      icon={icon}
      iconLeading={iconLeading}
      anchorId={anchorId}
      disabled={disabled}
    >
      <Select value={value} onChange={onChange} options={options} ariaLabel={label} disabled={disabled} placeholder={placeholder} {...(menuAlign ? { menuAlign } : {})} />
    </SettingRow>
  );
}

/** Keeps a row and its nested refinements together, so the section's hairline falls between groups, not inside one. */
export function SettingGroup({ children }: { children: ReactNode }) {
  return <div className={styles.group}>{children}</div>;
}

// Right-aligned inline slider bar in the control slot. `editable` makes the
// value click-to-edit; `trackFill` paints the level accent (brightness/volume).
export function SettingSlider({
  label,
  description,
  descriptionBelow,
  value,
  min,
  max,
  step,
  formatValue,
  entryMap,
  onChange,
  onCommit,
  editable,
  trackFill,
  disabled,
  icon,
  iconLeading,
  anchorId,
  ariaLabel,
  mixed,
  mixedLabel,
  valueText,
  labelSuffix,
  schedule,
  nested,
}: {
  label?: string;
  description?: ReactNode;
  icon?: ReactNode;
  iconLeading?: LeadingIconTone;
  // Renders the description on its own full-width line: the slider takes a
  // fixed slice of the row, so an inline description wraps to a few words per
  // line in a settings pane.
  descriptionBelow?: boolean;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (v: number) => string;
  entryMap?: { toEntry: (value: number) => number; fromEntry: (typed: number) => number };
  onChange: (value: number, commit?: boolean) => void;
  onCommit?: (value: number) => void;
  editable?: boolean;
  trackFill?: boolean | number;
  disabled?: boolean;
  anchorId?: string;
  ariaLabel?: string;
  // The controlled targets hold different values; see Slider.
  mixed?: boolean;
  mixedLabel?: string;
  valueText?: string;
  labelSuffix?: ReactNode;
  /** Binds the slider to the brightness schedule: the sun, and a caret at the level it caps this slider at. */
  schedule?: BrightnessScheduleBinding;
  nested?: boolean;
}) {
  const sched = useScheduleSliderProps(schedule, value);
  // Built outside the JSX: the variant id is not UI text, and the i18n literal
  // rule scans JSX only.
  const below = descriptionBelow ? 'tight' as const : undefined;
  return (
    <SettingRow
      label={label}
      labelSuffix={sched.sun || labelSuffix ? <>{sched.sun}{labelSuffix}</> : undefined}
      description={description}
      descriptionBelow={below}
      icon={icon}
      iconLeading={iconLeading}
      disabled={disabled}
      anchorId={anchorId}
      sliderRow
      nested={nested}
    >
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        formatValue={formatValue}
        entryMap={entryMap}
        onChange={onChange}
        onCommit={onCommit}
        editable={editable}
        trackFill={trackFill}
        disabled={disabled}
        ariaLabel={ariaLabel ?? label}
        mixed={mixed}
        mixedLabel={mixedLabel}
        valueText={valueText}
        marker={sched.marker}
        fillCap={sched.fillCap}
        markerTooltip={sched.markerTooltip}
      />
    </SettingRow>
  );
}
