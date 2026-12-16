import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { requestPairPhone } from './pairPhoneRequest';
import { PAIR_REMOTE_VIEW } from './pairRemoteView';
import { usePairPhoneRequest } from './usePairPhoneRequest';

describe('usePairPhoneRequest', () => {
  it('turns requestPairPhone into navigation to the Pair remote page', () => {
    const navigate = vi.fn();
    renderHook(() => usePairPhoneRequest(navigate));
    requestPairPhone();
    expect(navigate).toHaveBeenCalledWith('system', PAIR_REMOTE_VIEW);
  });

  it('stops listening once unmounted', () => {
    const navigate = vi.fn();
    renderHook(() => usePairPhoneRequest(navigate)).unmount();
    requestPairPhone();
    expect(navigate).not.toHaveBeenCalled();
  });
});
