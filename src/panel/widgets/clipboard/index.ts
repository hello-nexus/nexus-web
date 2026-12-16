import { ClipboardList } from 'lucide-react';
import type { AppManifest } from '../types';
import { ClipboardWidget } from './ClipboardWidget';

export const clipboardApp: AppManifest = {
  meta: {
    type: 'clipboard',
    i18nKey: 'panel.widget.clipboard',
    icon: ClipboardList,
    sizes: ['4x2', '4x4'],
    defaultSize: '4x4',
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: false,
    touch: false,
    // Dashboard-only: the desktop surface keeps it off kiosks and cooler LCDs, localOnly off remote panels.
    surfaces: ['desktop'],
    localOnly: true,
  },
  // No Preview facet: Widget renders the clipboardPreview fixture under PanelPreviewProvider.
  Widget: ClipboardWidget,
};
