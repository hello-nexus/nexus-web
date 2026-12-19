import { describe, expect, it } from 'vitest';
import { isRepBlockedElement } from './repAccess';

function tree(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
}

describe('isRepBlockedElement', () => {
  it('blocks anything inside a no-rep region and nothing outside', () => {
    const host = tree('<div id="a" data-assist-no-rep><button id="b"></button></div><button id="c"></button>');
    expect(isRepBlockedElement(host.querySelector('#b'))).toBe(true);
    expect(isRepBlockedElement(host.querySelector('#c'))).toBe(false);
    expect(isRepBlockedElement(null)).toBe(false);
  });

  it('lets a dismiss control inside the region through, but not a blocked part inside the dismiss control', () => {
    const host = tree(
      '<div data-assist-no-rep><button id="x" data-assist-rep-dismiss><span id="i"></span></button>' +
      '<button data-assist-rep-dismiss><b id="n" data-assist-no-rep></b></button></div>',
    );
    expect(isRepBlockedElement(host.querySelector('#x'))).toBe(false);
    expect(isRepBlockedElement(host.querySelector('#i'))).toBe(false);
    expect(isRepBlockedElement(host.querySelector('#n'))).toBe(true);
  });

  it('honors the mark only on a button, so a marked wrapper exempts nothing', () => {
    const host = tree(
      '<div data-assist-no-rep><div data-assist-rep-dismiss id="w"><button id="inner"></button></div>' +
      '<div role="button" data-assist-rep-dismiss id="r"><span id="rs"></span></div></div>',
    );
    expect(isRepBlockedElement(host.querySelector('#w'))).toBe(true);
    expect(isRepBlockedElement(host.querySelector('#inner'))).toBe(true);
    expect(isRepBlockedElement(host.querySelector('#r'))).toBe(false);
    expect(isRepBlockedElement(host.querySelector('#rs'))).toBe(false);
  });
});
