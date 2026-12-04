import db from '@/lib/db';

// Test helper: the whole stored attempts row (every column but the id), with
// the values that differ from run to run replaced by stable tokens. Equal
// values get the same token, so a snapshot still pins which timestamps are the
// same instant and which column holds which id. Used to prove that the shared
// attempt writer stores byte-identical rows for every caller.
export function attemptRowShape(where: { id?: number; clientAttemptId?: string }, options: { randomQuestions?: boolean; unorderedQuestions?: boolean } = {}) {
  const row = (where.id !== undefined
    ? db.prepare('SELECT * FROM attempts WHERE id = ?').get(where.id)
    : db.prepare('SELECT * FROM attempts WHERE clientAttemptId = ?').get(where.clientAttemptId)) as Record<string, unknown> | undefined;
  if (!row) throw new Error('attempt row not found');
  const tokens = new Map<string, string>();
  const token = (prefix: string, value: string) => {
    const key = `${prefix}:${value}`;
    if (!tokens.has(key)) tokens.set(key, `<${prefix}${[...tokens.keys()].filter((item) => item.startsWith(`${prefix}:`)).length}>`);
    return tokens.get(key)!;
  };
  const volatile = (value: string) => value
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/gu, (match) => token('time', match))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, (match) => token('uuid', match))
    .replace(/\bw_[0-9a-f]{16}\b/gu, '<word>')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/gu, (match) => token('date', match));
  const shape: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    if (column === 'id') continue;
    // Kordamine and the textbook test draw their questions at random, so only
    // the stored structure is pinned for them: the count, every item's keys,
    // the constant fields, and that the ids follow the items' order.
    if (column === 'questions' && options.randomQuestions) {
      const items = JSON.parse(String(value)) as Array<Record<string, unknown>>;
      shape[column] = {
        count: items.length,
        keys: [...new Set(items.map((item) => Object.keys(item).join(',')))],
        constants: [...new Set(items.map((item) => JSON.stringify({ correctAnswer: item.correctAnswer, isCorrect: item.isCorrect, kind: item.kind })))],
        ids: [...new Set(items.map((item) => volatile(String(item.id)).replace(String(item.taskId ?? item.mistakeId), '<task>')))]
      };
    } else if (column === 'questions' && options.unorderedQuestions) {
      // The words test shuffles its words: every item is pinned whole, in a
      // stable order.
      shape[column] = (JSON.parse(String(value)) as unknown[]).map((item) => volatile(JSON.stringify(item))).sort();
    } else if (column === 'questionIdsJson' && (options.randomQuestions || options.unorderedQuestions) && typeof value === 'string') {
      const items = JSON.parse(String(row.questions)) as Array<Record<string, unknown>>;
      shape[column] = { matchesQuestionOrder: value === JSON.stringify(items.map((item) => item.taskId)) };
    }
    else if (column === 'runnerSeed' && typeof value === 'string' && /^\d+$/u.test(value)) shape[column] = token('seed', value);
    else if (column === 'elapsedSeconds') shape[column] = typeof value;
    else if (column === 'clientAttemptId' && typeof value === 'string') shape[column] = volatile(value).replace(/:\d+$/u, ':<n>');
    else if (column === 'attemptFingerprint' && typeof value === 'string') shape[column] = `<fingerprint ${value.length}>`;
    else shape[column] = typeof value === 'string' ? volatile(value) : value;
  }
  return shape;
}
