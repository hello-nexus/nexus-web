import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AsusRyujinExtremeDevicePage } from './AsusRyujinExtremeDevicePage';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));

vi.mock('../../common/MediaCropper/MediaCropper', () => ({
  MediaCropper: ({ onConfirm, onCancel, aspect, src, fallbackSrc }: { onConfirm: (c: unknown) => void; onCancel: () => void; aspect: number; src: string; fallbackSrc?: string }) => (
    <div data-src={src} data-fallback={fallbackSrc ?? ''}>
      <button type="button" onClick={() => onConfirm({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 })}>{`cropper:${aspect.toFixed(3)}`}</button>
      <button type="button" onClick={onCancel}>cropper-cancel</button>
    </div>
  ),
}));

const mockStage = vi.fn();
const mockCancelStage = vi.fn();

vi.mock('../../../api/mediaLibrary', () => ({
  stageMedia: (file: File) => mockStage(file),
  cancelMediaStage: (id: string) => mockCancelStage(id),
  mediaStageRawUrl: (id: string) => `raw:${id}`,
  mediaStagePreviewUrl: (id: string) => `preview:${id}`,
  stagePreviewFor: (kind: string | undefined, raw: string, preview: string) =>
    kind === 'video' ? { src: raw, kind: 'video', fallbackSrc: preview } : { src: preview, kind: 'image', fallbackSrc: preview },
}));

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockUpload = vi.fn();
const mockCanUpload = vi.fn();
const mockPush = vi.fn();

vi.mock('../../common/Toast/Toast', () => ({
  useToast: () => ({ push: mockPush }),
}));

vi.mock('../../../api/asus-ryujin-extreme', () => ({
  getRyujinDisplay: () => mockGet(),
  setRyujinDisplay: (patch: unknown) => mockSet(patch),
  uploadRyujinMedia: (file: File, crop?: unknown) => (crop === undefined ? mockUpload(file) : mockUpload(file, crop)),
  canUploadRyujinMedia: () => mockCanUpload(),
  RYUJIN_MIN_BRIGHTNESS: 10,
  RYUJIN_MAX_BRIGHTNESS: 100,
  RYUJIN_NO_COOLER: 'noCooler',
}));

const base = {
  isConnected: true,
  brightness: 60,
  rotation: 0,
  sensorCount: 3,
  slots: ['cpu-temp', 'gpu-temp', 'pump-rpm'],
  availableSensors: ['cpu-temp', 'gpu-temp', 'liquid-temp', 'pump-rpm', 'fan-rpm'],
  screenMode: 'monitor',
  mediaName: '',
  mediaHeld: false,
  uploadState: 'idle',
  uploadSent: 0,
  uploadTotal: 0,
  uploadMessage: '',
  uploadReason: '',
};

async function mount(state = base) {
  mockGet.mockResolvedValue(state);
  await act(async () => {
    render(<AsusRyujinExtremeDevicePage />);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSet.mockResolvedValue(true);
  mockUpload.mockResolvedValue({ ok: true, msg: '' });
  mockCanUpload.mockReturnValue(true);
  mockStage.mockResolvedValue({ stageId: 's1', mediaKind: 'gif', error: false, msg: '' });
  mockCancelStage.mockResolvedValue(undefined);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('AsusRyujinExtremeDevicePage', () => {
  it('renders the stored brightness and rotation', async () => {
    await mount({ ...base, rotation: 90 });
    const slider = screen.getByRole('slider', { name: /brightnessAria/ });
    expect(slider).toHaveValue('60');
    expect(slider).toHaveAttribute('min', '10');
    expect(slider).toHaveAttribute('max', '100');
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"0"\}/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('a brightness commit sends only the brightness', async () => {
    await mount();
    const slider = screen.getByRole('slider', { name: /brightnessAria/ });
    await act(async () => {
      fireEvent.change(slider, { target: { value: '35' } });
      fireEvent.pointerUp(slider);
    });
    // The slider defers its commit one tick after release.
    await waitFor(() => expect(mockSet).toHaveBeenCalled());
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ brightness: 35 });
  });

  it('a rotation chip sends only the rotation and checks at once', async () => {
    await mount();
    mockGet.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ }));
    });
    expect(mockSet).toHaveBeenCalledWith({ rotation: 90 });
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('rolls the rotation back and toasts when the save is refused', async () => {
    await mount();
    mockSet.mockResolvedValue(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      title: 'devices.asus-ryujin-extreme.failedTitle',
      body: 'devices.asus-ryujin-extreme.failedBody',
    });
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"0"\}/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('disables the controls while the device is not connected', async () => {
    await mount({ ...base, isConnected: false });
    expect(screen.getByRole('slider', { name: /brightnessAria/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ })).toBeDisabled();
  });

  it('skips a poll while a write is in flight', async () => {
    await mount();
    let release: (v: boolean) => void = () => {};
    mockSet.mockReturnValue(new Promise<boolean>(r => { release = r; }));
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ }));
    });
    mockGet.mockClear();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(mockGet).not.toHaveBeenCalled();
    mockGet.mockResolvedValue({ ...base, rotation: 90 });
    await act(async () => { release(true); });
  });

  it('ignores polls during a drag and keeps the knob, then re-reads after the commit', async () => {
    await mount();
    const slider = screen.getByRole('slider', { name: /brightnessAria/ });
    await act(async () => { fireEvent.change(slider, { target: { value: '35' } }); });
    mockGet.mockClear();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(mockGet).not.toHaveBeenCalled();
    expect(slider).toHaveValue('35');
    await act(async () => { fireEvent.pointerUp(slider); });
    await waitFor(() => expect(mockSet).toHaveBeenCalledWith({ brightness: 35 }));
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
  });

  it('re-reads the stored brightness after a refused write', async () => {
    await mount();
    mockSet.mockResolvedValue(false);
    const slider = screen.getByRole('slider', { name: /brightnessAria/ });
    await act(async () => {
      fireEvent.change(slider, { target: { value: '35' } });
      fireEvent.pointerUp(slider);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('slider', { name: /brightnessAria/ })).toHaveValue('60'));
  });

  it('shows one picker per visible reading', async () => {
    await mount();
    expect(screen.getAllByRole('button', { name: /devices\.asus-ryujin-extreme\.reading:/ })).toHaveLength(3);
    expect(screen.getByRole('radio', { name: '3' })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows two pickers at a count of 2', async () => {
    await mount({ ...base, sensorCount: 2 });
    expect(screen.getAllByRole('button', { name: /devices\.asus-ryujin-extreme\.reading:/ })).toHaveLength(2);
    expect(screen.getByRole('radio', { name: '2' })).toHaveAttribute('aria-checked', 'true');
  });

  it('a readings chip sends only the sensor count', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: '2' })); });
    expect(mockSet).toHaveBeenCalledWith({ sensorCount: 2 });
    expect(mockSet).toHaveBeenCalledTimes(1);
  });

  it('picking a sensor sends all three slots with only that position changed', async () => {
    await mount();
    const pickers = screen.getAllByRole('button', { name: /devices\.asus-ryujin-extreme\.reading:/ });
    await act(async () => { fireEvent.click(pickers[1]); });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'devices.asus-ryujin-extreme.sensor.liquidTemp' }));
    });
    expect(mockSet).toHaveBeenCalledWith({ slots: ['cpu-temp', 'liquid-temp', 'pump-rpm'] });
  });

  it('skips a poll while a sensor write is in flight', async () => {
    await mount();
    let release: (v: boolean) => void = () => {};
    mockSet.mockReturnValue(new Promise<boolean>(r => { release = r; }));
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: '2' })); });
    mockGet.mockClear();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(mockGet).not.toHaveBeenCalled();
    await act(async () => { release(true); });
  });
  it('shows its own translated text when the pick is refused for lack of a cooler', async () => {
    mockUpload.mockResolvedValue({ ok: false, msg: 'noCooler' });
    await mount({ ...base, screenMode: 'image' });
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.gif')] } });
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ body: 'devices.asus-ryujin-extreme.uploadNoCooler' })));
  });

  it('a pick made for another cooler model shows its translated reason, not service text', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', uploadState: 'failed', uploadReason: 'wrongCooler', uploadMessage: 'english service text' });
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaReasonWrongCooler')).toBeInTheDocument();
    expect(screen.queryByText(/english service text/)).toBeNull();
  });

  it('a White Edition offers brightness and the stored GIF only, with the built-in animation as its other mode', async () => {
    await mount({ ...base, model: 'white', screenMode: 'default' });
    expect(screen.getByRole('slider', { name: /brightnessAria/ })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /rotationDegrees/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' })).toBeNull();
    expect(screen.queryByText(/devices.asus-ryujin-extreme.readings/)).toBeNull();
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeDefault' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeImage' })).toBeInTheDocument();
  });

  it('the slot note shows for a White Edition picture and not for an Extreme one', async () => {
    await mount({ ...base, model: 'white', screenMode: 'image', mediaName: 'a.gif' });
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaSlotNote')).toBeInTheDocument();
    cleanup();
    await mount({ ...base, model: 'extreme', screenMode: 'image', mediaName: 'a.gif' });
    expect(screen.queryByText('devices.asus-ryujin-extreme.mediaSlotNote')).toBeNull();
  });

  it('an Extreme keeps rotation and the hardware monitor choice', async () => {
    await mount({ ...base, model: 'extreme' });
    expect(screen.getByRole('radio', { name: /rotationDegrees:\{"n":"90"\}/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeDefault' })).toBeNull();
  });

  it('switching to the hardware monitor sends only the screen mode', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', mediaHeld: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeMonitor' }));
    });
    await waitFor(() => expect(mockSet).toHaveBeenCalledWith({ screenMode: 'monitor' }));
  });

  it('image mode shows the picked file and hides the reading choices', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', mediaHeld: true });
    expect(screen.getByText(/mediaStored:\{"name":"a.gif"\}/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.asus-ryujin-extreme.mediaReplace' })).toBeInTheDocument();
    expect(screen.queryByText('devices.asus-ryujin-extreme.readings')).not.toBeInTheDocument();
  });

  it('shows the upload progress while the cooler is being sent the file', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', uploadState: 'uploading', uploadSent: 5, uploadTotal: 20 });
    expect(screen.getByText(/mediaSending.*\(25%\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.asus-ryujin-extreme.mediaReplace' })).toBeDisabled();
  });

  it('picking a file uploads it and refetches the state', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', mediaHeld: true });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'b.gif', { type: 'image/gif' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledWith(file));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('a refused upload raises the failure toast', async () => {
    mockUpload.mockResolvedValue({ ok: false, msg: 'File too large' });
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'b.gif')] } });
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
  });

  it('a refused upload shows the service message in the toast', async () => {
    mockUpload.mockResolvedValue({ ok: false, msg: 'File too large' });
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'b.gif')] } });
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ body: 'File too large' })));
  });

  it('a failed upload shows the reason and not the waiting line', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', uploadState: 'failed', uploadMessage: 'no ack', uploadReason: 'failed' });
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaFailed')).toBeInTheDocument();
    expect(screen.getByText(/mediaDetail:\{"msg":"no ack"\}/)).toBeInTheDocument();
    expect(screen.queryByText(/mediaWaiting/)).not.toBeInTheDocument();
  });

  it('the picker is disabled with an explanation on a remote tunnel', async () => {
    mockCanUpload.mockReturnValue(false);
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', mediaHeld: true });
    expect(screen.getByRole('button', { name: 'devices.asus-ryujin-extreme.mediaReplace' })).toBeDisabled();
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaRemote')).toBeInTheDocument();
  });

  it('a control-off abort says it resumes by itself and does not ask to choose the file again', async () => {
    await mount({ ...base, screenMode: 'image', mediaName: 'a.gif', uploadState: 'failed', uploadReason: 'controlOff' });
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaReasonControlOff')).toBeInTheDocument();
    expect(screen.queryByText('devices.asus-ryujin-extreme.mediaFailed')).not.toBeInTheDocument();
  });

  it('choosing Image with nothing picked over the tunnel shows the remote note', async () => {
    mockCanUpload.mockReturnValue(false);
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'devices.asus-ryujin-extreme.screenModeImage' }));
    });
    expect(screen.getByText('devices.asus-ryujin-extreme.mediaRemote')).toBeInTheDocument();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('after a pick the controls stay locked until the service reports or the timeout passes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockGet.mockResolvedValue({ ...base, screenMode: 'image', mediaName: 'a.gif', mediaHeld: true, uploadState: 'done' });
      await act(async () => {
        render(<AsusRyujinExtremeDevicePage />);
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      // The service clears the earlier upload's state when it accepts a pick.
      mockGet.mockResolvedValue({ ...base, screenMode: 'image', mediaName: 'a.gif', uploadState: 'idle' });
      await act(async () => {
        fireEvent.change(input, { target: { files: [new File(['x'], 'a.gif')] } });
      });
      // Nothing new has been reported yet, so the picker stays locked.
      await waitFor(() => expect(screen.getByRole('button', { name: 'devices.asus-ryujin-extreme.mediaReplace' })).toBeDisabled());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31000);
      });
      expect(screen.getByRole('button', { name: 'devices.asus-ryujin-extreme.mediaReplace' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('crop before upload', () => {
    const screens = [
      { name: 'Extreme', width: 640, height: 480 },
      { name: 'White Edition', width: 320, height: 240 },
    ];

    it.each(screens)('opens the cropper at the $name screen aspect and uploads with the confirmed crop', async ({ width, height }) => {
      await mount({ ...base, screenWidth: width, screenHeight: height } as typeof base);
      const file = new File(['x'], 'b.gif', { type: 'image/gif' });
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
      });
      expect(mockUpload).not.toHaveBeenCalled();
      await act(async () => { fireEvent.click(await screen.findByText(`cropper:${(width / height).toFixed(3)}`)); });
      await waitFor(() => expect(mockUpload).toHaveBeenCalledWith(file, { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }));
      await waitFor(() => expect(screen.queryByText(/^cropper:/)).toBeNull());
    });

    it('cancelling the cropper uploads nothing', async () => {
      await mount({ ...base, screenWidth: 640, screenHeight: 480 } as typeof base);
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'b.gif')] } });
      });
      await act(async () => { fireEvent.click(await screen.findByText('cropper-cancel')); });
      expect(mockUpload).not.toHaveBeenCalled();
      expect(screen.queryByText(/^cropper:/)).toBeNull();
      expect(mockCancelStage).toHaveBeenCalledWith('s1');
    });

    it('cancels the stage when the page unmounts with the cropper open', async () => {
      mockGet.mockResolvedValue({ ...base, screenWidth: 640, screenHeight: 480 });
      let unmount = () => {};
      await act(async () => { unmount = render(<AsusRyujinExtremeDevicePage />).unmount; });
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.gif')] } });
      });
      await screen.findByText(/^cropper:/);
      unmount();
      expect(mockCancelStage).toHaveBeenCalledTimes(1);
      expect(mockCancelStage).toHaveBeenCalledWith('s1');
    });

    it('gives the cropper the staged still as the fallback for a file the browser cannot decode', async () => {
      await mount({ ...base, screenWidth: 640, screenHeight: 480 } as typeof base);
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.heic')] } });
      });
      const cropper = (await screen.findByText(/^cropper:/)).parentElement as HTMLElement;
      expect(cropper.dataset.fallback).toBe('preview:s1');
    });

    it('falls back to the local file when staging fails', async () => {
      mockStage.mockResolvedValue(null);
      await mount({ ...base, screenWidth: 640, screenHeight: 480 } as typeof base);
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.png')] } });
      });
      const cropper = (await screen.findByText(/^cropper:/)).parentElement as HTMLElement;
      expect(cropper.dataset.src).toBe('blob:x');
      expect(cropper.dataset.fallback).toBe('');
    });

    it('uploads without a crop when the service does not report the screen size', async () => {
      await mount();
      const file = new File(['x'], 'b.gif');
      await act(async () => {
        fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
      });
      await waitFor(() => expect(mockUpload).toHaveBeenCalledWith(file));
      expect(screen.queryByText(/^cropper:/)).toBeNull();
    });
  });
});
