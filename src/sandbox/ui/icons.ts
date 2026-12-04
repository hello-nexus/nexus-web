// Host icon table for the SDK `ui-icon` element. Mirrors the native
// lucide name map so SDK widgets render the identical glyphs as native ones.

import {
  Cpu, Fan, Lightbulb, Monitor, Activity, Cloud, CloudRain, CloudSun, Sun,
  CloudFog, CloudDrizzle, CloudSnow, CloudRainWind, CloudLightning, HelpCircle,
  Droplet, Wind, Snowflake, Zap, Music, Volume2, Battery, Wifi, Hash, Clock,
  ThermometerSun, AlertTriangle, CheckCircle2, Info, Power, TrendingUp,
  TrendingDown, ArrowUpRight, ArrowDownRight, BarChart3, Newspaper, Coins,
  Play, Pause, Square, RotateCcw, ChevronUp, ChevronDown, Plus, Minus, AppWindow,
  SkipBack, SkipForward, Film, X, Radio, Sticker, ZoomIn, ExternalLink, PackageOpen, HandHelping, MessageCircle, LifeBuoy, Trash2, Image as ImageIcon,
  Heart, Star, House, User, Users, Settings, Search, Bell, Calendar, Mail, Phone, Camera,
  Lock, LockOpen, Eye, EyeOff, Globe, MapPin, Navigation, Bookmark, Flag, Tag, Trophy,
  Gamepad2, Headphones, Mic, MicOff, VolumeX, Bluetooth, HardDrive, MemoryStick, Server,
  Flame, Leaf, Moon, CloudMoon, Umbrella, Sunrise, Sunset, Gauge, Timer, Hourglass,
  RefreshCw, Download, Upload, Copy, Link, Share2, Pencil, Save, Filter, Menu, Ellipsis,
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, CircleCheck,
  CircleX, CircleAlert, Shield, Key, Wrench, Rocket, Sparkles, Palette, Plug, ChartLine,
  ChartPie, DollarSign, Bitcoin, ShoppingCart, Coffee, Dumbbell, Tv, Smartphone, Laptop,
  Video, WifiOff, BatteryCharging, BatteryLow, File, Folder, List,
  type LucideIcon,
} from 'lucide-react';
import { DEV_TOOLS } from '../../lib/devTools';
import { weatherGlyph } from '../../panel/widgets/weather/WeatherIcon';
import { MonitorPc } from './monitorPcIcon';

export const ICON_TABLE: Record<string, LucideIcon> = {
  cpu: Cpu, fan: Fan, lightbulb: Lightbulb, monitor: Monitor, activity: Activity,
  cloud: Cloud, 'cloud-rain': CloudRain, 'cloud-rain-wind': CloudRainWind,
  'cloud-sun': CloudSun, 'cloud-fog': CloudFog, 'cloud-drizzle': CloudDrizzle,
  'cloud-snow': CloudSnow, 'cloud-lightning': CloudLightning, 'help-circle': HelpCircle,
  droplet: Droplet, wind: Wind, sun: Sun, snowflake: Snowflake, zap: Zap, music: Music,
  volume: Volume2, battery: Battery, wifi: Wifi, hash: Hash, clock: Clock,
  thermometer: ThermometerSun, warning: AlertTriangle, check: CheckCircle2, info: Info,
  power: Power, 'trending-up': TrendingUp, 'trending-down': TrendingDown,
  'arrow-up-right': ArrowUpRight, 'arrow-down-right': ArrowDownRight, chart: BarChart3,
  // The glyph native settings use for a link that leaves the app.
  'external-link': ExternalLink,
  news: Newspaper, coins: Coins, play: Play, pause: Pause, square: Square,
  'rotate-ccw': RotateCcw, 'chevron-up': ChevronUp, 'chevron-down': ChevronDown,
  plus: Plus, minus: Minus, 'app-window': AppWindow,
  'skip-back': SkipBack, 'skip-forward': SkipForward, film: Film,
  x: X, radio: Radio, sticker: Sticker, 'zoom-in': ZoomIn,
  'package-open': PackageOpen, 'hand-helping': HandHelping, 'message-circle': MessageCircle, 'life-buoy': LifeBuoy, 'monitor-pc': MonitorPc, trash: Trash2, image: ImageIcon,
  // Widget-relevant additions: a curated set (named imports, so only these
  // glyphs enter the bundle), not the whole lucide catalogue.
  heart: Heart, star: Star, home: House, user: User, users: Users, settings: Settings,
  search: Search, bell: Bell, calendar: Calendar, mail: Mail, phone: Phone, camera: Camera,
  lock: Lock, unlock: LockOpen, eye: Eye, 'eye-off': EyeOff, globe: Globe, 'map-pin': MapPin,
  navigation: Navigation, bookmark: Bookmark, flag: Flag, tag: Tag, trophy: Trophy,
  gamepad: Gamepad2, headphones: Headphones, mic: Mic, 'mic-off': MicOff, 'volume-off': VolumeX,
  bluetooth: Bluetooth, 'hard-drive': HardDrive, memory: MemoryStick, server: Server,
  flame: Flame, leaf: Leaf, moon: Moon, 'cloud-moon': CloudMoon, umbrella: Umbrella,
  sunrise: Sunrise, sunset: Sunset, gauge: Gauge, timer: Timer, hourglass: Hourglass,
  refresh: RefreshCw, download: Download, upload: Upload, copy: Copy, link: Link,
  share: Share2, edit: Pencil, save: Save, filter: Filter, menu: Menu, more: Ellipsis,
  'arrow-up': ArrowUp, 'arrow-down': ArrowDown, 'arrow-left': ArrowLeft, 'arrow-right': ArrowRight,
  'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'check-circle': CircleCheck,
  'x-circle': CircleX, 'alert-circle': CircleAlert, shield: Shield, key: Key, wrench: Wrench,
  rocket: Rocket, sparkles: Sparkles, palette: Palette, plug: Plug, 'line-chart': ChartLine,
  'pie-chart': ChartPie, dollar: DollarSign, bitcoin: Bitcoin, cart: ShoppingCart, coffee: Coffee,
  dumbbell: Dumbbell, tv: Tv, smartphone: Smartphone, laptop: Laptop, video: Video,
  'wifi-off': WifiOff, 'battery-charging': BatteryCharging, 'battery-low': BatteryLow,
  file: File, folder: Folder, list: List,
};

const warned = new Set<string>();

/**
 * Resolves an author-supplied icon name. An unknown non-empty name logs one console
 * warning per name, and where `placeholder` is on (dev-tools builds) resolves to a
 * visible question-mark glyph instead of nothing, so a typo cannot pass unnoticed.
 */
export function lookupIcon(name: unknown, placeholder: boolean = DEV_TOOLS): LucideIcon | undefined {
  const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!key) return undefined;
  if (Object.prototype.hasOwnProperty.call(ICON_TABLE, key)) return ICON_TABLE[key];
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(`[nexus-sdk] Unknown icon name "${key}". It renders nothing in release builds.`);
  }
  return placeholder ? HelpCircle : undefined;
}

export function isKnownIcon(name: unknown): boolean {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(ICON_TABLE, name.trim().toLowerCase());
}

/** The glyph for a WMO weather code (day, or night when `night`). */
export function weatherIcon(code: unknown, night: unknown): LucideIcon | undefined {
  return typeof code === 'number' && Number.isFinite(code) ? weatherGlyph(code, night === true) : undefined;
}
