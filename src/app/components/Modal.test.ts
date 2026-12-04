import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blocksPageScroll, Modal, trappedFocusTarget } from './Modal';

afterEach(() => vi.unstubAllGlobals());

describe('Modal', () => {
  it('renders the markup the nine copies used, with the decoration behind the dialog', () => {
    const html = renderToStaticMarkup(createElement(Modal, {
      titleId: 'km-finale-title', onClose: () => {}, className: 'km-notice km-finale', backdropClassName: 'km-notice-backdrop',
      decoration: createElement('i', { className: 'confetti' }), dataAttributes: { 'data-won': 'true' }
    }, createElement('h2', { id: 'km-finale-title' }, 'Võistlus on läbi!')));
    expect(html).toBe(
      '<div class="task-modal-backdrop km-notice-backdrop" role="dialog" aria-modal="true" aria-labelledby="km-finale-title">' +
      '<i class="confetti"></i><div class="task-modal km-notice km-finale" data-won="true"><h2 id="km-finale-title">Võistlus on läbi!</h2></div></div>'
    );
    expect(renderToStaticMarkup(createElement(Modal, { titleId: 't', onClose: () => {} }, 'x')))
      .toBe('<div class="task-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="t"><div class="task-modal">x</div></div>');
  });

  it('keeps Tab inside the dialog', () => {
    const [a, b, c] = ['a', 'b', 'c'];
    expect(trappedFocusTarget([a, b, c], c, false)).toBe(a);
    expect(trappedFocusTarget([a, b, c], a, true)).toBe(c);
    expect(trappedFocusTarget([a, b, c], b, false)).toBeNull();
    expect(trappedFocusTarget([a, b, c], 'outside', false)).toBe(a);
    expect(trappedFocusTarget([a, b, c], null, true)).toBe(c);
    expect(trappedFocusTarget([], null, false)).toBeNull();
  });

  it('stops page scrolling outside the dialog only, without touching the page styles', () => {
    const inside = {} as Node;
    const dialog = { contains: (node: Node | null) => node === inside };
    expect(blocksPageScroll(dialog, inside as unknown as EventTarget)).toBe(false);
    expect(blocksPageScroll(dialog, {} as EventTarget)).toBe(true);
    expect(blocksPageScroll(dialog, null)).toBe(true);
    expect(blocksPageScroll(null, inside as unknown as EventTarget)).toBe(true);
  });
});
