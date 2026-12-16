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
    // Dashboard-only: hidden on remote panels (the phone), so it is never listed, added or rendered there.
    localOnly: true,
  },
  // No Preview facet: Widget renders the clipboardPreview fixture under PanelPreviewProvider.
  Widget: ClipboardWidget,
};
