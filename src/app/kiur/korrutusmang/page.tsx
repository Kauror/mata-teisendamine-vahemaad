import KorrutusmangApp from '@/app/components/korrutusmang/KorrutusmangApp';
import '@/app/components/korrutusmang/korrutusmang.css';

// Kiur's Korrutusmäng map. The card that leads here is shown only when the
// parent has turned the game on for Kiur (exercise visibility settings).
export default function KiurKorrutusmangPage() {
  return <KorrutusmangApp learner='kiur' />;
}
