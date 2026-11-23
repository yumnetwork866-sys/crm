import { describe, expect, it } from 'vitest';
import {
  defaultOrchestraSettings,
  defaultScenarios,
  matchScenario,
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

  it('normalizes canvasPositions correctly', () => {
    const resolved = resolveOrchestraSettings({
      canvasPositions: {
        node_1: { x: 120.4, y: 340.6 },
        node_invalid: { x: 'abc', y: 100 },
      },
    });

    expect(resolved.canvasPositions).toEqual({
      node_1: { x: 120, y: 341 },
    });
  });
  it('preserves an intentionally empty flow after saving', () => {
    expect(resolveOrchestraSettings({ scenarios: [] }).scenarios).toEqual([]);
    expect(matchScenario({ incomingText: 'Báo giá' }, [])).toBeNull();
  });

  it('tries active draft rules before the fallback, regardless of fallback priority', () => {
    const fallback = { ...defaultScenarios[3], priority: 0 };
    const custom = {
      ...defaultScenarios[1],
      id: 'draft',
      triggers: ['hóa đơn'],
      priority: 10,
    };

    expect(matchScenario({ incomingText: 'Cho mình xin hóa đơn' }, [fallback, custom])?.id).toBe(
      'draft',
    );
    expect(
      matchScenario({ incomingText: 'Cho mình xin hóa đơn' }, [
        fallback,
        { ...custom, enabled: false },
      ])?.id,
    ).toBe(fallback.id);
  });

  it('only matches an intent rule when an intent label is supplied', () => {
    const intentRule = resolveOrchestraSettings({
      scenarios: [{ id: 'invoice', triggerType: 'intent', triggers: ['Hóa đơn'] }],
    }).scenarios;
    const input = { incomingText: 'Hóa đơn' };

    expect(matchScenario(input, intentRule)).toBeNull();
    expect(matchScenario({ ...input, intent: ' Hóa Đơn ' }, intentRule)?.id).toBe('invoice');
  });
});
