/* Electronics facts and small formatting helpers. Everything here is deterministic. */
import type { LedColour } from './types';

/** Typical forward voltage of a 5 mm LED, by colour. */
export const VF: Record<LedColour, number> = { red: 2.0, orange: 2.0, yellow: 2.1, green: 2.2, blue: 3.0, white: 3.0 };
export const LED_COLOURS = Object.keys(VF) as LedColour[];
export const LED_HEX: Record<LedColour, string> = { red: '#ff3b30', orange: '#ff9500', yellow: '#ffd60a', green: '#30d158', blue: '#0a84ff', white: '#f5f5f7' };
export const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
export const BAND = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];
export const BAND_HEX: Record<string, string> = {
  black: '#1b1b1b', brown: '#7b4a1f', red: '#cc2a2a', orange: '#ef6c00', yellow: '#f6d31b', green: '#2e7d32',
  blue: '#1f63c6', violet: '#7b2fa8', grey: '#8b8b8b', white: '#f1f1f1', gold: '#c9a227',
};
/** 20 mA: what a standard indicator LED is made for. */
export const TARGET_AMPS = 0.02;
/** What a starter-kit resistor can turn into heat. */
export const KIT_WATTS = 0.25;

export const num = (x: number, d = 2): string => String(parseFloat(x.toFixed(d)));
export const fmtV = (v: number): string => num(v, 1) + ' V';
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const joinAnd = (a: string[]): string => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
export const isLedColour = (s: string): s is LedColour => (LED_COLOURS as string[]).includes(s);

/** The next standard (E12) resistor value at or above `ohms`. */
export function nextE12(ohms: number): number {
  for (let d = 1; d <= 1e6; d *= 10) for (const m of E12) { const v = m * d; if (v >= ohms - 1e-9) return v; }
  return Math.round(ohms);
}

export function fmtOhms(n: number): string {
  if (!(n > 0)) return '? Ω';
  if (n >= 1e6) return num(n / 1e6) + ' MΩ';
  if (n >= 1e3) return num(n / 1e3) + ' kΩ';
  return num(n) + ' Ω';
}

export function shortOhms(n: number): string {
  if (n >= 1e6) return num(n / 1e6) + 'M';
  if (n >= 1e3) return num(n / 1e3) + 'k';
  return num(n);
}

const MULT: Record<string, number> = { r: 1, k: 1e3, m: 1e6 };

/** Reads a resistor value the way people (and models) write them: 390, 390R, 1k, 4k7, 4.7k, 2R2, 1M,
    "270 Ω", "1,5k", and with words around it: "R1 = 390 Ω", "390 Ω (orange, white, brown)". */
export function parseOhms(raw: unknown): number {
  if (raw == null) return NaN;
  if (typeof raw === 'number') return raw > 0 ? raw : NaN;
  const s = ' ' + String(raw).trim().toLowerCase().replace(/,/g, '.').replace(/ohms?|ω|resistor/g, '') + ' ';
  const tight = s.replace(/\s+/g, '');
  let m = tight.match(/^(\d+)([rkm])(\d+)$/);
  if (m) return parseFloat(m[1] + '.' + m[3]) * MULT[m[2]];
  m = tight.match(/^(\d*\.?\d+)([rkm]?)$/);
  if (m) return parseFloat(m[1]) * (m[2] ? MULT[m[2]] : 1);
  // Not a bare value: take the first value-looking token that stands on its own.
  m = s.match(/[^a-z0-9.](\d+)([rkm])(\d+)(?![a-z0-9])/);
  if (m) return parseFloat(m[1] + '.' + m[3]) * MULT[m[2]];
  m = s.match(/[^a-z0-9.](\d*\.?\d+)\s*([rkm]?)(?![a-z0-9])/);
  if (m) return parseFloat(m[1]) * (m[2] ? MULT[m[2]] : 1);
  return NaN;
}

/** The LED colour named anywhere in a string, for "red", "Red LED", "D1 (green)". */
export function parseColour(raw: unknown, fallback: LedColour = 'red'): LedColour {
  const s = String(raw ?? '').toLowerCase();
  return LED_COLOURS.find((c) => s.includes(c)) ?? fallback;
}

/** The four colour bands of a 5 % resistor, or null if the value cannot be shown that way. */
export function bands(n: number): string[] | null {
  if (!(n >= 10)) return null;
  let exp = Math.floor(Math.log10(n)) - 1;
  let sig = Math.round(n / Math.pow(10, exp));
  if (sig >= 100) { sig = Math.round(sig / 10); exp += 1; }
  if (exp > 9) return null;
  return [BAND[Math.floor(sig / 10)], BAND[sig % 10], BAND[exp], 'gold'];
}

export const bandWords = (n: number): string => { const b = bands(n); return b ? b.slice(0, 3).join(', ') : 'see the value printed on it'; };
