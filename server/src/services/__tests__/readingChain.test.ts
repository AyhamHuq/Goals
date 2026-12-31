import { chainReadings } from '../readingChain';
import type { ChainEntry } from '../readingChain';

const units = [
  { name: 'pounds', to_base: 1, is_main: true },
  { name: 'calories', to_base: 0.0002857142857, is_main: false },
];
const goal = { start_value: 180, unit: 'pounds', units };

let n = 0;
const change = (amount: number, unit = 'calories'): ChainEntry => ({
  id: `e${++n}`,
  value: 0,
  is_change: true,
  logged_value: amount,
  logged_unit: unit,
});
const reading = (value: number): ChainEntry => ({
  id: `e${++n}`,
  value,
  is_change: false,
  logged_value: null,
  logged_unit: null,
});
const values = (entries: ChainEntry[], over = {}) => chainReadings({ ...goal, ...over }, entries).map((e) => e.value);

describe('chainReadings', () => {
  it('starts from the start value and adds each change to the one before', () => {
    expect(values([change(-500), change(200)])).toEqual([179.8571, 179.9143]);
  });

  it('keeps a reading as it is and carries on from it', () => {
    expect(values([change(-500), reading(178.6), change(-3500)])).toEqual([179.8571, 178.6, 177.6]);
  });

  it('takes a change in the goal unit, in any case', () => {
    expect(values([change(-0.5, 'Pounds')])).toEqual([179.5]);
  });

  it('works for a goal in the smaller unit', () => {
    expect(values([change(-1, 'pounds')], { start_value: 10000, unit: 'calories' })[0]).toBeCloseTo(6500, 2);
  });

  it('does not drift over many small changes', () => {
    const month = Array.from({ length: 30 }, () => change(-5));
    expect(values(month)[29]).toBeCloseTo(180 - 150 / 3500, 4);
  });

  it('leaves a change it cannot work out as it was, and carries on from it', () => {
    const odd = { ...change(-5, 'stone'), value: 172.6 };
    expect(values([odd, change(-3500)])).toEqual([172.6, 171.6]);
    const first = { ...change(-3500), value: 172.6 };
    expect(values([first, change(-3500)], { start_value: null })).toEqual([172.6, 171.6]);
  });
});
