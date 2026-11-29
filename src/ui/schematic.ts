/* The fixed circuit as a clean circuit diagram, drawn by code from the netlist. ELK (the Eclipse
   Layout Kernel, as elkjs) places the parts and routes the wires; this file draws each part's symbol
   in the page's biro blue, and what "Fix it for me" added or changed in green. The same file runs in
   the iPhone app, inside a small web view, so both draw the same diagram. */
import ELK from 'elkjs/lib/elk.bundled.js';
import { BOARDS, KINDS, boardPin, partOf, pinOf, pinsOf, valueAndKind, type Netlist, type NetPart } from '../engine/net';
import { fmtOhms, fmtV } from '../engine/units';

const INK = '#1F3C9E', TEXT = '#171A21', SOFT = '#4B5160', GREEN = '#2F9E5B', GREEN_TINT = '#E3F3E9', PAPER = '#FFFFFF';
const LED_FILL: Record<string, string> = { red: '#F5B3AE', orange: '#F9CFA0', yellow: '#F6E08E', green: '#A9DDBB', blue: '#AFC4F2', white: '#EEF0F4' };

export interface DiagramOptions { added?: string[]; changed?: string[] }

interface Port { pin: string; x: number; y: number; side: 'WEST' | 'EAST' | 'NORTH' | 'SOUTH' }
interface Shape { w: number; h: number; ports: Port[]; draw: (c: string) => string; label: [number, number, 'start' | 'middle' | 'end'] }

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const line = (pts: [number, number][], c: string, w = 2.4): string => '<polyline fill="none" stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" points="' + pts.map((p) => p.join(',')).join(' ') + '"/>';
const W = (y: number): Port => ({ pin: '', x: 0, y, side: 'WEST' });

function two(w: number, h: number, a: string, b: string, draw: (c: string) => string, y = h / 2): Shape {
  return { w, h, ports: [{ ...W(y), pin: a }, { pin: b, x: w, y, side: 'EAST' }], draw, label: [w / 2, h + 15, 'middle'] };
}

/** The symbol for each kind of part, with where its wires join. */
function shapeOf(n: Netlist, p: NetPart): Shape {
  switch (p.kind) {
    case 'resistor': case 'ldr': case 'thermistor':
      return two(72, 24, '1', '2', (c) => line([[0, 12], [14, 12], [18, 4], [24, 20], [30, 4], [36, 20], [42, 4], [48, 20], [54, 4], [58, 12], [72, 12]], c)
        + (p.kind === 'ldr' ? line([[22, -14], [32, -4]], c, 1.8) + line([[30, -16], [40, -6]], c, 1.8) : p.kind === 'thermistor' ? line([[18, 26], [54, -2], [62, -2]], c, 1.8) : ''));
    case 'pot':
      return { w: 72, h: 40, ports: [{ ...W(12), pin: '1' }, { pin: '2', x: 72, y: 12, side: 'EAST' }, { pin: 'W', x: 36, y: 40, side: 'SOUTH' }],
        draw: (c) => line([[0, 12], [14, 12], [18, 4], [24, 20], [30, 4], [36, 20], [42, 4], [48, 20], [54, 4], [58, 12], [72, 12]], c) + line([[36, 40], [36, 24]], c) + line([[31, 29], [36, 23], [41, 29]], c),
        label: [76, 34, 'start'] };
    case 'led': case 'diode': case 'zener': {
      const led = p.kind === 'led';
      return two(64, led ? 40 : 28, 'A', 'K', (c) => {
        const y = led ? 26 : 14;
        let s = line([[0, y], [22, y]], c) + line([[42, y], [64, y]], c)
          + '<path d="M22 ' + (y - 11) + ' L22 ' + (y + 11) + ' L42 ' + y + ' Z" fill="' + (led ? LED_FILL[p.colour ?? 'red'] : PAPER) + '" stroke="' + c + '" stroke-width="2.4" stroke-linejoin="round"/>'
          + (p.kind === 'zener' ? line([[38, y - 13], [42, y - 11], [42, y + 11], [46, y + 13]], c) : line([[42, y - 11], [42, y + 11]], c));
        if (led) s += line([[34, 10], [44, 0]], c, 1.8) + line([[38, 0], [44, 0], [44, 6]], c, 1.8) + line([[42, 14], [52, 4]], c, 1.8) + line([[46, 4], [52, 4], [52, 10]], c, 1.8);
        return s;
      }, led ? 26 : 14);
    }
    case 'capacitor': case 'ecap':
      return two(48, 36, p.kind === 'ecap' ? '+' : '1', p.kind === 'ecap' ? '-' : '2', (c) => line([[0, 18], [20, 18]], c) + line([[28, 18], [48, 18]], c) + line([[20, 4], [20, 32]], c, 3)
        + (p.kind === 'ecap' ? '<path d="M31 4 Q26 18 31 32" fill="none" stroke="' + c + '" stroke-width="3"/>' + '<text x="10" y="10" font-size="12" font-weight="700" fill="' + c + '" text-anchor="middle">+</text>' : line([[28, 4], [28, 32]], c, 3)));
    case 'battery':
      return two(60, 44, '+', '-', (c) => line([[0, 22], [24, 22]], c) + line([[24, 6], [24, 38]], c, 3) + line([[34, 14], [34, 30]], c, 4) + line([[34, 22], [60, 22]], c)
        + '<text x="15" y="12" font-size="13" font-weight="800" fill="' + c + '" text-anchor="middle">+</text><text x="45" y="14" font-size="14" font-weight="800" fill="' + c + '" text-anchor="middle">−</text>');
    case 'button': case 'switch':
      return two(64, 32, '1', '2', (c) => line([[0, 24], [18, 24]], c) + line([[46, 24], [64, 24]], c) + '<circle cx="20" cy="24" r="2.6" fill="' + c + '"/><circle cx="44" cy="24" r="2.6" fill="' + c + '"/>'
        + (p.kind === 'button' ? line([[16, 12], [48, 12]], c) + line([[32, 12], [32, 2]], c) : line([[20, 24], [44, 10]], c)), 24);
    case 'motor': case 'buzzer': case 'speaker': {
      const letter = p.kind === 'motor' ? 'M' : p.kind === 'buzzer' ? 'BZ' : 'LS';
      return two(72, 44, '1', '2', (c) => line([[0, 22], [14, 22]], c) + line([[58, 22], [72, 22]], c) + '<circle cx="36" cy="22" r="21" fill="' + PAPER + '" stroke="' + c + '" stroke-width="2.4"/>'
        + '<text x="36" y="28" font-size="' + (letter.length > 1 ? 14 : 18) + '" font-weight="800" fill="' + c + '" text-anchor="middle">' + letter + '</text>');
    }
    case 'npn': case 'pnp': case 'nmos': case 'pmos': {
      const bjt = p.kind === 'npn' || p.kind === 'pnp', [b, cc, e] = bjt ? ['B', 'C', 'E'] : ['G', 'D', 'S'];
      const out = p.kind === 'npn' || p.kind === 'nmos';
      return { w: 64, h: 72, ports: [{ ...W(36), pin: b }, { pin: cc, x: 44, y: 0, side: 'NORTH' }, { pin: e, x: 44, y: 72, side: 'SOUTH' }],
        draw: (c) => '<circle cx="34" cy="36" r="24" fill="' + PAPER + '" stroke="' + c + '" stroke-width="2"/>' + line([[0, 36], [24, 36]], c)
          + (bjt ? line([[24, 22], [24, 50]], c, 3) + line([[24, 30], [44, 16], [44, 0]], c) + line([[24, 42], [44, 56], [44, 72]], c)
            + (out ? '<path d="M44 56 L33 54 L39 46 Z" fill="' + c + '"/>' : '<path d="M27 44 L38 46 L32 54 Z" fill="' + c + '"/>')
            : line([[22, 22], [22, 50]], c) + line([[28, 20], [28, 52]], c, 3) + line([[28, 26], [44, 26], [44, 0]], c) + line([[28, 46], [44, 46], [44, 72]], c)
              + (out ? '<path d="M30 46 L38 42 L38 50 Z" fill="' + c + '"/>' : '<path d="M42 46 L34 42 L34 50 Z" fill="' + c + '"/>')),
        label: [64, 30, 'start'] };
    }
    default: {
      // A labelled box: a board, a chip, a module. Its pins down both sides, each named.
      const pins = pinsOf(n, p);
      const isBoard = p.kind === 'board';
      const name = isBoard ? (BOARDS[p.board ?? 'other'].name === 'board' ? p.value || p.id : BOARDS[p.board ?? 'other'].name) : (p.value ? valueAndKind(p.value, KINDS[p.kind].name) : KINDS[p.kind].name);
      const nameOf = (pin: string): string => (isBoard ? boardPin(p.board ?? 'other', pin).name : pin);
      const left = isBoard ? [] : pins.slice(0, Math.ceil(pins.length / 2)), right = isBoard ? pins : pins.slice(Math.ceil(pins.length / 2));
      const rows = Math.max(left.length, right.length, 1), w = Math.max(120, name.length * 8.5 + 28), h = 40 + rows * 24;
      const ports: Port[] = [...left.map((pin, i) => ({ pin, x: 0, y: 40 + i * 24 + 10, side: 'WEST' as const })), ...right.map((pin, i) => ({ pin, x: w, y: 40 + i * 24 + 10, side: 'EAST' as const }))];
      return { w, h, ports, label: [w / 2, -8, 'middle'],
        draw: (c) => '<rect x="1" y="1" width="' + (w - 2) + '" height="' + (h - 2) + '" rx="8" fill="' + PAPER + '" stroke="' + c + '" stroke-width="2.4"/>'
          + '<text x="' + w / 2 + '" y="24" font-size="15" font-weight="800" fill="' + TEXT + '" text-anchor="middle">' + esc(name) + '</text>'
          + ports.map((pt) => '<text x="' + (pt.side === 'WEST' ? 10 : w - 10) + '" y="' + (pt.y + 4.5) + '" font-size="12.5" font-weight="600" fill="' + SOFT + '" text-anchor="' + (pt.side === 'WEST' ? 'start' : 'end') + '">' + esc(nameOf(pt.pin)) + '</text>').join('') };
    }
  }
}

/** The words beside a part: its id and value. */
function labelOf(p: NetPart): string {
  if (p.kind === 'board' || p.kind === 'module' || p.kind === 'logic' || p.kind === 'other' || p.kind === 'timer555' || p.kind === 'opamp' || p.kind === 'regulator' || p.kind === 'relay' || p.kind === 'servo') return '';
  const v = p.kind === 'resistor' && (p.ohms ?? 0) > 0 ? fmtOhms(p.ohms!) : p.kind === 'battery' ? fmtV(p.volts ?? 0) : p.kind === 'led' ? (p.colour ?? 'red') + ' LED' : p.value;
  return p.id + (v ? '  ' + v : '');
}

/** Pins people describe wires by come first, so each wire is drawn leaving them. */
function rank(n: Netlist, ref: string): number {
  const p = n.parts.find((x) => x.id === partOf(ref));
  if (!p) return 9;
  if (p.kind === 'battery') return pinOf(ref) === '+' ? 0 : 8;
  if (p.kind === 'board') return boardPin(p.board ?? 'other', pinOf(ref)).role === 'gnd' ? 7 : 1;
  return 4;
}

interface ElkPoint { x: number; y: number }
interface ElkEdge { id: string; sources: string[]; targets: string[]; sections?: { startPoint: ElkPoint; endPoint: ElkPoint; bendPoints?: ElkPoint[] }[]; junctionPoints?: ElkPoint[] }
interface ElkNode { id: string; x?: number; y?: number; width: number; height: number; ports?: { id: string; x: number; y: number; width: number; height: number; layoutOptions: Record<string, string> }[]; layoutOptions?: Record<string, string>; children?: ElkNode[]; edges?: ElkEdge[] }

/** The netlist as a drawing: an SVG string sized to its content. */
export async function diagramSVG(n: Netlist, opt: DiagramOptions = {}): Promise<string> {
  const added = new Set(opt.added ?? []), changed = new Set(opt.changed ?? []);
  const shapes = new Map(n.parts.map((p) => [p.id, shapeOf(n, p)]));
  // Each node's box includes its label, so the layout keeps wires and other parts off the words.
  const box = new Map(n.parts.map((p) => {
    const s = shapes.get(p.id)!, lab = labelOf(p), tw = lab.length * 8 + 6;
    if (!lab) return [p.id, { w: s.w, h: s.h }];
    if (s.label[2] === 'start') return [p.id, { w: Math.max(s.w, s.label[0] + tw), h: s.h }];
    return [p.id, { w: Math.max(s.w, tw), h: s.h + 22 }];
  }));
  const children: ElkNode[] = n.parts.map((p) => {
    const s = shapes.get(p.id)!, b = box.get(p.id)!, dx = (b.w - s.w) / 2 * (s.label[2] === 'middle' ? 1 : 0);
    return {
      id: p.id, width: b.w, height: b.h, layoutOptions: { 'org.eclipse.elk.portConstraints': 'FIXED_POS' },
      ports: s.ports.map((pt) => ({ id: p.id + '.' + pt.pin, x: pt.side === 'EAST' ? b.w : pt.side === 'WEST' ? 0 : pt.x + dx, y: pt.y, width: 0, height: 0, layoutOptions: { 'org.eclipse.elk.port.side': pt.side } })),
    };
  });
  const known = new Set(children.flatMap((c) => c.ports!.map((pt) => pt.id)));
  const edges: ElkEdge[] = [];
  n.nets.forEach((net, i) => {
    const refs = [...new Set(net)].filter((r) => known.has(r)).sort((a, b) => rank(n, a) - rank(n, b));
    for (let j = 1; j < refs.length; j++) edges.push({ id: 'w' + i + '_' + j, sources: [refs[0]], targets: [refs[j]] });
  });
  const graph: ElkNode = {
    id: 'root', width: 0, height: 0, children, edges,
    layoutOptions: {
      'org.eclipse.elk.algorithm': 'layered', 'org.eclipse.elk.direction': 'RIGHT', 'org.eclipse.elk.edgeRouting': 'ORTHOGONAL',
      'org.eclipse.elk.spacing.nodeNode': '46', 'org.eclipse.elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'org.eclipse.elk.spacing.edgeNode': '22', 'org.eclipse.elk.spacing.edgeEdge': '14', 'org.eclipse.elk.layered.spacing.edgeNodeBetweenLayers': '22',
      'org.eclipse.elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX', 'org.eclipse.elk.padding': '[top=36,left=28,bottom=36,right=28]',
      'org.eclipse.elk.separateConnectedComponents': 'false',
    },
  };
  const out = (await new ELK().layout(graph as never)) as unknown as ElkNode;
  const pos = new Map((out.children ?? []).map((c) => [c.id, c]));

  const green = (id: string): boolean => added.has(id) || changed.has(id);
  let wires = '', dots = '', parts = '', halos = '';
  for (const e of out.edges ?? []) {
    const c = green(partOf(e.sources[0])) || green(partOf(e.targets[0])) ? (added.has(partOf(e.sources[0])) || added.has(partOf(e.targets[0])) ? GREEN : INK) : INK;
    for (const s of e.sections ?? []) wires += line([s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((pt) => [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10] as [number, number]), c);
    for (const j of e.junctionPoints ?? []) dots += '<circle cx="' + j.x + '" cy="' + j.y + '" r="4" fill="' + c + '"/>';
  }
  for (const p of n.parts) {
    const node = pos.get(p.id), s = shapes.get(p.id)!;
    if (!node) continue;
    const b = box.get(p.id)!, c = green(p.id) ? GREEN : INK, lab = labelOf(p);
    const dx = s.label[2] === 'middle' ? (b.w - s.w) / 2 : 0, x = (node.x ?? 0) + dx, y = node.y ?? 0;
    if (green(p.id)) halos += '<rect x="' + ((node.x ?? 0) - 10) + '" y="' + (y - 14) + '" width="' + (b.w + 20) + '" height="' + (b.h + 22) + '" rx="12" fill="' + GREEN_TINT + '"/>';
    // A wider label box leaves a gap between the symbol and its ports: close it with lead wire.
    const leads = dx > 0 ? s.ports.filter((pt) => pt.side === 'WEST' || pt.side === 'EAST').map((pt) => line(pt.side === 'WEST' ? [[-dx, pt.y], [0, pt.y]] : [[s.w, pt.y], [s.w + dx, pt.y]], c)).join('') : '';
    parts += '<g transform="translate(' + x + ' ' + y + ')">' + leads + s.draw(c)
      + (lab ? '<text x="' + s.label[0] + '" y="' + s.label[1] + '" font-size="13.5" font-weight="' + (green(p.id) ? 800 : 700) + '" fill="' + (green(p.id) ? GREEN : TEXT) + '" text-anchor="' + s.label[2] + '">' + esc(lab) + '</text>' : '')
      + '</g>';
  }
  const w = Math.ceil(out.width), h = Math.ceil(out.height);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" font-family="Figtree, -apple-system, system-ui, sans-serif" role="img" aria-label="The fixed circuit">'
    + halos + wires + dots + parts + '</svg>';
}
