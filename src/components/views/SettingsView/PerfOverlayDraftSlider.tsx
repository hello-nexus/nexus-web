import { useEffect, type ReactNode } from 'react';
import { SettingSlider } from '../../common/SettingRow/SettingRow';
import { useDrafts, type NumberDraftKey, type PerfOverlayDrafts } from './perfOverlayDrafts';

const SUBTLE = 'subtle' as const;

interface DraftSliderProps {
  store: PerfOverlayDrafts;
  draftKey: NumberDraftKey;
  label: string;
  range: { readonly min: number; readonly max: number; readonly step: number };
  /** The service's value; shown whenever no gesture is in progress. */
  value: number;
  format: (v: number) => string;
  /** Top-level rows carry a category icon; a nested sub-row does not. */
  icon?: ReactNode;
  disabled: boolean;
  nested?: boolean;
  /** A short line under the label, when the unit needs explaining. */
  description?: string;
  /** The release (or a typed value): the one write per gesture. */
  onCommit: (v: number) => void;
}

/**
 * A slider whose in-gesture value lives in the shared draft store: a drag frame re-renders this row and the
 * preview, nothing else. Unmounting mid-gesture drops the draft so it cannot outlive the control.
 */
export function PerfOverlayDraftSlider({ store, draftKey, label, range, value, format, icon, disabled, nested, description, onCommit }: DraftSliderProps) {
  const raw = useDrafts(store)[draftKey];
  const draft = typeof raw === 'number' ? raw : undefined;

  useEffect(() => () => store.clear(draftKey), [store, draftKey]);

  return (
    <SettingSlider
      label={label}
      {...(icon ? { icon } : {})}
      iconLeading={SUBTLE}
      ariaLabel={label}
      min={range.min}
      max={range.max}
      step={range.step}
      editable
      trackFill
      value={draft ?? value}
      formatValue={format}
      onChange={v => store.set(draftKey, v)}
      onCommit={v => {
        store.clear(draftKey);
        onCommit(v);
      }}
      disabled={disabled}
      {...(nested ? { nested: true } : {})}
      {...(description ? { description } : {})}
    />
  );
}
