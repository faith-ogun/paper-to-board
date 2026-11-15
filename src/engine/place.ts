/* The placer: puts every leg of every part in a numbered breadboard hole. */
import type { Circuit, PartKind, Plan, PlanItem } from './types';

const SPAN: Record<PartKind, number> = { resistor: 4, led: 1, button: 2 };
const ROWS = ['b', 'c', 'd'];

export function place(c: Circuit): Plan {
  const items: PlanItem[] = [];
  let col = 5;
  items.push({ t: 'wire', pol: '+', col });
  c.chain.forEach((p, i) => {
    const span = SPAN[p.kind], row = ROWS[i % 3], c1 = col, c2 = col + span;
    if (p.kind === 'resistor') items.push({ t: 'resistor', p, row, c1, c2 });
    else if (p.kind === 'led') items.push({ t: 'led', p, row, c1, c2 });
    else items.push({ t: 'button', p, row, c1, c2 });
    col += span;
  });
  items.push({ t: 'wire', pol: '-', col });
  items.push({ t: 'battery' });
  return { items, maxCol: col };
}
