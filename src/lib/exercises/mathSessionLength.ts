// The session lengths the app itself starts a maths run with: 15 questions, or
// 5 for Kiur's word problems (childExerciseCards.testRoute, studyPages, the
// history "Proovi uuesti" link). /test still reads ?count=1..15 from the URL,
// so a hand-made link can start a shorter run; from generator v6 on the server
// holds such a run for the parent instead of paying it (audit 2026-12-04 #11).
export function mathSessionLengths(topic: string, category: string): readonly number[] {
  return topic === 'tekstulesanded' || category === 'Tekstülesanded' ? [5] : [15];
}

export function isStandardMathSessionLength(topic: string, category: string, questionCount: number) {
  return mathSessionLengths(topic, category).includes(questionCount);
}
