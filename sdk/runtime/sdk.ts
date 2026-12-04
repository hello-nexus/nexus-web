// @hellonexus/sdk barrel - the author's data/control/lifecycle surface.
export { mount } from './mount';
export type { WidgetSurfaces } from './mount';
export {
  useSettings, useSize, useSurface, usePreview, useDevTools, useImmersive, useDisplay, useOpaque, useLocale, useLocalState, useTick, useSensor, useSensors, useFetch, useDispatch, useHostAction, useTopic,
  useLatest, useAppData, useAudio, request, track,
} from './hooks';
export type { AppDataCasResult, AppAudio, SensorReading } from './hooks';
export { clamp, pct, formatDuration } from './format';
export type {
  WidgetHostApi, WidgetContextInit, WidgetSurface, AppDataDoc, AppDataPutResult, AudioPlay,
  WidgetDisplay, WidgetDisplayShape, WidgetDisplayInput,
} from './context';
