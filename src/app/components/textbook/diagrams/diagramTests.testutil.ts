import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DiagramMode } from '@/app/components/textbook/diagrams/DiagramFrame';
import { DIAGRAM_COMPONENTS } from '@/app/components/textbook/diagrams/components';

// Helpers the unit diagram tests share (audit 4.12 P3: they were copied into
// every unitNNDiagrams.test.ts). Test-only.

// A registered diagram as static markup.
export function render(diagramId: string, mode: DiagramMode, extra: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(DIAGRAM_COMPONENTS[diagramId], { mode, onSelectRegion: () => undefined, ...extra }));
}

// Removes every <tag>…</tag> element.
export const strip = (markup: string, tag: string) => markup.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?</${tag}>`, 'g'), '');

// Text nodes plus every aria-label, title included.
export function visibleText(markup: string) {
  const texts = [...markup.matchAll(/>([^<>]+)</g)].map((match) => match[1].trim()).filter(Boolean);
  const labels = [...markup.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);
  return [...texts, ...labels];
}

// Text drawn or read out (title and desc excluded) plus every aria-label.
export function drawnText(markup: string) {
  const body = strip(strip(markup, 'title'), 'desc');
  const texts = [...body.matchAll(/>([^<>]+)</g)].map((match) => match[1].trim()).filter(Boolean);
  const labels = [...markup.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);
  return [...texts, ...labels];
}
