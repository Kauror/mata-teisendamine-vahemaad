import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Small CSS regressions from audit 4.12 (P3), checked in the stylesheet itself.
const css = readFileSync(path.join(__dirname, 'globals.css'), 'utf8');

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The bodies of every top-level rule with exactly this selector list.
function rule(selector: string) {
  return [...css.matchAll(new RegExp(`(?:^|[}\\s])${escape(selector)}\\{([^}]*)\\}`, 'gm'))].map((match) => match[1]);
}

const px = (body: string, property: string) => Number(body.match(new RegExp(`(?:^|;)${property}:(\\d+)px`))?.[1] ?? Number.NaN);

describe('globals.css', () => {
  it('defines the statistics accordion header once, apart from the 📊 button', () => {
    // Two rules for one class made the 📊 button a full-width row, and the
    // statistics took two taps.
    expect(rule('.history-stats-toggle')).toHaveLength(1);
    expect(rule('.history-stats-button')).toHaveLength(1);
  });

  it('keeps the history and result filter buttons at 44 px with their bleed', () => {
    for (const selector of ['.history-seg button', '.result-filter button']) {
      const [body] = rule(selector);
      expect(body, selector).toContain('position:relative');
      const bleed = css.match(new RegExp(`${escape(selector)}::after[^{]*\\{[^}]*inset:-(\\d+)px 0`));
      expect(px(body, 'min-height') + 2 * Number(bleed?.[1] ?? 0), selector).toBeGreaterThanOrEqual(44);
    }
  });

  it('uses at least 16 px text in parent inputs, so iOS does not zoom on focus', () => {
    for (const selector of ['.pv-page .parent-form input,.pv-page .parent-form select', '.pv-page .parent-form textarea,.pv-page .parent-notice-input']) {
      const [body] = rule(selector);
      expect(px(body, 'font-size'), selector).toBeGreaterThanOrEqual(16);
    }
  });
});
