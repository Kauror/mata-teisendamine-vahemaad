import LogicRunner from '@/app/components/logic/LogicRunner';

// Kiur's Nuputamine (logic puzzles). The card that leads here is shown only
// when the parent has turned the exercise on for Kiur.
export default function KiurLogicPage() {
  return <LogicRunner learner='kiur' />;
}
