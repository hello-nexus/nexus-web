import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../../lib/i18n';
import { curveSourceMissing, missingSourceCurveIds, newCurve, type CurveDef } from '../../../../types/cooling';
import type { FanChannel } from '../../../../api/cooling';
import { CurveSelector } from './CurveSelector';
import { FanCard } from './FanCard';
import { useMissingSourceCurveIds } from './useMissingSourceCurveIds';

const AMD = [{ id: '/amdcpu/0/temperature/2' }];
const curve = (id: string, sourceId: string, over: Partial<CurveDef> = {}): CurveDef =>
  ({ ...newCurve(id), name: id, sourceId, ...over });

const broken = curve('Balanced', '/intelcpu/0/temperature/18', { preset: 'balanced' });
const brokenCustom = curve('Quiet', '/intelcpu/0/temperature/18');
const fine = curve('Silent', '/amdcpu/0/temperature/2', { preset: 'silent' });
const curves = [fine, broken, brokenCustom];

describe('curveSourceMissing', () => {
  it('flags a temperature curve whose source is not listed', () => {
    expect(curveSourceMissing(broken, AMD)).toBe(true);
    expect(curveSourceMissing(fine, AMD)).toBe(false);
  });

  it('flags nothing while the source list is loading, nor a curve with no source', () => {
    expect(curveSourceMissing(broken, [])).toBe(false);
    expect(curveSourceMissing(curve('x', ''), AMD)).toBe(false);
  });

  it('ignores curve types that read no temperature', () => {
    for (const type of ['flat', 'mix', 'sync'] as const) {
      expect(curveSourceMissing({ ...broken, type }, AMD)).toBe(false);
    }
  });

  it('collects the ids of every broken curve', () => {
    expect([...missingSourceCurveIds(curves, AMD)].sort()).toEqual(['Balanced', 'Quiet']);
  });

  it('flags a Mix curve built on a broken curve, through a chain of Mixes, but not one built on working curves', () => {
    const mixOn = (id: string, ids: string[]) => curve(id, '', { type: 'mix', mix: { responseTime: 1, curveIds: ids, fn: 'max' } });
    const all = [...curves, mixOn('MixFine', ['Silent']), mixOn('MixTop', ['MixBroken']), mixOn('MixBroken', ['Silent', 'Quiet'])];
    expect([...missingSourceCurveIds(all, AMD)].sort()).toEqual(['Balanced', 'MixBroken', 'MixTop', 'Quiet']);
  });
});

describe('CurveSelector with missing sources', () => {
  it('marks only the broken chips, each with a Sensor missing warning', async () => {
    render(
      <I18nProvider>
        <CurveSelector curves={curves} selectedCurveId="Silent" curveFanCounts={new Map()}
          missingSourceCurveIds={missingSourceCurveIds(curves, AMD)} onSelect={vi.fn()} onAdd={vi.fn()} />
      </I18nProvider>,
    );
    await screen.findByRole('button', { name: 'Balanced Sensor missing' });
    const chip = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    for (const name of ['Balanced', 'Quiet']) {
      expect(chip(name)).toHaveAccessibleName(`${name} Sensor missing`);
      expect(chip(name).className).toMatch(/curveBtnMissing/);
      expect(chip(name).querySelector('[aria-label="Sensor missing"] svg')).not.toBeNull();
    }
    expect(chip('Silent')).toHaveAccessibleName('Silent');
    expect(chip('Silent').className).not.toMatch(/curveBtnMissing/);
  });
});

describe('FanCard curve dropdown with missing sources', () => {
  const channel: FanChannel = { id: 'fan1', name: 'Fan 1', dutyPercent: 40, rpm: 900, mode: 'Curve', classification: 'Controllable' };
  const renderCard = (curveId: string) => render(
    <I18nProvider>
      <FanCard channel={channel} state={{ softwareControl: true, curveId }} curves={curves}
        missingSourceCurveIds={missingSourceCurveIds(curves, AMD)}
        onSetMode={vi.fn()} onCreateCurve={vi.fn()} onRename={vi.fn()} onSpeedChange={vi.fn()}
        onSpeedGestureEnd={vi.fn()} onTogglePin={vi.fn()} onSetRole={vi.fn()} />
    </I18nProvider>,
  );

  it('shows a fan on a broken curve as a warning, and lists broken curves as warnings', async () => {
    renderCard('Balanced');
    const trigger = await screen.findByRole('button', { name: 'Fan mode' });
    expect(trigger).toHaveTextContent('Balanced');
    expect(trigger.querySelector('[class*="warningValue"]')).not.toBeNull();
    fireEvent.click(trigger);
    const list = screen.getByRole('listbox');
    expect(within(list).getByRole('option', { name: 'Balanced' }).className).toMatch(/warningOption/);
    expect(within(list).getByRole('option', { name: 'Quiet' }).className).toMatch(/warningOption/);
    expect(within(list).getByRole('option', { name: 'Silent' }).className).not.toMatch(/warningOption/);
  });

  it('leaves a fan on a working curve plain', async () => {
    renderCard('Silent');
    expect((await screen.findByRole('button', { name: 'Fan mode' })).querySelector('[class*="warningValue"]')).toBeNull();
  });
});

describe('useMissingSourceCurveIds', () => {
  it('keeps the same Set while a new source list leaves the broken curves unchanged', () => {
    const { result, rerender } = renderHook(({ sources }) => useMissingSourceCurveIds(curves, sources), { initialProps: { sources: [...AMD] } });
    const first = result.current;
    rerender({ sources: [{ id: '/amdcpu/0/temperature/2' }] });
    expect(result.current).toBe(first);
    rerender({ sources: [...AMD, { id: '/intelcpu/0/temperature/18' }] });
    expect(result.current).not.toBe(first);
    expect(result.current.size).toBe(0);
  });
});
