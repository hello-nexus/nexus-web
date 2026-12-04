// Wording and lookup tables shared by `nexus-app validate` (sdk/cli/validate.mjs) and the host's runtime
// prop check (src/sandbox/propContract.ts), so a diagnostic reads the same from either.

function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** The candidate nearest to `name`, or undefined when none is plausibly a typo of it. */
export function closest(name, candidates) {
  const n = String(name).toLowerCase();
  let best, bd = Infinity;
  for (const c of candidates) {
    const d = c.toLowerCase() === n ? 0 : lev(n, c.toLowerCase());
    if (d < bd) { bd = d; best = c; }
  }
  return bd <= Math.max(2, Math.floor(n.length / 3)) ? best : undefined;
}

export const q = (s) => '`' + s + '`';
export const oneOf = (xs, max = 14) => (xs.length > max ? `${xs.slice(0, max).join(', ')}, ...` : xs.join(', '));
export const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// Reflex names mapped to the SDK's own; a target a component lacks is ignored.
export const PROP_ALIASES = {
  onClick: 'onPress', onTap: 'onPress', onPressed: 'onPress',
  color: 'tone', colour: 'tone', fontSize: 'size', fontWeight: 'weight', textAlign: 'align',
  onInput: 'onValueChange', onSubmit: 'onEnter', onBlur: 'onLeave', onFocus: 'onFocused',
  text: 'value', content: 'value', isDisabled: 'disabled', isOpen: 'open', onClose: 'onCancel',
  title: 'label', percent: 'value', progress: 'value', current: 'value',
  items: 'options', choices: 'options', onSelect: 'onChange', onToggle: 'onChange',
};
export const NO_STYLE = ['style', 'className', 'class', 'css', 'sx', 'id', 'dangerouslySetInnerHTML'];
export const NO_STYLE_FIX = 'there is no style, className or raw DOM: layout and color come from props such as `gap`, `padding`, `align`, `grow` and `tone`';

export const DOM_TO_SDK = {
  div: 'Stack', section: 'Section', header: 'Stack', footer: 'Stack', main: 'Stack', nav: 'Stack', ul: 'Stack', ol: 'Stack', li: 'Stack',
  span: 'Text', p: 'Text', h1: 'Text', h2: 'Text', h3: 'Text', h4: 'Text', label: 'Text', a: 'Text (with `href`)',
  button: 'Button', img: 'Image', input: 'Input', select: 'Select', video: 'Video', canvas: 'Canvas', svg: 'Canvas', hr: 'Divider', br: 'Spacer',
};

export const NAMED_COLORS = {
  red: '#ff0000', green: '#00aa00', blue: '#0000ff', white: '#ffffff', black: '#000000', yellow: '#ffdd00',
  orange: '#ff8800', purple: '#8800ff', pink: '#ff66aa', cyan: '#00ddff', gray: '#808080', grey: '#808080',
};
