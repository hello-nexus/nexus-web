// The element-name -> host-component map. This is the structural visual-consistency
// boundary: the host renders ONLY these elements. An element a worker invents that
// is not a key here renders nothing, so a forged worker bundle cannot draw raw DOM.
// A unit test asserts these keys exactly equal the shared contract's element set.

import { lazy, Suspense, type FC } from 'react';
import type { UiElementName } from './contract/elements';
import type { HostProps } from './ui/components';
import {
  Stack, Grid, Frame, Spacer, Divider, Text, Icon,
  Ring, Bar, Range, Gauge, Sparkline, Slider, Button, Stepper,
  Image, Video, Sprite, Scroll, Input, Chart, Badge, Spinner, CopyButton,
} from './ui/components';
import { Layer, Manipulable, YouTube } from './ui/LayerStage';
import {
  WorldClock, ClockFace, ViewHeaderHost,
  ToggleHost, Segmented, SelectHost, ChipGroupHost, CardHost, EmptyHost, Section, ColorHost,
  MediaImportHost, MediaGridHost, ConfirmHost, CollapsibleHost, TooltipHost,
} from './ui/richComponents';
import { CurveHost } from './ui/CurveHost';
import { CanvasComposite } from './ui/CanvasComposite';
import { SupportAssistChunkBoundary } from './ui/SupportAssistChunkBoundary';

const LazySupportAssistHost = lazy(() =>
  import('./ui/SupportAssistHost').then((m) => ({ default: m.SupportAssistHost })),
);

function SupportAssistHostSlot(props: HostProps) {
  return (
    <SupportAssistChunkBoundary>
      <Suspense fallback={null}>
        <LazySupportAssistHost {...props} />
      </Suspense>
    </SupportAssistChunkBoundary>
  );
}

export const ELEMENT_COMPONENTS: Record<UiElementName, FC<HostProps>> = {
  'ui-stack': Stack,
  'ui-grid': Grid,
  'ui-frame': Frame,
  'ui-spacer': Spacer,
  'ui-divider': Divider,
  'ui-text': Text,
  'ui-icon': Icon,
  'ui-ring': Ring,
  'ui-bar': Bar,
  'ui-range': Range,
  'ui-gauge': Gauge,
  'ui-sparkline': Sparkline,
  'ui-spinner': Spinner,
  'ui-slider': Slider,
  'ui-button': Button,
  'ui-stepper': Stepper,
  'ui-image': Image,
  'ui-video': Video,
  'ui-youtube': YouTube,
  'ui-layer': Layer,
  'ui-manipulable': Manipulable,
  'ui-sprite': Sprite,
  'ui-scroll': Scroll,
  'ui-input': Input,
  'ui-chart': Chart,
  'ui-toggle': ToggleHost,
  'ui-segmented': Segmented,
  'ui-select': SelectHost,
  'ui-chipgroup': ChipGroupHost,
  'ui-color': ColorHost,
  'ui-curve': CurveHost,
  'ui-card': CardHost,
  'ui-badge': Badge,
  'ui-empty': EmptyHost,
  'ui-section': Section,
  'ui-worldclock': WorldClock,
  'ui-clockface': ClockFace,
  'ui-canvas': CanvasComposite,
  'ui-viewheader': ViewHeaderHost,
  'ui-mediaimport': MediaImportHost,
  'ui-mediagrid': MediaGridHost,
  'ui-confirm': ConfirmHost,
  'ui-collapsible': CollapsibleHost,
  'ui-tooltip': TooltipHost,
  'ui-copybutton': CopyButton,
  'ui-support-assist': SupportAssistHostSlot,
};
