import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWingmanProIntent, hasWingmanProIntent } from '../../../lib/wingmanProIntent';
import { WingmanPage } from './WingmanPage';
import { saveChatDraft } from './chatDraft';
import { CHAT_MIN_HEIGHT } from './widgetsWorkspace';
import styles from './WingmanPage.module.scss';
import { wingmanAskFinished, wingmanAskStarted } from '../../../lib/wingmanActivity';
import { fetchAssistantStatus, type AiAssistantStatus } from '../../../api/aiIntegration';
import {
  askWingman, cancelWingmanAsk, clearWingmanStream, enableWingmanWithAllPermissions, fetchWingmanSession, fetchWingmanStatus, fetchWingmanStream, postWingmanConfig,
  type WingmanExchange, type WingmanStatus,
} from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

const build = vi.hoisted(() => ({ devTools: true, mouse: false }));
vi.mock('../../../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../../../lib/pointerKind', () => ({ useHasMousePointer: () => build.mouse }));

vi.mock('../../../api/wingman', () => ({
  STREAM_PAGE_SIZE: 50,
  enableWingmanWithAllPermissions: vi.fn(),
  fetchWingmanStatus: vi.fn(),
  postWingmanConfig: vi.fn(),
  fetchWingmanStream: vi.fn(),
  fetchWingmanSession: vi.fn(),
  askWingman: vi.fn(),
  cancelWingmanAsk: vi.fn(),
  clearWingmanStream: vi.fn(),
  runWingmanAction: vi.fn(),
}));

vi.mock('./WingmanSetup', () => ({
  WingmanSetup: ({ resumeLocal, onChooseLocal }: { resumeLocal?: boolean; onChooseLocal: () => Promise<boolean> }) => (
    <div>
      {resumeLocal ? 'setup-screen-local' : 'setup-screen'}
      <button type="button" onClick={() => { void onChooseLocal(); }}>choose-local</button>
    </div>
  ),
}));

vi.mock('./WingmanHome', () => ({
  WingmanHome: ({ disabled, blocked, onRun }: { disabled: boolean; blocked?: unknown; onRun: (prompt: string, group: 'analyze' | 'report' | 'build') => void }) => (
    <div data-testid="home">
      {blocked as never}
      <button type="button" disabled={disabled} onClick={() => onRun('analyze it', 'analyze')}>home-analyze</button>
      <button type="button" disabled={disabled} onClick={() => onRun('build it', 'build')}>home-build</button>
    </div>
  ),
}));

const cloud = vi.hoisted(() => ({
  state: { selected: false, usage: null, unavailable: null } as import('./wingmanCloud').WingmanCloudState,
  canOpenBilling: true,
  refresh: vi.fn(async () => {}),
}));
vi.mock('./scan/ScanTab', () => ({ ScanTab: ({ onAsk }: { onAsk: (p: string) => void }) => <button type="button" onClick={() => onAsk('')}>scan-stub</button> }));
vi.mock('../../../hooks/useWingmanCloud', () => ({
  useWingmanCloud: () => ({ ...cloud.state, canOpenBilling: cloud.canOpenBilling, billingReadAt: 0, refresh: cloud.refresh }),
  useRefreshOnBillingChange: () => {},
}));

vi.mock('../../../api/aiIntegration', () => ({ fetchAssistantStatus: vi.fn(), loadModel: vi.fn(), unloadModel: vi.fn(), selectModel: vi.fn(), selectActiveModel: vi.fn() }));
const customEffectsApi = vi.hoisted(() => ({ refresh: vi.fn(() => Promise.resolve()) }));
vi.mock('../../../api/customEffects', () => ({
  CUSTOM_EFFECT_PREFIX: 'custom:',
  customEffectKey: (id: string) => `custom:${id}`,
  refreshCustomEffects: customEffectsApi.refresh,
}));
const lightingApi = vi.hoisted(() => ({
  invalidate: vi.fn(),
  fetchCurrentSync: vi.fn(),
  fetchAnimateSettings: vi.fn(),
  setLightingPaused: vi.fn(),
  startAnimate: vi.fn(),
}));
vi.mock('../../../api/lighting', () => ({
  invalidateShaderSource: lightingApi.invalidate,
  fetchCurrentSync: lightingApi.fetchCurrentSync,
  fetchAnimateSettings: lightingApi.fetchAnimateSettings,
  setLightingPaused: lightingApi.setLightingPaused,
  startAnimate: lightingApi.startAnimate,
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopic: () => null, useTopicCallback: () => undefined }));

const workspace = vi.hoisted(() => ({
  widgets: [{ id: 'local.wingman.cpu', name: 'CPU' }] as { id: string; name: string }[],
  exchangeId: null as string | null,
  creating: false,
  loaded: true,
  select: vi.fn(),
  startNew: vi.fn(),
}));
vi.mock('./WingmanWidgetsTab', async () => {
  const { useCallback, useState } = await import('react');
  return {
  useWidgetsWorkspace: () => {
    const [pickedId, setPickedId] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    const selected = workspace.widgets.find(w => w.id === pickedId) ?? workspace.widgets[0] ?? null;
    const select = useCallback((id: string) => { workspace.select(id); setPickedId(id); setCreating(false); }, []);
    const startNew = useCallback(() => { workspace.startNew(); setCreating(true); }, []);
    return {
      widgets: workspace.widgets, widgetsLoaded: workspace.loaded, selected, changing: workspace.creating || creating ? null : selected, revision: 0,
      select, startNew,
    };
  },
  WingmanPreviewAddButton: ({ workspace: w, onAdd }: { workspace: { selected: { id: string; name: string } | null }; onAdd: (w: { id: string; name: string }) => void }) => (
    w.selected ? <button type="button" onClick={() => onAdd(w.selected!)}>{`add ${w.selected.id}`}</button> : null
  ),
  WingmanPreviewSizeChips: () => <div data-testid="size-chips" />,
  WingmanWidgetsPreviewPane: ({ workspace: w }: { workspace: { selected: { id: string } | null } }) => <div data-testid="preview-pane">{w.selected?.id ?? 'none'}</div>,
  WingmanWidgetsList: ({ workspace: w, onSelect, onNew }: { workspace: { widgets: { id: string; name: string }[] }; onSelect: (id: string) => void; onNew: () => void }) => (
    <ul data-testid="widget-list">
      <li><button type="button" onClick={onNew}>widget-list-plus</button></li>
      {w.widgets.map(x => (
        <li key={x.id}>
          <button type="button" onClick={() => onSelect(x.id)}>{`pick ${x.id}`}</button>
        </li>
      ))}
    </ul>
  ),
  };
});
const lightingWorkspace = vi.hoisted(() => ({
  effects: [{ id: 'wmbeacon', name: 'Beacon', updatedAt: 2, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1, kind: 'code', params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } }] as { id: string; name: string }[],
  creating: false,
  loaded: true,
  select: vi.fn(),
  startNew: vi.fn(),
  notifyWritten: vi.fn(),
  apply: vi.fn(),
}));
vi.mock('./WingmanLightingTab', async () => {
  const { useCallback, useState } = await import('react');
  return {
    useLightingWorkspace: () => {
      const [pickedId, setPickedId] = useState<string | null>(null);
      const [creating, setCreating] = useState(false);
      const selected = lightingWorkspace.effects.find(e => e.id === pickedId) ?? lightingWorkspace.effects[0] ?? null;
      const select = useCallback((id: string) => { lightingWorkspace.select(id); setPickedId(id); setCreating(false); }, []);
      const startNew = useCallback(() => { lightingWorkspace.startNew(); setCreating(true); }, []);
      const notifyWritten = useCallback((id: string, all?: readonly string[]) => { lightingWorkspace.notifyWritten(id, all); setPickedId(id); setCreating(false); }, []);
      return {
        saved: lightingWorkspace.effects,
        effects: lightingWorkspace.effects,
        effectsLoaded: lightingWorkspace.loaded,
        selected: lightingWorkspace.creating || creating ? null : selected,
        selectedAudio: false,
        changing: lightingWorkspace.creating || creating ? null : selected,
        stageHeight: 186,
        select,
        startNew,
        notifyWritten,
        handleDeleted: vi.fn(),
      };
    },
    WingmanLightingApplyButton: ({ workspace: w }: { workspace: { selected: { id: string } | null } }) => (
      w.selected ? <button type="button" onClick={() => lightingWorkspace.apply(w.selected!.id)}>{`apply ${w.selected.id}`}</button> : null
    ),
    WingmanLightingPreviewPane: ({ workspace: w }: { workspace: { selected: { id: string } | null } }) => (
      <div data-testid="lighting-preview-pane">{w.selected?.id ?? 'none'}</div>
    ),
    WingmanLightingList: ({ workspace: w, gpuAvailable, onSelect, onNew }: { workspace: { effects: { id: string; name: string }[] }; gpuAvailable?: boolean; onSelect: (id: string) => void; onNew: () => void }) => (
      <ul data-testid="lighting-list" data-gpu={String(gpuAvailable)}>
        <li><button type="button" onClick={onNew}>lighting-list-plus</button></li>
        {w.effects.map(x => (
          <li key={x.id}>
            <button type="button" onClick={() => onSelect(x.id)}>{`pick-effect ${x.id}`}</button>
          </li>
        ))}
      </ul>
    ),
  };
});
vi.mock('../StorePage/InstallPlacementModal', () => ({
  InstallPlacementModal: ({ app, devices, onDone }: { app: { id: string }; devices: { key: string }[]; onDone: () => void }) => (
    <div role="dialog">{`picker ${app.id} devices=${devices.map(d => d.key).join(',')}`}<button type="button" onClick={onDone}>picker-done</button></div>
  ),
}));
vi.mock('../ServiceRequired', () => ({ ServiceRequired: () => <div>service-required</div> }));

function makeStatus(overrides: Partial<WingmanStatus> = {}): WingmanStatus {
  return {
    available: true,
    busy: false,
    provider: 'anthropic',
    model: 'm1',
    effort: 'medium',
    providers: [{ id: 'anthropic', label: 'Anthropic', available: true, supportsAuthoring: true, models: [{ id: 'm1', label: 'Model 1' }] }],
    ...overrides,
  };
}

function makeExchange(id: string, overrides: Partial<WingmanExchange> = {}): WingmanExchange {
  return {
    id,
    ts: '2026-11-04T10:00:00Z',
    question: `question ${id}`,
    answer: `answer ${id}`,
    provider: 'anthropic',
    model: 'm1',
    effort: 'medium',
    actions: [],
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 4000, cacheWriteTokens: 500, costUsd: 0.5 },
    error: null,
    durationMs: 2500,
    ...overrides,
  };
}

afterEach(() => {
  saveChatDraft('');
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  build.devTools = true;
  build.mouse = false;
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }];
  workspace.exchangeId = null;
  workspace.creating = false;
  workspace.loaded = true;
  lightingWorkspace.effects = [{ id: 'wmbeacon', name: 'Beacon', updatedAt: 2, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1, kind: 'code', params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } }];
  lightingWorkspace.creating = false;
  lightingWorkspace.loaded = true;
  cloud.state = { selected: false, usage: null, unavailable: null };
  cloud.canOpenBilling = true;
  vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus());
  vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant());
  vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false });
  vi.mocked(fetchWingmanSession).mockResolvedValue({ exchanges: [], hasMore: false });
});

function makeAssistant(overrides: Partial<AiAssistantStatus> = {}): AiAssistantStatus {
  return {
    runtimeState: 'running', pull: null, downloadProgress: null, installedModels: [{ id: 'qwen', sizeBytes: 1 }], activeModel: 'qwen',
    catalog: [], gpuMemoryGb: null, busy: null, ...overrides,
  };
}

describe('WingmanPage', () => {
  it('opens the Widgets tab with the preview pinned above the same log, the widget list on the right, and icons on both tabs', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    expect(screen.queryByTestId('preview-pane')).toBeNull();
    expect(screen.getByRole('tab', { name: 'wingman.actions.tab' }).querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'wingman.widgets.tab' }).querySelector('svg')).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    const log = screen.getByRole('log');
    expect(screen.getByTestId('preview-pane')).toHaveTextContent('local.wingman.cpu');
    expect(log.contains(screen.getByTestId('preview-pane'))).toBe(false);
    // The Widgets chat is the selected widget's own conversation: the main stream is not in it.
    expect(screen.queryByText('question e1')).toBeNull();
    expect(screen.getByTestId('widget-list').closest(`.${styles.side}`)).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(screen.queryByTestId('preview-pane')).toBeNull();
    expect(screen.queryByTestId('widget-list')).toBeNull();
  });

  it('adds a Lighting effects tab beside Widgets using the same preview, chat, and catalog layout', async () => {
    const onTabChange = vi.fn();
    render(<WingmanPage serviceOnline onTabChange={onTabChange} />);
    await screen.findByText('question e1');
    const tabs = screen.getAllByRole('tab').map(t => t.textContent);
    expect(tabs.indexOf('wingman.lighting.tab')).toBe(tabs.indexOf('wingman.widgets.tab') + 1);
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.lighting.tab' }));
    expect(onTabChange).toHaveBeenCalledWith('lighting');
    const log = screen.getByRole('log');
    expect(screen.getByTestId('lighting-preview-pane')).toHaveTextContent('wmbeacon');
    expect(log.contains(screen.getByTestId('lighting-preview-pane'))).toBe(false);
    // Isolated per-effect chat: main Actions stream exchanges do not leak in.
    expect(screen.queryByText('question e1')).toBeNull();
    expect(screen.getByTestId('lighting-list').closest(`.${styles.side}`)).not.toBeNull();
    const previewLabel = screen.getByText('wingman.widgets.preview.title');
    const applyBtn = screen.getByRole('button', { name: 'apply wmbeacon' });
    expect(previewLabel.parentElement).toBe(applyBtn.parentElement);
    expect(previewLabel.compareDocumentPosition(applyBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'wingman.clear.button' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'wingman.lighting.tab' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens on the Lighting effects tab from the route, and leaves it for the others', async () => {
    const { rerender } = render(<WingmanPage serviceOnline tab="lighting" />);
    expect(await screen.findByTestId('lighting-list')).toBeInTheDocument();
    rerender(<WingmanPage serviceOnline tab="chat" />);
    await waitFor(() => expect(screen.queryByTestId('lighting-list')).toBeNull());
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('passes the GPU state to the Lighting effects catalog', async () => {
    render(<WingmanPage serviceOnline tab="lighting" gpuAvailable={false} />);
    expect((await screen.findByTestId('lighting-list')).getAttribute('data-gpu')).toBe('false');
  });

  it('tweaks the selected lighting effect and creates a new one using server-side effect sessions', async () => {
    const { lightingSessionKey, isLightingDraftKey } = await import('./lightingWorkspace');
    vi.mocked(askWingman)
      .mockResolvedValueOnce({ kind: 'ok', exchange: makeExchange('le1'), sessionId: 'effect-wmbeacon' } as never)
      .mockResolvedValueOnce({
        kind: 'ok',
        sessionId: 'effect-wmaurora',
        exchange: {
          ...makeExchange('le2'),
          actions: [{ tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmaurora","name":"Aurora","status":"created"}', ts: '2026-01-01T00:00:00Z' }],
        },
      } as never);
    render(<WingmanPage serviceOnline tab="lighting" />);
    await screen.findByTestId('lighting-preview-pane');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'make it warmer' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
    expect(vi.mocked(askWingman).mock.calls[0][0]).toBe('wingman.lighting.askUpdate name=Beacon (wmbeacon) request=make it warmer');
    expect(vi.mocked(askWingman).mock.calls[0][3]).toBe('effect-wmbeacon');
    expect(vi.mocked(askWingman).mock.calls[0][3]).toBe(lightingSessionKey('wmbeacon'));
    // Stays on the Lighting effects tab rather than switching to Actions.
    expect(screen.getByRole('tab', { name: 'wingman.lighting.tab' })).toHaveAttribute('aria-selected', 'true');

    // + starts a new lighting effect with a fresh draft session and brings back the lighting examples.
    fireEvent.click(screen.getByRole('button', { name: 'lighting-list-plus' }));
    expect(screen.getByTestId('lighting-preview-pane')).toHaveTextContent('none');
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.lighting.template.fireflies.title' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(2));
    expect(vi.mocked(askWingman).mock.calls[1][0]).toBe('wingman.lighting.askCreate request=wingman.lighting.template.fireflies.prompt');
    expect(isLightingDraftKey(vi.mocked(askWingman).mock.calls[1][3] as string)).toBe(true);
    await waitFor(() => expect(lightingWorkspace.notifyWritten).toHaveBeenCalledWith('wmaurora', ['wmaurora']));
    expect(lightingApi.invalidate).toHaveBeenCalledWith('custom:wmaurora');
    expect(customEffectsApi.refresh).toHaveBeenCalled();
  });

  it('keeps the chat on the server-attached effect and invalidates all shaders when one draft turn saves two effects', async () => {
    vi.mocked(askWingman).mockResolvedValueOnce({
      kind: 'ok',
      sessionId: 'effect-wmaurora',
      exchange: {
        ...makeExchange('multi1', { question: 'make two', answer: 'Created Aurora and Aurora Pulse.' }),
        actions: [
          { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmaurora","name":"Aurora","status":"created"}', ts: '2026-01-01T00:00:00Z' },
          { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmpulse","name":"Aurora Pulse","status":"created"}', ts: '2026-01-01T00:00:01Z' },
        ],
      },
    } as never);
    lightingWorkspace.effects = [
      { id: 'wmbeacon', name: 'Beacon' },
      { id: 'wmaurora', name: 'Aurora' },
      { id: 'wmpulse', name: 'Aurora Pulse' },
    ];
    render(<WingmanPage serviceOnline tab="lighting" />);
    await screen.findByTestId('lighting-preview-pane');
    fireEvent.click(screen.getByRole('button', { name: 'lighting-list-plus' }));
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.lighting.template.fireflies.title' }));
    await waitFor(() => expect(lightingWorkspace.notifyWritten).toHaveBeenCalledWith('wmaurora', ['wmaurora', 'wmpulse']));
    expect(lightingApi.invalidate).toHaveBeenCalledWith('custom:wmaurora');
    expect(lightingApi.invalidate).toHaveBeenCalledWith('custom:wmpulse');
    expect(screen.getByTestId('lighting-preview-pane')).toHaveTextContent('wmaurora');
    expect(await screen.findByText('Created Aurora and Aurora Pulse.')).toBeInTheDocument();
  });

  it('does not append a ghost exchange after a mid-turn delete, so a same-name recreate starts clean', async () => {
    let resolveAsk!: (v: unknown) => void;
    vi.mocked(askWingman).mockImplementationOnce(() => new Promise(r => { resolveAsk = r; }) as never);
    const { rerender } = render(<WingmanPage serviceOnline tab="lighting" />);
    await screen.findByTestId('lighting-preview-pane');

    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'make it faster' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await screen.findByText('wingman.typing');

    // Mid-turn delete removes wmbeacon; service resolves with sessionId: null (nothing persisted).
    lightingWorkspace.effects = [];
    rerender(<WingmanPage serviceOnline tab="lighting" />);
    await act(async () => {
      resolveAsk({ kind: 'ok', sessionId: null, exchange: makeExchange('ghost1', { question: 'old ghost', answer: 'ghost reply' }) });
    });

    // Recreate under the same deterministic id wmbeacon: chat must show only the fresh exchange, never the deleted ghost.
    vi.mocked(askWingman).mockResolvedValueOnce({
      kind: 'ok',
      sessionId: 'effect-wmbeacon',
      exchange: {
        ...makeExchange('fresh1', { question: 'fresh aurora', answer: 'fresh reply' }),
        actions: [{ tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmbeacon","name":"Beacon","status":"created"}', ts: '2026-01-02T00:00:00Z' }],
      },
    } as never);
    fireEvent.click(screen.getByRole('button', { name: 'lighting-list-plus' }));
    lightingWorkspace.effects = [{ id: 'wmbeacon', name: 'Beacon' }];
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.lighting.template.fireflies.title' }));
    expect(await screen.findByText('fresh reply')).toBeInTheDocument();
    expect(screen.queryByText('ghost reply')).toBeNull();
  });

  it('sends option chips on the Lighting effects tab with target context on the effect session', async () => {
    vi.mocked(fetchWingmanSession).mockResolvedValue({
      exchanges: [makeExchange('opt1', { options: [{ label: 'Faster', prompt: 'Make it faster' }] })],
      hasMore: false,
    });
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('opt2'), sessionId: 'effect-wmbeacon' } as never);
    render(<WingmanPage serviceOnline tab="lighting" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Faster' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
    expect(vi.mocked(askWingman).mock.calls[0][0]).toBe('wingman.lighting.askUpdate name=Beacon (wmbeacon) request=Make it faster');
    expect(vi.mocked(askWingman).mock.calls[0][3]).toBe('effect-wmbeacon');
  });

  it('recovers a lighting draft attached on the service when the ask response is lost on the way', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    vi.mocked(fetchWingmanSession).mockImplementation(async (key: string) => (
      key.startsWith('draft-effect-')
        ? { exchanges: [makeExchange('ld1', { question: 'wingman.lighting.askCreate request=wingman.lighting.template.fireflies.prompt' })], hasMore: false, sessionId: 'effect-wmaurora' }
        : { exchanges: [], hasMore: false }
    ));
    render(<WingmanPage serviceOnline tab="lighting" />);
    await screen.findByTestId('lighting-preview-pane');
    fireEvent.click(screen.getByRole('button', { name: 'lighting-list-plus' }));
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.lighting.template.fireflies.title' }));
    await waitFor(() => expect(lightingWorkspace.select).toHaveBeenCalledWith('wmaurora'));
    expect(screen.queryByText('search.ai.error')).toBeNull();
  });

  it('keeps an in-flight lighting draft ask visible even if the user picks a widget on the Widgets tab meanwhile', async () => {
    let resolveAsk!: (v: unknown) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise(r => { resolveAsk = r; }) as never);
    workspace.widgets = [
      { id: 'local.wingman.cpu', name: 'CPU' },
      { id: 'local.wingman.clock', name: 'Clock' },
    ];
    render(<WingmanPage serviceOnline tab="lighting" />);
    await screen.findByTestId('lighting-preview-pane');
    fireEvent.click(screen.getByRole('button', { name: 'lighting-list-plus' }));
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.lighting.template.fireflies.title' }));
    await screen.findByText('wingman.typing');

    // Switch to Widgets, click a widget, and return to Lighting: lighting draft typing indicator must stay.
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pick local.wingman.clock' }));
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.lighting.tab' }));
    expect(screen.getByText('wingman.typing')).toBeInTheDocument();

    await act(async () => {
      resolveAsk({ kind: 'ok', exchange: makeExchange('ldone'), sessionId: 'effect-wmaurora' });
    });
  });

  it('loads each lighting effect session separately when switching thumbnails', async () => {
    const { lightingSessionKey } = await import('./lightingWorkspace');
    lightingWorkspace.effects = [
      { id: 'wmbeacon', name: 'Beacon' },
      { id: 'wmsweep', name: 'Sweep' },
    ];
    vi.mocked(fetchWingmanSession).mockImplementation(async (key: string) => ({
      exchanges: key === lightingSessionKey('wmsweep') ? [makeExchange('sw1')] : [makeExchange('bc1')],
      hasMore: false,
    }));
    render(<WingmanPage serviceOnline tab="lighting" />);
    expect(await screen.findByText('question bc1')).toBeInTheDocument();
    expect(screen.queryByText('question sw1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'pick-effect wmsweep' }));
    expect(await screen.findByText('question sw1')).toBeInTheDocument();
    expect(screen.queryByText('question bc1')).toBeNull();
  });

  it('keeps the unsent chat text over leaving the page', async () => {
    const first = render(<WingmanPage serviceOnline tab="chat" />);
    fireEvent.input(await screen.findByRole('textbox'), { target: { value: 'make it quieter' } });
    first.unmount();
    render(<WingmanPage serviceOnline tab="chat" />);
    expect(await screen.findByRole('textbox')).toHaveValue('make it quieter');
    expect(askWingman).not.toHaveBeenCalled();
  });

  it('opens on the Lighting effects tab with the routed effect selected and the composer focused, and asks for a change to it', async () => {
    lightingWorkspace.effects = [...lightingWorkspace.effects, { ...lightingWorkspace.effects[0], id: 'wmsweep', name: 'Sweep' }];
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3') } as never);
    render(<WingmanPage serviceOnline tab="lighting:wmsweep" />);
    expect(await screen.findByTestId('lighting-preview-pane')).toHaveTextContent('wmsweep');
    expect(screen.getByRole('tab', { name: 'wingman.lighting.tab' })).toHaveAttribute('aria-selected', 'true');
    const box = screen.getByRole('textbox');
    expect(box).toHaveValue('');
    await waitFor(() => expect(document.activeElement).toBe(box));
    fireEvent.input(box, { target: { value: 'make it blue' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
    expect(vi.mocked(askWingman).mock.calls[0][0]).toBe('wingman.lighting.askUpdate name=Sweep (wmsweep) request=make it blue');
  });

  it('opens on the Widgets tab with the routed widget selected and the composer focused, for an edit request from the dashboard', async () => {
    render(<WingmanPage serviceOnline tab="widgets:local.wingman.cpu" />);
    expect(await screen.findByTestId('preview-pane')).toBeInTheDocument();
    expect(workspace.select).toHaveBeenCalledWith('local.wingman.cpu');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('widget-list').ownerDocument.querySelector('input')));
  });

  it('asks for a change to the selected widget from the Widgets composer, and for a new one when none is targeted', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3') } as never);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'use Fahrenheit' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
    expect(vi.mocked(askWingman).mock.calls[0][0]).toBe('wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=use Fahrenheit');
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
    // The first message spent the suggestions; + starts a new widget and brings them back.
    expect(screen.queryByRole('button', { name: 'wingman.widgets.template.habits.title' })).toBeNull();
    workspace.creating = true;
    fireEvent.click(screen.getByRole('button', { name: 'widget-list-plus' }));
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.template.habits.title' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(2));
    expect(vi.mocked(askWingman).mock.calls[1][0]).toBe('wingman.widgets.askCreate request=wingman.widgets.template.habits.prompt');
  });

  it('counts a widget ask that failed on the way as sent when the stream shows it, and clears the box', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    const prompt = 'wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=add a title';
    vi.mocked(fetchWingmanSession).mockResolvedValue({ exchanges: [makeExchange('e3', { question: prompt })], hasMore: false });
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'add a title' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
    expect(screen.queryByText('search.ai.error')).toBeNull();
  });

  it('never matches an older answer to the same question when a widget ask failed', async () => {
    const prompt = 'wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=again';
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('old', { question: prompt })], hasMore: false });
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    render(<WingmanPage serviceOnline />);
    await screen.findByRole('tab', { name: 'wingman.widgets.tab' });
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'again' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('again'));
  });

  it('keeps the typed text when the failure left no trace', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(screen.getByText('search.ai.error')).toBeInTheDocument());
    expect(screen.getByRole('textbox')).toHaveValue('keep me');
  });

  it('clears the box when the ask is sent, so a follow-up typed during the build survives the ask resolving', async () => {
    let finish: (v: unknown) => void = () => {};
    vi.mocked(askWingman).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'first' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'second' } });
    await act(async () => { finish({ kind: 'error' }); });
    await waitFor(() => expect(screen.getByText('search.ai.error')).toBeInTheDocument());
    expect(screen.getByRole('textbox')).toHaveValue('second');
  });

  it('does not hand the text back when the ask failed on the way but the service is still running it', async () => {
    const prompt = 'wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=add a title';
    // The request dies on the way, and from then on the service reports the ask as running.
    vi.mocked(askWingman).mockImplementation(async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ pending: { id: 'a1', question: prompt } } as never));
      return { kind: 'error' } as never;
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'add a title' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    // The service reports the ask as running once the page refreshes its status: the Stop button is the sign that the failed send has settled.
    await screen.findByRole('button', { name: 'wingman.input.stop' });
    await act(async () => {});
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('keeps text typed while an ask is running when Enter is pressed before it finishes', async () => {
    const prompt = 'wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=add a title';
    vi.mocked(askWingman).mockImplementation(async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ pending: { id: 'a1', question: prompt } } as never));
      return { kind: 'error' } as never;
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'add a title' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await screen.findByRole('button', { name: 'wingman.input.stop' });
    // The service is still running the first ask; a second request typed now is refused at the guard and must stay in the box.
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'another thought' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('another thought'));
    expect(askWingman).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed on each tab when switching between them', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'widget idea' } });
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(screen.getByRole('textbox')).toHaveValue('');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'dim the lights' } });
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    expect(screen.getByRole('textbox')).toHaveValue('widget idea');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(screen.getByRole('textbox')).toHaveValue('dim the lights');
  });

  it('shows an ask failure on the tab that asked, not on Actions', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'tooLong' } as never);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(screen.getByText('wingman.error.tooLong')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(screen.queryByText('wingman.error.tooLong')).toBeNull();
  });

  describe('one chat session per widget', () => {
    const clock = { id: 'local.wingman.clock', name: 'Clock' };
    const sessionPages: Record<string, WingmanExchange[]> = {
      'local.wingman.cpu': [makeExchange('c1', { question: 'cpu question' })],
      'local.wingman.clock': [makeExchange('k1', { question: 'clock question' })],
    };
    beforeEach(() => {
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }, clock];
      vi.mocked(fetchWingmanSession).mockImplementation(async (key: string) => ({ exchanges: sessionPages[key] ?? [], hasMore: false }));
    });

    async function openWidgets() {
      render(<WingmanPage serviceOnline />);
      await screen.findByText('question e1');
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    }

    it('shows only the selected widget\'s conversation, and swaps it when another widget is picked', async () => {
      await openWidgets();
      expect(await screen.findByText('cpu question')).toBeInTheDocument();
      expect(screen.queryByText('clock question')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'pick local.wingman.clock' }));
      expect(await screen.findByText('clock question')).toBeInTheDocument();
      expect(screen.queryByText('cpu question')).toBeNull();
      expect(fetchWingmanSession).toHaveBeenCalledWith('local.wingman.clock');
    });

    it('asks in the selected widget\'s session and leaves the main stream out of it', async () => {
      vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('c2', { question: 'cpu asked' }), sessionId: 'local.wingman.cpu' });
      await openWidgets();
      await screen.findByText('cpu question');
      fireEvent.input(screen.getByRole('textbox'), { target: { value: 'use Fahrenheit' } });
      fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
      expect(await screen.findByText('cpu asked')).toBeInTheDocument();
      expect(vi.mocked(askWingman).mock.calls[0][3]).toBe('local.wingman.cpu');
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
      expect(await screen.findByText('question e1')).toBeInTheDocument();
      expect(screen.queryByText('cpu asked')).toBeNull();
    });

    it('keeps an answer in the session it was asked in when another widget is picked mid-ask', async () => {
      let finish: (v: unknown) => void = () => {};
      vi.mocked(askWingman).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
      await openWidgets();
      await screen.findByText('cpu question');
      fireEvent.input(screen.getByRole('textbox'), { target: { value: 'slow change' } });
      fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
      await waitFor(() => expect(askWingman).toHaveBeenCalled());
      expect(await screen.findByText('wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=slow change')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'pick local.wingman.clock' }));
      await screen.findByText('clock question');
      // The running ask is the CPU widget's: no typing row in the Clock chat.
      expect(screen.queryByText('wingman.widgets.askUpdate name=CPU id=local.wingman.cpu request=slow change')).toBeNull();
      await act(async () => { finish({ kind: 'ok', exchange: makeExchange('c2', { question: 'cpu answer' }), sessionId: 'local.wingman.cpu' }); });
      expect(screen.queryByText('cpu answer')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'pick local.wingman.cpu' }));
      expect(await screen.findByText('cpu answer')).toBeInTheDocument();
    });

    it('keeps cached widget chats while the widget list has not loaded, and drops a removed widget\'s once it has', async () => {
      // After the first read the service answers empty, so only the page's own cache can still show the CPU chat.
      let cpuReads = 0;
      vi.mocked(fetchWingmanSession).mockImplementation(async (key: string) => {
        if (key === 'local.wingman.cpu' && ++cpuReads > 1) return { exchanges: [], hasMore: false };
        return { exchanges: sessionPages[key] ?? [], hasMore: false };
      });
      const { rerender } = render(<WingmanPage serviceOnline tab="widgets" />);
      await screen.findByText('cpu question');
      fireEvent.click(screen.getByRole('button', { name: 'pick local.wingman.clock' }));
      await screen.findByText('clock question');
      // The list reads empty without having loaded (a failed fetch, or offline): nothing is forgotten.
      workspace.loaded = false;
      workspace.widgets = [];
      rerender(<WingmanPage serviceOnline tab="widgets" />);
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }, clock];
      workspace.loaded = true;
      rerender(<WingmanPage serviceOnline tab="widgets" />);
      fireEvent.click(await screen.findByRole('button', { name: 'pick local.wingman.cpu' }));
      expect(await screen.findByText('cpu question')).toBeInTheDocument();
      // Once loaded, a list without the CPU widget forgets its chat.
      fireEvent.click(screen.getByRole('button', { name: 'pick local.wingman.clock' }));
      workspace.widgets = [clock];
      rerender(<WingmanPage serviceOnline tab="widgets" />);
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }, clock];
      rerender(<WingmanPage serviceOnline tab="widgets" />);
      fireEvent.click(await screen.findByRole('button', { name: 'pick local.wingman.cpu' }));
      await waitFor(() => expect(screen.queryByText('cpu question')).toBeNull());
    });

    it('stops paging a widget chat after an older page fails to load', async () => {
      vi.mocked(fetchWingmanSession).mockImplementation(async (key: string, before?: string) => {
        if (before) throw new Error('down');
        return { exchanges: sessionPages[key] ?? [], hasMore: true };
      });
      await openWidgets();
      await screen.findByText('cpu question');
      await waitFor(() => expect(vi.mocked(fetchWingmanSession).mock.calls.filter(c => c[1]).length).toBeGreaterThan(0));
      const olderCalls = () => vi.mocked(fetchWingmanSession).mock.calls.filter(c => c[1]).length;
      const settled = olderCalls();
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(olderCalls()).toBe(settled);
    });

    it('keeps a widget chat in order across a tab switch during its ask', async () => {
      let finish: (v: unknown) => void = () => {};
      vi.mocked(askWingman).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
      await openWidgets();
      await screen.findByText('cpu question');
      fireEvent.input(screen.getByRole('textbox'), { target: { value: 'change it' } });
      fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
      await waitFor(() => expect(askWingman).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
      await act(async () => { finish({ kind: 'ok', exchange: makeExchange('c2', { ts: '2026-11-04T11:00:00Z', question: 'cpu newer' }), sessionId: 'local.wingman.cpu' }); });
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
      await screen.findByText('cpu newer');
      const order = Array.from(screen.getByRole('log').querySelectorAll('[data-exchange-id]')).map(el => el.getAttribute('data-exchange-id'));
      // Newest first in the DOM.
      expect(order).toEqual(['c2', 'c1']);
    });

    it('moves a draft onto its widget when the ask failed on the way after the service made the widget', async () => {
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }];
      vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
      vi.mocked(fetchWingmanSession).mockImplementation(async (key: string) => (
        key.startsWith('draft-')
          ? { exchanges: [makeExchange('n1', { question: 'wingman.widgets.askCreate request=wingman.widgets.template.habits.prompt' })], hasMore: false, sessionId: 'local.wingman.cpu' }
          : { exchanges: sessionPages[key] ?? [], hasMore: false }
      ));
      await openWidgets();
      await screen.findByText('cpu question');
      workspace.creating = true;
      fireEvent.click(screen.getByRole('button', { name: 'widget-list-plus' }));
      fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.template.habits.title' }));
      await waitFor(() => expect(workspace.select).toHaveBeenCalledWith('local.wingman.cpu'));
      expect(screen.queryByText('search.ai.error')).toBeNull();
    });

    it('starts a new widget with an empty draft session, and moves it onto the widget its create made', async () => {
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }];
      vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('n1', { question: 'made it' }), sessionId: 'local.wingman.new' });
      await openWidgets();
      await screen.findByText('cpu question');
      workspace.creating = true;
      fireEvent.click(screen.getByRole('button', { name: 'widget-list-plus' }));
      await waitFor(() => expect(screen.queryByText('cpu question')).toBeNull());
      // The created widget shows up in the list while the ask runs, as the service's created frame would make it.
      workspace.widgets = [{ id: 'local.wingman.cpu', name: 'CPU' }, { id: 'local.wingman.new', name: 'New' }];
      fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.template.habits.title' }));
      await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
      expect(vi.mocked(askWingman).mock.calls[0][3]).toMatch(/^draft-[A-Za-z0-9]{8,}$/);
      workspace.creating = false;
      fireEvent.click(await screen.findByRole('button', { name: 'pick local.wingman.new' }));
      expect(await screen.findByText('made it')).toBeInTheDocument();
    });
  });

  it('opens the screen picker for the widget whose Add was pressed, right after the Preview label on the size chips row, and closes it when done', async () => {
    render(<WingmanPage serviceOnline devices={[{ key: 'q60' } as never]} />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    const previewLabel = screen.getByText('wingman.widgets.preview.title');
    const addBtn = screen.getByRole('button', { name: 'add local.wingman.cpu' });
    const sizeChips = screen.getByTestId('size-chips');
    expect(previewLabel.parentElement).toBe(addBtn.parentElement);
    expect(previewLabel.compareDocumentPosition(addBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(addBtn.compareDocumentPosition(sizeChips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(addBtn);
    expect(screen.getByRole('dialog')).toHaveTextContent('picker local.wingman.cpu devices=q60');
    fireEvent.click(screen.getByRole('button', { name: 'picker-done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a new widget with +, shows the suggestions in the chat column only, and spends them on the first message', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3') } as never);
    workspace.creating = true;
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'widget-list-plus' }));
    expect(workspace.startNew).toHaveBeenCalled();
    const side = screen.getByTestId('widget-list').closest(`.${styles.side}`) as HTMLElement;
    const suggestion = screen.getByRole('button', { name: 'wingman.widgets.template.pet.title' });
    expect(side.contains(suggestion)).toBe(false);
    expect(screen.getByRole('region', { name: 'wingman.chat.title' }).contains(suggestion)).toBe(true);
    fireEvent.click(suggestion);
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'wingman.widgets.template.pet.title' })).toBeNull());
    // Typed text spends them too, and + brings them back.
    fireEvent.click(screen.getByRole('button', { name: 'widget-list-plus' }));
    expect(await screen.findByRole('button', { name: 'wingman.widgets.template.pet.title' })).toBeInTheDocument();
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'a battery gauge' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));
    await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'wingman.widgets.template.pet.title' })).toBeNull());
  });

  it('puts the page controls on the tab row and titles the middle column Preview then Chat', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    const row = screen.getByTestId('view-header-tab-row');
    expect(within(row).queryByRole('radiogroup', { name: 'wingman.picker.provider' })).toBeNull();
    // Clear empties the main stream, so the Widgets tab, whose chats are per widget, does not offer it.
    expect(within(row).queryByRole('button', { name: 'wingman.clear.button' })).toBeNull();
    const preview = screen.getByRole('region', { name: 'wingman.widgets.preview.title' });
    // The chat's minimum height reaches the DOM from the same constant the preview math uses.
    expect((preview.parentElement?.parentElement as HTMLElement).style.getPropertyValue('--wingman-chat-min')).toBe(`${CHAT_MIN_HEIGHT}px`);
    expect(within(preview).getByTestId('size-chips')).toBeInTheDocument();
    const chat = screen.getByRole('region', { name: 'wingman.chat.title' });
    expect(preview.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('preview-pane').compareDocumentPosition(screen.getByRole('log')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(screen.getByRole('region', { name: 'wingman.chat.title' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'wingman.widgets.preview.title' })).toBeNull();
  });

  describe('with nothing made yet', () => {
    const PET = 'wingman.widgets.template.pet.title. wingman.widgets.template.pet.prompt';
    const KOI = 'wingman.lighting.template.koi.title. wingman.lighting.template.koi.prompt';
    const open = async (kind: 'widgets' | 'lighting') => {
      workspace.widgets = [];
      lightingWorkspace.effects = [];
      const view = render(<WingmanPage serviceOnline />);
      await screen.findByText('question e1');
      fireEvent.click(screen.getByRole('tab', { name: `wingman.${kind}.tab` }));
      return view;
    };

    it.each([
      ['widgets', 'preview-pane', 'widget-list'],
      ['lighting', 'lighting-preview-pane', 'lighting-list'],
    ] as const)('explains the %s tab in place of the preview and chat', async (kind, pane, list) => {
      await open(kind);
      expect(screen.getByText(`wingman.${kind}.intro.title`)).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: new RegExp(`^wingman\\.${kind}\\.template\\.`) })).toHaveLength(3);
      expect(screen.queryByTestId(pane)).toBeNull();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.getByTestId(list)).toBeInTheDocument();
    });

    it.each([
      ['widgets', PET, 'wingman.widgets.template.pet.prompt'],
      ['lighting', KOI, 'wingman.lighting.template.koi.prompt'],
    ] as const)('makes a %s template in one click and shows the chat while it works', async (kind, name, prompt) => {
      let finish!: (r: Awaited<ReturnType<typeof askWingman>>) => void;
      vi.mocked(askWingman).mockReturnValueOnce(new Promise(r => { finish = r; }));
      await open(kind);
      fireEvent.click(screen.getByRole('button', { name }));
      await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
      expect(vi.mocked(askWingman).mock.calls[0][0]).toContain(prompt);
      expect(screen.queryByText(`wingman.${kind}.intro.title`)).toBeNull();
      expect(screen.getByRole('textbox')).toBeInTheDocument();
      // A refused first ask keeps the chat, where its notice is.
      await act(async () => { finish({ kind: 'busy' } as never); });
      expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
      expect(screen.queryByText(`wingman.${kind}.intro.title`)).toBeNull();
    });

    it.each([
      ['widgets', 'wingman.intro.own'], ['lighting', 'wingman.intro.own'],
      ['widgets', 'widget-list-plus'], ['lighting', 'lighting-list-plus'],
    ] as const)('opens the empty composer on the %s tab from %s', async (kind, button) => {
      build.mouse = true;
      await open(kind);
      fireEvent.click(screen.getByRole('button', { name: button }));
      expect(screen.queryByText(`wingman.${kind}.intro.title`)).toBeNull();
      await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
      expect(askWingman).not.toHaveBeenCalled();
    });

    it('keeps the composer for text typed before switching tabs', async () => {
      await open('widgets');
      fireEvent.click(screen.getByRole('button', { name: 'wingman.intro.own' }));
      fireEvent.input(screen.getByRole('textbox'), { target: { value: 'a tide table' } });
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.lighting.tab' }));
      expect(screen.getByText('wingman.lighting.intro.title')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
      expect(screen.getByRole('textbox')).toHaveValue('a tide table');
    });

    it('waits for the list before it says nothing was made', async () => {
      workspace.loaded = false;
      await open('widgets');
      expect(screen.queryByText('wingman.widgets.intro.title')).toBeNull();
    });

    it('turns the templates off and says why when Wingman is off', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, enabled: false }));
      await open('widgets');
      expect(screen.getByText('wingman.off')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: PET })).toBeNull();
      expect(screen.getByRole('button', { name: 'wingman.intro.own' })).toBeDisabled();
    });
  });

  it('reports Wingman off rather than a provider that cannot author', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, enabled: false }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    expect(screen.getByText('wingman.off')).toBeInTheDocument();
    expect(screen.queryByText('wingman.widgets.needsCloud')).toBeNull();
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  it('replaces the Widgets composer with a Wingman Cloud note when the provider cannot author', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({
      providers: [{ id: 'anthropic', label: 'Anthropic', available: true, supportsAuthoring: false, models: [{ id: 'm1', label: 'Model 1' }] }],
    }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    expect(screen.getByText('wingman.widgets.needsCloud')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('does not let a local provider author widgets', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({
      provider: 'ollama',
      providers: [{ id: 'ollama', label: 'Local', available: true, models: [{ id: 'm1', label: 'Model 1' }] }],
    }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    fireEvent.click(screen.getByRole('tab', { name: 'wingman.widgets.tab' }));
    expect(screen.getByText('wingman.widgets.needsCloud')).toBeInTheDocument();
  });

  it('renders chat bubbles by role, newest first in the DOM so the newest paints at the bottom', async () => {
    render(<WingmanPage serviceOnline />);

    const question = await screen.findByText('question e1');
    const answer = screen.getByText('answer e1');
    expect(question.className).toContain(styles.userBubble);
    expect(answer.closest(`.${styles.replyBubble}`)).not.toBeNull();
    expect(answer.closest(`.${styles.replyRow}`)?.querySelector('svg')).not.toBeNull();
    const stream = screen.getByRole('log');
    expect(stream.textContent!.indexOf('question e2')).toBeLessThan(stream.textContent!.indexOf('question e1'));
  });

  it('opts chat text into selection: user bubble, Wingman bubble and debug text carry the selectable class', async () => {
    localStorage.setItem('nexus.wingman.debug', 'true');
    render(<WingmanPage serviceOnline />);

    expect((await screen.findByText('question e1'))).toHaveClass('selectable');
    expect(screen.getByText('answer e1').closest(`.${styles.replyBubble}`)).toHaveClass('selectable');
    expect(screen.getAllByText(/anthropic m1/)[0].parentElement).toHaveClass('selectable');
  });

  it('never shows tool names, args, provider, model, tokens or cost without debug', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { actions: [{ tool: 'get_lighting_state', args: { zone: 'a' }, ok: true, summary: 's', ts: '2026-11-04T10:00:01Z' }] })],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    for (const hidden of ['get_lighting_state', 'anthropic', 'm1', /wingman\.usage\.tokens/, /wingman\.usage\.cache/, /wingman\.usage\.cost/, /wingman\.cost\.total/]) {
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/anthropic m1/)).not.toBeInTheDocument();
  });

  it('shows muted debug text under Wingman bubbles and the total cost only with DEV_TOOLS and the toggle on', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { actions: [{ tool: 'get_lighting_state', args: { zone: 'a' }, ok: true, summary: 's', ts: '2026-11-04T10:00:01Z' }] })],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    fireEvent.click(screen.getByRole('switch', { name: 'wingman.debug' }));

    expect(await screen.findByText('get_lighting_state({"zone":"a"})')).toBeInTheDocument();
    expect(screen.getByText(/anthropic m1/)).toBeInTheDocument();
    expect(screen.getByText(/wingman\.usage\.tokens input=100 output=20/)).toBeInTheDocument();
    expect(screen.getByText(/wingman\.usage\.cache read=4[,.\s]?000 write=500/)).toBeInTheDocument();
    expect(screen.getByText(/wingman\.cost\.total cost=.*0\.50/)).toBeInTheDocument();
    expect(localStorage.getItem('nexus.wingman.debug')).toBe('true');
  });

  it('keeps debug hidden in a build without dev tools even when the preference is on, and offers no toggle', async () => {
    build.devTools = false;
    localStorage.setItem('nexus.wingman.debug', 'true');
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    expect(screen.queryByRole('switch', { name: 'wingman.debug' })).not.toBeInTheDocument();
    expect(screen.queryByText(/anthropic m1/)).not.toBeInTheDocument();
  });

  it('has no provider, model or effort picker on the page', async () => {
    localStorage.setItem('nexus.wingman.debug', 'true');
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    expect(screen.queryByRole('radio', { name: 'wingman.effort.high' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.picker.provider' })).not.toBeInTheDocument();
  });

  it('lists only successful changing actions in the side panel, newest first, with timestamps', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [
        makeExchange('e1', { actions: [
          { tool: 'get_lighting_state', args: {}, ok: true, summary: '', ts: '2026-11-04T10:00:01Z' },
          { tool: 'set_static_color', args: { color: '#ffff00' }, ok: true, summary: '', ts: '2026-11-04T10:00:02Z' },
        ] }),
        makeExchange('e2', { actions: [
          { tool: 'set_brightness', args: { percent: 40 }, ok: false, summary: '', ts: '2026-11-04T11:00:00Z' },
          { tool: 'apply_profile', args: { profile: 'Gaming' }, ok: true, summary: '', ts: '2026-11-04T11:00:01Z' },
        ] }),
      ],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const panel = screen.getByRole('region', { name: 'wingman.history.title' });
    const entries = Array.from(panel.querySelectorAll('li > button:first-of-type'));
    expect(entries.map((b) => b.querySelector('span')?.textContent)).toEqual([
      'wingman.history.profile profile=Gaming',
      'wingman.history.lightingColor color=#ffff00',
    ]);
    expect(entries[0].querySelector('time')?.getAttribute('dateTime')).toBe('2026-11-04T11:00:01Z');
  });

  it('scrolls the chat to the exchange behind a history entry', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { actions: [{ tool: 'stop_lighting', args: {}, ok: true, summary: '', ts: '2026-11-04T10:00:02Z' }] }), makeExchange('e2')],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    fireEvent.click(screen.getByRole('button', { name: 'wingman.history.jump' }));

    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(document.querySelector('[data-exchange-id="e1"]'));
  });

  it('shows the pending question with a typing indicator from the service status, across a remount', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ pending: { question: 'still working?', startedAt: '2026-11-04T10:00:00Z' } }));
    const first = render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('still working?')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('wingman.typing');
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled();
    expect(screen.queryByText('wingman.busy')).not.toBeInTheDocument();
    first.unmount();

    render(<WingmanPage serviceOnline />);
    expect(await screen.findByText('still working?')).toBeInTheDocument();
  });

  it('Stop on an ask started on another surface cancels the id the status reports', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ pending: { id: 'from-search', question: 'still working?', startedAt: '2026-11-04T10:00:00Z' } }));
    vi.mocked(cancelWingmanAsk).mockResolvedValue(true);
    render(<WingmanPage serviceOnline />);

    fireEvent.click(await screen.findByRole('button', { name: 'wingman.input.stop' }));

    expect(cancelWingmanAsk).toHaveBeenCalledWith('from-search');
  });

  it('refetches the stream and re-enables input once the service clears the pending ask', async () => {
    vi.mocked(fetchWingmanStatus)
      .mockResolvedValueOnce(makeStatus({ pending: { question: 'in flight', startedAt: '2026-11-04T10:00:00Z' } }))
      .mockResolvedValue(makeStatus());
    render(<WingmanPage serviceOnline />);
    await screen.findByText('in flight');
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1'), makeExchange('e2'), makeExchange('e3', { question: 'in flight', answer: 'finished answer' })],
      hasMore: false,
    });

    expect(await screen.findByText('finished answer', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled();
  });

  it('offers option buttons only under the latest exchange and sends the tapped prompt', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [
        makeExchange('e1', { options: [{ label: 'Old option', prompt: 'old prompt' }] }),
        makeExchange('e2', { options: [{ label: 'Make it blue', prompt: 'set the lighting to blue' }, { label: 'Dim it', prompt: 'dim the lighting' }] }),
      ],
      hasMore: false,
    });
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3', { question: 'set the lighting to blue', answer: 'done blue' }) });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    expect(screen.queryByRole('button', { name: 'Old option' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make it blue' }));

    expect(await screen.findByText('done blue')).toBeInTheDocument();
    expect(askWingman).toHaveBeenCalledWith('set the lighting to blue', expect.any(String));
    expect(screen.queryByRole('button', { name: 'Make it blue' })).not.toBeInTheDocument();
  });

  it('focuses the ask field once the page is ready and again after an ask, but never on touch-only surfaces', async () => {
    build.mouse = true;
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3', { answer: 'another' }) });
    const { unmount } = render(<WingmanPage serviceOnline />);
    const input = await screen.findByRole('textbox', { name: 'wingman.input.placeholder' });
    await waitFor(() => expect(input).toHaveFocus());

    (document.activeElement as HTMLElement).blur();
    fireEvent.input(input, { target: { value: 'next' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('another');
    await waitFor(() => expect(input).toHaveFocus());
    unmount();

    build.mouse = false;
    render(<WingmanPage serviceOnline />);
    const touchInput = await screen.findByRole('textbox', { name: 'wingman.input.placeholder' });
    await waitFor(() => expect(touchInput).not.toBeDisabled());
    expect(touchInput).not.toHaveFocus();
  });

  it('offers Turn on Wingman when the master switch is off and turns it on with all permissions', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ enabled: false, available: false }));
    vi.mocked(enableWingmanWithAllPermissions).mockResolvedValue(null as never);
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('wingman.off')).toBeInTheDocument();
    expect(screen.queryByText('wingman.unavailable')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.turnOn' }));
    await waitFor(() => expect(enableWingmanWithAllPermissions).toHaveBeenCalled());
  });

  it('shows an exchange error as an alert and renders answer HTML as text', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { error: 'provider timed out', answer: '<script>alert(1)</script>' })],
      hasMore: false,
    });
    const { container } = render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('provider timed out')).toBeInTheDocument();
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('loads the next older page, before the oldest loaded exchange, only near the old end of the scroll', async () => {
    // jsdom has no layout: report a tall scroller so the first page is not auto-extended to fill the viewport.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.mocked(fetchWingmanStream)
      .mockResolvedValueOnce({ exchanges: [makeExchange('e3'), makeExchange('e4')], hasMore: true })
      .mockResolvedValueOnce({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e3');
    const stream = screen.getByRole('log');

    stream.scrollTop = 0;
    fireEvent.scroll(stream);
    expect(fetchWingmanStream).toHaveBeenCalledTimes(1);

    stream.scrollTop = -690;
    fireEvent.scroll(stream);

    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(fetchWingmanStream).toHaveBeenLastCalledWith('e3');
    // Newest first in the DOM (column-reverse paints it at the bottom).
    const text = stream.textContent!;
    expect(text.indexOf('question e4')).toBeLessThan(text.indexOf('question e3'));
    expect(text.indexOf('question e3')).toBeLessThan(text.indexOf('question e2'));
    expect(text.indexOf('question e2')).toBeLessThan(text.indexOf('question e1'));
  });

  it('sends a question on Enter and appends the answer at the bottom', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3', { question: 'new one', answer: 'fresh answer' }) });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'new one' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('fresh answer')).toBeInTheDocument();
    expect(askWingman).toHaveBeenCalledWith('new one', expect.any(String));
  });

  it('shows the busy notice on a 409 and keeps the text for a retry', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ busy: true }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'again' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
    expect(screen.queryByText('question again')).not.toBeInTheDocument();
  });

  it('clears history only after the confirm dialog, emptying both the chat and the action panel', async () => {
    vi.mocked(clearWingmanStream).mockResolvedValue(true);
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { actions: [{ tool: 'stop_lighting', args: {}, ok: true, summary: '', ts: '2026-11-04T10:00:02Z' }] }), makeExchange('e2')],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    expect(screen.getByRole('button', { name: /wingman\.history\.lightingStop/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
    expect(clearWingmanStream).not.toHaveBeenCalled();
    expect(screen.getByText('question e1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'wingman.clear.button')!);

    await waitFor(() => expect(clearWingmanStream).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('question e1')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /wingman\.history\.lightingStop/ })).not.toBeInTheDocument();
    expect(screen.getByText('wingman.history.empty')).toBeInTheDocument();
  });

  it('disables the input and explains when Wingman is unavailable', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('wingman.unavailable')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).toBeDisabled();
  });

  it('lets a blocked Wingman Pro user open Settings > Wingman, with no provider switch on the page', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
    cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
    const onOpenSettings = vi.fn();
    render(<WingmanPage serviceOnline tab="chat" onOpenSettings={onOpenSettings} />);

    fireEvent.click(await screen.findByRole('button', { name: 'wingman.mode.change' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('radiogroup', { name: 'wingman.picker.provider' })).toBeNull();
  });

  describe('Home tab', () => {
    it('is not offered while Wingman Local is selected', async () => {
      render(<WingmanPage serviceOnline />);
      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'wingman.home.tab' })).toBeNull();
      expect(screen.queryByTestId('home')).toBeNull();
    });

    it('is the default tab for Wingman Pro and keeps Chat and Widgets', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      render(<WingmanPage serviceOnline />);
      expect(await screen.findByTestId('home')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'wingman.home.tab' })).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.actions.tab' }));
      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(screen.queryByTestId('home')).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'wingman.home.tab' }));
      expect(await screen.findByTestId('home')).toBeInTheDocument();
    });

    it('does not take the page from a user who has typed into Chat before Wingman Pro was known', async () => {
      const { rerender } = render(<WingmanPage serviceOnline />);
      fireEvent.input(await screen.findByRole('textbox', { name: 'wingman.input.placeholder' }), { target: { value: 'half a question' } });
      cloud.state = { selected: true, usage: null, unavailable: null };
      rerender(<WingmanPage serviceOnline />);
      expect(screen.queryByTestId('home')).toBeNull();
      expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).toHaveValue('half a question');
    });

    it('moves an untouched page to Home once Wingman Pro is known', async () => {
      const { rerender } = render(<WingmanPage serviceOnline />);
      expect(await screen.findByRole('log')).toBeInTheDocument();
      cloud.state = { selected: true, usage: null, unavailable: null };
      rerender(<WingmanPage serviceOnline />);
      expect(await screen.findByTestId('home')).toBeInTheDocument();
    });

    it('marks the Wingman Pro intent when billing is opened from Home, so checkout or sign-in returns to Wingman', async () => {
      clearWingmanProIntent();
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
      cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
      const onOpenBilling = vi.fn();
      render(<WingmanPage serviceOnline onOpenBilling={onOpenBilling} />);
      fireEvent.click(await screen.findByRole('button', { name: 'wingman.cloud.openBilling' }));
      expect(onOpenBilling).toHaveBeenCalledTimes(1);
      expect(hasWingmanProIntent()).toBe(true);
      clearWingmanProIntent();
    });

    it('shows Home, not the setup screen, for a blocked Wingman Pro with an empty stream', async () => {
      vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false } as never);
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
      cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
      render(<WingmanPage serviceOnline />);
      expect(await screen.findByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
      expect(screen.queryByText('setup-screen')).toBeNull();
    });

    it('opens on the tab a route names, not on Home', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      render(<WingmanPage serviceOnline tab="chat" />);
      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(screen.queryByTestId('home')).toBeNull();
    });

    it('sends an analyze example in Chat', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      render(<WingmanPage serviceOnline />);
      fireEvent.click(await screen.findByRole('button', { name: 'home-analyze' }));
      await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
      expect(vi.mocked(askWingman).mock.calls[0][0]).toBe('analyze it');
      expect(await screen.findByRole('log')).toBeInTheDocument();
    });

    it('sends a build example through the widget flow', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      render(<WingmanPage serviceOnline />);
      fireEvent.click(await screen.findByRole('button', { name: 'home-build' }));
      await waitFor(() => expect(askWingman).toHaveBeenCalledTimes(1));
      expect(vi.mocked(askWingman).mock.calls[0][0]).toContain('build it');
      expect(vi.mocked(askWingman).mock.calls[0][1]).toBeDefined();
    });

    it('shows the blocked state on Home and disables the examples', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
      cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
      render(<WingmanPage serviceOnline />);
      expect(await screen.findByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'home-analyze' })).toBeDisabled();
    });
  });

  it('names why Wingman Cloud cannot run in place of the generic notice, with the way to Billing', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
    cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
    const onOpenBilling = vi.fn();
    render(<WingmanPage serviceOnline tab="chat" onOpenBilling={onOpenBilling} />);

    expect(await screen.findByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
    expect(screen.queryByText('wingman.unavailable')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.cloud.openBilling' }));
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });

  it('names the reason without a Billing link while billing does not exist for the account', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'not_entitled' }));
    cloud.state = { selected: true, usage: null, unavailable: { reason: 'not_entitled', resetsAt: null } };
    cloud.canOpenBilling = false;
    render(<WingmanPage serviceOnline tab="chat" onOpenBilling={vi.fn()} />);

    expect(await screen.findByText('wingman.cloud.unavailable.notEntitled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.cloud.openBilling' })).not.toBeInTheDocument();
  });

  it('shows the reset date a refused ask carried when the status names none', async () => {
    cloud.state = { selected: true, usage: null, unavailable: null };
    render(<WingmanPage serviceOnline tab="chat" />);
    const input = await screen.findByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'hello' } });

    vi.mocked(askWingman).mockImplementation(async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'allowance_exhausted' }));
      cloud.state = { selected: true, usage: null, unavailable: { reason: 'allowance_exhausted', resetsAt: null } };
      return { kind: 'unavailable', reason: 'allowance_exhausted', resetsAt: '2027-01-10T12:00:00Z' };
    });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.input.send' }));

    expect(await screen.findByText(/^wingman\.cloud\.unavailable\.allowanceExhaustedUntil/)).toBeInTheDocument();
    expect(screen.getByText(/Jan 10, 2027/)).toBeInTheDocument();
  });

  it('keeps the status reset date over a refused ask\'s', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false, reason: 'allowance_exhausted' }));
    cloud.state = { selected: true, usage: null, unavailable: { reason: 'allowance_exhausted', resetsAt: '2027-02-01T12:00:00Z' } };
    render(<WingmanPage serviceOnline tab="chat" />);
    expect(await screen.findByText(/Feb 1, 2027/)).toBeInTheDocument();
  });

  it('notes under the answer when the model was cut off, and leaves the answer as it is', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1', { truncated: true }), makeExchange('e2')], hasMore: false });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('answer e1')).toBeInTheDocument();
    expect(screen.getAllByText('wingman.truncated')).toHaveLength(1);
    const cutOff = screen.getByText('wingman.truncated').closest('article');
    expect(cutOff).toHaveAttribute('data-exchange-id', 'e1');
  });

  it('shows the Wingman Pro usage bar beside the tabs while Wingman Pro is selected', async () => {
    cloud.state = { selected: true, usage: { usedPercent: 42, resetsAt: null, exhausted: false }, unavailable: null };
    render(<WingmanPage serviceOnline />);
    expect(await screen.findByText(/^wingman\.cloud\.usage\.percent/)).toBeInTheDocument();
  });

  it('shows no Wingman Pro usage while Local is selected', async () => {
    cloud.state = { selected: false, usage: { usedPercent: 42, resetsAt: null, exhausted: false }, unavailable: null };
    render(<WingmanPage serviceOnline />);
    expect(await screen.findByRole('log')).toBeInTheDocument();
    expect(screen.queryByText(/^wingman\.cloud\.usage\.percent/)).not.toBeInTheDocument();
  });

  it('shows nothing for the usage while it is still unknown', async () => {
    cloud.state = { selected: true, usage: null, unavailable: null };
    render(<WingmanPage serviceOnline tab="chat" />);
    expect(await screen.findByRole('log')).toBeInTheDocument();
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
  });

  it('has no provider switch in the page header', async () => {
    render(<WingmanPage serviceOnline />);
    expect(await screen.findByRole('log')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'wingman.picker.provider' })).not.toBeInTheDocument();
    expect(screen.queryByText('wingman.mode.local')).not.toBeInTheDocument();
  });

  it('has no separator above the composer: it is marked as a section aside', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    expect(input.closest('[data-settings-aside]')).not.toBeNull();
  });

  it('keeps the input editable while Wingman works, does not send on Enter, and swaps Send for Stop', async () => {
    let finish: (v: Awaited<ReturnType<typeof askWingman>>) => void = () => {};
    vi.mocked(askWingman).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });

    fireEvent.input(input, { target: { value: 'first' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByRole('button', { name: 'wingman.input.stop' });

    expect(screen.queryByRole('button', { name: 'wingman.input.send' })).not.toBeInTheDocument();
    expect(input).not.toBeDisabled();
    fireEvent.input(input, { target: { value: 'second draft' } });
    expect(input).toHaveValue('second draft');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(askWingman).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('second draft');

    await act(async () => { finish({ kind: 'ok', exchange: makeExchange('e3', { question: 'first', answer: 'done' }) }); });
    expect(await screen.findByRole('button', { name: 'wingman.input.send' })).toBeInTheDocument();
    expect(input).toHaveValue('second draft');
  });

  it('Stop cancels the ask, renders the stopped exchange with a muted note, and the draft can be sent at once', async () => {
    let finish: (v: Awaited<ReturnType<typeof askWingman>>) => void = () => {};
    vi.mocked(askWingman).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    vi.mocked(cancelWingmanAsk).mockImplementation(async () => {
      finish({ kind: 'ok', exchange: makeExchange('e3', { question: 'first', answer: '', usage: null, stopped: true }) });
      return true;
    });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });

    fireEvent.input(input, { target: { value: 'first' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.input(input, { target: { value: 'send me next' } });
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.input.stop' }));

    expect(await screen.findByText('wingman.stopped')).toBeInTheDocument();
    expect(cancelWingmanAsk).toHaveBeenCalledTimes(1);
    expect(cancelWingmanAsk).toHaveBeenCalledWith(vi.mocked(askWingman).mock.calls[0][1]);
    const send = await screen.findByRole('button', { name: 'wingman.input.send' });
    expect(input).toHaveValue('send me next');

    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e4', { question: 'send me next', answer: 'second answer' }) });
    fireEvent.click(send);
    expect(await screen.findByText('second answer')).toBeInTheDocument();
    expect(askWingman).toHaveBeenLastCalledWith('send me next', expect.any(String));
  });

  it('renders the service-required state offline without fetching', () => {
    render(<WingmanPage serviceOnline={false} />);
    expect(screen.getByText('service-required')).toBeInTheDocument();
    expect(fetchWingmanStream).not.toHaveBeenCalled();
  });

  it('picks up an exchange added by an ask from another surface once it finishes, and swaps Send for Stop meanwhile', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1'), makeExchange('e2'), makeExchange('e9', { question: 'from search' })],
      hasMore: false,
    });

    act(() => { wingmanAskStarted(); });
    expect(screen.getByRole('button', { name: 'wingman.input.stop' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.input.send' })).not.toBeInTheDocument();
    act(() => { wingmanAskFinished(); });

    expect(await screen.findByText('from search')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled();
  });

  it('does not resurrect history when an older page resolves after Clear stream', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    let resolveOlder!: (v: { exchanges: WingmanExchange[]; hasMore: boolean }) => void;
    vi.mocked(fetchWingmanStream)
      .mockResolvedValueOnce({ exchanges: [makeExchange('e3')], hasMore: true })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOlder = resolve; }));
    vi.mocked(clearWingmanStream).mockResolvedValue(true);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e3');
    const stream = screen.getByRole('log');
    stream.scrollTop = -690;
    fireEvent.scroll(stream);
    await waitFor(() => expect(fetchWingmanStream).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'wingman.clear.button')!);
    await waitFor(() => expect(screen.queryByText('question e3')).not.toBeInTheDocument());

    await act(async () => { resolveOlder({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: true }); });
    expect(screen.queryByText('question e1')).not.toBeInTheDocument();
  });

  it('keeps an exchange that finished before a slow first load resolved', async () => {
    let resolveFirst!: (v: { exchanges: WingmanExchange[]; hasMore: boolean }) => void;
    vi.mocked(fetchWingmanStream).mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e5', { question: 'fast one', answer: 'fast answer' }) });
    render(<WingmanPage serviceOnline />);
    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled());

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'fast one' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('fast answer')).toBeInTheDocument();

    await act(async () => { resolveFirst({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false }); });
    expect(screen.getByText('fast answer')).toBeInTheDocument();
    expect(screen.getByText('question e1')).toBeInTheDocument();
  });

  it('stops fetching older pages when one adds nothing new, instead of looping', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1')], hasMore: true });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

    expect(vi.mocked(fetchWingmanStream).mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('clears the load error after a later successful load', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValueOnce(null);
    render(<WingmanPage serviceOnline />);
    expect(await screen.findByText('wingman.error.load')).toBeInTheDocument();

    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1')], hasMore: false });
    act(() => { wingmanAskStarted(); });
    act(() => { wingmanAskFinished(); });

    await screen.findByText('question e1');
    expect(screen.queryByText('wingman.error.load')).not.toBeInTheDocument();
  });

  it('shows the setup choice instead of the empty stream while no provider is available', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('setup-screen')).toBeInTheDocument();
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('shows the stream, not setup, once a provider is available', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByRole('log')).toBeInTheDocument();
    expect(screen.queryByText('setup-screen')).not.toBeInTheDocument();
  });

  it('keeps existing history visible when the provider is unavailable', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(screen.queryByText('setup-screen')).not.toBeInTheDocument();
  });

  describe('local setup across a remount', () => {
    const localStatus = () => makeStatus({
      provider: 'ollama',
      model: 'qwen',
      providers: [{ id: 'ollama', label: 'Local', available: true, models: [{ id: 'qwen', label: 'Qwen' }] }],
    });

    it('shows the setup, not the chat, when the page remounts while the selected model is still downloading', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({
        installedModels: [],
        busy: { kind: 'pullingModel', model: 'qwen' },
        pull: { model: 'qwen', status: 'pulling', received: 10, total: 100 },
      }));
      const first = render(<WingmanPage serviceOnline />);
      expect(await screen.findByText('setup-screen-local')).toBeInTheDocument();
      first.unmount();

      render(<WingmanPage serviceOnline />);
      expect(await screen.findByText('setup-screen-local')).toBeInTheDocument();
      expect(screen.queryByRole('log')).not.toBeInTheDocument();
    });

    it('reopens the local screen when the selected model is gone but another is installed', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue({ ...localStatus(), available: false, reason: 'model_not_installed' });
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ activeModel: 'qwen', installedModels: [{ id: 'other', sizeBytes: 1 }] }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByText('setup-screen-local')).toBeInTheDocument();
    });

    it('shows an error notice with a way to the setup when the runtime is unreachable', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue({ ...localStatus(), available: false, reason: 'runtime_unreachable' });
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ installedModels: [{ id: 'qwen', sizeBytes: 1 }] }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByText('wingman.model.unreachable')).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'wingman.mode.change' }));
      expect(await screen.findByText('setup-screen')).toBeInTheDocument();
    });

    it('choosing Local turns on the master and every permission and selects the local provider', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({
        available: false,
        enabled: false,
        providers: [
          { id: 'anthropic', label: 'Anthropic', available: true, models: [{ id: 'm1', label: 'Model 1' }] },
          { id: 'ollama', label: 'Local', available: true, models: [{ id: 'qwen', label: 'Qwen' }] },
        ],
      }));
      vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false });
      vi.mocked(enableWingmanWithAllPermissions).mockResolvedValue({} as never);
      vi.mocked(postWingmanConfig).mockResolvedValue(localStatus());
      render(<WingmanPage serviceOnline />);

      fireEvent.click(await screen.findByRole('button', { name: 'choose-local' }));
      await waitFor(() => expect(enableWingmanWithAllPermissions).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(postWingmanConfig).toHaveBeenCalledWith({ provider: 'ollama', model: 'qwen' }));
    });

    it('shows the chooser, not the chat and not the local screen, for a fresh install with nothing in progress', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ runtimeState: 'notInstalled', installedModels: [], activeModel: '' }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByText('setup-screen')).toBeInTheDocument();
      expect(screen.queryByText('setup-screen-local')).not.toBeInTheDocument();
      expect(screen.queryByRole('log')).not.toBeInTheDocument();
    });

    it('reopens the local screen for a runtime install in progress', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ runtimeState: 'downloading', installedModels: [], activeModel: '', busy: { kind: 'installingRuntime' } }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByText('setup-screen-local')).toBeInTheDocument();
    });

    it('keeps the chat and shows a starting notice while the runtime starts with a model installed', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ ...localStatus(), available: false, reason: 'runtime_starting' }));
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ runtimeState: 'starting', installedModels: [{ id: 'qwen', sizeBytes: 1 }] }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(await screen.findByText('wingman.model.starting')).toBeInTheDocument();
      expect(screen.queryByText(/setup-screen/)).not.toBeInTheDocument();
    });

    it('says the model is loading, not downloading, while it loads, and ignores a pull of another model', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ busy: { kind: 'loadingModel', model: 'qwen' } }));
      const first = render(<WingmanPage serviceOnline />);
      expect(await screen.findByText('wingman.model.loading')).toBeInTheDocument();
      first.unmount();

      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({ busy: { kind: 'pullingModel', model: 'other' }, pull: { model: 'other', status: 'pulling', received: 1, total: 10 } }));
      render(<WingmanPage serviceOnline />);
      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(screen.queryByText('wingman.model.downloadingWait')).not.toBeInTheDocument();
    });

    it('shows the GPU model control and the Chat card header once the model is ready', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({
        installedModels: [{ id: 'qwen' } as AiAssistantStatus['installedModels'][number]],
        loadedModel: { id: 'qwen', vramGb: 4, sizeGb: 3 },
      }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByText('wingman.model.loaded model=qwen')).toBeInTheDocument();
      expect(screen.getAllByText('wingman.actions.tab').length).toBeGreaterThan(0);
    });

    it('shows the chat once the selected model is installed', async () => {
      vi.mocked(fetchWingmanStatus).mockResolvedValue(localStatus());
      vi.mocked(fetchAssistantStatus).mockResolvedValue(makeAssistant({
        installedModels: [{ id: 'qwen' } as AiAssistantStatus['installedModels'][number]],
      }));
      render(<WingmanPage serviceOnline />);

      expect(await screen.findByRole('log')).toBeInTheDocument();
      expect(screen.queryByText('setup-screen-local')).not.toBeInTheDocument();
    });
  });

  describe('tab history', () => {
    it('reports every tab change to the host so Back returns to it, and follows the route when Back changes it', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      const onTabChange = vi.fn();
      const { rerender } = render(<WingmanPage serviceOnline tab="scan" onTabChange={onTabChange} />);
      expect(await screen.findByRole('button', { name: 'scan-stub' })).toBeInTheDocument();
      // Scan -> chat (the Ask hand-off): the page records the chat as a history entry.
      fireEvent.click(screen.getByRole('button', { name: 'scan-stub' }));
      expect(onTabChange).toHaveBeenLastCalledWith('chat');
      rerender(<WingmanPage serviceOnline tab="chat" onTabChange={onTabChange} />);
      expect(screen.queryByRole('button', { name: 'scan-stub' })).toBeNull();
      // Back: the route returns to the Scan subtab and the Scan tab is shown again.
      rerender(<WingmanPage serviceOnline tab="scan" onTabChange={onTabChange} />);
      expect(await screen.findByRole('button', { name: 'scan-stub' })).toBeInTheDocument();
      // A tab click is recorded too, and Home is a routable tab.
      fireEvent.click(screen.getByRole('tab', { name: /wingman\.home\.tab/ }));
      expect(onTabChange).toHaveBeenLastCalledWith('home');
    });

    it('treats no subtab as Home, so Back from a tab change returns to it', async () => {
      cloud.state = { selected: true, usage: null, unavailable: null };
      const onTabChange = vi.fn();
      const { rerender } = render(<WingmanPage serviceOnline tab={null} onTabChange={onTabChange} />);
      fireEvent.click(await screen.findByRole('tab', { name: /wingman\.scan\.tab/ }));
      expect(onTabChange).toHaveBeenLastCalledWith('scan');
      rerender(<WingmanPage serviceOnline tab="scan" onTabChange={onTabChange} />);
      expect(await screen.findByRole('button', { name: 'scan-stub' })).toBeInTheDocument();
      rerender(<WingmanPage serviceOnline tab={null} onTabChange={onTabChange} />);
      expect(screen.queryByRole('button', { name: 'scan-stub' })).toBeNull();
      expect(screen.getByRole('tab', { name: /wingman\.home\.tab/ })).toHaveAttribute('aria-selected', 'true');
    });
  });
});
