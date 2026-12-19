import KorrutusmangApp from '@/app/components/korrutusmang/KorrutusmangApp';
import '@/app/components/korrutusmang/korrutusmang.css';

// Kirsi's Korrutusmäng map. The card that leads here is shown only when the
// parent has turned the game on for Kirsi (exercise visibility settings).
export default function KirsiKorrutusmangPage() {
  return <KorrutusmangApp learner='kirsi' />;
}
