import {
  Sun, Moon, Cloud, CloudSun, CloudMoon, CloudFog, CloudDrizzle, CloudRain,
  CloudSnow, CloudRainWind, CloudLightning, HelpCircle,
  type LucideIcon,
} from 'lucide-react';

// WMO code -> glyph. `night` swaps the sun glyphs for moon ones; the tile
// passes nothing and keeps the daytime set. Also read by the SDK `ui-icon`.
export function weatherGlyph(code: number | null | undefined, night: boolean): LucideIcon {
  if (code === null || code === undefined) return HelpCircle;
  if (code === 0 || code === 1) return night ? Moon : Sun;
  if (code === 2) return night ? CloudMoon : CloudSun;
  if (code === 3) return Cloud;
  if (code === 45 || code === 48) return CloudFog;
  if (code >= 51 && code <= 57) return CloudDrizzle;
  if (code >= 61 && code <= 67) return CloudRain;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow;
  if (code >= 80 && code <= 82) return CloudRainWind;
  if (code >= 95 && code <= 99) return CloudLightning;
  return HelpCircle;
}

export function WeatherIcon({
  code,
  isDay,
  className,
  strokeWidth,
}: {
  code: number | null | undefined;
  isDay?: boolean | null;
  className: string;
  strokeWidth: number;
}) {
  const Glyph = weatherGlyph(code, isDay === false);
  return <Glyph className={className} strokeWidth={strokeWidth} />;
}
