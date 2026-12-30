import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrivilegedImport } from './usePrivilegedImport';

const remote = vi.hoisted(() => ({ on: false, forceLan: false }));
vi.mock('../../../api/service', () => ({ get isRemotePaired() { return remote.on; }, isForceLanMode: () => remote.forceLan }));
vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const P = 'presets.transfer.privileged.';
const done = { kind: 'ok' as const };
const done$ = vi.fn();

function Host({ send }: { send: (mode: string) => Promise<{ kind: 'ok' } | { kind: 'privileged'; kinds: string[] }> }) {
  const { run, dialog } = usePrivilegedImport();
  return <><button onClick={() => { void run(send).then(done$); }}>go</button>{dialog}</>;
}

async function start(kinds: string[]) {
  const send = vi.fn(async (mode: string) => (mode === 'ask' ? { kind: 'privileged' as const, kinds } : done));
  render(<Host send={send} />);
  await act(async () => { fireEvent.click(screen.getByText('go')); });
  return send;
}

const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

describe('privileged import', () => {
  beforeEach(() => { remote.on = false; remote.forceLan = false; window.history.replaceState(null, '', '/'); done$.mockClear(); });

  it('lists each kind once, with one line for unknown kinds, and Cancel first', async () => {
    await start(['hotkey', 'hotkeySwitch', 'unlistedApp', 'newKind', 'otherNewKind']);
    expect(screen.getAllByRole('listitem').map(li => li.textContent))
      .toEqual([`${P}kind.hotkey`, `${P}kind.hotkeySwitch`, `${P}kind.unlistedApp`, `${P}kind.other`]);
    expect(screen.getAllByRole('button').slice(1).map(b => b.textContent))
      .toEqual(['confirm.cancel', `${P}withThem`, `${P}withoutThem`]);
  });

  it('imports nothing on Cancel', async () => {
    const send = await start(['text']);
    await press('confirm.cancel');
    expect(send).toHaveBeenCalledTimes(1);
    expect(done$).toHaveBeenCalledWith(null);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it.each([['withThem', 'keep'], ['withoutThem', 'drop']])('%s sends %s', async (button, mode) => {
    const send = await start(['text']);
    await press(P + button);
    expect(send.mock.calls).toEqual([['ask'], [mode]]);
    expect(done$).toHaveBeenCalledWith(done);
  });

  it('drops without asking on a panel page of this PC', async () => {
    window.history.replaceState(null, '', '/panel/abc');
    const send = await start(['text']);
    expect(send.mock.calls).toEqual([['drop']]);
  });

  it('asks on the hosted site that detected the desktop on this PC', async () => {
    remote.on = true;
    remote.forceLan = true;
    const send = await start(['text']);
    expect(send.mock.calls).toEqual([['ask']]);
    expect(screen.getByRole('list')).toBeInTheDocument();
  });

  it('drops without asking on a remote page', async () => {
    remote.on = true;
    const send = await start(['text']);
    expect(send.mock.calls).toEqual([['drop']]);
    expect(screen.queryByRole('list')).toBeNull();
  });
});
