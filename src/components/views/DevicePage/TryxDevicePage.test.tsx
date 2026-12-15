import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TryxDevicePage } from './TryxDevicePage';
import { TRYX_STATUS_POLL_MS } from './tryxSplitUtils';
import * as tryxApi from '../../../api/tryx';

/* eslint-disable @typescript-eslint/no-explicit-any */

// jsdom has no pointer-capture engine; no-op it so onPointerDown/move run.
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
  }),
}));

const mockSensors = {
  summary: [{ id: 'summary/cpu-temp', name: 'CPU Temperature', type: 'Temperature', value: 45, units: '°C', formatted: '45°C', parent: { id: 'summary', name: 'Quick' } }],
  cpu: [{ id: 'cpu-temp', name: 'CPU Package', type: 'Temperature', value: 45, units: '°C', formatted: '45°C', parent: { id: 'cpu', name: 'CPU' } }],
  gpu: [{ id: 'gpu-load', name: 'GPU Core', type: 'Load', value: 34, units: '%', formatted: '34%', parent: { id: 'gpu', name: 'GPU' } }],
  gpuModel: '',
  gpuComponents: [],
  memory: [],
  storage: [],
  storageComponents: {},
  storageSensors: [],
  motherboard: [],
  motherboardModel: '',
  cpuModel: '',
  gpuModels: [],
  memoryTotal: '',
};

vi.mock('../../../hooks/useSensors', () => ({
  useSensors: () => mockSensors,
}));

const mockExtras = {
  batteries: [], nics: [], coolers: [], psus: [], nvmeStorage: [], fanSensors: [], embeddedControllers: [], memoryModules: [],
};
vi.mock('../../../hooks/useSensorExtras', () => ({
  useSensorExtras: () => mockExtras,
}));

const mockGetTryxStatus = vi.fn();
const mockGetTryxPresets = vi.fn();
const mockGetTryxMedia = vi.fn();
const mockGetTryxCloudCatalog = vi.fn();
const mockSetTryxEnabled = vi.fn();
const mockSetTryxBrightness = vi.fn();
const mockSetTryxRotation = vi.fn();
const mockSetTryxOverlay = vi.fn();
const mockSetTryxSlideshow = vi.fn();
const mockUploadTryxMedia = vi.fn();
const mockStageKlipy = vi.fn();
const mockCancelMediaStage = vi.fn();

vi.mock('../../../api/tryx', () => ({
  getTryxStatus: (...args: any[]) => mockGetTryxStatus(...args),
  getTryxPresets: (...args: any[]) => mockGetTryxPresets(...args),
  getTryxMedia: (...args: any[]) => mockGetTryxMedia(...args),
  getTryxCloudCatalog: (...args: any[]) => mockGetTryxCloudCatalog(...args),
  installTryxCloudMaterial: vi.fn(),
  setTryxEnabled: (...args: any[]) => mockSetTryxEnabled(...args),
  setTryxBrightness: (...args: any[]) => mockSetTryxBrightness(...args),
  setTryxRotation: (...args: any[]) => mockSetTryxRotation(...args),
  TRYX_ROTATIONS: [0, 90, 180, 270],
  normalizeTryxRotation: (v: number | undefined) => ([0, 90, 180, 270].includes(v as number) ? v : 0),
  setTryxPreset: vi.fn(),
  selectTryxMedia: vi.fn(),
  deleteTryxMedia: vi.fn(),
  setTryxOverlay: (...args: any[]) => mockSetTryxOverlay(...args),
  setTryxSlideshow: (...args: any[]) => mockSetTryxSlideshow(...args),
  uploadTryxMedia: (...args: any[]) => mockUploadTryxMedia(...args),
  setTryxPlayMode: vi.fn(),
  TRYX_PLAY_MODES: ['single', 'shuffle', 'loop'],
  getTryxSplitMedia: vi.fn().mockResolvedValue([]),
  setTryxSplitMode: vi.fn(),
  setTryxSplitMedia: vi.fn(),
  setTryxSplitOverlay: vi.fn(),
  splitAreaOverlayPayload: (area: { overlay?: unknown }) => area.overlay,
  withSplitAreaOverlayPayload: (area: object, overlay: unknown) => ({ ...area, overlay }),
  swapTryxSplit: vi.fn(),
  setTryxSplitSlideshow: vi.fn(),
  uploadTryxSplitMedia: vi.fn(),
  TRYX_SPLIT_MEDIA_WIDTH: 1120,
  TRYX_SPLIT_MEDIA_HEIGHT: 1080,
  tryxMediaFileUrl: (name: string) => `http://svc/tryx/media/file?name=${name}`,
  DEFAULT_TRYX_SLIDESHOW: { enabled: false, intervalSec: 10, shuffle: false, finishVideos: true },
  TRYX_MEDIA_WIDTH: 858,
  TRYX_MEDIA_HEIGHT: 428,
}));

vi.mock('../../../api/klipy', () => ({
  stageKlipy: (...args: any[]) => mockStageKlipy(...args),
}));

vi.mock('../../../api/mediaLibrary', async importOriginal => ({
  fetchStagedFile: (await importOriginal<typeof import('../../../api/mediaLibrary')>()).fetchStagedFile,
  cancelMediaStage: (...args: any[]) => mockCancelMediaStage(...args),
  mediaStageRawUrl: (id: string) => `http://svc/media/stage/${id}/raw`,
  mediaStagePreviewUrl: (id: string) => `http://svc/media/stage/${id}/preview`,
  stagePreviewFor: (_kind: string, raw: string, preview: string) => ({ src: raw, kind: 'video', fallbackSrc: preview }),
}));

vi.mock('../../common/KlipyPicker/KlipyPicker', () => ({
  KlipyPicker: ({ open, importError, onPick }: { open: boolean; importError?: string | null; onPick: (gif: unknown) => void }) => (open
    ? (
      <div>
        <button type="button" onClick={() => onPick({ slug: 'cat', title: 'Cat', width: 480, height: 270 })}>klipy-pick</button>
        {importError && <p>{importError}</p>}
      </div>
    )
    : null),
}));

vi.mock('../../common/MediaCropper/MediaCropper', () => ({
  MediaCropper: ({ busy, onConfirm }: { busy?: boolean; onConfirm: (crop: unknown) => void }) => (
    <div data-testid="cropper" data-busy={busy ? 'true' : 'false'}>
      <button type="button" onClick={() => onConfirm({ x: 0, y: 0, w: 1, h: 1 })}>crop-confirm</button>
    </div>
  ),
}));

const defaultStatus = {
  connected: true,
  state: {
    serial: 'abc',
    adbSerial: 'abc',
    portName: 'COM3',
    modelName: 'Panorama',
    productId: '1011',
    screenEnabled: true,
    brightness: 80,
    currentMedia: 'default_01.mp4.h264_2240x1080',
    currentMediaIsCustom: false,
    lastConnectedMs: 0,
    lastFrameMs: 0,
  },
  overlay: {
    items: [{ sensorId: 'cpu-temp', device: 'cpu', label: 'CPU Package', x: 0.04, y: 0.38 }],
    font: 'roboto-regular',
    size: 100,
    color: '#ffffff',
    align: 'left',
    docked: true,
  },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mockGetTryxStatus.mockResolvedValue(defaultStatus);
  mockGetTryxPresets.mockResolvedValue([]);
  mockGetTryxMedia.mockResolvedValue([]);
  mockGetTryxCloudCatalog.mockResolvedValue([]);
  mockSetTryxEnabled.mockResolvedValue(true);
  mockSetTryxBrightness.mockResolvedValue(true);
  mockSetTryxRotation.mockResolvedValue(true);
  mockSetTryxOverlay.mockResolvedValue(true);
  mockSetTryxSlideshow.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderPage() {
  let result: ReturnType<typeof render> | undefined;
  await act(async () => {
    result = render(<TryxDevicePage />);
  });
  return result!;
}

function mockCanvasRect(drag: HTMLElement) {
  const canvas = drag.parentElement as HTMLElement;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
  });
  return canvas;
}

describe('TryxDevicePage - overlay editor', () => {
  it('renders the align chips and a docked toggle', async () => {
    await renderPage();
    expect(screen.getByRole('radiogroup', { name: 'devices.tryx.align' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.tryx.alignLeft' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.tryx.alignCenter' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.tryx.alignRight' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'devices.tryx.docked' })).toBeInTheDocument();
  });

  it('loads font/size/color and item 1\'s device + sensor from status.overlay', async () => {
    await renderPage();
    expect(screen.getByRole('button', { name: 'devices.tryx.font' })).toHaveTextContent('devices.tryx.fontRegular');
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' }))
      .toHaveTextContent('devices.tryx.deviceCpu');
    expect(screen.getByRole('button', { name: 'devices.tryx.overlaySensorAria:{"n":1}' }))
      .toHaveTextContent('Package (Temperature)');
    expect(screen.getByRole('switch', { name: 'devices.tryx.docked' })).toHaveAttribute('aria-checked', 'true');
  });

  it('renders the preview canvas with a draggable stat showing the live sensor value + label', async () => {
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    expect(drag).toBeInTheDocument();
    expect(drag).toHaveTextContent('45.0°C');
    expect(drag).toHaveTextContent('CPU Package');
    expect(drag.style.left).toBe('4%');
    expect(drag.style.top).toBe('38%');
  });

  it('does not render a drag handle for a disabled overlay slot', async () => {
    await renderPage();
    expect(screen.getAllByRole('button', { name: /overlayDragAria/ })).toHaveLength(1);
  });

  it('debounces a font change into a single setTryxOverlay call with the full payload', async () => {
    await renderPage();
    const fontSelect = screen.getByRole('button', { name: 'devices.tryx.font' });
    fireEvent.click(fontSelect);
    const boldOption = screen.getByRole('option', { name: 'devices.tryx.fontBold' });
    fireEvent.click(boldOption);

    expect(mockSetTryxOverlay).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    expect(mockSetTryxOverlay).toHaveBeenCalledWith({
      items: [{ sensorId: 'cpu-temp', device: 'cpu', label: 'CPU Package', x: 0.04, y: 0.38 }],
      font: 'roboto-bold',
      size: 100,
      color: '#ffffff',
      align: 'left',
      docked: true,
    });
  });

  it('flushes a still-pending debounced push immediately on unmount instead of dropping it', async () => {
    const { unmount } = await renderPage();
    const fontSelect = screen.getByRole('button', { name: 'devices.tryx.font' });
    fireEvent.click(fontSelect);
    const boldOption = screen.getByRole('option', { name: 'devices.tryx.fontBold' });
    fireEvent.click(boldOption);

    expect(mockSetTryxOverlay).not.toHaveBeenCalled();
    unmount();

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    expect(mockSetTryxOverlay).toHaveBeenCalledWith({
      items: [{ sensorId: 'cpu-temp', device: 'cpu', label: 'CPU Package', x: 0.04, y: 0.38 }],
      font: 'roboto-bold',
      size: 100,
      color: '#ffffff',
      align: 'left',
      docked: true,
    });
  });

  it('coalesces a rapid drag into a single debounced push, clearing docked', async () => {
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    mockCanvasRect(drag);

    fireEvent.pointerDown(drag, { clientX: 8, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(drag, { clientX: 28, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(drag, { clientX: 48, clientY: 12, pointerId: 1 });
    fireEvent.pointerUp(drag, { clientX: 48, clientY: 12, pointerId: 1 });

    expect(mockSetTryxOverlay).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    // Dragged 40px right on a 200px-wide canvas = +0.2 normalized, from 0.04.
    expect(call.items[0].x).toBeCloseTo(0.24, 5);
    expect(call.items[0].y).toBeCloseTo(0.38, 5);
    expect(call.docked).toBe(false);
  });

  it('nudges position by arrow key, pushes debounced, and clears docked', async () => {
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    fireEvent.keyDown(drag, { key: 'ArrowRight' });
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.items[0].x).toBeCloseTo(0.05, 5);
    expect(call.items[0].y).toBeCloseTo(0.38, 5);
    expect(call.docked).toBe(false);
  });

  it('changing align while docked re-anchors the enabled item, keeping docked on', async () => {
    await renderPage();
    const rightChip = screen.getByRole('radio', { name: 'devices.tryx.alignRight' });
    fireEvent.click(rightChip);
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.align).toBe('right');
    expect(call.docked).toBe(true);
    expect(call.items[0].x).toBeCloseTo(0.96, 5);
    expect(call.items[0].y).toBeCloseTo(0.38, 5);
  });

  it('re-enabling docked snaps a dragged item back to the align-derived anchor', async () => {
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    mockCanvasRect(drag);
    fireEvent.pointerDown(drag, { clientX: 8, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(drag, { clientX: 108, clientY: 62, pointerId: 1 });
    fireEvent.pointerUp(drag, { clientX: 108, clientY: 62, pointerId: 1 });
    await act(async () => { vi.advanceTimersByTime(150); });
    mockSetTryxOverlay.mockClear();

    const dockedToggle = screen.getByRole('switch', { name: 'devices.tryx.docked' });
    expect(dockedToggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(dockedToggle);
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.docked).toBe(true);
    expect(call.items[0].x).toBeCloseTo(0.04, 5);
    expect(call.items[0].y).toBeCloseTo(0.38, 5);
  });

  it('picking a different device group resets the sensor to the first of that group', async () => {
    await renderPage();
    const deviceSelect = screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' });
    fireEvent.click(deviceSelect);
    const gpuOption = screen.getByRole('option', { name: 'devices.tryx.deviceGpu' });
    fireEvent.click(gpuOption);
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.items[0]).toEqual({ sensorId: 'gpu-load', device: 'gpu', label: 'GPU Core', x: 0.04, y: 0.38 });
  });

  it('disables a device group with no live sensors in the picker', async () => {
    await renderPage();
    const deviceSelect = screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' });
    fireEvent.click(deviceSelect);
    // mockSensors.memory is empty, so the group can't be picked.
    expect(screen.getByRole('option', { name: 'devices.tryx.deviceMemory' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('never disables fps in the picker - the static template covers a not-yet-running game', async () => {
    await renderPage();
    const deviceSelect = screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' });
    fireEvent.click(deviceSelect);
    expect(screen.getByRole('option', { name: 'devices.tryx.deviceFps' })).not.toHaveAttribute('aria-disabled');
  });

  it('picking fps as the device group resets the sensor to FPS (fps/current)', async () => {
    await renderPage();
    const deviceSelect = screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' });
    fireEvent.click(deviceSelect);
    const fpsOption = screen.getByRole('option', { name: 'devices.tryx.deviceFps' });
    fireEvent.click(fpsOption);
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.items[0]).toEqual({ sensorId: 'fps/current', device: 'fps', label: 'FPS', x: 0.04, y: 0.38 });
  });

  it('picking the Date & Time group seeds the time item, and the date sensor can be chosen', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'devices.tryx.overlayDeviceAria:{"n":1}' }));
    fireEvent.click(screen.getByRole('option', { name: 'devices.tryx.deviceClock' }));
    await act(async () => { vi.advanceTimersByTime(150); });
    expect(mockSetTryxOverlay.mock.calls[0][0].items[0]).toEqual({ sensorId: 'time', device: 'clock', label: '', x: 0.04, y: 0.38 });

    fireEvent.click(screen.getByRole('button', { name: 'devices.tryx.overlaySensorAria:{"n":1}' }));
    fireEvent.click(screen.getByRole('option', { name: 'devices.tryx.clockDate' }));
    await act(async () => { vi.advanceTimersByTime(150); });
    expect(mockSetTryxOverlay.mock.calls[1][0].items[0]).toEqual({ sensorId: 'date', device: 'clock', label: '', x: 0.04, y: 0.38 });
  });

  it('enabling a never-configured slot auto-picks its default device\'s first sensor', async () => {
    await renderPage();
    const secondToggle = screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":2}' });
    fireEvent.click(secondToggle);
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockSetTryxOverlay).toHaveBeenCalledTimes(1);
    const call = mockSetTryxOverlay.mock.calls[0][0];
    expect(call.items).toHaveLength(2);
    expect(call.items[1].sensorId).toBe('summary/cpu-temp');
    expect(call.items[1].device).toBe('quick');
    expect(call.items[1].label).toBe('CPU Temperature');
    expect(call.items[1].x).toBeCloseTo(0.04);
    expect(call.items[1].y).toBeCloseTo(0.50);
  });

  it('falls back to the neutral background when no wallpaper is active', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      state: { ...defaultStatus.state, currentMedia: '' },
    });
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    const canvas = drag.parentElement as HTMLElement;
    expect(canvas.style.backgroundImage).toBe('');
  });

  it('shows the drag legend under the canvas while a stat is enabled', async () => {
    await renderPage();
    expect(screen.getByText('devices.tryx.overlayDragHint')).toBeInTheDocument();
  });

  it('hides the drag legend once no stat is enabled', async () => {
    await renderPage();
    const firstToggle = screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":1}' });
    fireEvent.click(firstToggle);
    await act(async () => { vi.advanceTimersByTime(150); });
    expect(screen.queryByText('devices.tryx.overlayDragHint')).not.toBeInTheDocument();
  });
});

describe('TryxDevicePage - media tab storage indicator', () => {
  async function openMediaTab() {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
  }

  it('shows the storage indicator even before any media is uploaded', async () => {
    await openMediaTab();
    expect(screen.getByText(/devices\.tryx\.storageFree/)).toBeInTheDocument();
  });

  it('shows the remaining-capacity percent and fills the bar by the used portion', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      mediaFileCount: 8,
      mediaUsedBytes: 50305560,
    });
    await openMediaTab();
    expect(screen.getByText('devices.tryx.storageFree:{"percent":"97.7%"}')).toBeInTheDocument();
  });
});

describe('TryxDevicePage - custom media slideshow', () => {
  async function openMediaTab() {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
  }

  it('shows only the enable toggle, off, on a status that predates the slideshow', async () => {
    await openMediaTab();
    const toggle = screen.getByRole('switch', { name: 'devices.tryx.slideshow' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('slideshow.interval')).not.toBeInTheDocument();
    expect(screen.queryByText('slideshow.shuffle')).not.toBeInTheDocument();
  });

  it('reveals interval, shuffle and finish-videos from the reported settings once enabled', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      slideshow: { enabled: true, intervalSec: 60, shuffle: true, finishVideos: false },
    });
    await openMediaTab();
    expect(screen.getByRole('switch', { name: 'devices.tryx.slideshow' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'slideshow.interval' })).toHaveTextContent('slideshow.minutes.one:{"count":1}');
    expect(screen.getByRole('switch', { name: 'slideshow.shuffle' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'slideshow.finishVideos' })).toHaveAttribute('aria-checked', 'false');
  });

  it('enabling posts the full settings block with the defaults and reveals the controls optimistically', async () => {
    await openMediaTab();
    fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.slideshow' }));

    expect(mockSetTryxSlideshow).toHaveBeenCalledWith({ enabled: true, intervalSec: 10, shuffle: false, finishVideos: true });
    expect(screen.getByRole('button', { name: 'slideshow.interval' })).toHaveTextContent('slideshow.seconds.other:{"count":10}');
  });

  it('an interval pick posts the merged block, keeping the other fields', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      slideshow: { enabled: true, intervalSec: 10, shuffle: true, finishVideos: true },
    });
    await openMediaTab();
    fireEvent.click(screen.getByRole('button', { name: 'slideshow.interval' }));
    fireEvent.click(screen.getByRole('option', { name: 'slideshow.minutes.other:{"count":5}' }));

    expect(mockSetTryxSlideshow).toHaveBeenCalledWith({ enabled: true, intervalSec: 300, shuffle: true, finishVideos: true });
  });

  it('shuffle and finish-videos toggles each post the merged block', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      slideshow: { enabled: true, intervalSec: 30, shuffle: false, finishVideos: true },
    });
    await openMediaTab();
    fireEvent.click(screen.getByRole('switch', { name: 'slideshow.shuffle' }));
    expect(mockSetTryxSlideshow).toHaveBeenLastCalledWith({ enabled: true, intervalSec: 30, shuffle: true, finishVideos: true });

    fireEvent.click(screen.getByRole('switch', { name: 'slideshow.finishVideos' }));
    expect(mockSetTryxSlideshow).toHaveBeenLastCalledWith({ enabled: true, intervalSec: 30, shuffle: true, finishVideos: false });
  });

  it('rolls the optimistic edit back when the service rejects it', async () => {
    mockSetTryxSlideshow.mockResolvedValue(false);
    await openMediaTab();
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.slideshow' }));
    });

    expect(screen.getByRole('switch', { name: 'devices.tryx.slideshow' })).toHaveAttribute('aria-checked', 'false');
  });
});

describe('TryxDevicePage - custom upload', () => {
  it('keeps the cropper open and busy until the upload finishes', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let finishUpload: (name: string | null) => void = () => {};
    mockUploadTryxMedia.mockReturnValue(new Promise<string | null>(resolve => { finishUpload = resolve; }));
    const { container } = await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] } });

    fireEvent.click(screen.getByText('crop-confirm'));
    await act(async () => {});

    expect(mockUploadTryxMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-busy', 'true');

    await act(async () => { finishUpload('new.mp4.h264_2240x1080'); });

    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
  });

  it('shows the failure when the service rejects a full-screen upload', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mockUploadTryxMedia.mockResolvedValue(null);
    const { container } = await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    expect(screen.queryByText('devices.tryx.uploadFailed')).not.toBeInTheDocument();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] } });

    await act(async () => { fireEvent.click(screen.getByText('crop-confirm')); });

    expect(screen.getByText('devices.tryx.uploadFailed')).toBeInTheDocument();
    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
  });
});

describe('TryxDevicePage - Klipy', () => {
  it('uploads a staged pick from the cropper and releases the stage', async () => {
    mockStageKlipy.mockResolvedValue({ stageId: 'st1', mediaKind: 'video' });
    mockCancelMediaStage.mockResolvedValue(undefined);
    mockUploadTryxMedia.mockResolvedValue('cat.mp4.h264_2240x1080');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => new Blob(['mp4'], { type: 'video/mp4' }) } as Response);
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));

    fireEvent.click(screen.getByRole('button', { name: 'lighting.controls.klipyBrowse' }));
    await act(async () => { fireEvent.click(screen.getByText('klipy-pick')); });
    expect(mockStageKlipy).toHaveBeenCalledWith('cat');

    await act(async () => { fireEvent.click(screen.getByText('crop-confirm')); });

    expect(fetchSpy).toHaveBeenCalledWith('http://svc/media/stage/st1/raw');
    const uploaded = mockUploadTryxMedia.mock.calls[0][0] as File;
    expect(uploaded.name).toBe('cat.mp4');
    expect(mockCancelMediaStage).toHaveBeenCalledWith('st1');
    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
    fetchSpy.mockRestore();
  });

  it('keeps the picker open with the reason when Klipy refuses the pick', async () => {
    mockStageKlipy.mockResolvedValue({ stageId: null, error: true });
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));

    fireEvent.click(screen.getByRole('button', { name: 'lighting.controls.klipyBrowse' }));
    await act(async () => { fireEvent.click(screen.getByText('klipy-pick')); });

    expect(screen.getByText('klipy-pick')).toBeInTheDocument();
    expect(screen.getByText('lighting.controls.klipyPickFailed')).toBeInTheDocument();
    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
  });
});

describe('TryxDevicePage - after an upload', () => {
  it('selects the new clip and plays it in the preview', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mockUploadTryxMedia.mockResolvedValue('new.mp4.h264_2240x1080');
    const { container } = await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    mockGetTryxMedia.mockResolvedValue([{ name: 'new.mp4.h264_2240x1080', durationSec: 8 }]);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] } });

    await act(async () => { fireEvent.click(screen.getByText('crop-confirm')); });

    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video!.getAttribute('src')).toBe('http://svc/tryx/media/file?name=new.mp4.h264_2240x1080');
  });

  it('falls back to the thumbnail when the clip cannot load', async () => {
    mockGetTryxStatus.mockResolvedValue({
      ...defaultStatus,
      state: { ...defaultStatus.state, currentMedia: 'old.mp4.h264_2240x1080', currentMediaIsCustom: true },
    });
    mockGetTryxMedia.mockResolvedValue([{ name: 'old.mp4.h264_2240x1080', durationSec: 8 }]);
    const { container } = await renderPage();

    const video = container.querySelector('video')!;
    expect(video).not.toBeNull();
    await act(async () => { fireEvent.error(video); });

    expect(container.querySelector('video')).toBeNull();
  });
});

describe('TryxDevicePage - screen rotation', () => {
  it('posts the chosen rotation and shows it immediately', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'devices.tryx.rotation' }));
    fireEvent.click(screen.getByRole('option', { name: 'devices.tryx.rotation90' }));
    await act(async () => {});

    expect(mockSetTryxRotation).toHaveBeenCalledWith(90);
    expect(screen.getByRole('button', { name: 'devices.tryx.rotation' })).toHaveTextContent('devices.tryx.rotation90');
  });

  it('keeps the landscape canvas and an unturned media layer at 0 degrees', async () => {
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    const canvas = drag.parentElement as HTMLElement;
    const media = canvas.firstElementChild as HTMLElement;

    expect(canvas.className).not.toContain('previewCanvasPortrait');
    expect(media.style.transform).toBe('');
  });

  it.each([
    [90, true, 'rotate(-90deg)'],
    [180, false, 'rotate(180deg)'],
    [270, true, 'rotate(90deg)'],
  ])('renders a %i degree screen as the viewer sees it', async (degrees, portrait, turn) => {
    mockGetTryxStatus.mockResolvedValue({ ...defaultStatus, state: { ...defaultStatus.state, rotation: degrees } });
    await renderPage();
    const drag = screen.getByRole('button', { name: 'devices.tryx.overlayDragAria:{"stat":"CPU Package"}' });
    const canvas = drag.parentElement as HTMLElement;
    const media = canvas.firstElementChild as HTMLElement;

    expect(canvas.className.includes('previewCanvasPortrait')).toBe(portrait);
    expect(media.style.transform).toContain(turn);
  });
});


const OVERLAY_DEBOUNCE_FOR_TEST = 200;

describe('TryxDevicePage - screen splitting', () => {
  const statItem = { sensorId: 'cpu-temp', device: 'cpu', label: 'CPU Package', x: 0.04, y: 0.38 };
  const overlayOf = (items: object[]) => ({ items, font: 'roboto-regular', size: 100, color: '#ffffff', align: 'left', docked: true });
  const area = { overlay: overlayOf([statItem]), cpuBadge: false, gpuBadge: false };
  const splitStatus = (enabled: boolean) => ({
    ...defaultStatus,
    split: {
      enabled,
      leftMedia: '',
      rightMedia: '',
      left: area,
      right: { ...area, overlay: overlayOf([]) },
    },
  });
  // The halves are pointer-only (aria-hidden), so they are found by their data attribute.
  const tile = (which: 'Left' | 'Right') => document.querySelector(`[data-split-area="${which.toLowerCase()}"]`) as HTMLElement;
  const selectedTile = (which: 'Left' | 'Right') => tile(which).className.includes('splitPreviewAreaSelected');

  const openMedia = () => fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));

  beforeEach(() => {
    vi.mocked(tryxApi.setTryxSplitMode).mockResolvedValue(true);
    vi.mocked(tryxApi.setTryxSplitOverlay).mockResolvedValue(true);
    vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue([]);
  });

  it('keeps the Screen mode switch in the tab row on both tabs', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();
    const tabRow = screen.getByTestId('view-header-tab-row');
    expect(within(tabRow).getByRole('radio', { name: 'devices.tryx.splitModeSplit' })).toBeChecked();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    expect(within(tabRow).getByRole('radio', { name: 'devices.tryx.splitModeFull' })).toBeInTheDocument();
  });

  it('shows no mode control on a service without split', async () => {
    await renderPage();
    expect(screen.queryByRole('radio', { name: 'devices.tryx.splitModeSplit' })).toBeNull();
  });

  it('switching to Split posts the mode and swaps the overlay editor for the area editor on the same tabs', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(false));
    vi.mocked(tryxApi.setTryxSplitMode).mockImplementation(async () => {
      mockGetTryxStatus.mockResolvedValue(splitStatus(true));
      return true;
    });
    await renderPage();
    expect(screen.getByText('devices.tryx.overlaySection')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' })).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.splitModeSplit' })); });

    expect(tryxApi.setTryxSplitMode).toHaveBeenCalledWith(true);
    expect(screen.queryByText('devices.tryx.overlaySection')).toBeNull();
    expect(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.tryx.splitAreaLeft' })).toBeChecked();
    expect(selectedTile('Left')).toBe(true);
    expect(selectedTile('Right')).toBe(false);
  });

  it('shows one area\'s overlay editor at a time and keeps the tiles and the Left/Right switch in sync', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();
    expect(screen.getAllByRole('button', { name: /overlaySensorAria/ })).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'devices.tryx.overlaySensorAria:{"n":1}' })).toHaveTextContent('Package (Temperature)');
    expect(screen.getByRole('radio', { name: 'devices.tryx.splitAreaLeft' })).toBeChecked();

    fireEvent.pointerDown(tile('Right'));

    expect(selectedTile('Right')).toBe(true);
    expect(screen.getByRole('radio', { name: 'devices.tryx.splitAreaRight' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'devices.tryx.overlaySensorAria:{"n":1}' })).not.toHaveTextContent('Package (Temperature)');

    fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.splitAreaLeft' }));
    expect(selectedTile('Left')).toBe(true);
  });

  it('an overlay edit posts only the selected area', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();
    fireEvent.pointerDown(tile('Right'));

    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":1}' })); });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    expect(tryxApi.setTryxSplitOverlay).toHaveBeenCalledTimes(1);
    const [areaArg, body] = vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls[0];
    expect(areaArg).toBe('right');
    expect(body.overlay?.items).toHaveLength(1);
  });

  describe('stat rows keep their slots', () => {
    const row = (n: number) => screen.getByRole('switch', { name: `devices.tryx.overlayLineAria:{"n":${n}}` });
    const withLeft = (items: object[]) => {
      const base = splitStatus(true);
      mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, left: { ...area, overlay: overlayOf(items) } } });
    };

    it('turning off a non-last stat leaves the next stat in its own row', async () => {
      withLeft([statItem, { ...statItem, y: 0.62 }]);
      await renderPage();
      expect(row(1)).toBeChecked();
      expect(row(2)).toBeChecked();

      await act(async () => { fireEvent.click(row(1)); });
      await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

      expect(row(1)).not.toBeChecked();
      expect(row(2)).toBeChecked();
      expect(screen.getByRole('button', { name: 'devices.tryx.overlaySensorAria:{"n":2}' })).toHaveTextContent('Package (Temperature)');
      expect(vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls[0][1].overlay?.items).toHaveLength(1);
    });

    it('turning on stat 4 alone lights only row 4', async () => {
      withLeft([statItem]);
      await renderPage();

      await act(async () => { fireEvent.click(row(4)); });
      await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

      expect(row(1)).toBeChecked();
      expect(row(2)).not.toBeChecked();
      expect(row(3)).not.toBeChecked();
      expect(row(4)).toBeChecked();
    });

    it('a stat slot with no sensor stays on after another row changes', async () => {
      withLeft([statItem, { sensorId: '', device: 'storage', label: '', x: 0.04, y: 0.62 }]);
      await renderPage();
      expect(row(2)).toBeChecked();

      await act(async () => { fireEvent.click(row(1)); });
      await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

      expect(row(1)).not.toBeChecked();
      expect(row(2)).toBeChecked();
    });
  });

  it('keeps both areas\' edits when they come within the debounce window', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();

    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":2}' })); });
    fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.splitAreaRight' }));
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":1}' })); });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    const posted = vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls.map(c => c[0]).sort();
    expect(posted).toEqual(['left', 'right']);
  });

  it('flushes both areas\' pending edits when the page unmounts', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    const view = await renderPage();

    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":2}' })); });
    fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.splitAreaRight' }));
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.overlayLineAria:{"n":1}' })); });
    view.unmount();

    const posted = vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls.map(c => c[0]).sort();
    expect(posted).toEqual(['left', 'right']);
  });

  it('hides the overlay editor for an area the service sends no overlay for, keeping the badges', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, left: { cpuBadge: false, gpuBadge: false } } });
    await renderPage();
    expect(screen.queryByRole('switch', { name: /overlayLineAria/ })).toBeNull();
    expect(screen.getByRole('switch', { name: 'devices.tryx.splitCpuBadge' })).toBeInTheDocument();
  });

  it('turns each half\'s clip thumbnail back on a 180 degree screen', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({
      ...base,
      state: { ...base.state, rotation: 180 },
      split: { ...base.split, leftMedia: 'a.h264_1120x1080' },
    });
    vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue([{ name: 'a.h264_1120x1080', thumb: 'http://svc/a.jpg', durationSec: 1, area: 'left' }]);
    await renderPage();
    await act(async () => { vi.advanceTimersByTime(10); });

    const layer = tile('Left').querySelector('[class*="splitPreviewMedia"]') as HTMLElement;
    expect(layer.style.transform).toBe('rotate(180deg)');
  });

  it('draws each half\'s own stats and badges in the preview', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({
      ...base,
      split: { ...base.split, right: { ...area, overlay: { ...overlayOf([statItem]), align: 'right' }, gpuBadge: true, badgeSize: 'large' } },
    });
    await renderPage();

    const left = within(tile('Left'));
    expect(left.getByText('CPU Package')).toBeInTheDocument();
    expect(left.queryByText('GPU')).toBeNull();
    const right = within(tile('Right'));
    expect(right.getByText('CPU Package').closest('[class*="previewStat"]')).toHaveStyle({ left: '96%' });
    expect(right.getByText('GPU')).toBeInTheDocument();
    expect(right.queryByText('CPU')).toBeNull();
  });

  it('drags a stat inside its half only, clamped to that half, and clears docked', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();
    const stat = within(tile('Left')).getByText('CPU Package').closest('[class*="previewStat"]') as HTMLElement;
    vi.spyOn(tile('Left'), 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
    });

    fireEvent.pointerDown(stat, { clientX: 8, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(stat, { clientX: 48, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(stat, { clientX: 5000, clientY: -400, pointerId: 1 });
    fireEvent.pointerUp(stat, { clientX: 5000, clientY: -400, pointerId: 1 });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    expect(tryxApi.setTryxSplitOverlay).toHaveBeenCalledTimes(1);
    const [areaArg, body] = vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls[0];
    expect(areaArg).toBe('left');
    expect(body.overlay?.items[0].x).toBe(1);
    expect(body.overlay?.items[0].y).toBe(0);
    expect(body.overlay?.docked).toBe(false);
  });

  it('dragging a stat in the other half selects it and still drags', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, right: area } });
    await renderPage();
    const stat = within(tile('Right')).getByText('CPU Package').closest('[class*="previewStat"]') as HTMLElement;
    vi.spyOn(tile('Right'), 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
    });

    fireEvent.pointerDown(stat, { clientX: 8, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(stat, { clientX: 48, clientY: 12, pointerId: 1 });
    fireEvent.pointerUp(stat, { clientX: 48, clientY: 12, pointerId: 1 });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    expect(selectedTile('Right')).toBe(true);
    const [areaArg, body] = vi.mocked(tryxApi.setTryxSplitOverlay).mock.calls[0];
    expect(areaArg).toBe('right');
    expect(body.overlay?.items[0].x).toBeCloseTo(0.24, 5);
  });

  it('shows the waiting notice only while an area has no clip', async () => {
    mockGetTryxStatus.mockResolvedValue({ ...splitStatus(true), split: { ...splitStatus(true).split, waitingForClips: true } });
    await renderPage();
    expect(screen.getByText('devices.tryx.splitWaitingForClips')).toBeInTheDocument();
  });

  it('hides the waiting notice when both areas have clips', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    await renderPage();
    expect(screen.queryByText('devices.tryx.splitWaitingForClips')).toBeNull();
  });

  it('shows Badge size only for the selected area with a badge on, and a pick posts it', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, left: { ...area, cpuBadge: true, badgeSize: 'normal' } } });
    await renderPage();
    expect(screen.getAllByRole('radiogroup', { name: 'devices.tryx.splitBadgeSize' })).toHaveLength(1);

    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.splitBadgeSizeLarge' })); });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    expect(tryxApi.setTryxSplitOverlay).toHaveBeenCalledWith('left', { ...area, cpuBadge: true, badgeSize: 'large' });
    fireEvent.pointerDown(tile('Right'));
    expect(screen.queryByRole('radiogroup', { name: 'devices.tryx.splitBadgeSize' })).toBeNull();
  });

  it('an overlay edit keeps the area\'s badgeSize', async () => {
    const base = splitStatus(true);
    const left = { ...area, gpuBadge: true, badgeSize: 'large' };
    mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, left } });
    await renderPage();

    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.alignRight' })); });
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });

    expect(tryxApi.setTryxSplitOverlay).toHaveBeenCalledWith('left', expect.objectContaining({ gpuBadge: true, badgeSize: 'large' }));
  });

  it('a split edit the service never reports drops back after two polls, counted from the acknowledgement', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    let release: (ok: boolean) => void = () => {};
    vi.mocked(tryxApi.setTryxSplitOverlay).mockImplementation(() => new Promise<boolean>(resolve => { release = resolve; }));
    await renderPage();

    fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.alignRight' }));
    await act(async () => { vi.advanceTimersByTime(OVERLAY_DEBOUNCE_FOR_TEST); });
    // A slow POST outlasts the two-poll window without flickering back.
    await act(async () => { vi.advanceTimersByTime(TRYX_STATUS_POLL_MS * 3); });
    expect(screen.getByRole('radio', { name: 'devices.tryx.alignRight' })).toBeChecked();

    await act(async () => { release(true); });
    await act(async () => { vi.advanceTimersByTime(TRYX_STATUS_POLL_MS * 2 + 100); });
    expect(screen.getByRole('radio', { name: 'devices.tryx.alignLeft' })).toBeChecked();
  });

  it('deletes a clip from the split gallery through the confirm dialog', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue([{ name: 'a.h264_1120x1080', label: 'Alpha', durationSec: 1, area: 'left' }]);
    vi.mocked(tryxApi.deleteTryxMedia).mockResolvedValue(true);
    await renderPage();
    openMedia();
    await act(async () => { vi.advanceTimersByTime(10); });

    fireEvent.click(screen.getByRole('button', { name: 'devices.tryx.deleteMediaAria' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.delete' })); });

    expect(tryxApi.deleteTryxMedia).toHaveBeenCalledWith('a.h264_1120x1080');
  });

  it('a swap moves the gallery tags at once and refetches the lists', async () => {
    mockGetTryxStatus.mockResolvedValue(splitStatus(true));
    const items = [
      { name: 'a.h264_1120x1080', label: 'Alpha', durationSec: 1, area: 'left' as const },
      { name: 'b.h264_1120x1080', label: 'Beta', durationSec: 1, area: 'right' as const },
    ];
    vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue(items);
    vi.mocked(tryxApi.swapTryxSplit).mockResolvedValue(true);
    await renderPage();
    openMedia();
    await act(async () => { vi.advanceTimersByTime(10); });
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    const before = vi.mocked(tryxApi.getTryxSplitMedia).mock.calls.length;

    vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue([{ ...items[0], area: 'right' }, { ...items[1], area: 'left' }]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'devices.tryx.splitSwap' })); });

    expect(tryxApi.swapTryxSplit).toHaveBeenCalled();
    expect(vi.mocked(tryxApi.getTryxSplitMedia).mock.calls.length).toBeGreaterThan(before);
    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.getByText('Beta')).toBeInTheDocument();
  });

  it('hides Badge size when the service does not report it', async () => {
    const base = splitStatus(true);
    mockGetTryxStatus.mockResolvedValue({ ...base, split: { ...base.split, left: { ...area, cpuBadge: true } } });
    await renderPage();
    expect(screen.queryByRole('radiogroup', { name: 'devices.tryx.splitBadgeSize' })).toBeNull();
  });

  describe('slideshow and gallery', () => {
    const show = { enabled: false, intervalSec: 10, shuffle: false, finishVideos: true, paused: false };
    const withShow = (paused = false) => {
      const base = splitStatus(true);
      return { ...base, split: { ...base.split, left: { ...area, slideshow: { ...show, paused } }, right: { ...area, sensors: [], slideshow: { ...show, paused } } } };
    };

    beforeEach(() => {
      vi.mocked(tryxApi.setTryxSplitSlideshow).mockResolvedValue(true);
    });

    it('hides the slideshow controls when the service reports none', async () => {
      mockGetTryxStatus.mockResolvedValue(splitStatus(true));
      await renderPage();
      expect(screen.queryByText('devices.tryx.slideshow')).toBeNull();
    });

    it('a toggle posts the selected area\'s slideshow and the override settles on the polled status', async () => {
      mockGetTryxStatus.mockResolvedValue(withShow());
      await renderPage();
    openMedia();
      fireEvent.pointerDown(tile('Right'));

      await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'devices.tryx.slideshow' })); });

      expect(tryxApi.setTryxSplitSlideshow).toHaveBeenCalledWith('right', { enabled: true, intervalSec: 10, shuffle: false, finishVideos: true, paused: false });
      // The service echoes it back with a different paused flag than the edit carried.
      const echoed = withShow(true);
      const withRight = (slideshow: object) => ({ ...echoed, split: { ...echoed.split, right: { ...echoed.split.right, slideshow } } });
      mockGetTryxStatus.mockResolvedValue(withRight({ ...show, enabled: true, paused: true }));
      await act(async () => { vi.advanceTimersByTime(TRYX_STATUS_POLL_MS + 100); });
      expect(screen.getByText('devices.tryx.splitSlideshowPausedHint')).toBeInTheDocument();
      // The match cleared the override, so a later change by another client shows at once, well before any timeout.
      mockGetTryxStatus.mockResolvedValue(withRight({ ...show, enabled: false, paused: false }));
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      expect(screen.getByRole('switch', { name: 'devices.tryx.slideshow' })).not.toBeChecked();
    });

    it('shows the split-specific hint while running', async () => {
      mockGetTryxStatus.mockResolvedValue(withShow());
      await renderPage();
    openMedia();
      expect(screen.getByText('devices.tryx.splitSlideshowHint')).toBeInTheDocument();
      expect(screen.queryByText('devices.tryx.slideshowHint')).toBeNull();
    });

    it('shows the paused hint for a paused area', async () => {
      mockGetTryxStatus.mockResolvedValue(withShow(true));
      await renderPage();
    openMedia();
      expect(screen.getByText('devices.tryx.splitSlideshowPausedHint')).toBeInTheDocument();
    });

    it('lists the selected area its own clips plus the untagged ones', async () => {
      mockGetTryxStatus.mockResolvedValue(splitStatus(true));
      vi.mocked(tryxApi.getTryxSplitMedia).mockResolvedValue([
        { name: 'a.h264_1120x1080', label: 'Alpha', durationSec: 1, area: 'left' },
        { name: 'b.h264_1120x1080', label: 'Beta', durationSec: 1, area: 'right' },
        { name: 'c.h264_1120x1080', label: 'Gamma', durationSec: 1 },
      ]);
      await renderPage();
    openMedia();
      await act(async () => { vi.advanceTimersByTime(10); });

      expect(screen.getByText('Alpha')).toBeInTheDocument();
      expect(screen.queryByText('Beta')).toBeNull();
      expect(screen.getByText('Gamma')).toBeInTheDocument();

      fireEvent.pointerDown(tile('Right'));
      expect(screen.queryByText('Alpha')).toBeNull();
      expect(screen.getByText('Beta')).toBeInTheDocument();
      expect(screen.getByText('Gamma')).toBeInTheDocument();
    });
  });
});

describe('TryxDevicePage - play mode', () => {
  const withMode = (playMode?: string) => ({ ...defaultStatus, playMode, slideshow: { enabled: false, intervalSec: 10, shuffle: false, finishVideos: true, paused: playMode !== 'single' } });

  it('posts the chosen mode and disables the slideshow toggle while not Single', async () => {
    mockGetTryxStatus.mockResolvedValue(withMode('loop'));
    vi.mocked(tryxApi.setTryxPlayMode).mockResolvedValue(true);
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.playModeLoop' })); });

    expect(tryxApi.setTryxPlayMode).toHaveBeenCalledWith('loop');
    expect(screen.getByRole('switch', { name: 'devices.tryx.slideshow' })).toBeDisabled();
    expect(screen.getByText('devices.tryx.playModeSlideshowHint')).toBeInTheDocument();
  });

  it('a rejected mode drops the override and refetches status', async () => {
    mockGetTryxStatus.mockResolvedValue(withMode('single'));
    vi.mocked(tryxApi.setTryxPlayMode).mockResolvedValue(false);
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    mockGetTryxStatus.mockClear();
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'devices.tryx.playModeLoop' })); });

    expect(mockGetTryxStatus).toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: 'devices.tryx.playModeSingle' })).toBeChecked();
  });

  it('shows no control on a service without play mode', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'devices.tryx.tabMedia' }));
    expect(screen.queryByRole('radio', { name: 'devices.tryx.playModeLoop' })).toBeNull();
  });
});
