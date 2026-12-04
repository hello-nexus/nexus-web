import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Select, Slider, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Param { name: string; min: number; max: number; step: number; default: number }
interface Effect { key: string; name: string; kind: string; params: Param[] }

function App() {
  const effects = useHostAction<{ effects: Effect[] }>('lighting.effects').data?.effects;
  const presets = useHostAction<{ presets: { id: string; name: string }[]; activeId: string | null }>('lighting.presets', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  const [s, set] = useLocalState({ key: 'rainbow', level: {} as Record<string, number> });
  if (!effects) return <Empty title="Loading effects" icon="sparkles" compact />;
  const effect = effects.find((e) => e.key === s.key) ?? effects[0];
  // An unknown key or a name the effect does not declare comes back as ok: false with a message.
  const start = (params: Record<string, number> = {}) => { void dispatch('lighting.setEffect', { key: effect.key, params }); };
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Select
        value={effect.key}
        options={effects.map((e) => ({ value: e.key, label: e.name }))}
        onChange={(key) => { set({ key, level: {} }); void dispatch('lighting.setEffect', { key }); }}
      />
      {effect.params.slice(0, 3).map((p) => (
        <Slider
          key={p.name}
          label={p.name}
          value={s.level[p.name] ?? p.default}
          min={p.min}
          max={p.max}
          step={p.step}
          onInput={(v) => set({ level: { ...s.level, [p.name]: v } })}
          onChange={(v) => start({ [p.name]: v })}
        />
      ))}
      {presets && presets.presets.length ? (
        <ChipGroup
          value={presets.activeId ?? undefined}
          options={presets.presets.map((p) => ({ key: p.id, label: p.name }))}
          onChange={(id) => { void dispatch('lighting.applyPreset', { id }); }}
          wrap
        />
      ) : null}
    </Stack>
  );
}

mount(App);
