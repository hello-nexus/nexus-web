// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../lib/i18n';
import enTranslations from '../locales/en.json';
import type { PairApprovalRequest } from '../hooks/usePairApprovalRequest';
import type { PanelPhonePairCodeRequestFrame } from '../api/panel';

let hookState: PairApprovalRequest;
const decide = vi.fn<PairApprovalRequest['decide']>();

vi.mock('../hooks/usePairApprovalRequest', () => ({
  usePairApprovalRequest: () => hookState,
}));

import { IncomingPairCard, IncomingPairModal } from './IncomingPairModal';

const frame = (source: PanelPhonePairCodeRequestFrame['source']): PanelPhonePairCodeRequestFrame => ({
  kind: 'request',
  requestId: `req-${source}`,
  sas: '482913',
  deviceLabel: 'iPhone',
  remoteAddress: '192.168.1.42',
  userAgent: '',
  expiresAt: Date.now() + 60_000,
  reason: '',
  source,
  wifiDiscoveryOn: true,
});

function show(source: PanelPhonePairCodeRequestFrame['source'], offerDiscoveryOff: boolean) {
  hookState = { active: frame(source), busy: false, error: null, offerDiscoveryOff, decide };
  return render(
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      <IncomingPairModal />
    </I18nProvider>,
  );
}

const discoveryBox = () => screen.queryByRole('checkbox', { name: enTranslations['phonePair.code.turnOffDiscovery'] });

beforeEach(() => { decide.mockReset(); decide.mockResolvedValue(undefined); });

describe('IncomingPairModal: Turn off Find on Wi-Fi', () => {
  it('shows the box, unticked, for a Find on Wi-Fi request while discovery is on', () => {
    show('wifi', true);
    const box = discoveryBox();
    expect(box).not.toBeNull();
    expect((box as HTMLInputElement).checked).toBe(false);
  });

  it.each(['code', 'qr', 'usb'] as const)('keeps the %s prompt unchanged', source => {
    show(source, false);
    expect(discoveryBox()).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('hides the box when discovery is already off', () => {
    show('wifi', false);
    expect(discoveryBox()).toBeNull();
  });

  it.each([
    [enTranslations['phonePair.code.allow'], true],
    [enTranslations['phonePair.code.deny'], false],
  ])('ticked, %s sends the decision with the turn-off request', (button, approved) => {
    show('wifi', true);
    fireEvent.click(discoveryBox()!);
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(decide).toHaveBeenCalledWith(approved, true);
  });

  it('unticked, the decision leaves discovery alone', () => {
    show('wifi', true);
    fireEvent.click(screen.getByRole('button', { name: enTranslations['phonePair.code.allow'] }));
    expect(decide).toHaveBeenCalledWith(true, false);
  });

  it('the static card stays as it was without the prop', () => {
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <IncomingPairCard sas="482913" deviceLabel="iPhone" onDecide={() => {}} />
      </I18nProvider>,
    );
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });
});
