import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FitInBox } from './PerfOverlayPreview';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const sizes = (box: [number, number], content: [number, number]) => {
  const w = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(content[0]);
  const h = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(content[1]);
  const cw = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(box[0]);
  const ch = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(box[1]);
  return () => { w.mockRestore(); h.mockRestore(); cw.mockRestore(); ch.mockRestore(); };
};

describe('FitInBox', () => {
  let restore = () => {};
  afterEach(() => restore());

  const transformOf = (container: HTMLElement) => (container.firstElementChild!.firstElementChild as HTMLElement).style.transform;

  it('shrinks content that is taller than the box so none of it is clipped', () => {
    restore = sizes([400, 216], [300, 400]);
    const { container } = render(<FitInBox corner="bottom-right"><span>x</span></FitInBox>);
    // (216 - padding on both sides) / 400
    expect(transformOf(container)).toBe('scale(0.5)');
  });

  it('never enlarges content that already fits', () => {
    restore = sizes([400, 300], [100, 100]);
    const { container } = render(<FitInBox corner="top-left"><span>x</span></FitInBox>);
    expect(transformOf(container)).toBe('scale(1)');
  });

  it('keeps a centered anchor centered while it scales, and centers fully in the middle mode', () => {
    restore = sizes([200, 100], [400, 50]);
    const a = render(<FitInBox corner="top-center"><span>x</span></FitInBox>);
    expect(transformOf(a.container)).toBe('translateX(-50%) scale(0.46)');
    a.unmount();
    const b = render(<FitInBox corner="top-left" middle><span>x</span></FitInBox>);
    expect(transformOf(b.container)).toBe('translate(-50%, -50%) scale(0.46)');
  });
});
