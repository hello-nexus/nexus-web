import type { ReactNode } from 'react';
import type { PanelWidget, PanelWidgetSize } from '../../panel/types';

type Registry = typeof import('../../panel/widgets/registry');

interface RegistryStandInOptions {
  sizes?: PanelWidgetSize[];
  meta?: (type: string) => Record<string, unknown>;
  Settings?: (props: { widget: PanelWidget }) => ReactNode;
  sizesForSurface?: (meta: unknown, surface: string, touch?: boolean, slots?: unknown) => string[];
  appAvailableForSurface?: (meta: { type: string; touch?: boolean }, surface: string, opts?: { deviceTouch?: boolean }) => boolean;
}

/** The real widget registry with every type resolving to one plain test widget, for `vi.mock` of `panel/widgets/registry`. */
export async function registryStandIn(importOriginal: () => Promise<unknown>, options: RegistryStandInOptions = {}) {
  const { sizes = ['2x2', '4x4'], meta, Settings, sizesForSurface = () => ['2x2', '4x4'], appAvailableForSurface = () => true } = options;
  return {
    ...(await importOriginal() as Registry),
    lookupApp: (type: string) => ({
      meta: { type, i18nKey: 'k', sizes, defaultSize: '2x2', icon: () => null, ...meta?.(type) },
      Widget: () => <div data-testid="widget-preview" />,
      Settings,
    }),
    sizesForSurface,
    appAvailableForSurface,
  };
}
