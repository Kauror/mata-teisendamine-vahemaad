import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StopConfirmPanel } from './StopConfirmPanel';

// The shared stop panel renders the markup each runner had (the e2e suites
// select .stop-confirm-panel, .stop-cancel-button and .stop-confirm-button).
describe('StopConfirmPanel', () => {
  const noop = () => {};

  it('renders the link variant exactly like the runners did', () => {
    const html = renderToStaticMarkup(createElement(StopConfirmPanel, {
      titleId: 'first-sound-stop-title', question: 'Kas soovid harjutuse lõpetada?', continueLabel: 'Jätka harjutust',
      confirmLabel: 'Jah, lõpeta', href: '/kirsi', onContinue: noop
    }));
    expect(html).toBe(
      '<div class="stop-confirm-panel" role="alertdialog" aria-labelledby="first-sound-stop-title">' +
      '<p id="first-sound-stop-title">Kas soovid harjutuse lõpetada?</p>' +
      '<div class="stop-confirm-actions"><button type="button" class="stop-cancel-button">Jätka harjutust</button>' +
      '<a class="stop-confirm-button" href="/kirsi">Jah, lõpeta</a></div></div>'
    );
  });

  it('renders the button variant for a runner that confirms in code', () => {
    const html = renderToStaticMarkup(createElement(StopConfirmPanel, {
      titleId: 'stop-confirm-title', question: 'Kas katkestad harjutuse?', continueLabel: 'Jätka harjutust',
      confirmLabel: 'Jah, katkesta', onConfirm: noop, onContinue: noop, reveal: true
    }));
    expect(html).toContain('<button type="button" class="stop-confirm-button">Jah, katkesta</button>');
    expect(html).not.toContain('<a ');
  });
});
