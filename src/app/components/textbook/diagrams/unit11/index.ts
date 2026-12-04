import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import AxisPolesDiagram from '@/app/components/textbook/diagrams/unit11/AxisPolesDiagram';
import EquatorParallelsDiagram from '@/app/components/textbook/diagrams/unit11/EquatorParallelsDiagram';
import GlobeTypesDiagram from '@/app/components/textbook/diagrams/unit11/GlobeTypesDiagram';
import MeridiansEstoniaDiagram from '@/app/components/textbook/diagrams/unit11/MeridiansEstoniaDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { UNIT11_LAYOUTS } from '@/app/components/textbook/diagrams/unit11/layouts';
import { UNIT11_DIAGRAMS } from '@/lib/textbook/diagrams/unit11';

// Unit 11 "Gloobus" diagram components, spread into DIAGRAM_COMPONENTS.
export const UNIT11_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u11-globe-types': GlobeTypesDiagram,
  'u11-axis-poles': AxisPolesDiagram,
  'u11-equator-parallels': EquatorParallelsDiagram,
  'u11-meridians-estonia': MeridiansEstoniaDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT11_DIAGRAMS, UNIT11_LAYOUTS);
