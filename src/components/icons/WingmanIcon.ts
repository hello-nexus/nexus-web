import { createLucideIcon } from 'lucide-react';

// Wingman glyph: a closed up-swept wedge pointing left with two inner feather lines.
export const WingmanIcon = createLucideIcon('Wingman', [
  ['path', { d: 'M19 8L2 3L4 8.1L7 9L9 14.1L11.5 14.8L13.5 19.9L17 20.9C19.5 21.5 21 19.5 21 17V10.5C21 9.3 20.2 8.4 19 8Z', key: 'wedge' }],
  ['path', { d: 'M17 11.9L7 9', key: 'tier1' }],
  ['path', { d: 'M17 16.4L11.5 14.8', key: 'tier2' }],
]);
