import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postServiceMock = vi.fn();
vi.mock('../../api/service', () => ({
  postService: (...args: unknown[]) => postServiceMock(...args),
  fetchService: vi.fn(),
  deleteService: vi.fn(),
}));
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));

import { createAppDispatch } from '../appDispatch';
import { postWingmanWidgetError } from '../../api/wingmanWidgets';
import { getRenderCapture, setRenderCapture } from '../renderCapture';

describe('render capture', () => {
  beforeEach(() => { postServiceMock.mockReset().mockResolvedValue({ ok: true }); });
  afterEach(() => { setRenderCapture(null); });

  it('is unset by default', () => {
    expect(getRenderCapture()).toBeNull();
  });

  it('tags host action dispatch with the capture so the service keeps it off the hardware', async () => {
    setRenderCapture('cap1');
    await createAppDispatch({ appId: 'local.wingman.a', allowed: ['lighting.setColor'] })('lighting.setColor', { color: 'red' });
    expect(postServiceMock).toHaveBeenCalledWith('/apps-api/dispatch', { appId: 'local.wingman.a', action: 'lighting.setColor', args: { color: 'red' }, renderCapture: 'cap1' });
  });

  it('leaves dispatch untouched outside a capture', async () => {
    await createAppDispatch({ appId: 'local.wingman.a', allowed: ['lighting.state'] })('lighting.state');
    expect(postServiceMock).toHaveBeenCalledWith('/apps-api/dispatch', { appId: 'local.wingman.a', action: 'lighting.state', args: {} });
  });

  it('tags a widget error report with the capture so the service scopes it to that render', async () => {
    setRenderCapture('cap1');
    await postWingmanWidgetError('local.wingman.a', { kind: 'worker-error', message: 'x is not defined' });
    expect(postServiceMock).toHaveBeenCalledWith('/apps-api/wingman/errors/local.wingman.a', { kind: 'worker-error', message: 'x is not defined', captureId: 'cap1' });
  });

  it('leaves an error report untouched outside a capture', async () => {
    await postWingmanWidgetError('local.wingman.a', { kind: 'worker-error', message: 'x' });
    expect(postServiceMock).toHaveBeenCalledWith('/apps-api/wingman/errors/local.wingman.a', { kind: 'worker-error', message: 'x' });
  });
});
