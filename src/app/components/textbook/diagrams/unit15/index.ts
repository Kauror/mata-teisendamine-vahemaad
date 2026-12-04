import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import ContinentWorldPartLinksDiagram from '@/app/components/textbook/diagrams/unit15/ContinentWorldPartLinksDiagram';
import LandWaterDiagram from '@/app/components/textbook/diagrams/unit15/LandWaterDiagram';
import WorldContinentsDiagram from '@/app/components/textbook/diagrams/unit15/WorldContinentsDiagram';
import WorldPartsDiagram from '@/app/components/textbook/diagrams/unit15/WorldPartsDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { U15_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit15/layouts';
import { UNIT15_DIAGRAMS } from '@/lib/textbook/diagrams/unit15';

// Unit 15 "Mandrid ja maailmajaod": spread into DIAGRAM_COMPONENTS.
export const U15_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u15-land-water': LandWaterDiagram,
  'u15-world-continents': WorldContinentsDiagram,
  'u15-world-parts': WorldPartsDiagram,
  'u15-continent-worldpart-links': ContinentWorldPartLinksDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT15_DIAGRAMS, U15_DIAGRAM_LAYOUTS);
