import { describe, expect, it } from 'vitest';
import { cleanAngle, topAngles } from '../src/shared/format';
import type { AdWithAnalysis } from '../src/shared/types';

const ad = (angle: string, days: number | null): AdWithAnalysis =>
  ({ id: `meta:${angle}:${days}`, days_running: days, analysis: { angle } }) as unknown as AdWithAnalysis;

describe('topAngles', () => {
  it('returns distinct angles, longest-running ad first, skipping placeholders', () => {
    const teardown = {
      ads: [
        ad('Unclear angle', 900),
        ad('Save time', 100),
        ad('Save time.', 80),
        ad('Lower costs', 214),
        ad('"Easy setup"', 50),
        ad('Social proof', 10),
      ],
    };
    expect(topAngles(teardown, 3)).toEqual(['Lower costs', 'Save time', 'Easy setup']);
  });

  it('handles ads with no analysis or no angle', () => {
    const teardown = { ads: [{ id: 'x', days_running: 5, analysis: null } as unknown as AdWithAnalysis] };
    expect(topAngles(teardown)).toEqual([]);
  });

  it('cleans quotes, trailing periods and placeholders', () => {
    expect(cleanAngle('“Speed and reliability.”')).toBe('Speed and reliability');
    expect(cleanAngle('Not stated')).toBe('');
    expect(cleanAngle('  ')).toBe('');
  });
});
