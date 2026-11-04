import { createLucideIcon } from 'lucide-react';

// Wingman glyph: a side wing facing right, rounded root on the left and three
// feather tiers stepping down and shortening.
export const WingmanIcon = createLucideIcon('Wingman', [
  ['path', { d: 'M5 9c-2.5 3-2.5 8 0 11', key: 'root' }],
  ['path', { d: 'M5 9c5 0 12-1 16-5', key: 'tier1' }],
  ['path', { d: 'M5 14.5c4 0 9-1 12-4', key: 'tier2' }],
  ['path', { d: 'M5 20c3 0 6-1 8-3.5', key: 'tier3' }],
]);
