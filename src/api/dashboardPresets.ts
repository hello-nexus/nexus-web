import { deleteService, fetchService, postService, putService } from './service';
import { exportPresetFile, importDeckKeyPresetFile, type PrivilegedMode } from './presetTransfer';

export interface DashboardPresetsResponse {
  presets: Array<{ id: string; name: string }>;
  activeId: string | null;
}

const PATH = '/dashboard/presets';
const presetPath = (presetId: string) => `${PATH}/${encodeURIComponent(presetId)}`;

export const fetchDashboardPresets = () =>
  fetchService<DashboardPresetsResponse>(PATH);

export const createDashboardPreset = (name: string, fresh?: boolean) =>
  postService<DashboardPresetsResponse>(PATH, fresh ? { name, fresh: true } : { name });

export const renameDashboardPreset = (presetId: string, name: string) =>
  putService<DashboardPresetsResponse>(presetPath(presetId), { name });

export const deleteDashboardPreset = (presetId: string) =>
  deleteService<DashboardPresetsResponse>(presetPath(presetId));

export const activateDashboardPreset = (presetId: string) =>
  postService<DashboardPresetsResponse>(`${presetPath(presetId)}/activate`, {});

export const exportDashboardPreset = (presetId: string, name: string) =>
  exportPresetFile(`${presetPath(presetId)}/export`, name);

export const importDashboardPreset = (file: File, liveName?: string, privileged?: PrivilegedMode) =>
  importDeckKeyPresetFile<DashboardPresetsResponse>(`${PATH}/import`, file, liveName, privileged);
