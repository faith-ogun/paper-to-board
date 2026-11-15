import { describe, it, expect } from 'vitest';
import { parseOhms, parseColour, fmtOhms, shortOhms, bands, bandWords, nextE12 } from '../src/engine/units';

describe('parseOhms reads values the way people write them', () => {
  it.each<[unknown, number]>([
    ['390', 390], ['390R', 390], ['390 Ω', 390], ['390 ohm', 390], ['390 ohms', 390], [' 270Ω ', 270],
    ['1k', 1000], ['1K', 1000], ['4k7', 4700], ['4.7k', 4700], ['4,7k', 4700], ['10 kΩ', 10000], ['0.5k', 500],
    ['2R2', 2.2], ['1M', 1e6], ['1M2', 1.2e6], [220, 220], ['390 \u2126', 390],
    ['R1 = 390 Ω', 390], ['390 Ω (orange, white, brown)', 390], ['value: 4k7', 4700], ['220Ω 1/4W', 220], ['about 1 kΩ', 1000], ['390 then a red LED', 390],
  ])('%s → %d', (s, n) => { expect(parseOhms(s)).toBeCloseTo(n); });
  it('rejects what is not a value', () => {
    expect(parseOhms('abc')).toBeNaN(); expect(parseOhms('')).toBeNaN(); expect(parseOhms(null)).toBeNaN();
    expect(parseOhms(undefined)).toBeNaN(); expect(parseOhms(-5)).toBeNaN(); expect(parseOhms('k')).toBeNaN(); expect(parseOhms('R1')).toBeNaN(); expect(parseOhms('unknown')).toBeNaN();
  });
});

describe('formatting', () => {
  it('fmtOhms', () => { expect(fmtOhms(390)).toBe('390 Ω'); expect(fmtOhms(4700)).toBe('4.7 kΩ'); expect(fmtOhms(1e6)).toBe('1 MΩ'); expect(fmtOhms(0)).toBe('? Ω'); expect(fmtOhms(NaN)).toBe('? Ω'); });
  it('shortOhms', () => { expect(shortOhms(4700)).toBe('4.7k'); expect(shortOhms(390)).toBe('390'); expect(shortOhms(2.2e6)).toBe('2.2M'); });
});

describe('colour bands', () => {
  it.each<[number, string[]]>([
    [390, ['orange', 'white', 'brown', 'gold']], [4700, ['yellow', 'violet', 'red', 'gold']], [1000, ['brown', 'black', 'red', 'gold']],
    [220, ['red', 'red', 'brown', 'gold']], [10, ['brown', 'black', 'black', 'gold']], [1e6, ['brown', 'black', 'green', 'gold']],
  ])('%d Ω', (n, b) => { expect(bands(n)).toEqual(b); });
  it('gives up below 10 Ω', () => { expect(bands(5)).toBeNull(); expect(bandWords(5)).toBe('see the value printed on it'); });
  it('words', () => { expect(bandWords(390)).toBe('orange, white, brown'); });
});

describe('nextE12', () => {
  it('rounds up to the next standard value', () => {
    expect(nextE12(350)).toBe(390); expect(nextE12(390)).toBe(390); expect(nextE12(1001)).toBe(1200); expect(nextE12(10)).toBe(10); expect(nextE12(233)).toBe(270);
  });
});

describe('parseColour', () => {
  it('finds the colour word wherever it is', () => {
    expect(parseColour('green')).toBe('green'); expect(parseColour(' Red LED ')).toBe('red'); expect(parseColour('D1 (blue)')).toBe('blue');
    expect(parseColour('purple')).toBe('red'); expect(parseColour(undefined)).toBe('red'); expect(parseColour('')).toBe('red');
  });
});
