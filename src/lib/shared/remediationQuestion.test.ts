import { describe, expect, it } from 'vitest';
import { kiurTextProblemPoolV5 } from '@/lib/kiurTextProblems';
import { isRemediationAnswerCorrect, type RemediationQuestion } from '@/lib/shared/remediationQuestion';

// Audit 4.12, item 3: Kordamine judged text problems by plain string equality,
// so answers the runner accepts were marked wrong when revising them.

function textQuestion(correctAnswerLabel: string, extra: Partial<RemediationQuestion> = {}): RemediationQuestion {
  return { sessionItemId: 1, mistakeId: 1, rendererType: 'math_text_answer', promptText: 'Ülesanne', correctAnswerLabel, ...extra };
}

const rulesOf = (id: string) => kiurTextProblemPoolV5.find((task) => task.id === id)!.textAnswerRules;

describe('Kordamine text problems', () => {
  it('reads a bare number into the unit the runner shows beside its box', () => {
    expect(isRemediationAnswerCorrect(textQuestion('27 raamatut'), '27')).toBe(true);
    expect(isRemediationAnswerCorrect(textQuestion('27 raamatut'), '27 raamatut')).toBe(true);
    expect(isRemediationAnswerCorrect(textQuestion('3 m 20 cm'), '3 20')).toBe(true);
    expect(isRemediationAnswerCorrect(textQuestion('27 raamatut'), '28')).toBe(false);
  });

  it('applies the runner\'s rules for a sentence, a name and an expression', () => {
    expect(isRemediationAnswerCorrect(textQuestion('Eve', { textAnswerRules: rulesOf('tekst-024') }), 'Eve korjas kõige rohkem')).toBe(true);
    expect(isRemediationAnswerCorrect(textQuestion('Eve', { textAnswerRules: rulesOf('tekst-024') }), 'Anu korjas kõige rohkem')).toBe(false);
    const expression = textQuestion('9 - 6 : 2 - 5 = 1', { textAnswerRules: rulesOf('tekst-026') });
    expect(isRemediationAnswerCorrect(expression, '9 - 6 : 2 - 5 = 1')).toBe(true);
  });

  it('still refuses a wrong answer with no rules to widen it', () => {
    expect(isRemediationAnswerCorrect(textQuestion('vähem'), 'rohkem')).toBe(false);
  });
});
