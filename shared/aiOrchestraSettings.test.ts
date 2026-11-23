import { describe, expect, it } from 'vitest';
import {
  defaultOrchestraSettings,
  resolveOrchestraSettings,
} from './aiOrchestraSettings';

describe('aiOrchestraSettings', () => {
  it('returns defaults when input is null or undefined', () => {
    expect(resolveOrchestraSettings(null)).toEqual(defaultOrchestraSettings);
    expect(resolveOrchestraSettings(undefined)).toEqual(defaultOrchestraSettings);
    expect(resolveOrchestraSettings({})).toEqual(defaultOrchestraSettings);
  });

  it('normalizes custom autoLearning settings correctly', () => {
    const resolved = resolveOrchestraSettings({
      autoLearning: {
        enabled: false,
        minQualityScore: 9,
        cooldownMinutes: 30,
        piiMaskingEnabled: false,
        autoApprove: false,
        schedule: 'nightly',
      },
    });

    expect(resolved.autoLearning.enabled).toBe(false);
    expect(resolved.autoLearning.minQualityScore).toBe(9);
    expect(resolved.autoLearning.cooldownMinutes).toBe(30);
    expect(resolved.autoLearning.piiMaskingEnabled).toBe(false);
    expect(resolved.autoLearning.autoApprove).toBe(false);
    expect(resolved.autoLearning.schedule).toBe('nightly');
    expect(resolved.scenarios.length).toBeGreaterThan(0);
  });

  it('clamps invalid values to valid ranges', () => {
    const resolved = resolveOrchestraSettings({
      autoLearning: {
        minQualityScore: 99,
        cooldownMinutes: -5,
      },
    });

    expect(resolved.autoLearning.minQualityScore).toBe(8);
    expect(resolved.autoLearning.cooldownMinutes).toBe(15);
  });
});
