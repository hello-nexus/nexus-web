// Developer mode and the consent of side-loaded apps. The service owns the
// load gate; this client only reads and flips it.

import { deleteService, fetchService, postService, putService } from './service';

export interface MovedApp {
  id: string;
  name: string;
  version: string;
  movedAt: string;
}

export interface AppSourceStatus {
  developerMode: boolean;
  movedCount: number;
  moved: MovedApp[];
  unresolvedCount: number;
  /** Apps moved out of the Marketplace root, not dismissed, Developer mode off. */
  showMovedNotice: boolean;
}

export const fetchDeveloperMode = () => fetchService<AppSourceStatus>('/apps-api/developer-mode');

export const setDeveloperMode = (enabled: boolean) =>
  putService<AppSourceStatus>('/apps-api/developer-mode', { enabled });

export const dismissMovedNotice = () =>
  postService<AppSourceStatus>('/apps-api/sources/dismiss-notice', {});

/** Approves every grant the app requests; the service rejects a list that does not cover them. */
export const approveAppConsent = (appId: string, approvedCapabilities: string[]) =>
  postService<{ error: boolean; msg: string }>(
    `/apps-api/consent/${encodeURIComponent(appId)}`,
    { approvedCapabilities },
  );

/** Takes back the user's "always allow" for a local app's key presses and typed text. */
export const revokeInputGrant = (appId: string) =>
  deleteService<{ error: boolean; msg: string }>(`/apps-api/input-grant/${encodeURIComponent(appId)}`);
