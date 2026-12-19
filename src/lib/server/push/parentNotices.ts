import { CHILD_PROFILES } from '@/lib/profiles';
import { queuePush } from '@/lib/server/push/send';
import type { ChildLearner } from '@/lib/auth/deviceBinding';
import { runwayNotice, type Runway } from '@/lib/contentRunway';

// Notices for the parent's devices ("Vanema seade") when a child does
// something that waits for the parent: a chore that needs a yes, a chore
// ticked offline that needs a look, or a handed-in kontrolltöö. A tap opens
// the parent area, where "Vajab sinu otsust" lists it.

const PARENT_URL = '/vanem';

export function noticeForChoreApproval(learner: ChildLearner, title: string) {
  const name = CHILD_PROFILES[learner].name;
  return { title: `${name} ootab kinnitust ✅`, body: `${name} märkis tehtuks: ${title}`, url: PARENT_URL, tag: `approval-${learner}` };
}

export function noticeForChoreReview(learner: ChildLearner, title: string) {
  const name = CHILD_PROFILES[learner].name;
  return { title: `${name}: vaata üle 👀`, body: `${name} märkis ilma internetita tehtuks: ${title}. Otsusta, kas tähed lähevad.`, url: PARENT_URL, tag: `review-${learner}` };
}

export function noticeForUnitTest(learner: ChildLearner, label: string) {
  const name = CHILD_PROFILES[learner].name;
  return { title: `${name} andis kontrolltöö ära 📝`, body: `${label} ootab sinu parandamist.`, url: PARENT_URL, tag: `unit-test-${learner}` };
}

export function notifyParentsChoreApproval(learner: ChildLearner, title: string) {
  queuePush('parent', noticeForChoreApproval(learner, title));
}

export function notifyParentsChoreReview(learner: ChildLearner, title: string) {
  queuePush('parent', noticeForChoreReview(learner, title));
}

export function notifyParentsUnitTest(learner: ChildLearner, label: string) {
  queuePush('parent', noticeForUnitTest(learner, label));
}

// "Content running out" (lib/contentRunway.ts): a finite set — Korrutusmäng
// worlds, English or textbook units, reading questions — is close to its end,
// so the parent can have new content made in time. One per child + set +
// status; lib/server/contentRunway.ts keeps track.
export function notifyParentsContentRunway(runway: Runway) {
  queuePush('parent', runwayNotice(runway));
}
