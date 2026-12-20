import { describe, expect, it } from 'vitest';
import { waterFill } from '../src/worker/core/engine';

describe('waterFill', () => {
  it('gives small needs what they ask for and hands the rest to the larger ones', () => {
    expect(waterFill(10, [1, 100])).toEqual([1, 9]);
    expect(waterFill(10, [100, 100])).toEqual([5, 5]);
  });

  it('spreads leftover headroom equally once every need is covered', () => {
    expect(waterFill(400, [1, 4, 1, 7, 1])).toEqual([78, 81, 78, 84, 78]);
    expect(waterFill(300, [1, 1, 1])).toEqual([100, 100, 100]);
  });

  it('never allocates more than the budget', () => {
    const shares = waterFill(400, [1, 4, 1, 7, 1]);
    expect(shares.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(400);
  });
});
