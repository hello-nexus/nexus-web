import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postServiceMock = vi.fn();
vi.mock('../../api/service', () => ({
  postService: (...args: unknown[]) => postServiceMock(...args),
  fetchService: vi.fn(),
  deleteService: vi.fn(),
}));
vi.mock('../../api/diagnostics', () => ({ downloadSupportBundle: vi.fn() }));

import { createAppDispatch } from '../appDispatch';
import { postWingmanWidgetError, reportWorkingWidget } from '../../api/wingmanWidgets';
import { getContractDropped, getRenderCapture, noteContractDropped, setRenderCapture } from '../renderCapture';

describe('render capture', () => {
  beforeEach(() => { postServiceMock.mockReset().mockResolvedValue({ ok: true }); });
  afterEach(() => { setRenderCapture(null); });

  it('counts withheld contract findings and ignores a count that is not positive', () => {
    const before = getContractDropped();
    noteContractDropped();
    noteContractDropped(3);
    noteContractDropped(-2);
    noteContractDropped(0);
    expect(getContractDropped() - before).toBe(4);
  });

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

  it('leaves capture success to the all-sizes check and reports the live revision only', () => {
    setRenderCapture('capture');
    reportWorkingWidget('local.wingman.a', 'old');
    expect(postServiceMock).not.toHaveBeenCalled();
    setRenderCapture(null);
    reportWorkingWidget('local.wingman.a', 'new');
    expect(postServiceMock).toHaveBeenCalledWith('/wingman/widgets/local.wingman.a/working?revision=new', {});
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
