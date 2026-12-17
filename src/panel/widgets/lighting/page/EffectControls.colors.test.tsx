import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BASE_DEFAULTS, type EffectColorSlot, type EffectState } from '../../../../types/lighting';
import { EffectControls } from './EffectControls';

vi.mock('../../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const spec = (name: string, min: number, max: number, defaultValue: number) => ({ name, min, max, step: 0.01, defaultValue, declared: true });
vi.mock('../../../../hooks/useShaderParams', () => ({
  useShaderParams: () => ({
    loaded: true,
    specs: Object.fromEntries([
      spec('u_speed', -2, 2, 1), spec('u_saturation', 0, 4, 1), spec('u_contrast', 0, 4, 1), spec('u_width', 0, 1, 0.3),
      spec('u_slimeHue', 0, 1, 0.33), spec('u_slimeSat', 0, 1, 1), spec('u_slimeVal', 0, 1, 1),
      spec('u_fogHue', 0, 1, 0.8), spec('u_fogSat', 0, 1, 1), spec('u_fogVal', 0, 1, 1),
    ].map(s => [s.name, s])),
    sensors: [],
  }),
}));
// The wheel has its own suite; this stands in for a drag on it.
vi.mock('../../../../components/common/PaletteRing/PaletteRing', () => ({
  PaletteRing: ({ hue, hueOnly, onChange }: { hue: number; hueOnly?: boolean; onChange: (h: number, c: number, commit?: boolean) => void }) => (
    <button type="button" data-testid="wheel" data-hue={hue} data-hue-only={String(!!hueOnly)} onClick={() => onChange(0.62, 0, false)}>wheel</button>
  ),
}));

const slime: EffectColorSlot = { id: 'slime', labelKey: '', label: 'Slime' };
const fog: EffectColorSlot = { id: 'fog', labelKey: '', label: 'Fog' };

function setup(colors: EffectColorSlot[], params: EffectState['params'] = {}) {
  const onChange = vi.fn();
  const state: EffectState = { ...BASE_DEFAULTS, params };
  render(
    <EffectControls
      effect="custom:wmslime" customDef={{ key: 'custom:wmslime', labelKey: '', params: [{ name: 'u_width', label: 'Width' }], colors, keepsContrast: true }}
      state={state} bundle={{ selected: 0, slots: [state] }} onTemplateSelect={() => {}}
      canReset={false} onChange={onChange} onCommit={() => {}} onReset={() => {}} noPresets
    />,
  );
  return onChange;
}

describe('EffectControls for a custom effect with color pickers', () => {
  it('shows one wheel on the effect default, with one Saturation, Contrast and the other sliders', () => {
    setup([slime]);
    expect(screen.getByTestId('wheel')).toHaveAttribute('data-hue', '0.33');
    expect(screen.getByTestId('wheel')).toHaveAttribute('data-hue-only', 'true');
    expect(screen.getAllByText('lighting.controls.saturation')).toHaveLength(1);
    expect(screen.getByText('lighting.controls.contrast')).toBeInTheDocument();
    expect(screen.getByText('Width')).toBeInTheDocument();
  });

  it('starts on the hue the user already picked and writes all three parts, keeping the other settings', () => {
    const onChange = setup([slime], { u_slimeHue: 0.1, u_width: 0.7 });
    expect(screen.getByTestId('wheel')).toHaveAttribute('data-hue', '0.1');
    fireEvent.click(screen.getByTestId('wheel'));
    expect(onChange).toHaveBeenCalledWith({ params: { u_width: 0.7, u_slimeHue: 0.62, u_slimeSat: 1, u_slimeVal: 1 } }, false);
  });

  it('names each color and edits the chosen one', () => {
    const onChange = setup([slime, fog]);
    fireEvent.click(screen.getByRole('button', { name: 'Fog' }));
    fireEvent.click(screen.getByTestId('wheel'));
    expect(onChange.mock.calls[0][0].params).toEqual({ u_fogHue: 0.62, u_fogSat: 1, u_fogVal: 1 });
  });
});
