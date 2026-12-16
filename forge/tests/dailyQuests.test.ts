/**
 * Daily quests (features/home/quests.ts). Expected values are written out from the XP rules in
 * docs/13-PROGRESSION.md (training day 40, steps 5, sleep 8 within 30 minutes, habits 5 each up to
 * 15, check-in 4; food and water never), not read back from the constants under test.
 */
import { describe, expect, it } from 'vitest';

import { dailyQuests, eventsOn, questsDoneText, xpToday, type QuestInput } from '@/features/home/quests';

const base: QuestInput = {
  training: { kind: 'planned', name: 'Upper A' },
  steps: 4200,
  stepGoal: 9000,
  sleepMin: 487,
  sleepGoalMin: 480,
  habits: { due: 0, done: 0 },
  checkin: { done: false, regular: false },
  waterMl: 1080,
  waterGoalMl: 2500,
  protein: 92,
  proteinTarget: 160,
  xpOn: true,
  todayEvents: [],
};
const q = (i: Partial<QuestInput>) => dailyQuests({ ...base, ...i });
const byKey = (i: Partial<QuestInput>, key: string) => q(i).find((x) => x.key === key);

describe('daily quests', () => {
  it('lists training first, then steps and sleep, then protein and water as goals without XP', () => {
    expect(q({}).map((x) => x.key)).toEqual(['train', 'steps', 'sleep', 'protein', 'water']);
    for (const g of q({}).filter((x) => x.key === 'protein' || x.key === 'water')) {
      expect(g.reward).toBeNull();
      expect(g.goalOnly).toBe(true);
    }
  });

  it('shows the XP the engine awards: 40+ for training, 5 for steps, 8 for sleep', () => {
    expect(byKey({}, 'train')).toMatchObject({ title: 'Train: Upper A', reward: '40+ XP', done: false });
    expect(byKey({}, 'steps')).toMatchObject({ detail: '4,200 / 9,000', reward: '5 XP', done: false });
    expect(byKey({}, 'steps')!.progress).toBeCloseTo(4200 / 9000, 5);
    expect(byKey({ steps: 9100 }, 'steps')).toMatchObject({ done: true, reward: '+5 XP', progress: 1 });
    expect(byKey({}, 'sleep')).toMatchObject({ title: 'Sleep 8h 00m', detail: '8h 07m last night', done: true, reward: '+8 XP' });
  });

  it('counts a night within 30 minutes of the sleep goal, as the engine does, and not one 31 minutes short', () => {
    expect(byKey({ sleepMin: 450 }, 'sleep')!.done).toBe(true);
    expect(byKey({ sleepMin: 449 }, 'sleep')!.done).toBe(false);
    expect(byKey({ sleepMin: null }, 'sleep')).toMatchObject({ detail: 'Last night isn’t logged', done: false, progress: 0 });
  });

  it('shows no XP anywhere with levels off', () => {
    for (const x of q({ xpOn: false, habits: { due: 2, done: 1 }, checkin: { done: true, regular: true } })) expect(x.reward, x.key).toBeNull();
  });

  it('leaves out goals the user has not set', () => {
    expect(q({ stepGoal: 0, sleepGoalMin: null, proteinTarget: null, waterGoalMl: null }).map((x) => x.key)).toEqual(['train']);
  });

  it('a completed workout shows the training XP earned today from the engine’s events', () => {
    const t = byKey(
      {
        training: { kind: 'done', name: null, doneName: 'Upper A' },
        todayEvents: [
          { source: 'training_day', xp: 40 },
          { source: 'working_sets', xp: 54 },
          { source: 'plan', xp: 15 },
          { source: 'steps', xp: 5 },
        ],
      },
      'train',
    );
    expect(t).toMatchObject({ done: true, detail: 'Done · Upper A', reward: '+109 XP', earned: 109 });
  });

  it('a rest day promises no XP (the engine awards rest only once the day is over, and not always)', () => {
    expect(byKey({ training: { kind: 'rest', name: null } }, 'train')).toMatchObject({ title: 'Rest and recover', reward: null, done: false });
  });

  it('habits: 5 XP each, at most 15 a day', () => {
    expect(byKey({ habits: { due: 2, done: 0 } }, 'habits')).toMatchObject({ title: '2 habits', reward: '10 XP', detail: '0 of 2 done' });
    expect(byKey({ habits: { due: 5, done: 1 } }, 'habits')).toMatchObject({ reward: '15 XP' });
    expect(byKey({ habits: { due: 3, done: 3 }, todayEvents: [{ source: 'habit', xp: 15 }] }, 'habits')).toMatchObject({ done: true, reward: '+15 XP' });
    expect(byKey({ habits: { due: 0, done: 0 } }, 'habits')).toBeUndefined();
  });

  it('the recovery check-in shows only for people who do check-ins, worth 4 XP', () => {
    expect(byKey({}, 'checkin')).toBeUndefined();
    expect(byKey({ checkin: { done: false, regular: true } }, 'checkin')).toMatchObject({ reward: '4 XP', done: false });
    expect(byKey({ checkin: { done: true, regular: false } }, 'checkin')).toMatchObject({ reward: '+4 XP', done: true });
  });

  it('water and protein: progress toward the goal, done at the goal', () => {
    expect(byKey({ formatWater: (ml) => `${(ml / 1000).toFixed(2)} L` }, 'water')).toMatchObject({ title: '2.50 L water', detail: '1.08 L / 2.50 L', done: false });
    expect(byKey({ waterMl: 2600 }, 'water')).toMatchObject({ done: true, progress: 1 });
    expect(byKey({}, 'protein')).toMatchObject({ title: '160 g protein', detail: '92 / 160 g', done: false });
  });

  it('today’s XP and the done count', () => {
    const events = [
      { day: '2026-12-15', source: 'steps' as const, xp: 5 },
      { day: '2026-12-16', source: 'sleep' as const, xp: 8 },
      { day: '2026-12-16', source: 'habit' as const, xp: 10 },
    ];
    const today = eventsOn(events, '2026-12-16');
    expect(today).toHaveLength(2);
    expect(xpToday(today)).toBe(18);
    expect(questsDoneText(q({ steps: 9500 }))).toBe('2 of 5 done');
  });
});
