import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PanelEmbedFrame } from './PanelEmbedFrame';
import { HORIZON_FAMILY, PANEL_FAMILY_PREVIEW_CORNER_RATIO } from '../../../panel/types';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ language: 'en', t: (k: string) => k }) }));

class ResizeObserverStub {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe(el: Element) {
    this.cb([{ target: el, contentRect: { width: 220, height: 960 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

const props = {
  surface: 'monitor' as const,
  layout: { pages: [] } as never,
  theme: {} as never,
  themeMode: 'dark' as const,
  selectedWidgetId: null,
  onLayoutChange: () => {},
  onWidgetClicked: () => {},
  onBackgroundClicked: () => {},
  canvasSize: { width: 440, height: 1920 },
  canvasIsCssPixels: true,
};

const container = (family?: string) => {
  const { container: root } = render(<PanelEmbedFrame {...props} family={family} />);
  return root.firstElementChild as HTMLElement;
};

describe('PanelEmbedFrame preview corner', () => {
  it('sets the family corner radius scaled to the rendered short edge', () => {
    const el = container(HORIZON_FAMILY);
    const px = parseFloat(el.style.getPropertyValue('--preview-corner-radius'));
    expect(px).toBeCloseTo(PANEL_FAMILY_PREVIEW_CORNER_RATIO[HORIZON_FAMILY] * 220, 0);
  });

  it('sets no corner variable for a family without a bezel curve', () => {
    expect(container('xeneon-edge').style.getPropertyValue('--preview-corner-radius')).toBe('');
  });
});
