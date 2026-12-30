import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchServiceBlob = vi.fn();
const mockPostServiceBytesWithStatus = vi.fn();
const mockSaveBlobToFile = vi.fn();

vi.mock('./service', () => ({
  fetchServiceBlob: (...args: unknown[]) => mockFetchServiceBlob(...args),
  postServiceBytesWithStatus: (...args: unknown[]) => mockPostServiceBytesWithStatus(...args),
}));

vi.mock('../lib/saveFile', () => ({
  saveBlobToFile: (...args: unknown[]) => mockSaveBlobToFile(...args),
}));

import { exportPresetFile, importDeckKeyPresetFile, importPresetFile, presetImportErrorKey } from './presetTransfer';

describe('presetTransfer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exportPresetFile downloads blob with sanitized .nexus-preset filename', async () => {
    const blob = new Blob([new Uint8Array([0x50, 0x4b])], { type: 'application/zip' });
    mockFetchServiceBlob.mockResolvedValue(blob);
    mockSaveBlobToFile.mockResolvedValue(true);

    const ok = await exportPresetFile('/panel/devices/d1/presets/p1/export', 'My / Cool: Preset');
    expect(ok).toBe(true);
    expect(mockFetchServiceBlob).toHaveBeenCalledWith('/panel/devices/d1/presets/p1/export');
    expect(mockSaveBlobToFile).toHaveBeenCalledWith(blob, expect.stringMatching(/\.nexus-preset$/));
  });

  it('exportPresetFile returns false when fetch fails', async () => {
    mockFetchServiceBlob.mockResolvedValue(null);
    expect(await exportPresetFile('/dashboard/presets/p1/export', 'Desk')).toBe(false);
    expect(mockSaveBlobToFile).not.toHaveBeenCalled();
  });

  it('importPresetFile returns ok with parsed body on 200', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'test.nexus-preset', { type: 'application/zip' });
    mockPostServiceBytesWithStatus.mockResolvedValue({
      status: 200,
      response: { json: () => Promise.resolve({ presets: [{ id: 'p1', name: 'Imported' }], activeId: 'p1' }) },
    });

    const result = await importPresetFile<{ presets: Array<{ id: string; name: string }>; activeId: string }>(
      '/dashboard/presets/import',
      file,
    );
    expect(result).toEqual({
      kind: 'ok',
      data: { presets: [{ id: 'p1', name: 'Imported' }], activeId: 'p1' },
    });
  });

  it.each([
    ['preset_unsupported_version', 'presets.transfer.error.unsupportedVersion'],
    ['preset_wrong_type', 'presets.transfer.error.wrongType'],
    ['preset_device_mismatch', 'presets.transfer.error.deviceMismatch'],
    ['preset_cap_reached', 'presets.transfer.error.capReached'],
    ['preset_invalid_file', 'presets.transfer.error.invalidFile'],
  ] as const)('importPresetFile maps %s to structured error code and i18n key', async (code, expectedKey) => {
    const file = new File([new Uint8Array([1, 2, 3])], 'bad.nexus-preset');
    mockPostServiceBytesWithStatus.mockResolvedValue({
      status: 400,
      response: { json: () => Promise.resolve({ error: true, msg: code }) },
    });

    const result = await importPresetFile('/cooling/presets/import', file);
    expect(result).toEqual({ kind: 'error', code });
    expect(presetImportErrorKey(code)).toBe(expectedKey);
  });

  it('importPresetFile falls back to preset_invalid_file on network or unknown errors', async () => {
    const file = new File([new Uint8Array([1])], 'bad.nexus-preset');
    mockPostServiceBytesWithStatus.mockResolvedValue({ status: 0, response: null });
    expect(await importPresetFile('/cooling/presets/import', file)).toEqual({
      kind: 'error',
      code: 'preset_invalid_file',
    });

    mockPostServiceBytesWithStatus.mockResolvedValue({
      status: 400,
      response: { json: () => Promise.resolve({ error: true, msg: 'unexpected_server_error' }) },
    });
    expect(await importPresetFile('/cooling/presets/import', file)).toEqual({
      kind: 'error',
      code: 'preset_invalid_file',
    });
  });
});

describe('importDeckKeyPresetFile', () => {
  const file = new File([new Uint8Array([1])], 'keys.nexus-preset');
  const refusal = { status: 403, response: { json: () => Promise.resolve({ error: true, msg: 'deck_action_requires_desktop', privileged: ['text'] }) } };

  it('sends both query parameters', async () => {
    mockPostServiceBytesWithStatus.mockResolvedValue({ status: 200, response: { json: () => Promise.resolve({}) } });
    await importDeckKeyPresetFile('/dashboard/presets/import', file, 'Preset 1', 'keep');
    expect(mockPostServiceBytesWithStatus.mock.calls.at(-1)?.[0]).toBe('/dashboard/presets/import?liveName=Preset%201&privileged=keep');
  });

  it('reports a refusal only for a send that asked', async () => {
    mockPostServiceBytesWithStatus.mockResolvedValue(refusal);
    expect(await importDeckKeyPresetFile('/dashboard/presets/import', file, undefined, 'ask')).toEqual({ kind: 'privileged', kinds: ['text'] });
    expect((await importDeckKeyPresetFile('/dashboard/presets/import', file)).kind).toBe('error');
    expect((await importDeckKeyPresetFile('/dashboard/presets/import', file, undefined, 'keep')).kind).toBe('error');
  });

  it('names a refused keep as desktop only', async () => {
    mockPostServiceBytesWithStatus.mockResolvedValue({ status: 403, response: { json: () => Promise.resolve({ error: true, msg: 'deck_action_requires_desktop' }) } });
    expect(await importDeckKeyPresetFile('/dashboard/presets/import', file, undefined, 'keep')).toEqual({ kind: 'error', code: 'deck_action_requires_desktop' });
    expect(presetImportErrorKey('deck_action_requires_desktop')).toBe('presets.transfer.error.desktopOnly');
  });
});
