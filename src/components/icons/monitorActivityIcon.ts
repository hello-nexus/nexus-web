import { createLucideIcon } from 'lucide-react';

// The pinned lucide-react has no monitor-activity; these paths are copied from lucide-static's monitor-activity (ISC).
export const MonitorActivity = createLucideIcon('MonitorActivity', [
  ['path', { d: 'M12 17v4', key: 'stand' }],
  ['path', { d: 'M18 10h-2.315a1 1 0 0 0-.932.64l-.787 2.034a.5.5 0 0 1-.932 0l-2.068-5.348a.5.5 0 0 0-.932 0l-.787 2.035a1 1 0 0 1-.932.639H6', key: 'pulse' }],
  ['path', { d: 'M8 21h8', key: 'base' }],
  ['rect', { x: '2', y: '3', width: '20', height: '14', rx: '2', key: 'screen' }],
]);
