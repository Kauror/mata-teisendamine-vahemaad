import type { ComponentType } from 'react';
import type { DiagramProps } from '@/app/components/textbook/diagrams/DiagramFrame';
import MapPairDiagram from '@/app/components/textbook/diagrams/unit14/MapPairDiagram';
import PhysicalFeaturesDiagram from '@/app/components/textbook/diagrams/unit14/PhysicalFeaturesDiagram';
import PoliticalElementsDiagram from '@/app/components/textbook/diagrams/unit14/PoliticalElementsDiagram';
import PopulationMapDiagram from '@/app/components/textbook/diagrams/unit14/PopulationMapDiagram';
import { registerUnitDiagrams } from '@/app/components/textbook/diagrams/diagramData';
import { U14_DIAGRAM_LAYOUTS } from '@/app/components/textbook/diagrams/unit14/layouts';
import { UNIT14_DIAGRAMS } from '@/lib/textbook/diagrams/unit14';

// Unit 14 "Kaartide mitmekesisus": spread into DIAGRAM_COMPONENTS.
export const U14_DIAGRAM_COMPONENTS: Record<string, ComponentType<DiagramProps>> = {
  'u14-physical-features': PhysicalFeaturesDiagram,
  'u14-political-elements': PoliticalElementsDiagram,
  'u14-map-pair': MapPairDiagram,
  'u14-population-map': PopulationMapDiagram
};

// This unit's diagram data travels in this chunk (audit 4.12 #29).
registerUnitDiagrams(UNIT14_DIAGRAMS, U14_DIAGRAM_LAYOUTS);
