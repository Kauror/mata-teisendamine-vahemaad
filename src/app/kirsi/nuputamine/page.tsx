import LogicRunner from '@/app/components/logic/LogicRunner';

// Kirsi's Nuputamine (logic puzzles). The card that leads here is shown only
// when the parent has turned the exercise on for Kirsi.
export default function KirsiLogicPage() {
  return <LogicRunner learner='kirsi' />;
}
