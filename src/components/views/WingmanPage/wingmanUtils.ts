import type { LocalSetupState } from '../SettingsView/assistantProgress';
import type { WingmanExchange, WingmanModel, WingmanProvider, WingmanStatus } from '../../../api/wingman';

export function totalCostUsd(exchanges: readonly WingmanExchange[]): number {
  return exchanges.reduce((sum, e) => sum + (e.usage?.costUsd ?? 0), 0);
}

/** Sub-cent amounts keep four decimals so a cheap ask never reads as $0.00. */
export function formatCostUsd(usd: number): string {
  const fractionDigits = usd > 0 && usd < 0.01 ? 4 : 2;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(usd);
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat().format(n);
}

export function formatSeconds(durationMs: number): string {
  return (durationMs / 1000).toFixed(1);
}

/** Merges a page of older exchanges in front of the loaded ones, dropping ids already loaded. */
export function prependOlder(loaded: readonly WingmanExchange[], older: readonly WingmanExchange[]): WingmanExchange[] {
  const seen = new Set(loaded.map((e) => e.id));
  return [...older.filter((e) => !seen.has(e.id)), ...loaded];
}

export function appendExchange(loaded: readonly WingmanExchange[], next: WingmanExchange): WingmanExchange[] {
  return loaded.some((e) => e.id === next.id) ? [...loaded] : [...loaded, next];
}

export function modelsFor(status: WingmanStatus, providerId: string): WingmanModel[] {
  return status.providers.find((p) => p.id === providerId)?.models ?? [];
}

/** Keeps the current model when the new provider offers it, otherwise that provider's first. */
export function modelForProvider(provider: WingmanProvider, currentModel: string): string | undefined {
  if (provider.models.some((m) => m.id === currentModel)) return currentModel;
  return provider.models[0]?.id;
}

export type ModelNoticeKind = 'downloading' | 'starting' | 'loading';

/** What the local model is doing that makes Wingman wait, or null when nothing is. Drives the non-error notice. */
export function modelNoticeKind(setup: LocalSetupState | null, status: WingmanStatus | null): ModelNoticeKind | null {
  if (setup?.loading) return 'loading';
  if (setup?.inFlight) return 'downloading';
  if (setup?.starting || status?.reason === 'runtime_starting') return 'starting';
  if (isModelPendingReason(status)) return 'downloading';
  return null;
}

const MODEL_PENDING_REASONS = ['model_downloading', 'runtime_starting', 'runtime_installing'];

/** True while the service says Wingman is unavailable for a download or runtime start that will resolve by itself. */
export function isModelPendingReason(status: WingmanStatus | null): boolean {
  const reason = status?.reason ?? null;
  return reason !== null && MODEL_PENDING_REASONS.includes(reason);
}

/** Longest question the service accepts, in characters. */
export const MAX_ASK_CHARS = 1200;

/** One decimal at most, in the viewer's locale. */
export function formatDecimal(n: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
}
