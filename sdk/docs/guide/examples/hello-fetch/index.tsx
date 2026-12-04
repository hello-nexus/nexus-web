import { mount, useFetch, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Spinner } from '@hello-nexus/sdk/ui';

interface Settings { latitude: number; longitude: number }
interface Forecast { current?: { temperature_2m: number } }

// A third-party API. The host name must be listed in capabilities.net.fetch, and the
// URL must be https. An app must not call Nexus cloud services.
function App() {
  const { latitude, longitude } = useSettings<Settings>();
  // Settings are numbers once the user has set them. A null URL makes useFetch do nothing.
  const ready = typeof latitude === 'number' && typeof longitude === 'number';
  const url = ready
    ? `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m`
    : null;
  const { data, error, loading } = useFetch<Forecast>(url, { refreshMs: 600_000 });
  return (
    <Stack direction="column" align="center" justify="center" gap={4} grow>
      {loading ? <Spinner /> : null}
      {error ? <Text value="Weather unavailable" tone="bad" size={12} /> : null}
      {data?.current ? <Text value={`${Math.round(data.current.temperature_2m)} C`} size="2.4em" weight="black" tabular /> : null}
    </Stack>
  );
}

mount(App);
