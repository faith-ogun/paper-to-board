import { describe, it, expect } from 'vitest';
import { encode, decode } from '../src/engine/share';
import type { Circuit } from '../src/engine/types';

describe('share links', () => {
  const c: Circuit = { volts: 4.5, chain: [{ kind: 'button' }, { kind: 'resistor', ohms: 4700 }, { kind: 'led', colour: 'blue', forward: false }] };
  it('round-trips a circuit through a URL-safe string', () => {
    const s = encode(c);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decode(s)).toEqual(c);
  });
  it('returns null for rubbish', () => { expect(decode('!!!')).toBeNull(); expect(decode('aGVsbG8')).toBeNull(); });
  it('keeps unknown colours and bad voltages sane', () => {
    const s = btoa(JSON.stringify({ v: -3, c: [['l', 'purple', 1]] })).replace(/=+$/, '');
    expect(decode(s)).toEqual({ volts: 9, chain: [{ kind: 'led', colour: 'red', forward: true }] });
  });
  it('caps the chain at eight parts', () => {
    const s = btoa(JSON.stringify({ v: 9, c: Array.from({ length: 12 }, () => ['b']) })).replace(/=+$/, '');
    expect(decode(s)!.chain).toHaveLength(8);
  });
});
