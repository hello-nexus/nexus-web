import { useEffect, useState } from 'react';
import { fetchDeviceSettings, type DeviceSettingsDevice } from '../../../api/deviceSettings';

/** Present devices and their fields; `loaded` flips once the first fetch settles, a failed one as an empty list. */
export function useDeviceSettings(enabled: boolean): { devices: DeviceSettingsDevice[]; loaded: boolean } {
  const [state, setState] = useState<{ devices: DeviceSettingsDevice[]; loaded: boolean }>({ devices: [], loaded: false });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchDeviceSettings().then(
      devices => { if (!cancelled) setState({ devices, loaded: true }); },
      () => { if (!cancelled) setState({ devices: [], loaded: true }); },
    );
    return () => { cancelled = true; };
  }, [enabled]);
  return state;
}
