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

const MODEL_PENDING_REASONS = ['model_downloading', 'runtime_starting', 'runtime_installing'];

/** The single place the service's reason for an unavailable Wingman is read. */
export function unavailableReason(status: WingmanStatus | null): string | null {
  return status?.reason ?? null;
}

/** True while the unavailability is a download or runtime start that will resolve by itself. */
export function isModelPendingReason(status: WingmanStatus | null): boolean {
  const reason = unavailableReason(status);
  return reason !== null && MODEL_PENDING_REASONS.includes(reason);
}

/** One decimal at most, in the viewer's locale. */
export function formatDecimal(n: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
}
