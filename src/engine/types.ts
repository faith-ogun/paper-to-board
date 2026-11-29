/* The shapes the whole app shares. A circuit is one loop: the battery, then the parts in the order
   the current meets them. Plain code reasons about these; the model only produces them. */

export type LedColour = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'white';

export interface ResistorPart { kind: 'resistor'; ohms: number; /** No value was written, so the code chose the right one. */ chosen?: boolean }
export interface LedPart { kind: 'led'; colour: LedColour; forward: boolean }
export interface ButtonPart { kind: 'button' }
export type Part = ResistorPart | LedPart | ButtonPart;
export type PartKind = Part['kind'];

export interface Circuit {
  volts: number;
  chain: Part[];
}

export type Level = 'go' | 'warn' | 'stop' | 'wait';

export interface Fix {
  label: string;
  apply: (c: Circuit) => void;
}

export interface Verdict {
  level: Level;
  word?: string;
  title: string;
  detail: string;
  maths: string[];
  nums: [string, string][];
  fix: Fix | null;
  notes: string[];
}

export type PlanItem =
  | { t: 'wire'; pol: '+' | '-'; col: number }
  | { t: 'battery' }
  | { t: 'resistor'; p: ResistorPart; row: string; c1: number; c2: number }
  | { t: 'led'; p: LedPart; row: string; c1: number; c2: number }
  | { t: 'button'; p: ButtonPart; row: string; c1: number; c2: number };

export interface Plan {
  items: PlanItem[];
  maxCol: number;
}
