/**
 * One duration estimate everywhere: a session in the plan builder's review (sessionEstimate, the
 * same numbers as SessionBlock's header and the "Session length" fact) and the saved workout made
 * from it (statsForTemplate, used by Training's today card, the workout preview and My workouts)
 * show the same minutes and the same range.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, type GeneratorInput } from '@/core/training/planGenerator';
import { sessionEstimate, sessionStats } from '@/core/training/planResolve';
import type { ExerciseInfo } from '@/core/training/planTypes';
import { estimateLabel } from '@/core/training/templateStats';
import { EXERCISES, EXERCISE_LIBRARY_VERSION, exerciseLibrary } from '@/data/exercises';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { toTemplateExercises } from '@/db/repos/premade';
import { statsForTemplate } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

describe('plan review and saved workout share one estimate', () => {
  const cases: [string, Partial<GeneratorInput>][] = [
    ['beginner 3 days', { level: 'beginner', daysPerWeek: 3 }],
    ['intermediate 4 days', {}],
    ['advanced 6 days, high volume, 75 min', { level: 'advanced', daysPerWeek: 6, sessionMinutes: 75, volumeStyle: 'high' }],
    ['home dumbbells, 45 min', { equipment: 'home_dumbbell', sessionMinutes: 45 }],
    // Warm-up sets on every compound, longer rests and a harder last set all travel with the saved workout.
    ['two hard sets', { level: 'advanced', workingSets: 2, prescription: { compoundReps: [6, 8], isolationReps: [8, 15], compoundRir: 1, isolationRir: 1, lastSetHarder: true, compoundRestSec: 180, isolationRestSec: 120, warmups: 'compounds' } }],
  ];
  for (const [name, patch] of cases)
    it(name, () => {
      const d = generatePlan({ ...base, ...patch }, lookup);
      for (const s of d.sessions.filter((x) => !isRecoverySession(x))) {
        const review = sessionEstimate(s, lookup);
        const header = sessionStats(s, lookup);
        const saved = statsForTemplate({ exercises: toTemplateExercises(s, lookup), defaults: undefined });
        expect([header.minutes, header.minutesLow, header.minutesHigh], `${name} ${s.name} header`).toEqual([review.minutes, review.low, review.high]);
        expect([saved.minutes, saved.minutesLow, saved.minutesHigh], `${name} ${s.name} saved`).toEqual([review.minutes, review.low, review.high]);
        expect(estimateLabel(saved)).toBe(estimateLabel(header));
      }
    });
});
