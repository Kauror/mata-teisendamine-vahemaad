import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadedDiagram, loadedDiagramLayout } from '@/app/components/textbook/diagrams/diagramData';
import { regionLabel } from '@/app/components/textbook/responses';

// Audit 4.12 #29: a textbook page must not ship every unit's diagram data.
// Each unit's registry entries and label layouts now travel in that unit's
// lazy chunk and register themselves when it loads.

const SRC = path.resolve(__dirname, '../../../..');

function resolveModule(specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

// Every module reachable through static value imports (type-only imports and
// `import()` are not part of the bundle a page loads up front).
function staticClosure(entries: string[]) {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    const statements = source.matchAll(/^(?:import|export)\s+(?!type\s)([^;]*?)\s+from\s+'([^']+)'/gms);
    for (const [, , specifier] of statements) {
      const resolved = resolveModule(specifier, file);
      if (resolved && !resolved.endsWith('.json')) stack.push(resolved);
    }
  }
  return [...seen].map((file) => path.relative(SRC, file).split(path.sep).join('/'));
}

describe('textbook diagram data per unit (audit 4.12 #29)', () => {
  it('keeps every unit\'s registry entries and layouts out of the textbook pages\' main bundle', () => {
    const dir = path.join(SRC, 'app/components/textbook');
    const entries = [
      ...fs.readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.')).map((name) => path.join(dir, name)),
      path.join(dir, 'diagrams/index.tsx'),
      path.join(dir, 'diagrams/DiagramFrame.tsx')
    ];
    const closure = staticClosure(entries);
    expect(closure).toContain('app/components/textbook/diagrams/diagramData.ts');
    const heavy = closure.filter((file) =>
      file === 'lib/textbook/diagramRegistry.ts'
      || file === 'app/components/textbook/diagrams/diagramLayout.ts'
      || /^lib\/textbook\/diagrams\/unit\d+\.ts$/.test(file)
      || /^app\/components\/textbook\/diagrams\/unit\d+\//.test(file));
    expect(heavy).toEqual([]);
  });

  it('has unit 10 from the start and a later unit only once its chunk has loaded', async () => {
    const { DIAGRAMS, getDiagram } = await import('@/lib/textbook/diagramRegistry');
    const { DIAGRAM_LAYOUTS } = await import('@/app/components/textbook/diagrams/diagramLayout');
    expect(loadedDiagram('u10-lunar-eclipse')).toBe(getDiagram('u10-lunar-eclipse'));
    const u22 = DIAGRAMS.filter((diagram) => diagram.id.startsWith('u22-'));
    expect(u22.length).toBeGreaterThan(0);
    expect(loadedDiagram(u22[0].id)).toBeNull();
    // Without the unit's data an answer is described by its raw region ID.
    expect(regionLabel(u22[0].id, u22[0].regions[0].id)).toBe(u22[0].regions[0].id);

    await import('@/app/components/textbook/diagrams/unit22');
    expect(loadedDiagram(u22[0].id)).toBe(getDiagram(u22[0].id));
    expect(regionLabel(u22[0].id, u22[0].regions[0].id)).toBe(`${u22[0].regions[0].marker} – ${u22[0].regions[0].label}`);

    // Once every unit has loaded, the client data is exactly the registry.
    await import('@/app/components/textbook/diagrams/components');
    for (const diagram of DIAGRAMS) {
      expect(loadedDiagram(diagram.id), diagram.id).toBe(diagram);
      expect(loadedDiagramLayout(diagram.id), diagram.id).toBe(DIAGRAM_LAYOUTS[diagram.id]);
    }
  }, 30_000); // imports every unit's pictures; slow on a loaded machine
});
