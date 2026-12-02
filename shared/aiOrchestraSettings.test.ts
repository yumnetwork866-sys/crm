import { describe, expect, it } from 'vitest';
import {
  defaultOrchestraSettings,
  defaultScenarios,
  matchScenario,
  orchestraEntryNodeId,
  orchestraRouterNodeId,
  orchestraScenarioNodeId,
  previewOrchestraRoute,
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

  it('round-trips detached connections and discards deleted scenarios', () => {
    const settings = resolveOrchestraSettings({
      disconnected: { input: true, scenarioIds: ['greeting', 'greeting', 'deleted'] },
    });

    expect(settings.disconnected).toEqual({ input: true, scenarioIds: ['greeting'] });
    expect(resolveOrchestraSettings(JSON.parse(JSON.stringify(settings))).disconnected).toEqual(
      settings.disconnected,
    );
    expect(
      resolveOrchestraSettings({ disconnected: { input: false, scenarioIds: ['deleted'] } })
        .disconnected,
    ).toBeUndefined();
  });

  it('preserves a scenario connected directly to User Input', () => {
    const settings = resolveOrchestraSettings({
      scenarios: [{ ...defaultScenarios[0], fromInput: true }, defaultScenarios[1]],
    });

    expect(settings.scenarios.map(({ fromInput }) => fromInput)).toEqual([true, undefined]);
    expect(resolveOrchestraSettings(settings).scenarios).toEqual(settings.scenarios);
  });

  it('round-trips a scenario wired to both User Input and the router', () => {
    const settings = resolveOrchestraSettings({
      scenarios: [{ ...defaultScenarios[0], fromInput: true, fromRouter: true }],
    });

    expect(settings.scenarios[0]).toMatchObject({ fromInput: true, fromRouter: true });
    expect(resolveOrchestraSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
  });

  it('visits inserted steps in wire order without treating them as routing rules', () => {
    const first = { ...defaultScenarios[0], id: 'inline-first', priority: -10 };
    const second = { ...defaultScenarios[0], id: 'inline-second', enabled: false };
    const sales = defaultScenarios[1];
    const saved = resolveOrchestraSettings({
      scenarios: [second, sales, first],
      edgeSteps: [
        { sourceId: orchestraEntryNodeId, targetId: orchestraRouterNodeId, stepIds: [first.id] },
        {
          sourceId: orchestraRouterNodeId,
          targetId: orchestraScenarioNodeId(sales.id),
          stepIds: [second.id],
        },
      ],
    });
    const restored = resolveOrchestraSettings(JSON.parse(JSON.stringify(saved)));
    const run = previewOrchestraRoute({ incomingText: 'Báo giá', isFirstMessage: true }, restored);

    expect(run.matched?.id).toBe(sales.id);
    expect(run.path).toEqual([
      orchestraEntryNodeId,
      orchestraScenarioNodeId(first.id),
      orchestraRouterNodeId,
      orchestraScenarioNodeId(second.id),
      orchestraScenarioNodeId(sales.id),
    ]);
    expect(run.steps.map(({ id, enabled }) => [id, enabled])).toEqual([
      [first.id, true],
      [second.id, false],
    ]);
  });

  it('restores the original wire after its inserted step is removed', () => {
    const step = { ...defaultScenarios[0], id: 'inline-step' };
    const saved = resolveOrchestraSettings({
      scenarios: [step],
      edgeSteps: [
        { sourceId: orchestraEntryNodeId, targetId: orchestraRouterNodeId, stepIds: [step.id] },
      ],
    });

    const removed = resolveOrchestraSettings({ ...saved, scenarios: [] });
    expect(removed.edgeSteps).toBeUndefined();
    expect(previewOrchestraRoute({ incomingText: 'Chào' }, removed).path).toEqual([
      orchestraEntryNodeId,
      orchestraRouterNodeId,
    ]);
  });

  it('runs the classifier independently and only matches its connected branches', () => {
    const direct = { ...defaultScenarios[1], id: 'direct', fromInput: true as const, priority: 0 };
    const detached = { ...defaultScenarios[1], id: 'detached', priority: 1 };
    const dual = { ...defaultScenarios[1], fromInput: true as const, fromRouter: true as const };
    const settings = resolveOrchestraSettings({
      scenarios: [direct, detached, dual],
      disconnected: { input: true, scenarioIds: [detached.id] },
    });
    const input = { incomingText: 'Cho mình xin báo giá' };

    expect(previewOrchestraRoute(input, settings).matched?.id).toBe(direct.id);
    expect(previewOrchestraRoute(input, settings, 'classifier')).toMatchObject({
      matched: { id: dual.id },
      path: [orchestraRouterNodeId],
      steps: [],
    });
  });

  it('preserves rules when the classifier is deleted and only follows direct wires', () => {
    const sales = defaultScenarios[1];
    const direct = { ...defaultScenarios[0], fromInput: true as const };
    const settings = resolveOrchestraSettings({
      scenarios: [sales, direct],
      classifierRemoved: true,
    });
    const restored = resolveOrchestraSettings(JSON.parse(JSON.stringify(settings)));

    expect(restored.classifierRemoved).toBe(true);
    expect(restored.scenarios.map(({ id }) => id)).toEqual([sales.id, direct.id]);
    expect(previewOrchestraRoute({ incomingText: 'Báo giá' }, restored)).toMatchObject({
      matched: null,
      path: [orchestraEntryNodeId],
    });
    expect(previewOrchestraRoute({ incomingText: 'Chào bạn' }, restored).path).toEqual([
      orchestraEntryNodeId,
      orchestraScenarioNodeId(direct.id),
    ]);
    expect(
      previewOrchestraRoute(
        { incomingText: 'Báo giá' },
        { ...restored, classifierRemoved: undefined },
      ).path,
    ).toEqual([orchestraEntryNodeId, orchestraRouterNodeId, orchestraScenarioNodeId(sales.id)]);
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

  it('only matches an exact_message rule when the full incoming text matches', () => {
    const exactRule = resolveOrchestraSettings({
      scenarios: [{ id: 'exact_menu', triggerType: 'exact_message', triggers: ['Xem Menu'] }],
    }).scenarios;

    expect(matchScenario({ incomingText: '  xem menu  ' }, exactRule)?.id).toBe('exact_menu');
    expect(matchScenario({ incomingText: 'Cho mình xem menu nhé' }, exactRule)).toBeNull();
    expect(matchScenario({ incomingText: '   ' }, exactRule)).toBeNull();
  });

  it('routes if_else nodes to trueTargetId or falseTargetId based on condition', () => {
    const settings = resolveOrchestraSettings({
      scenarios: [
        {
          id: 'check_vip',
          name: 'Check VIP',
          enabled: true,
          triggerType: 'fallback',
          triggers: [],
          actionType: 'if_else',
          ifElseConfig: {
            logicalOperator: 'and',
            conditions: [{ variable: 'user.phone', operator: 'starts_with', value: '090' }],
            trueTargetId: 'vip_reply',
            falseTargetId: 'normal_reply',
          },
          priority: 1,
        },
        {
          id: 'vip_reply',
          name: 'VIP Reply',
          enabled: true,
          triggerType: 'keyword',
          triggers: ['__never__'],
          actionType: 'reply_template',
          replyTemplate: 'Chào VIP',
          priority: 2,
        },
        {
          id: 'normal_reply',
          name: 'Normal Reply',
          enabled: true,
          triggerType: 'keyword',
          triggers: ['__never__'],
          actionType: 'reply_template',
          replyTemplate: 'Chào bạn',
          priority: 3,
        },
      ],
    });

    const vipRoute = previewOrchestraRoute(
      { incomingText: 'Alo', userPhone: '0901234567' },
      settings,
    );
    expect(vipRoute.matched?.id).toBe('vip_reply');
    expect(vipRoute.steps.map((s) => s.id)).toEqual(['check_vip']);

    const normalRoute = previewOrchestraRoute(
      { incomingText: 'Alo', userPhone: '0987654321' },
      settings,
    );
    expect(normalRoute.matched?.id).toBe('normal_reply');
    expect(normalRoute.steps.map((s) => s.id)).toEqual(['check_vip']);
  });

  it('continues to the next if_else node when an earlier if_else has no target for its evaluated branch', () => {
    const settings = resolveOrchestraSettings({
      scenarios: [
        {
          id: 'if_actiscar',
          name: 'IF Actiscar',
          enabled: true,
          triggerType: 'keyword',
          triggers: [],
          actionType: 'if_else',
          fromInput: true,
          ifElseConfig: {
            logicalOperator: 'and',
            conditions: [{ variable: 'sys.waba_phone_id', operator: 'equals', value: '111' }],
            trueTargetId: 'actiscar_reply',
          },
          priority: 1,
        },
        {
          id: 'if_follicas',
          name: 'IF Follicas',
          enabled: true,
          triggerType: 'keyword',
          triggers: [],
          actionType: 'if_else',
          fromInput: true,
          ifElseConfig: {
            logicalOperator: 'and',
            conditions: [{ variable: 'sys.waba_phone_id', operator: 'equals', value: '222' }],
            trueTargetId: 'follicas_reply',
          },
          priority: 2,
        },
        {
          id: 'actiscar_reply',
          name: 'Actiscar Reply',
          enabled: true,
          triggerType: 'keyword',
          triggers: [],
          actionType: 'reply_template',
          replyTemplate: 'Hi Actiscar',
          priority: 3,
        },
        {
          id: 'follicas_reply',
          name: 'Follicas Reply',
          enabled: true,
          triggerType: 'keyword',
          triggers: [],
          actionType: 'reply_template',
          replyTemplate: 'Hi Follicas',
          priority: 4,
        },
      ],
    });

    const follicasRoute = previewOrchestraRoute(
      { incomingText: 'Alo', wabaPhoneId: '222' },
      settings,
    );
    expect(follicasRoute.matched?.id).toBe('follicas_reply');
    expect(follicasRoute.steps.map((s) => s.id)).toEqual(['if_follicas']);
  });

  it('normalizes nodeTitles for start and classifier nodes', () => {
    const resolved = resolveOrchestraSettings({
      nodeTitles: {
        [orchestraEntryNodeId]: '  Khách hàng  ',
        [orchestraRouterNodeId]: 'Phân loại câu hỏi',
        unknown_node: 'Ignored',
        empty: '   ',
      },
    });

    expect(resolved.nodeTitles).toEqual({
      [orchestraEntryNodeId]: 'Khách hàng',
      [orchestraRouterNodeId]: 'Phân loại câu hỏi',
    });
  });

  it('normalizes classifierConfig fields safely', () => {
    const resolved = resolveOrchestraSettings({
      classifierConfig: {
        inputVariable: ' sys.intent ',
        model: ' gpt-4o-mini ',
        instruction: 'Phân loại theo ngữ cảnh CRM',
        memoryEnabled: true,
        memoryWindow: 999,
        visionEnabled: true,
      },
    });

    expect(resolved.classifierConfig).toEqual({
      inputVariable: 'sys.intent',
      model: 'gpt-4o-mini',
      instruction: 'Phân loại theo ngữ cảnh CRM',
      memoryEnabled: true,
      memoryWindow: 200,
      visionEnabled: true,
    });
  });

  it('normalizes replyMessages with text and imageUrl', () => {
    const resolved = resolveOrchestraSettings({
      scenarios: [
        {
          id: 'multi',
          actionType: 'reply_template',
          replyMessages: [
            { text: 'Tin nhắn 1', imageUrl: ' /uploads/ai/sample.png ' },
            { text: 'Tin nhắn 2' },
            { text: '', imageUrl: '   ' },
          ],
        },
      ],
    });

    expect(resolved.scenarios[0].replyMessages).toEqual([
      { text: 'Tin nhắn 1', imageUrl: '/uploads/ai/sample.png' },
      { text: 'Tin nhắn 2' },
    ]);
  });
});
