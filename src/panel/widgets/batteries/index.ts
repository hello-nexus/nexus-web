import { BatteryMedium } from 'lucide-react';
import type { AppManifest } from '../types';
import { BatteriesWidget } from './BatteriesWidget';

export const batteriesApp: AppManifest = {
  meta: {
    type: 'batteries',
    i18nKey: 'panel.widget.batteries',
    icon: BatteryMedium,
    sizes: ['4x2', '4x4'],
    defaultSize: '4x2',
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: false,
    touch: false,
  },
  // No Preview facet: Widget renders BATTERIES_PREVIEW itself under PanelPreviewProvider.
  Widget: BatteriesWidget,
};
