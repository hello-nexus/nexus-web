import { Calculator } from 'lucide-react';
import type { AppManifest } from '../types';
import { CalculatorWidget } from './CalculatorWidget';

export const calculatorApp: AppManifest = {
  meta: {
    type: 'calculator',
    i18nKey: 'panel.widget.calculator',
    icon: Calculator,
    sizes: ['4x2', '4x4'],
    defaultSize: '4x4',
    pickerSize: '4x4',
    // Any span but 2x2, whose keys would be too small to touch.
    freeform: true,
    freeformMinSide: 2,
    freeformMinCells: 6,
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: false,
    touch: true,
  },
  Widget: CalculatorWidget,
};
