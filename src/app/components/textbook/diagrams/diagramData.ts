import type { DiagramDefinition } from '@/lib/textbook/diagramRegistry';
import { BASE_DIAGRAMS } from '@/lib/textbook/diagrams/base';
import { BASE_DIAGRAM_LAYOUTS, type DiagramLayout } from '@/app/components/textbook/diagrams/layoutBase';

// The diagram data (definitions from the registry and label layouts) of the
// units the page has loaded so far (audit 4.12 #29). Textbook pages used to
// ship every unit's registry entries and layouts (about 150 KB raw, growing
// with each unit) although each unit's pictures were already a lazy chunk.
// Now each unit's chunk (diagrams/unitNN/index.ts) registers its own data
// when it loads, and the frame and answer descriptions read it from here. The
// demo diagrams and unit 10 are in the main bundle and are here from the start.
// The server, the validator and the parent panel keep the full registry.

const definitions = new Map<string, DiagramDefinition>(BASE_DIAGRAMS.map((definition) => [definition.id, definition]));
const layouts = new Map<string, DiagramLayout>(Object.entries(BASE_DIAGRAM_LAYOUTS));

export function registerUnitDiagrams(unitDefinitions: readonly DiagramDefinition[], unitLayouts: Record<string, DiagramLayout>) {
  for (const definition of unitDefinitions) definitions.set(definition.id, definition);
  for (const [id, layout] of Object.entries(unitLayouts)) layouts.set(id, layout);
}

// Same shape as the registry's getDiagram, so it can stand in as a DiagramLookup.
export function loadedDiagram(id: string): DiagramDefinition | null {
  return definitions.get(id) ?? null;
}

export function loadedDiagramLayout(id: string): DiagramLayout | undefined {
  return layouts.get(id);
}
