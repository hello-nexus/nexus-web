import { fetchService, postService } from './service';

/** One settable field of a device, as GET /devices/settings describes it. */
export interface DeviceSettingField {
  name: string;
  type: 'int' | 'bool' | 'enum';
  /** Current value as text: a number, "true"/"false", or one of `options`. */
  value: string;
  min?: number;
  max?: number;
  unit?: string;
  options?: string[];
  description?: string;
}

export interface DeviceSettingsDevice {
  id: string;
  name: string;
  family: string;
  fields: DeviceSettingField[];
}

/** Present devices and their fields, from the same adapter registry the AI tools use, without the AI consent filter. */
export async function fetchDeviceSettings(): Promise<DeviceSettingsDevice[]> {
  const res = await fetchService<{ devices?: DeviceSettingsDevice[] }>('/devices/settings');
  return res?.devices ?? [];
}

export async function setDeviceSetting(deviceId: string, field: string, value: number | boolean | string): Promise<boolean> {
  const res = await postService<{ error?: boolean }>(`/devices/settings/${encodeURIComponent(deviceId)}/${encodeURIComponent(field)}`, { value });
  return !!res && !res.error;
}
