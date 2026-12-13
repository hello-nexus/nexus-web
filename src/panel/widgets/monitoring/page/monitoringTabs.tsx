import type { ReactNode } from 'react';
import { Cpu, Gpu, MemoryStick, HardDrive, Network, List } from 'lucide-react';
import { TAB_CHIP_PERCENT_MIN_WIDTH, TAB_CHIP_RATE_MIN_WIDTH } from './tabChipValue';
import type { HistoryMetric } from './metricHistoryHelpers';

// Its own module so the standalone report viewer lists the same tabs as the Monitoring page without
// importing the page.

export type MonitoringTab = HistoryMetric | 'detailed';

export interface MonitoringTabDef {
  key: MonitoringTab;
  icon: ReactNode;
  labelKey: string;
  /** Omitted for 'detailed', which has no live chip - metric and minWidth
   *  are one field so a tab can't define one without the other. */
  chip?: { metric: HistoryMetric; minWidth: string };
}

// The single source of truth for every monitoring tab - key, icon, label,
// and chip config all live here in display order, so tab validity and the
// rendered tab bar can never disagree about which tabs exist.
export const TAB_DEFS: readonly MonitoringTabDef[] = [
  { key: 'cpu', icon: <Cpu size={14} />, labelKey: 'monitoring.tab.cpu', chip: { metric: 'cpu', minWidth: TAB_CHIP_PERCENT_MIN_WIDTH } },
  { key: 'gpu', icon: <Gpu size={14} />, labelKey: 'monitoring.tab.gpu', chip: { metric: 'gpu', minWidth: TAB_CHIP_PERCENT_MIN_WIDTH } },
  { key: 'memory', icon: <MemoryStick size={14} />, labelKey: 'monitoring.tab.memory', chip: { metric: 'memory', minWidth: TAB_CHIP_PERCENT_MIN_WIDTH } },
  { key: 'storage', icon: <HardDrive size={14} />, labelKey: 'monitoring.tab.storage', chip: { metric: 'storage', minWidth: TAB_CHIP_RATE_MIN_WIDTH } },
  { key: 'network', icon: <Network size={14} />, labelKey: 'monitoring.tab.network', chip: { metric: 'network', minWidth: TAB_CHIP_RATE_MIN_WIDTH } },
  { key: 'detailed', icon: <List size={14} />, labelKey: 'monitoring.tab.detailed' },
];
