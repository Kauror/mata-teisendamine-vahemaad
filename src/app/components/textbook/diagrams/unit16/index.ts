import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import BalticConnectionDiagram from '@/app/components/textbook/diagrams/unit16/BalticConnectionDiagram';
import FiveOceansDiagram from '@/app/components/textbook/diagrams/unit16/FiveOceansDiagram';
import LandWaterDiagram from '@/app/components/textbook/diagrams/unit16/LandWaterDiagram';
import WaterFormsDiagram from '@/app/components/textbook/diagrams/unit16/WaterFormsDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { U16_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit16/layouts';
import { UNIT16_DIAGRAMS } from '@/lib/textbook/diagrams/unit16';

// Unit 16 "Maailmameri": spread into DIAGRAM_COMPONENTS.
export const U16_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u16-land-water': LandWaterDiagram,
  'u16-five-oceans': FiveOceansDiagram,
  'u16-water-forms': WaterFormsDiagram,
  'u16-baltic-connection': BalticConnectionDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT16_DIAGRAMS, U16_DIAGRAM_LAYOUTS);
