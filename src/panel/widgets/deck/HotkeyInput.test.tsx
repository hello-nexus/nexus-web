import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { HotkeyInput } from './HotkeyInput';
import { HOTKEY_PRESET_CATEGORIES } from './hotkeyPresets';
import { I18nProvider } from '../../../lib/i18n';
import en from '../../../locales/en.json';

describe('HotkeyInput capture', () => {
  it('shows the set-hotkey placeholder, then the capture prompt once clicked', () => {
    render(<HotkeyInput value="" onChange={vi.fn()} />);
    expect(screen.getByText('panel.settings.deck.hotkeySet')).toBeInTheDocument();
    fireEvent.click(screen.getByText('panel.settings.deck.hotkeySet'));
    expect(screen.getByText('panel.settings.deck.hotkeyCapture')).toBeInTheDocument();
  });

  it('shows the current value when set and not capturing', () => {
    render(<HotkeyInput value="ctrl+m" onChange={vi.fn()} />);
    expect(screen.getByText('ctrl+m')).toBeInTheDocument();
  });

  it('captures ctrl+m and reports it', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'KeyM', ctrlKey: true });
    expect(onChange).toHaveBeenCalledWith('ctrl+m');
  });

  it('records keypad keys as numpad tokens', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    const cases: Array<[string, string]> = [
      ['Numpad7', 'numpad7'], ['NumpadAdd', 'numpadadd'], ['NumpadEnter', 'numpadenter'],
      ['NumpadEqual', 'numpadequal'], ['NumLock', 'numlock'],
    ];
    for (const [code, token] of cases) {
      fireEvent.click(field);
      fireEvent.keyDown(field, { code, ctrlKey: true });
      expect(onChange).toHaveBeenLastCalledWith(`ctrl+${token}`);
    }
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('enter');
  });

  it('records a global hotkey keypad Enter and Equal as the main-row tokens and skips NumLock', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} global />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'NumpadEnter', ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith('ctrl+enter');
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'NumpadEqual', ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith('ctrl+=');
    onChange.mockClear();
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'NumLock' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('captures the new printscreen and period tokens', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');

    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'PrintScreen', metaKey: true });
    expect(onChange).toHaveBeenLastCalledWith('meta+printscreen');

    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'Period', metaKey: true });
    expect(onChange).toHaveBeenLastCalledWith('meta+.');
  });

  it('ignores keys no injector can send (unmapped ISO extra key)', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'IntlBackslash', ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('captures every punctuation token DeckActionExecutor.CanonicalKey accepts', () => {
    const cases: Array<[string, string]> = [
      ['Comma', ','], ['Slash', '/'], ['Semicolon', ';'], ['Quote', "'"],
      ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\'],
      ['Minus', '-'], ['Equal', '='], ['Backquote', '`'],
    ];
    for (const [code, char] of cases) {
      const onChange = vi.fn();
      const { unmount } = render(<HotkeyInput value="" onChange={onChange} />);
      const field = screen.getByText('panel.settings.deck.hotkeySet');
      fireEvent.click(field);
      fireEvent.keyDown(field, { code, ctrlKey: true });
      expect(onChange).toHaveBeenCalledWith(`ctrl+${char}`);
      unmount();
    }
  });

  it('displays each captured punctuation token as its literal character', () => {
    const chars = [',', '.', '/', ';', "'", '[', ']', '\\', '-', '=', '`'];
    for (const c of chars) {
      const { unmount } = render(<HotkeyInput value={`ctrl+${c}`} onChange={vi.fn()} />);
      expect(screen.getByText(`ctrl+${c}`)).toBeInTheDocument();
      unmount();
    }
  });

  it('ignores a bare modifier keydown, waiting for the following non-modifier key', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    fireEvent.click(field);
    fireEvent.keyDown(field, { code: 'ControlLeft', ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { code: 'KeyX', ctrlKey: true });
    expect(onChange).toHaveBeenCalledWith('ctrl+x');
  });
});

describe('HotkeyInput preset dropdown', () => {
  function openPresets() {
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.hotkeyPreset.placeholder' }));
  }

  it('renders the preset dropdown above the field, showing category headers and entries', () => {
    render(<HotkeyInput value="" onChange={vi.fn()} />);
    openPresets();
    expect(screen.getByText('panel.settings.deck.hotkeyPreset.category.editing')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.hotkeyPreset.cut')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.hotkeyPreset.category.screenshots')).toBeInTheDocument();
    expect(screen.getByText('panel.settings.deck.hotkeyPreset.openGameBar')).toBeInTheDocument();
  });

  it('picking a preset fills the field with its keys, without changing the always-shown placeholder', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    openPresets();
    fireEvent.click(screen.getByText('panel.settings.deck.hotkeyPreset.copy'));
    expect(onChange).toHaveBeenCalledWith('ctrl+c');
    expect(screen.getByRole('button', { name: 'panel.settings.deck.hotkeyPreset.placeholder' })).toBeInTheDocument();
  });

  it('picking a function key or numpad preset fills the field with the same token recording that key emits', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    openPresets();
    fireEvent.click(screen.getAllByText('panel.settings.deck.hotkeyPreset.functionKey')[12]);
    expect(onChange).toHaveBeenLastCalledWith('f13');
    openPresets();
    fireEvent.click(screen.getAllByText('panel.settings.deck.hotkeyPreset.numpadKey')[7]);
    expect(onChange).toHaveBeenLastCalledWith('numpad7');

    const field = screen.getByText('panel.settings.deck.hotkeySet');
    for (const [code, token] of [['F13', 'f13'], ['Numpad7', 'numpad7']]) {
      fireEvent.click(field);
      fireEvent.keyDown(field, { code });
      expect(onChange).toHaveBeenLastCalledWith(token);
    }
  });

  it('labels function key and numpad presets with their interpolated key names', () => {
    const onChange = vi.fn();
    render(
      <I18nProvider initialLanguage="en" initialTranslations={en}>
        <HotkeyInput value="" onChange={onChange} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Preset actions' }));
    expect(screen.getByText('Numpad 7')).toBeInTheDocument();
    fireEvent.click(screen.getByText('F13'));
    expect(onChange).toHaveBeenLastCalledWith('f13');
  });

  it('every key preset matches the token its physical key records', () => {
    const codeFor: Record<string, string> = {
      numpadadd: 'NumpadAdd', numpadsubtract: 'NumpadSubtract', numpadmultiply: 'NumpadMultiply',
      numpaddivide: 'NumpadDivide', numpaddecimal: 'NumpadDecimal', numpadequal: 'NumpadEqual',
      numpadenter: 'NumpadEnter', numlock: 'NumLock', escape: 'Escape', tab: 'Tab', enter: 'Enter',
      insert: 'Insert', delete: 'Delete', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
      up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    };
    const toCode = (token: string) => codeFor[token]
      ?? (/^f\d+$/.test(token) ? token.toUpperCase() : `Numpad${token.slice(6)}`);
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    const keyCategories = HOTKEY_PRESET_CATEGORIES.filter(c => ['functionKeys', 'numpad', 'otherKeys'].includes(c.key));
    for (const preset of keyCategories.flatMap(c => c.presets)) {
      fireEvent.click(field);
      fireEvent.keyDown(field, { code: toCode(preset.keys) });
      expect(onChange).toHaveBeenLastCalledWith(preset.keys);
    }
  });

  it('does not select the category header row itself', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    openPresets();
    const header = screen.getByText('panel.settings.deck.hotkeyPreset.category.general');
    fireEvent.click(header);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('records a bare Esc for the deck hotkey action input (no cancel there)', () => {
    const onChange = vi.fn();
    render(<HotkeyInput value="" onChange={onChange} />);
    const field = screen.getByText('panel.settings.deck.hotkeySet');
    fireEvent.click(field);
    expect(screen.queryByText('hotkeys.cancelHint')).toBeNull();
    fireEvent.keyDown(field, { code: 'Escape' });
    expect(onChange).toHaveBeenCalledWith('escape');
  });
});

describe('HotkeyInput clear button', () => {
  it('renders the clear x only when a value is set and calls onClear', () => {
    const onClear = vi.fn();
    const { rerender } = render(<HotkeyInput value="ctrl+k" onChange={vi.fn()} hidePresets onClear={onClear} />);
    fireEvent.click(screen.getByRole('button', { name: 'hotkeys.clear' }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByText('ctrl+k'));
    rerender(<HotkeyInput value="" onChange={vi.fn()} hidePresets onClear={onClear} />);
    expect(screen.queryByRole('button', { name: 'hotkeys.clear' })).toBeNull();
  });
});
