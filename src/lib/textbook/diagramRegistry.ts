import { BASE_DIAGRAMS } from '@/lib/textbook/diagrams/base';
import { UNIT11_DIAGRAMS } from '@/lib/textbook/diagrams/unit11';
import { UNIT12_DIAGRAMS } from '@/lib/textbook/diagrams/unit12';
import { UNIT13_DIAGRAMS } from '@/lib/textbook/diagrams/unit13';
import { UNIT14_DIAGRAMS } from '@/lib/textbook/diagrams/unit14';
import { UNIT15_DIAGRAMS } from '@/lib/textbook/diagrams/unit15';
import { UNIT19_DIAGRAMS } from '@/lib/textbook/diagrams/unit19';
import { UNIT18_DIAGRAMS } from '@/lib/textbook/diagrams/unit18';
import { UNIT17_DIAGRAMS } from '@/lib/textbook/diagrams/unit17';
import { UNIT16_DIAGRAMS } from '@/lib/textbook/diagrams/unit16';
import { UNIT20_DIAGRAMS } from '@/lib/textbook/diagrams/unit20';
import { UNIT21_DIAGRAMS } from '@/lib/textbook/diagrams/unit21';
import { UNIT22_DIAGRAMS } from '@/lib/textbook/diagrams/unit22';

// The diagrams content may reference — data only. Every `diagram` block,
// `diagram` question context and `diagram_hotspot` question names one of these
// IDs, and the validator refuses anything else. The React SVG component for
// each ID lives in the UI layer (one component per diagram, keyed by `id`);
// it MUST draw exactly the regions listed here, each as a tappable element
// carrying its region ID.
//
// Regions are stable IDs, never pixel coordinates. A region has:
//  - `label`: its real name, shown in lessons and in feedback after answering;
//  - `marker`: a neutral letter drawn on the diagram in hotspot questions,
//    where labels are hidden (otherwise the question answers itself);
//  - `position`: a neutral Estonian description for the accessible list of
//    region buttons ("A – kõige ülemine osa"), which also must not give the
//    answer away.

export type DiagramRegion = {
  id: string;
  label: string;
  marker: string;
  position: string;
};

export type DiagramDefinition = {
  id: string;
  title: string;
  // Accessible description of the whole picture (aria-label / figcaption).
  description: string;
  // What the UI component should draw (authoring note for the SVG builder).
  drawingNote: string;
  // Preview-only demo diagram.
  demo: boolean;
  regions: DiagramRegion[];
};

export const DIAGRAMS: readonly DiagramDefinition[] = [
  ...BASE_DIAGRAMS,
  // Later units keep their diagrams in their own file (src/lib/textbook/diagrams/).
  ...UNIT11_DIAGRAMS,
  ...UNIT12_DIAGRAMS,
  ...UNIT13_DIAGRAMS,
  ...UNIT14_DIAGRAMS,
  ...UNIT15_DIAGRAMS,
  ...UNIT19_DIAGRAMS,
  ...UNIT18_DIAGRAMS,
  ...UNIT17_DIAGRAMS,
  ...UNIT16_DIAGRAMS,
  ...UNIT20_DIAGRAMS,
  ...UNIT21_DIAGRAMS,
  ...UNIT22_DIAGRAMS
];

const BY_ID = new Map(DIAGRAMS.map((diagram) => [diagram.id, diagram]));

export function getDiagram(id: string): DiagramDefinition | null {
  return BY_ID.get(id) ?? null;
}

export function isRegisteredDiagram(id: string): boolean {
  return BY_ID.has(id);
}

// Region IDs in drawing order; empty for an unknown diagram.
export function diagramRegionIds(id: string): string[] {
  return BY_ID.get(id)?.regions.map((region) => region.id) ?? [];
}

// Look-up interface the validator uses, so tests can pass their own registry.
export type DiagramLookup = (id: string) => DiagramDefinition | null;
export const defaultDiagramLookup: DiagramLookup = getDiagram;
