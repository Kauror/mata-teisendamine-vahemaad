import type { Learner } from '@/lib/tasks';

// Korrutusmäng's entry in the exercise catalogue (learningExercises.ts). The
// parent shows or hides it per child, like every other exercise.
export const KORRUTUSMANG_EXERCISE_ID = 'shared.math.korrutusmang';

export function korrutusmangRoute(learner: Learner) {
  return `/${learner}/korrutusmang`;
}
