import { ClipboardList } from 'lucide-react';
import type { AppManifest } from '../types';
import { FREEFORM_MIN_SIDE } from '../../engine/freeformResize';
import { ClipboardWidget } from './ClipboardWidget';
import { ClipboardSettings } from './ClipboardSettings';

export const clipboardApp: AppManifest = {
  meta: {
    type: 'clipboard',
    i18nKey: 'panel.widget.clipboard',
    icon: ClipboardList,
    sizes: ['2x2', '4x2', '4x4'],
    defaultSize: '4x4',
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: true,
    singleInstance: true,
    // Larger spans down to freeformMinSide; the row count follows the grid rows (clipboardRowCap).
    freeform: true,
    freeformMinSide: FREEFORM_MIN_SIDE,
    touch: false,
    // Every surface this PC renders (dashboard, Y70, USB glass); localOnly keeps it off phones and other remote sessions.
    localOnly: true,
  },
  // No Preview facet: Widget renders the clipboardPreview fixture under PanelPreviewProvider.
  Widget: ClipboardWidget,
  Settings: ClipboardSettings,
};
