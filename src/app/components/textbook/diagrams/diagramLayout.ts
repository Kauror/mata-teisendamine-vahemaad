import { UNIT11_LAYOUTS } from '@/app/components/textbook/diagrams/unit11/layouts';
import { UNIT12_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit12/layouts';
import { UNIT13_LAYOUTS } from '@/app/components/textbook/diagrams/unit13/layouts';
import { U14_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit14/layouts';
import { U15_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit15/layouts';
import { U19_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit19/layouts';
import { U18_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit18/layouts';
import { U17_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit17/layouts';
import { U16_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit16/layouts';
import { U20_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit20/layouts';
import { U21_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit21/layouts';
import { U22_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit22/layouts';
import { BASE_DIAGRAM_LAYOUTS, type DiagramLayout } from '@/app/components/textbook/diagrams/layoutBase';

export * from '@/app/components/textbook/diagrams/layoutBase';

// Every registered diagram's layout, for tests and tooling. The app does not
// import this: DiagramFrame reads the layouts of the units loaded so far
// (diagramData.ts), so a textbook page ships only the units it shows.
export const DIAGRAM_LAYOUTS: Record<string, DiagramLayout> = {
  ...BASE_DIAGRAM_LAYOUTS,
  // Later units keep their layouts next to their components (diagrams/unitNN/layouts.ts; never `layout.ts`, which Next.js would take for a route layout).
  ...UNIT11_LAYOUTS,
  ...UNIT12_DIAGRAM_LAYOUTS,
  ...UNIT13_LAYOUTS,
  ...U14_DIAGRAM_LAYOUTS,
  ...U15_DIAGRAM_LAYOUTS,
  ...U19_DIAGRAM_LAYOUTS,
  ...U18_DIAGRAM_LAYOUTS,
  ...U17_DIAGRAM_LAYOUTS,
  ...U16_DIAGRAM_LAYOUTS,
  ...U20_DIAGRAM_LAYOUTS,
  ...U21_DIAGRAM_LAYOUTS,
  ...U22_DIAGRAM_LAYOUTS
};
