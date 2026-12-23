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
    // Any span from 4x2 up; smaller keys would be too small to touch.
    freeform: true,
    freeformMinSpan: { cols: 4, rows: 2 },
    supportsImmersive: { portrait: false, landscape: false },
    hasConfig: false,
    touch: true,
  },
  Widget: CalculatorWidget,
};
