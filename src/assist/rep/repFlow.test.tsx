import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { computeTabCode } from '../crypto/transcript';
import { hexToBytes } from '../shared/encoding';
import {
  inspectLocationForPrefill,
  installPrefillGuard,
  isSuspiciousPostMessage,
} from './prefillGuard';
import { createRepApiClient, type AssistDevice, type RepApiClient } from './repApi';
import { ClaimTab } from './ClaimTab';
import { DevicesAdminTab } from './AdminTabs';

describe('Rep pages prefill rejection, tab_code verification, and UI flows', () => {
  it('rejects prefilled bind_id from URL query, URL fragment, and postMessage', () => {
    expect(inspectLocationForPrefill({ search: '?bind_id=abc123', hash: '' })).toEqual({
      rejected: true,
      sources: ['query'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '#bind_id=abc123' })).toEqual({
      rejected: true,
      sources: ['fragment'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '#dGVzdC1iaW5kLWlkLTEyMzQ' })).toEqual({
      rejected: true,
      sources: ['fragment'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '' })).toEqual({
      rejected: false,
      sources: [],
    });

    expect(isSuspiciousPostMessage({ bind_id: 'abc' })).toBe(true);
    expect(isSuspiciousPostMessage('bind_id=abc')).toBe(true);
    expect(isSuspiciousPostMessage({ hello: 'world' })).toBe(false);

    const rejected: string[] = [];
    window.history.replaceState(null, '', '/?bind_id=evil#locator_4=1234');
    const cleanup = installPrefillGuard((src) => rejected.push(src));
    try {
      expect(rejected).toEqual(['query', 'fragment']);
      expect(window.location.search).toBe('');
      expect(window.location.hash).toBe('');

      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://attacker.example',
          data: { bind_id: 'evil-bind' },
        }),
      );
      expect(rejected).toContain('postMessage');
    } finally {
      cleanup();
    }
  });

  it('recomputes tab_code locally and rejects mismatch in beginClaimChallenge', async () => {
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const consoleKeyFp = '28e263695ae4b6ae394b366193d827c923a619f95e97daa35d218aede9f6e504';
    const realTabCode = await computeTabCode(bindId, hexToBytes(consoleKeyFp));

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          challenge_id: '550e8400-e29b-41d4-a716-446655440000',
          webauthn_options: { challenge: 'abc' },
          locator_4: '4821',
          brand_name: 'iBUYPOWER',
          console_key_fp: consoleKeyFp,
          tab_code: 'FFFF-0000', // mismatched!
        }),
        { status: 200 },
      ),
    );

    const api = createRepApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
      getToken: async () => 'jwt-token',
    });

    await expect(api.beginClaimChallenge('4821', bindId)).rejects.toThrow(/tab_code mismatch/);

    // Now return matching tab_code and verify CSRF header + credentials: include
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          challenge_id: '550e8400-e29b-41d4-a716-446655440000',
          webauthn_options: { challenge: 'abc' },
          locator_4: '4821',
          brand_name: 'iBUYPOWER',
          console_key_fp: consoleKeyFp,
          tab_code: realTabCode,
        }),
        { status: 200 },
      ),
    );

    const ok = await api.beginClaimChallenge('4821', bindId);
    expect(ok.local_tab_code).toBe(realTabCode);
    const lastInit = fetchMock.mock.calls[1][1];
    expect(lastInit?.credentials).toBe('include');
    expect((lastInit?.headers as Record<string, string>)['X-Nexus-Assist']).toBe('1');
  });

  it('displays local warning, prefill rejection alert, tab_code, locator_4, and brand_name before WebAuthn', async () => {
    const mockApi = {
      beginClaimChallenge: vi.fn().mockResolvedValue({
        challenge_id: '550e8400-e29b-41d4-a716-446655440000',
        webauthn_options: { challenge: 'abc' },
        locator_4: '4821',
        brand_name: 'iBUYPOWER',
        console_key_fp: '28e263695ae4b6ae394b366193d827c923a619f95e97daa35d218aede9f6e504',
        tab_code: 'A3F9-04C2',
        local_tab_code: 'A3F9-04C2',
      }),
      cancelClaimedSession: vi.fn().mockResolvedValue({ status: 'ended' }),
    } as unknown as RepApiClient;

    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ClaimTab api={mockApi} prefillRejectedSources={['query']} />
      </I18nProvider>,
    );

    expect(screen.getByText(/Use only your own local console tab/i)).toBeInTheDocument();
    expect(screen.getByText(/Prefilled claim parameters rejected/i)).toBeInTheDocument();

    fireEvent.input(screen.getByLabelText(/4-digit locator/i), { target: { value: '4821' } });
    fireEvent.input(screen.getByLabelText(/Console Bind ID/i), {
      target: { value: 'dGVzdC1iaW5kLWlkLTEyMzQ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Prepare claim/i }));

    await waitFor(() => {
      expect(screen.getByTestId('claim-tab-code')).toHaveTextContent('A3F9-04C2');
      expect(screen.getByTestId('claim-locator4')).toHaveTextContent('4821');
      expect(screen.getByTestId('claim-brand-name')).toHaveTextContent('iBUYPOWER');
    });
  });

  it('renders PC proof as self-reported with model and shows second-enrollment conflict details', async () => {
    const devices: AssistDevice[] = [
      {
        id: 'dev-1',
        brandId: 'ibuypower',
        deviceKeyFp: 'a'.repeat(64),
        bindingGeneration: 1,
        proofLevel: 1,
        smbiosManufacturer: 'iBUYPOWER',
        smbiosModel: 'Y70 Touch',
        smbiosSerial: 'SN-100',
        serialProof: 'self_reported',
        enrollmentStatus: 'active',
        conflictWithDeviceId: null,
        approvedByAccountId: null,
        approvedAt: null,
        firstSeenAt: '2026-12-01T00:00:00Z',
        lastSeenAt: '2026-12-15T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-15T00:00:00Z',
      },
      {
        id: 'dev-2',
        brandId: 'ibuypower',
        deviceKeyFp: 'b'.repeat(64),
        bindingGeneration: 1,
        proofLevel: 1,
        smbiosManufacturer: 'iBUYPOWER',
        smbiosModel: 'Y70 Touch',
        smbiosSerial: 'SN-100',
        serialProof: 'self_reported',
        enrollmentStatus: 'pending_conflict_approval',
        conflictWithDeviceId: 'dev-1',
        approvedByAccountId: null,
        approvedAt: null,
        firstSeenAt: '2026-12-15T00:00:00Z',
        lastSeenAt: '2026-12-15T00:00:00Z',
        createdAt: '2026-12-15T00:00:00Z',
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];

    const approveConflict = vi.fn().mockResolvedValue({ ...devices[1], enrollmentStatus: 'active' });
    const mockApi = {
      listDevices: vi.fn().mockResolvedValue(devices),
      approveDeviceConflict: approveConflict,
      rejectDeviceConflict: vi.fn(),
      blockDevice: vi.fn(),
    } as unknown as RepApiClient;

    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <DevicesAdminTab api={mockApi} />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('device-proof-dev-1')).toHaveTextContent(
        'PC proof: manufacturer string (self-reported) (Y70 Touch)',
      );
      expect(screen.getByTestId('device-conflict-dev-2')).toHaveTextContent('dev-1');
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve conflict/i }));
    await waitFor(() => {
      expect(approveConflict).toHaveBeenCalledWith('dev-2');
    });
  });
});
