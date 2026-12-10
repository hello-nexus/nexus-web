import { useId, type CSSProperties } from 'react';

const VIEWBOX_WIDTH = 146;
const VIEWBOX_HEIGHT = 72;

interface NexusProBadgeProps {
  /** Rendered height in px; the width follows the artwork's aspect. Omit to size it from CSS (className). */
  height?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * The Nexus Pro "PRO" badge, owner-approved artwork (PRO is one path traced from Tektur Bold). The gradient
 * ids are unique per instance, so several badges on one page never resolve to each other's defs.
 */
export function NexusProBadge({ height, className, style }: NexusProBadgeProps) {
  const id = useId();
  const gold = `${id}-nxpro-gold`;
  const depth = `${id}-nxpro-depth`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
      width={height === undefined ? undefined : Math.round((height * VIEWBOX_WIDTH) / VIEWBOX_HEIGHT)}
      height={height}
      role="img"
      aria-label="PRO"
      className={className}
      style={style}
    >
      <defs>
        <linearGradient id={gold} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="89.8" y2="115.6">
          <stop offset="0" stopColor="#E0C47E" /><stop offset="0.08" stopColor="#E5CB87" /><stop offset="0.13" stopColor="#EFD796" /><stop offset="0.185" stopColor="#F7E2A2" /><stop offset="0.234" stopColor="#FBE7AB" /><stop offset="0.283" stopColor="#F8E4A4" /><stop offset="0.338" stopColor="#ECD597" /><stop offset="0.387" stopColor="#DEC17D" /><stop offset="0.436" stopColor="#CFB06B" /><stop offset="0.485" stopColor="#C1A15D" /><stop offset="0.545" stopColor="#B6944F" /><stop offset="0.607" stopColor="#C09F54" /><stop offset="0.662" stopColor="#D0B063" /><stop offset="0.711" stopColor="#E0C376" /><stop offset="0.76" stopColor="#ECD58A" /><stop offset="0.809" stopColor="#F6E19D" /><stop offset="0.857" stopColor="#FAE6A4" /><stop offset="0.906" stopColor="#F9E39C" /><stop offset="1" stopColor="#F9E5A4" />
        </linearGradient>
        <linearGradient id={depth} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".45" stopColor="#6B4A12" stopOpacity="0" /><stop offset="1" stopColor="#6B4A12" stopOpacity=".14" />
        </linearGradient>
      </defs>
      <rect width="146" height="72" rx="10" fill={`url(#${gold})`} />
      <rect width="146" height="72" rx="10" fill={`url(#${depth})`} />
      <rect x=".75" y=".75" width="144.5" height="70.5" rx="9.25" fill="none" stroke="#86651F" strokeOpacity=".5" strokeWidth="1.5" />
      <path fill="#18120B" d="M29.51 39.68H41.44V23.97H29.51ZM50.8 23.3V40.35L44 47.14H29.51V55.5H20.16V16.5H44ZM65.17 37H77.99V23.97H65.17ZM87.35 23.3V37.4L82.84 41.91L89.57 55.5H79.12L74.16 44.47H65.17V55.5H55.81V16.5H80.55ZM92.97 48.7V23.3L99.77 16.5H119.05L125.84 23.3V48.7L119.05 55.5H99.77ZM102.67 24.63V47.37H116.15V24.63Z" />
    </svg>
  );
}
