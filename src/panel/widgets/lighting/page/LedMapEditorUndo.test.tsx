// Undo history of the LED map editor: when an entry is recorded, how repeats coalesce, and
// when the shortcut is live.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { pushModalStackEntry, removeModalStackEntry, resetModalStackForTests } from '../../../../components/common/Overlay/modalStack';
import { LedMapEditor } from './LedMapEditor';
import type { LightingDevice } from '../../../../api/lighting';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    language: 'en',
  }),
}));
vi.mock('../../../../components/common/Toast/Toast', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

const { ZONE_A, ZONE_B } = vi.hoisted(() => ({ ZONE_A: 'openrgb:dev:z0', ZONE_B: 'openrgb:dev:z1' }));

const api = vi.hoisted(() => ({
  fetchLedColors: vi.fn(),
  setLedColors: vi.fn(),
  clearLedColors: vi.fn(),
}));
vi.mock('../../../../api/lighting', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../api/lighting')>();
  return {
    ...actual,
    fetchDeviceStructure: vi.fn().mockResolvedValue({
      id: ZONE_B, name: 'Strip', deviceKey: 'k', isDefaultPartition: true,
      segments: [{ index: 0, name: 'Strip', ledCount: 10, resizable: false, zoneType: 'linear' }],
      zones: [
        { id: ZONE_A, name: 'A', slices: [{ segment: 0, start: 0, count: 5 }] },
        { id: ZONE_B, name: 'B', slices: [{ segment: 0, start: 5, count: 5 }] },
      ],
    }),
    fetchDeviceMap: vi.fn().mockResolvedValue({
      id: ZONE_B, aspectRatio: 0,
      segments: [{
        index: 0, name: 'Strip', ledCount: 10, resizable: false, zoneType: 'linear',
        leds: Array.from({ length: 10 }, (_, i) => ({
          index: i, u: (i + 0.5) / 10, v: 0.5, disabled: false, zoneId: i < 5 ? ZONE_A : ZONE_B, isCustom: false, name: `LED ${i}`,
        })),
      }],
    }),
    fetchMappingCatalog: vi.fn().mockResolvedValue({ error: false, msg: '', items: [], total: 0 }),
    fetchLedColors: api.fetchLedColors,
    setLedColors: api.setLedColors,
    clearLedColors: api.clearLedColors,
    highlightLeds: vi.fn(),
    testLedPattern: vi.fn(),
    clearLedEditor: vi.fn(),
    postLedPreviewLayout: vi.fn().mockResolvedValue(null),
    setLightingDeviceBrightness: vi.fn(),
    fetchGlobalBrightness: vi.fn().mockResolvedValue(null),
  };
});


const card = (id: string): LightingDevice => ({
  id, name: id, ledsOn: true, ledCount: 5,
  canvasX: 0, canvasY: 0, canvasW: 1, canvasH: 1, canvasRotation: 0, zoneResizable: false,
});

beforeAll(() => {
  // jsdom lays nothing out; the canvas needs a size for pointer positions to mean anything.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { x: 0, y: 0, left: 0, top: 0, width: 400, height: 200, right: 400, bottom: 200, toJSON: () => ({}) } as DOMRect,
  );
});
afterEach(() => resetModalStackForTests());

const open = async () => {
  api.fetchLedColors.mockResolvedValue({ leds: [] });
  render(<LedMapEditor deviceId={ZONE_B} initialZoneId={ZONE_B} devices={[card(ZONE_A), card(ZONE_B)]} zoneCustomizable={false} onClose={() => {}} />);
  await waitFor(() => expect(document.querySelectorAll('[data-led="1"]').length).toBeGreaterThan(0));
};
const undoButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="lighting.ledMap.undo"]')!;
const redoButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="lighting.ledMap.redo"]')!;
const led = (i: number) => document.querySelectorAll<HTMLElement>('[data-led="1"]')[i];
const canvas = () => led(0).parentElement!;
const press = (el: Element, x: number, y: number) => fireEvent.pointerDown(el, { clientX: x, clientY: y, pointerId: 1, button: 0 });
const move = (x: number, y: number) => fireEvent.pointerMove(canvas(), { clientX: x, clientY: y, pointerId: 1 });
const release = (x: number, y: number) => fireEvent.pointerUp(canvas(), { clientX: x, clientY: y, pointerId: 1 });
const ctrlZ = (shift = false) => fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true, metaKey: true, shiftKey: shift });

describe('LedMapEditor undo history', () => {
  it('a press that moves nothing leaves no entry', async () => {
    await open();
    expect(undoButton()).toBeDisabled();
    press(led(7), 100, 100);
    release(100, 100);
    expect(undoButton()).toBeDisabled();
  });

  it('a drag is one entry, recorded on the first movement', async () => {
    await open();
    press(led(7), 100, 100);
    expect(undoButton()).toBeDisabled();
    move(110, 100);
    expect(undoButton()).toBeEnabled();
    move(120, 100);
    release(120, 100);
    act(() => { undoButton().click(); });
    expect(undoButton()).toBeDisabled();
    expect(redoButton()).toBeEnabled();
  });

  it('an undo back to the saved state leaves the editor clean, and a redo makes it dirty again', async () => {
    await open();
    const save = () => screen.getByRole('button', { name: 'lighting.ledMap.save' });
    expect(save()).toBeDisabled();
    press(led(7), 100, 100);
    move(130, 100);
    release(130, 100);
    expect(save()).toBeEnabled();
    act(() => { undoButton().click(); });
    expect(save()).toBeDisabled();
    act(() => { redoButton().click(); });
    expect(save()).toBeEnabled();
  });

  it('arrow repeats until the key comes up are one entry', async () => {
    await open();
    press(led(7), 100, 100);
    release(100, 100);
    for (let i = 0; i < 4; i++) fireEvent.keyDown(window, { key: 'ArrowRight' });
    act(() => { undoButton().click(); });
    expect(undoButton()).toBeDisabled();
  });

  it('a key-up ends the entry, so the next arrow press is a separate one', async () => {
    await open();
    press(led(7), 100, 100);
    release(100, 100);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyUp(window, { key: 'ArrowRight' });
    await new Promise(r => setTimeout(r, 20));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    act(() => { undoButton().click(); });
    expect(undoButton()).toBeEnabled();
  });

  it('nudging a different selection starts a new entry without a key-up between', async () => {
    await open();
    press(led(7), 100, 100);
    release(100, 100);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    press(led(8), 140, 100);
    release(140, 100);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    act(() => { undoButton().click(); });
    expect(undoButton()).toBeEnabled();
  });

  it('Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z step the history', async () => {
    await open();
    press(led(7), 100, 100);
    release(100, 100);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(undoButton()).toBeEnabled();
    act(() => { ctrlZ(); });
    expect(undoButton()).toBeDisabled();
    expect(redoButton()).toBeEnabled();
    act(() => { ctrlZ(true); });
    expect(undoButton()).toBeEnabled();
  });

  it('the shortcut is muted while a modal is stacked above the editor', async () => {
    await open();
    press(led(7), 100, 100);
    release(100, 100);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const other = document.createElement('div');
    document.body.append(other);
    pushModalStackEntry({ id: 'above', containerRef: { current: other }, trapFocus: false, onEscape: () => false, onEnter: () => false });
    act(() => { ctrlZ(); });
    expect(undoButton()).toBeEnabled();
    removeModalStackEntry('above');
    other.remove();
  });
});
