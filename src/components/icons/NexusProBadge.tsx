import { useId, type CSSProperties } from 'react';
import styles from './NexusProBadge.module.scss';

const VIEWBOX_WIDTH = 146;
const VIEWBOX_HEIGHT = 72;
const LARGE_HEIGHT = 80;

interface NexusProBadgeProps {
  /** Rendered height in px; the width follows the artwork's aspect. Omit to size it from CSS (className). */
  height?: number;
  /** 'lg' is the hero size: a tall badge with a soft gold glow. An explicit height still wins. */
  size?: 'lg';
  className?: string;
  style?: CSSProperties;
}

/**
 * The Nexus Pro "PRO" badge, owner-approved artwork (PRO is one path traced from Tektur Bold). The gradient
 * ids are unique per instance, so several badges on one page never resolve to each other's defs.
 */
export function NexusProBadge({ height: heightProp, size, className, style }: NexusProBadgeProps) {
  const id = useId();
  const height = heightProp ?? (size === 'lg' ? LARGE_HEIGHT : undefined);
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
      className={[size === 'lg' ? styles.large : '', className ?? ''].filter(Boolean).join(' ') || undefined}
      style={style}
    >
      <defs>
        <linearGradient id={gold} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="89.8" y2="115.6">
          <stop offset="0" stopColor="#F2D068" /><stop offset="0.08" stopColor="#F4D572" /><stop offset="0.13" stopColor="#F8DF88" /><stop offset="0.185" stopColor="#FCE9A2" /><stop offset="0.234" stopColor="#FFF2BC" /><stop offset="0.283" stopColor="#FDEDAC" /><stop offset="0.338" stopColor="#F8E08C" /><stop offset="0.387" stopColor="#F2D474" /><stop offset="0.436" stopColor="#ECC963" /><stop offset="0.485" stopColor="#E6BF56" /><stop offset="0.545" stopColor="#E2B84E" /><stop offset="0.607" stopColor="#E5BD54" /><stop offset="0.662" stopColor="#EBC762" /><stop offset="0.711" stopColor="#F0D174" /><stop offset="0.76" stopColor="#F6DC88" /><stop offset="0.809" stopColor="#FAE59C" /><stop offset="0.857" stopColor="#FDEBA9" /><stop offset="0.906" stopColor="#FCE8A2" /><stop offset="1" stopColor="#F9E395" />
        </linearGradient>
        <linearGradient id={depth} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".45" stopColor="#6B4A12" stopOpacity="0" /><stop offset="1" stopColor="#7A5A12" stopOpacity=".08" />
        </linearGradient>
      </defs>
      <rect width="146" height="72" rx="10" fill={`url(#${gold})`} />
      <rect width="146" height="72" rx="10" fill={`url(#${depth})`} />
      <rect x=".75" y=".75" width="144.5" height="70.5" rx="9.25" fill="none" stroke="#9C7A22" strokeOpacity=".55" strokeWidth="1.5" />
      <path fill="#18120B" d="M29.51 39.68H41.44V23.97H29.51ZM50.8 23.3V40.35L44 47.14H29.51V55.5H20.16V16.5H44ZM65.17 37H77.99V23.97H65.17ZM87.35 23.3V37.4L82.84 41.91L89.57 55.5H79.12L74.16 44.47H65.17V55.5H55.81V16.5H80.55ZM92.97 48.7V23.3L99.77 16.5H119.05L125.84 23.3V48.7L119.05 55.5H99.77ZM102.67 24.63V47.37H116.15V24.63Z" />
    </svg>
  );
}
