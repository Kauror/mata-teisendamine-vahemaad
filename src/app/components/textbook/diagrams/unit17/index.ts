import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import BalticRegionDiagram from '@/app/components/textbook/diagrams/unit17/BalticRegionDiagram';
import EstoniaWatersDiagram from '@/app/components/textbook/diagrams/unit17/EstoniaWatersDiagram';
import HemispheresDiagram from '@/app/components/textbook/diagrams/unit17/HemispheresDiagram';
import WorldLocationDiagram from '@/app/components/textbook/diagrams/unit17/WorldLocationDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { U17_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit17/layouts';
import { UNIT17_DIAGRAMS } from '@/lib/textbook/diagrams/unit17';

// Unit 17 "Eesti geograafiline asend": spread into DIAGRAM_COMPONENTS.
export const U17_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u17-hemispheres': HemispheresDiagram,
  'u17-world-location': WorldLocationDiagram,
  'u17-baltic-region': BalticRegionDiagram,
  'u17-estonia-waters': EstoniaWatersDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT17_DIAGRAMS, U17_DIAGRAM_LAYOUTS);
