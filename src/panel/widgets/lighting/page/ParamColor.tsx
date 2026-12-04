import { useId } from 'react';
import { ColorSwatchPicker } from '../../../../components/common/ColorSwatchPicker/ColorSwatchPicker';
import pageStyles from '../LightingPage.module.scss';

/** A param row for a colour: the label on the left, one swatch right-aligned that opens the shared HSV picker. */
export function ParamColor({ label, value, onPreview, onCommit }: {
  label: string;
  value: string;
  onPreview: (hex: string) => void;
  onCommit: (hex: string) => void;
}) {
  const id = useId();
  return (
    <div className={pageStyles.paramRow} role="group" aria-labelledby={id}>
      <span id={id} className={pageStyles.paramEnumLabel}>{label}</span>
      <ColorSwatchPicker value={value} ariaLabel={label} onPreview={onPreview} onCommit={onCommit} />
    </div>
  );
}
