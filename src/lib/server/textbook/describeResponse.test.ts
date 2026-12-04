import { describe, expect, it } from 'vitest';
import { describeResponse } from '@/lib/server/textbook/rewards';
import type { AnswerSpec } from '@/lib/textbook/types';

// The history text of a passed textbook test (attempt questions' userAnswer and
// correctAnswerText): what the parent reads in Ajalugu.
describe('textbook history answer text', () => {
  it('names a hotspot region by its letter and Estonian name, not its id (audit 4.12)', () => {
    const answer: AnswerSpec = { type: 'diagram_hotspot', diagramId: 'u18-europe-world', correctRegionId: 'europe' } as AnswerSpec;
    expect(describeResponse(answer, { type: 'diagram_hotspot', regionId: 'north-america' })).toBe('D – Põhja-Ameerika');
    expect(describeResponse(answer, { type: 'diagram_hotspot', regionId: 'europe' })).toBe('A – Euroopa');
    // An unknown region (a diagram changed since) still shows something.
    expect(describeResponse(answer, { type: 'diagram_hotspot', regionId: 'gone' })).toBe('gone');
    expect(describeResponse(answer, undefined)).toBe('');
  });
});
