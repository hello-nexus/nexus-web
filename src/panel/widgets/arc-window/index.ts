import { Orbit } from 'lucide-react';
import type { AppManifest } from '../types';
import { ArcWindowWidget } from './ArcWindowWidget';
import { ArcWindowSettings } from './ArcWindowSettings';

// Proof of concept: delisted from the picker, which dev-tools builds ignore, so only they can add it.
export const arcWindowApp: AppManifest = {
  meta: {
    type: 'arc-window',
    i18nKey: 'panel.widget.arcWindow',
    icon: Orbit,
    sizes: ['4x4', '4x2', '2x4'],
    defaultSize: '4x4',
    freeform: true,
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: true,
    touch: false,
    listed: false,
    persistsFromTile: true,
  },
  Widget: ArcWindowWidget,
  Settings: ArcWindowSettings,
};
