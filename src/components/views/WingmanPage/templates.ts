import type { ComponentType } from 'react';
import { Fish, Lamp, ListChecks, MoonStar, PawPrint, Sparkles } from 'lucide-react';

/** A one-click idea: `title` names it on a button, `prompt` is what Wingman is asked for. */
export interface WingmanTemplate {
  key: string;
  icon: ComponentType<{ size?: number | string }>;
}

// Each must be something Nexus does not ship, as a widget in the catalog or an effect on the Lighting page.
export const WIDGET_TEMPLATES: readonly WingmanTemplate[] = [
  { key: 'pet', icon: PawPrint },
  { key: 'moon', icon: MoonStar },
  { key: 'habits', icon: ListChecks },
];

export const LIGHTING_TEMPLATES: readonly WingmanTemplate[] = [
  { key: 'fireflies', icon: Sparkles },
  { key: 'koi', icon: Fish },
  { key: 'lighthouse', icon: Lamp },
];
