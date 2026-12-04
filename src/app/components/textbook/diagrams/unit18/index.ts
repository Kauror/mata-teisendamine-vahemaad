import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import EuropeAreaDiagram from '@/app/components/textbook/diagrams/unit18/EuropeAreaDiagram';
import EuropeBordersDiagram from '@/app/components/textbook/diagrams/unit18/EuropeBordersDiagram';
import EuropePopulationDiagram from '@/app/components/textbook/diagrams/unit18/EuropePopulationDiagram';
import EuropeWorldDiagram from '@/app/components/textbook/diagrams/unit18/EuropeWorldDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { U18_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit18/layouts';
import { UNIT18_DIAGRAMS } from '@/lib/textbook/diagrams/unit18';

// Unit 18 "Euroopa kaart": spread into DIAGRAM_COMPONENTS.
export const U18_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u18-europe-world': EuropeWorldDiagram,
  'u18-europe-borders': EuropeBordersDiagram,
  'u18-europe-area': EuropeAreaDiagram,
  'u18-europe-population': EuropePopulationDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT18_DIAGRAMS, U18_DIAGRAM_LAYOUTS);
