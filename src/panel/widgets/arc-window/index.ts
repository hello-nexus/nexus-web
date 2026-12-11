import { Orbit } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import type { AppManifest, WidgetProps } from '../types';
import { ArcWindowSettings } from './ArcWindowSettings';

// The renderer and three.js load when a window is first drawn, not with the widget registry every panel page imports.
const LazyArcWindowWidget = lazy(() => import('./ArcWindowWidget').then(m => ({ default: m.ArcWindowWidget })));
const ArcWindowWidget = (props: WidgetProps) => createElement(Suspense, { fallback: null }, createElement(LazyArcWindowWidget, props));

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
