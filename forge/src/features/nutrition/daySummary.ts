/**
 * One model of "the day so far" for the Nutrition tab and Home's nutrition widget, so both show
 * the same numbers with the same meaning (audit NU-7): the ring is what's left of the calorie
 * target (or eaten, without one), the bars are macros against their targets, and the one
 * suggestion line comes from `todayNutritionSuggestion` (NU-8). Pure; hooks.ts wires it up.
 */
import { formatKcal, formatMacro } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';

import type { NutritionSuggestion } from './checkin';

export type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';

export interface MacroProgress {
  key: MacroKey;
  label: string;
  value: number;
  target: number | null;
  /** 0…1+ of the target (0 without one). */
  progress: number;
  /** Over the target by more than 10% (fiber never counts as "over"). */
  over: boolean;
  /** "65 / 170 g", or "65 g" without a target. */
  text: string;
}

export interface DaySummaryModel {
  eaten: number;
  target: number | null;
  /** Target − eaten (negative when over), or null without a target. */
  left: number | null;
  over: boolean;
  /** Ring fill, 0…1. */
  ring: number;
  /** The ring's big number and its label: "1,418" "kcal left" / "120" "kcal over" / "882" "kcal eaten". */
  ringValue: string;
  ringLabel: string;
  macros: MacroProgress[];
  /** Grams of protein still to reach the target, when some food is logged and some is left. */
  proteinToGo: number | null;
  /** One sentence for screen readers. */
  accessibilityLabel: string;
}

export interface SummaryTarget {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

const LABELS: Record<MacroKey, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber' };

export function daySummaryModel(totals: Pick<Nutrients, 'kcal' | MacroKey>, target: SummaryTarget | null, opts: { showFiber?: boolean } = {}): DaySummaryModel {
  const eaten = Math.max(0, totals.kcal);
  const kcalTarget = target && target.kcal > 0 ? target.kcal : null;
  const left = kcalTarget != null ? kcalTarget - eaten : null;
  const over = left != null && Math.round(left) < 0;
  const keys: MacroKey[] = opts.showFiber === false ? ['protein', 'carbs', 'fat'] : ['protein', 'carbs', 'fat', 'fiber'];
  const macros = keys.map((key): MacroProgress => {
    const value = Math.max(0, totals[key]);
    const t = target && target[key] > 0 ? target[key] : null;
    return {
      key,
      label: LABELS[key],
      value,
      target: t,
      progress: t ? value / t : 0,
      over: key !== 'fiber' && t != null && value > t * 1.1,
      text: t ? `${formatMacro(value)} / ${Math.round(t)} g` : `${formatMacro(value)} g`,
    };
  });
  const protein = target && target.protein > 0 ? Math.round(target.protein - totals.protein) : null;
  const ringValue = formatKcal(left == null ? eaten : Math.abs(left));
  const ringLabel = left == null ? 'kcal eaten' : over ? 'kcal over' : 'kcal left';
  const macroText = macros.map((m) => `${m.label} ${m.text.replace(' / ', ' of ')}`).join(', ');
  return {
    eaten,
    target: kcalTarget,
    left,
    over,
    ring: kcalTarget ? Math.min(1, eaten / kcalTarget) : 0,
    ringValue,
    ringLabel,
    macros,
    proteinToGo: protein != null && protein > 0 && eaten > 0 ? protein : null,
    accessibilityLabel:
      kcalTarget != null
        ? `${formatKcal(eaten)} of ${formatKcal(kcalTarget)} kcal eaten, ${ringValue} ${over ? 'over' : 'left'}. ${macroText}.`
        : `${formatKcal(eaten)} kcal eaten, no target set. ${macroText}.`,
  };
}

/** What the one suggestion line says, and where it goes. Same wording on Home and Nutrition. */
export interface SuggestionLine {
  icon: 'pulse-outline' | 'trending-up-outline' | 'trending-down-outline' | 'refresh-outline' | 'barbell-outline';
  title: string;
  detail?: string;
  to: 'checkin' | 'targets';
}

export function suggestionLine(s: NutritionSuggestion | null): SuggestionLine | null {
  if (!s) return null;
  switch (s.kind) {
    case 'auto_adjusted':
      return {
        icon: s.change >= 0 ? 'trending-up-outline' : 'trending-down-outline',
        title: `Target now ${formatKcal(s.kcal)} kcal`,
        detail: `${s.change > 0 ? '+' : ''}${s.change} kcal from your weekly check-in. Tap to review or undo.`,
        to: 'checkin',
      };
    case 'checkin_pending':
      return {
        icon: 'pulse-outline',
        title: 'Weekly check-in ready',
        detail: s.checkin.recommendedKcal != null ? `Suggested target: ${formatKcal(s.checkin.recommendedKcal)} kcal` : 'Intake vs your weight trend',
        to: 'checkin',
      };
    case 'checkin_due':
      return { icon: 'pulse-outline', title: 'Weekly check-in due', detail: 'Your intake vs your weight trend', to: 'checkin' };
    case 'ask_current_activity':
      return { icon: 'barbell-outline', title: 'How do you train now?', detail: 'One answer makes your maintenance estimate more accurate', to: 'targets' };
    case 'review':
      return { icon: 'refresh-outline', title: 'Review your targets', detail: 'Forge’s calculation now suggests different numbers', to: 'targets' };
  }
}
