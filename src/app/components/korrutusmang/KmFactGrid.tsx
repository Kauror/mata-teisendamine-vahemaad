'use client';

import { useState } from 'react';
import { factKey } from '@/lib/korrutusmang/facts';
import type { KmFactLevelName } from '@/lib/korrutusmang/types';

const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const KM_FACT_LEVEL_LABEL: Record<KmFactLevelName, string> = {
  new: 'veel harjutamata',
  growing: 'õpin veel',
  shaky: 'vajab kordamist',
  learnt: 'selge'
};

// The 10 × 10 table, each cell coloured by how well the fact is known. The
// switch shows the same table as division (row: divide by, column: answer).
export default function KmFactGrid({ facts, caption }: { facts: Record<string, KmFactLevelName>; caption: string }) {
  const [op, setOp] = useState<'mul' | 'div'>('mul');
  const levelOf = (row: number, column: number): KmFactLevelName => facts[op === 'mul'
    ? factKey({ a: Math.min(row, column), b: Math.max(row, column), op: 'mul' })
    : factKey({ a: row * column, b: row, op: 'div' })] ?? 'new';
  return (
    <figure className='kmg-grid'>
      <figcaption className='kmg-grid-head'>
        <span>{caption}</span>
        <span className='kmg-grid-switch' role='group' aria-label='Korrutamine või jagamine'>
          <button type='button' aria-pressed={op === 'mul'} onClick={() => setOp('mul')}>×</button>
          <button type='button' aria-pressed={op === 'div'} onClick={() => setOp('div')}>:</button>
        </span>
      </figcaption>
      <table className='kmg-grid-table'>
        <thead>
          <tr><th scope='col' aria-label={op === 'mul' ? 'Korda' : 'Jaga'}>{op === 'mul' ? '×' : ':'}</th>{NUMBERS.map((column) => <th key={column} scope='col'>{column}</th>)}</tr>
        </thead>
        <tbody>
          {NUMBERS.map((row) => (
            <tr key={row}>
              <th scope='row'>{row}</th>
              {NUMBERS.map((column) => {
                const level = levelOf(row, column);
                const label = op === 'mul' ? `${row} × ${column} = ${row * column}` : `${row * column} : ${row} = ${column}`;
                return <td key={column} data-level={level} title={`${label}: ${KM_FACT_LEVEL_LABEL[level]}`} aria-label={`${label}, ${KM_FACT_LEVEL_LABEL[level]}`} />;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className='kmg-grid-legend'>
        {(['learnt', 'growing', 'shaky', 'new'] as const).map((level) => <span key={level} data-level={level}>{KM_FACT_LEVEL_LABEL[level]}</span>)}
      </p>
    </figure>
  );
}
