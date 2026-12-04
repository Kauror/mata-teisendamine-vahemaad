import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import AerialMapDiagram from '@/app/components/textbook/diagrams/unit12/AerialMapDiagram';
import GlobeFlatMapDiagram from '@/app/components/textbook/diagrams/unit12/GlobeFlatMapDiagram';
import LegendTownDiagram from '@/app/components/textbook/diagrams/unit12/LegendTownDiagram';
import OrangePeelDiagram from '@/app/components/textbook/diagrams/unit12/OrangePeelDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { UNIT12_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit12/layouts';
import { UNIT12_DIAGRAMS } from '@/lib/textbook/diagrams/unit12';

// Unit 12 "Kaart" components, keyed by registry ID (src/lib/textbook/diagrams/unit12.ts).
export const UNIT12_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u12-globe-flatmap': GlobeFlatMapDiagram,
  'u12-orange-peel': OrangePeelDiagram,
  'u12-aerial-vs-map': AerialMapDiagram,
  'u12-legend-town': LegendTownDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT12_DIAGRAMS, UNIT12_DIAGRAM_LAYOUTS);
