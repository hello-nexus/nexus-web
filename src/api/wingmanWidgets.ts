// Widgets Wingman Pro authored. The service owns the files and the approvals;
// this client lists them, grants or revokes per-widget access, and forwards
// their runtime errors so the model can read them back.

import { authFetchWithStatus, deleteService, fetchService, postService } from './service';
import { getRenderCapture } from '../sandbox/renderCapture';

export const WINGMAN_WIDGETS_TOPIC = 'wingman/widgets';

/** Every widget Wingman writes has an id under this prefix. */
export const WINGMAN_WIDGET_ID_PREFIX = 'local.wingman.';

export function isWingmanWidgetId(id: string): boolean {
  return id.startsWith(WINGMAN_WIDGET_ID_PREFIX);
}

const WIDGETS_SUBTAB = 'widgets';
const LIGHTING_SUBTAB = 'lighting';
const EDIT_SEPARATOR = ':';

/** The Wingman page subtab that opens the Widgets tab with one widget selected and its composer focused. */
export function wingmanEditSubtab(widgetId: string): string {
  return `${WIDGETS_SUBTAB}${EDIT_SEPARATOR}${widgetId}`;
}

/** The Wingman page subtab that opens the Lighting effects tab with one effect selected and its composer focused. */
export function wingmanEffectEditSubtab(effectId: string): string {
  return `${LIGHTING_SUBTAB}${EDIT_SEPARATOR}${effectId}`;
}

/** Reads the Wingman page subtab: which tab it names, and the widget or lighting effect to select when it names one. */
export function parseWingmanSubtab(subtab: string | null | undefined): { tab: 'home' | 'chat' | 'widgets' | 'lighting' | 'scan' | null; widgetId: string | null; effectId: string | null } {
  if (!subtab) return { tab: null, widgetId: null, effectId: null };
  const [tab, ...rest] = subtab.split(EDIT_SEPARATOR);
  const id = rest.join(EDIT_SEPARATOR);
  if (tab === WIDGETS_SUBTAB) return { tab, widgetId: isWingmanWidgetId(id) ? id : null, effectId: null };
  if (tab === LIGHTING_SUBTAB) return { tab, widgetId: null, effectId: id || null };
  return { tab: tab === 'home' || tab === 'chat' || tab === 'scan' ? tab : null, widgetId: null, effectId: null };
}

export interface WingmanWidgetAccess {
  hosts: string[];
}

export interface WingmanWidget {
  id: string;
  name: string;
  version: string;
  revision?: string;
  canUndo?: boolean;
  sizes: string[];
  defaultSize: string;
  sensorsRead: string[];
  appData: boolean;
  requested: WingmanWidgetAccess;
  approved: WingmanWidgetAccess;
  pending: WingmanWidgetAccess;
  /** The widget can read the PC's serial number and Windows product key, so an approved internet host could receive them. Absent from an older service. */
  readsPcIdentity?: boolean;
  errorCount: number;
}

export type WingmanWidgetFrameKind = 'created' | 'updated' | 'deleted' | 'approval' | 'error';

export interface WingmanWidgetFrame {
  revision: number;
  kind: WingmanWidgetFrameKind;
  appId: string;
}

export interface WingmanWidgetGrant {
  hosts?: string[];
  all?: boolean;
}

export function hasPendingAccess(widget: WingmanWidget): boolean {
  return widget.pending.hosts.length > 0;
}

export interface WingmanUndoTarget { id: string; name: string; revision: string }

export interface WingmanWidgetList {
  widgets: WingmanWidget[];
  lastDeleted?: WingmanUndoTarget;
}

export async function fetchWingmanWidgets(): Promise<WingmanWidgetList | null> {
  const resp = await fetchService<WingmanWidgetList>('/wingman/widgets');
  return resp && Array.isArray(resp.widgets) ? resp : null;
}

const widgetPath = (id: string) => `/wingman/widgets/${encodeURIComponent(id)}`;

export const approveWingmanWidget = (id: string, grant: WingmanWidgetGrant) =>
  postService<WingmanWidget>(`${widgetPath(id)}/approve`, grant);

export type WingmanRenameResult = { kind: 'ok' } | { kind: 'taken' } | { kind: 'failed' };

/** The only field a user edits. 409 means the name is taken; any other refusal is a failure. */
export async function renameWingmanWidget(id: string, name: string): Promise<WingmanRenameResult> {
  const { response, status } = await authFetchWithStatus(`${widgetPath(id)}/rename`, { method: 'POST', body: { name } });
  if (status === 409) return { kind: 'taken' };
  return response?.ok ? { kind: 'ok' } : { kind: 'failed' };
}

export interface WingmanWidgetUse {
  surface: 'dashboard' | 'panel';
  /** The panel's name; empty for the dashboard. */
  name: string;
  /** Not on the screen now, only in one of its saved presets. */
  presetOnly: boolean;
}

/** The screens a widget is placed on; null when the lookup failed, which is "unknown", not "unused". */
export async function fetchWingmanWidgetUsage(id: string): Promise<WingmanWidgetUse[] | null> {
  const resp = await fetchService<{ uses?: WingmanWidgetUse[] }>(`${widgetPath(id)}/usage`).catch(() => null);
  return resp && Array.isArray(resp.uses) ? resp.uses : null;
}

export const deleteWingmanWidget = (id: string, revision: string) =>
  deleteService<{ error: boolean; msg: string }>(widgetPath(id) + '?revision=' + encodeURIComponent(revision));

export const undoWingmanWidget = (id: string, revision: string) =>
  postService<{ error: boolean; msg: string }>(widgetPath(id) + '/undo?revision=' + encodeURIComponent(revision), {});

/** The kinds the service intake accepts; anything else is a 400. */
export type WingmanWidgetErrorKind =
  | 'boot-error' | 'worker-error' | 'unhandled-rejection' | 'callback-error' | 'log-error' | 'contract-issue';

export interface WingmanWidgetErrorReport {
  kind: WingmanWidgetErrorKind;
  message: string;
  line?: number;
  column?: number;
  version?: string;
}

/** Only a live desktop render can advance Undo. A render capture has its own all-sizes check. */
export function reportWorkingWidget(id: string, revision: string): void {
  if (getRenderCapture()) return;
  void postService('/wingman/widgets/' + encodeURIComponent(id) + '/working?revision=' + encodeURIComponent(revision), {}).catch(() => undefined);
}

export function postWingmanWidgetError(id: string, report: WingmanWidgetErrorReport): Promise<unknown> {
  const captureId = getRenderCapture();
  return postService(`/apps-api/wingman/errors/${encodeURIComponent(id)}`, captureId ? { ...report, captureId } : report);
}
