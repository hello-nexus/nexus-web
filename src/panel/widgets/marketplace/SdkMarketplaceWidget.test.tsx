// A mounted SDK app widget tells the service it is running: on mount, then hourly.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen, act } from '@testing-library/react';
import { recordDevError, resetDevErrorsForTests } from '../../../sandbox/devErrors';

const postService = vi.fn(async () => ({ error: false }));
vi.mock('../../../api/service', () => ({
  postService: (...a: unknown[]) => postService(...(a as [])),
  fetchService: async () => ({ values: {} }),
}));
vi.mock('./useSdkBundle', () => ({
  useSdkBundle: () => ({ entryUrl: null, failed: false }),
  useSdkRuntime: () => ({ runtimeUrl: null, failed: false }),
}));
vi.mock('../../../sandbox/SandboxedWidget', () => ({ SandboxedWidget: () => null }));
vi.mock('../common/PanelPreviewContext', () => ({ usePanelPreview: () => previewFlag, useDetachedPreview: () => false }));
let previewFlag = false;

import { SdkMarketplaceWidget } from './SdkMarketplaceWidget';

const listing = { id: 'com.example.app', name: 'Demo', capabilities: {} } as never;

beforeEach(() => { vi.useFakeTimers(); previewFlag = false; });
afterEach(() => { cleanup(); vi.useRealTimers(); postService.mockClear(); resetDevErrorsForTests(); });

const usedCalls = () => postService.mock.calls.filter(c => String(c[0]).endsWith('/used'));

describe('SdkMarketplaceWidget usage ping', () => {
  it('pings on mount and again every hour while mounted', () => {
    render(<SdkMarketplaceWidget listing={listing} instanceId="inst-1" size="2x2" />);
    expect(usedCalls().map(c => c[0])).toEqual(['/apps-api/instance/inst-1/used']);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(usedCalls()).toHaveLength(2);
  });

  it('stops pinging after unmount', () => {
    const { unmount } = render(<SdkMarketplaceWidget listing={listing} instanceId="inst-1" size="2x2" />);
    unmount();
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    expect(usedCalls()).toHaveLength(1);
  });

  it('does not ping from a preview', () => {
    previewFlag = true;
    render(<SdkMarketplaceWidget listing={listing} instanceId="inst-1" size="2x2" />);
    expect(usedCalls()).toHaveLength(0);
  });
});

describe('SdkMarketplaceWidget developer feedback', () => {
  const local = { id: 'com.example.dev', name: 'Dev', capabilities: {}, origin: 'local' } as never;

  it('shows a side-loaded app\'s error on its tile', () => {
    render(<SdkMarketplaceWidget listing={local} instanceId="inst-1" size="2x2" />);
    act(() => recordDevError('com.example.dev', new Error('boom')));
    expect(screen.getByText('boom')).toBeTruthy();
  });

  it('does not replace a Marketplace app with an error screen', () => {
    render(<SdkMarketplaceWidget listing={listing} instanceId="inst-1" size="2x2" />);
    act(() => recordDevError('com.example.app', new Error('boom')));
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('refuses to boot an app built for another SDK protocol', () => {
    render(<SdkMarketplaceWidget listing={{ ...(local as object), sdkProtocol: 999 } as never} instanceId="inst-1" size="2x2" />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
