/**
 * Compact nutrition target UI shared by Nutrition › Targets, Settings › Goals and (for the
 * onboarding screen) the plan summary:
 *
 * - `TargetSummary`: maintenance with its range, the adjustment, the target, the expected rate
 *   and macros, with an expandable "How this is calculated".
 * - `MaintenanceDetails`: the method switch, the activity level (suggested or chosen) for the
 *   standard method, or the five-part breakdown for the detailed one.
 * - `TargetOptionPicker`: maintenance, −100 … −500, a custom deficit, a small surplus or a custom
 *   surplus, each with its rate and safety notes.
 * - `ReviewTargetsCard` / `useTargetsReview`: "Review your targets" when the calculation now
 *   differs from a saved calculated target. Nothing changes until the person chooses.
 *
 * Numbers are rounded for display only (energy to 10 kcal, macros to whole grams).
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  INTENSITY_LABELS,
  OCCUPATION_LABELS,
  roundKcal,
  STANDARD_ACTIVITY_LABELS,
  STANDARD_ACTIVITY_ORDER,
  STANDARD_MULTIPLIER,
  TEF_FRACTION,
  type StandardEstimate,
  type TdeeBreakdown,
} from '@/core/nutrition/energy';
import type { ExplainSection } from '@/core/nutrition/explain';
import { adjustmentText, evaluateAdjustment, rateLabel, safeAdjustmentRange, TARGET_OPTIONS, targetOptionFor, type EnergyContext, type MaintenanceRange } from '@/core/nutrition/targetEditor';
import { proteinGoalLabel, STRATEGY_LABELS } from '@/core/nutrition/targets';
import { OCCUPATION_TYPES, type OccupationType, type StandardActivity, type TdeeMethod, type TrainingIntensity } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import { haptic } from '@/services/haptics';
import { useLive } from '@/hooks/useLive';
import { InfoButton } from '@/ui/components';
import { Segmented, Stepper, toast } from '@/ui/inputs';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { Explanation } from './components';
import { ForgeBreakdown, ForgeWarnings } from './forgeUi';
import { IssueList, MacroSplitBar, MacroTile } from './editor';
import { todayNutritionSuggestion, type NutritionSuggestion } from './checkin';
import { acceptTargetsReview, dismissTargetsReview, TARGETS_REVIEW_KEY, targetsReview, type Plan, type TargetsReview } from './plan';

const kcal10 = (v: number) => roundKcal(v).toLocaleString('en-US');
const perKg = (g: number, kg: number) => (kg > 0 ? (Math.round((g / kg) * 10) / 10).toFixed(1) : '–');

// ───────────────────────── Review your targets ─────────────────────────

const REVIEW_TABLES = ['nutrition_targets', 'nutrition_checkins', 'preferences', 'food_entries', 'profile', 'goals', 'body_measurements', `kv:${TARGETS_REVIEW_KEY}`];

/** Today's one nutrition suggestion (check-in first, then the review…), shared by Home and Nutrition (NU-8). */
export function useNutritionSuggestion(): NutritionSuggestion | null {
  return useLive(() => todayNutritionSuggestion(), [], REVIEW_TABLES) ?? null;
}

/**
 * The pending "Review your targets" comparison: only when it is today's one suggestion, so it
 * never competes with a check-in (audit NU-8). Reading never writes.
 */
export function useTargetsReview(): TargetsReview | null {
  const s = useNutritionSuggestion();
  return s?.kind === 'review' ? s.review : null;
}

/**
 * The review on the Targets screen itself: shown whenever there is one (and not dismissed),
 * because the person came there to manage targets. Elsewhere it waits its turn (NU-8).
 */
export function useTargetsReviewOnTargets(): TargetsReview | null {
  return useLive(() => targetsReview(), [], REVIEW_TABLES) ?? null;
}

function CompareRow({ label, now, next, unit, strong }: { label: string; now: number; next: number; unit: string; strong?: boolean }) {
  const same = Math.round(now) === Math.round(next);
  return (
    <Row gap={space.sm} style={{ minHeight: 28 }}>
      <Text variant={strong ? 'smallStrong' : 'small'} tone={strong ? 'default' : 'muted'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="small" tone="muted" tabular style={{ width: 84, textAlign: 'right' }}>
        {`${Math.round(now).toLocaleString('en-US')} ${unit}`}
      </Text>
      <Text variant={same ? 'small' : 'smallStrong'} tabular style={{ width: 84, textAlign: 'right' }}>
        {`${Math.round(next).toLocaleString('en-US')} ${unit}`}
      </Text>
    </Row>
  );
}

/**
 * Calm notice: the calculation now gives noticeably different targets than the saved calculated
 * ones. Old and new side by side; "Use new targets" saves them from today (history kept),
 * "Keep mine" hides this comparison. Nothing changes without a tap.
 */
export function ReviewTargetsCard({ review, onAccepted }: { review: TargetsReview; onAccepted?: () => void }) {
  const { c } = useTheme();
  const { saved, next } = review;
  return (
    <Card>
      <Stack gap={space.sm}>
        <Row gap={space.sm}>
          <Icon name="refresh-outline" size={18} color={c.accent} />
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            Review your targets
          </Text>
          <InfoButton topic="targets_review" size={16} />
        </Row>
        <Text variant="small" tone="muted">
          Forge’s calculation now suggests different numbers. Your targets stay as they are until you choose.
        </Text>
        {review.reasons.map((r) => (
          <Text key={r} variant="caption" tone="muted">
            {`• ${r}`}
          </Text>
        ))}
        <Row gap={space.sm}>
          <View style={{ flex: 1 }} />
          <Text variant="caption" tone="faint" style={{ width: 84, textAlign: 'right' }}>
            Now
          </Text>
          <Text variant="caption" tone="faint" style={{ width: 84, textAlign: 'right' }}>
            New
          </Text>
        </Row>
        <CompareRow label="Calories" now={saved.kcal} next={next.kcal} unit="kcal" strong />
        <CompareRow label="Protein" now={saved.protein} next={next.protein} unit="g" />
        <CompareRow label="Carbs" now={saved.carbs} next={next.carbs} unit="g" />
        <CompareRow label="Fat" now={saved.fat} next={next.fat} unit="g" />
        <Row gap={space.sm} wrap style={{ marginTop: space.xs }}>
          <Button
            title="Use new targets"
            size="sm"
            onPress={() => {
              acceptTargetsReview(review);
              haptic('success');
              toast('New targets saved');
              onAccepted?.();
            }}
          />
          <Button title="Keep mine" variant="secondary" size="sm" onPress={() => dismissTargetsReview(review)} />
        </Row>
      </Stack>
    </Card>
  );
}

// ───────────────────────── Maintenance ─────────────────────────

/** Forge estimate (parts, default) or the classic multiplier (approximate). */
export function MethodPicker({ value, onChange }: { value: TdeeMethod; onChange: (m: TdeeMethod) => void }) {
  return (
    <Stack gap={space.xs}>
      <Row gap={4}>
        <Text variant="smallStrong" style={{ flex: 1 }}>
          Estimate
        </Text>
        <InfoButton topic="maintenance_method" size={16} />
      </Row>
      <Segmented
        size="sm"
        accessibilityLabel="How maintenance is estimated"
        options={[
          { value: 'forge' as const, label: 'Forge estimate' },
          { value: 'standard' as const, label: 'Classic multiplier' },
        ]}
        value={value === 'standard' ? 'standard' : 'forge'}
        onChange={onChange}
      />
      <Text variant="caption" tone="faint">
        {value === 'standard'
          ? 'Resting energy × one activity level. Approximate: a multiplier can’t tell a desk day with six workouts from an active job.'
          : 'Your day, steps and each kind of training you do now, each counted once, with a likely range. Recommended.'}
      </Text>
    </Stack>
  );
}

const SHORT_LEVEL: Record<StandardActivity, string> = { sedentary: 'Sedentary', lightly: 'Light', moderately: 'Moderate', very: 'Very', extremely: 'Extreme' };

/**
 * Activity level for the standard method: Forge's suggestion (with its reasons) or the
 * person's own choice. Each level shows the maintenance it gives.
 */
export function ActivityLevelPicker({ estimate, onChange }: { estimate: StandardEstimate; onChange: (level: StandardActivity | null) => void }) {
  const [why, setWhy] = useState(false);
  const s = estimate.suggestion;
  const manual = estimate.levelSource === 'manual';
  return (
    <Stack gap={space.sm}>
      <Row gap={4}>
        <Text variant="smallStrong" style={{ flex: 1 }}>
          Activity level
        </Text>
        <InfoButton topic="activity_level" size={16} />
      </Row>
      <Row gap={space.xs} wrap>
        {STANDARD_ACTIVITY_ORDER.map((l) => (
          <Chip
            key={l}
            label={SHORT_LEVEL[l]}
            selected={estimate.level === l}
            accessibilityLabel={`${STANDARD_ACTIVITY_LABELS[l].label}, about ${kcal10(estimate.bmr * STANDARD_MULTIPLIER[l])} kcal${l === s.level ? ', suggested' : ''}`}
            onPress={() => onChange(l === s.level ? null : l)}
          />
        ))}
      </Row>
      <Text variant="small" tone="muted">
        {`${STANDARD_ACTIVITY_LABELS[estimate.level].label} · × ${estimate.multiplier} · ≈ ${kcal10(estimate.tdee)} kcal${manual ? ' · your choice' : ' · suggested'}`}
      </Text>
      <Text variant="caption" tone="faint">
        {STANDARD_ACTIVITY_LABELS[estimate.level].hint}
      </Text>
      {manual && (
        <Row gap={space.sm} wrap>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            {`Forge suggests ${STANDARD_ACTIVITY_LABELS[s.level].label.toLowerCase()} (≈ ${kcal10(estimate.bmr * s.multiplier)} kcal).`}
          </Text>
          <Button title="Use suggestion" variant="ghost" size="sm" onPress={() => onChange(null)} />
        </Row>
      )}
      <Pressable accessibilityRole="button" aria-expanded={why} onPress={() => setWhy((o) => !o)} style={{ minHeight: touch.min, justifyContent: 'center' }}>
        <Row gap={4}>
          <Text variant="smallStrong" tone="accent">
            {why ? 'Hide why' : 'Why this suggestion'}
          </Text>
          <Icon name={why ? 'chevron-up' : 'chevron-down'} size={14} />
        </Row>
      </Pressable>
      {why && (
        <Stack gap={4}>
          {s.reasons.map((r) => (
            <Text key={r} variant="caption" tone="muted">
              {`• ${r}`}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function PartRow({ label, kcal, base, topic, color }: { label: string; kcal: number; base?: boolean; topic?: Parameters<typeof InfoButton>[0]['topic']; color: string }) {
  return (
    <Row gap={space.sm} style={{ minHeight: 36 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Row gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Text variant="small">{label}</Text>
        {topic && <InfoButton topic={topic} size={15} />}
      </Row>
      <Text variant="smallStrong" tabular>
        {base ? kcal10(kcal) : `+${kcal10(kcal)}`}
      </Text>
    </Row>
  );
}

/** The detailed estimate's five parts, each rounded to 10 kcal. */
export function AdvancedBreakdown({ t }: { t: TdeeBreakdown }) {
  const { c } = useTheme();
  const parts = [
    { key: 'rest', label: 'Resting energy', kcal: t.bmr, color: c.textMuted, base: true },
    { key: 'life', label: 'Everyday movement', kcal: t.lifestyle, color: c.info, topic: 'daily_life' as const },
    { key: 'walk', label: `Walking (${Math.round(t.stepsUsed).toLocaleString('en-US')} steps${t.stepsAssumed ? ', typical' : ''})`, kcal: t.steps, color: c.success, topic: 'steps' as const },
    { key: 'train', label: `Training (${t.sessionsPerWeek}× a week)`, kcal: t.training, color: c.accent, topic: 'training_energy' as const },
    { key: 'tef', label: `Digestion (${Math.round(TEF_FRACTION * 100)}%)`, kcal: t.tef, color: c.warning, topic: 'digestion' as const },
  ];
  return (
    <Stack gap={2}>
      <View
        accessibilityLabel="Share of each part of maintenance"
        style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.surface3, gap: 2, marginBottom: space.xs }}
      >
        {parts.map((p) => (p.kcal > 0 ? <View key={p.key} style={{ flex: p.kcal, backgroundColor: p.color }} /> : null))}
      </View>
      {parts.map((p) => (
        <PartRow key={p.key} label={p.label} kcal={p.kcal} base={p.base} topic={p.topic} color={p.color} />
      ))}
      <Row gap={space.sm} style={{ minHeight: 36 }}>
        <Text variant="smallStrong" style={{ flex: 1 }}>
          Maintenance
        </Text>
        <Text variant="smallStrong" tabular>
          {`≈ ${kcal10(t.tdee)} kcal`}
        </Text>
      </Row>
      <Text variant="caption" tone="faint">
        Each part is counted once. Everyday movement leaves walking out; device “active calories” are not added on top.
      </Text>
    </Stack>
  );
}

/** Work day (drives the suggestion and, in the detailed estimate, everyday movement). `emptyHint` replaces the "not set" line. */
export function WorkDayPicker({ value, onChange, emptyHint }: { value: OccupationType | null; onChange: (v: OccupationType) => void; emptyHint?: string }) {
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong">Work or study day</Text>
      <Row gap={space.xs} wrap>
        {OCCUPATION_TYPES.map((o) => (
          <Chip key={o} label={OCCUPATION_LABELS[o].label} selected={value === o} accessibilityLabel={`${OCCUPATION_LABELS[o].label}: ${OCCUPATION_LABELS[o].hint}`} onPress={() => onChange(o)} />
        ))}
      </Row>
      <Text variant="caption" tone="faint">
        {value ? OCCUPATION_LABELS[value].hint : (emptyHint ?? 'Not set: Forge reads your earlier activity answer.')}
      </Text>
    </Stack>
  );
}

/** Typical session effort (weights training time in the suggestion). */
export function IntensityPicker({ value, onChange }: { value: TrainingIntensity; onChange: (v: TrainingIntensity) => void }) {
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong">Typical session effort</Text>
      <Segmented
        size="sm"
        accessibilityLabel="Typical session effort"
        options={(['light', 'moderate', 'hard'] as const).map((v) => ({ value: v, label: INTENSITY_LABELS[v].label }))}
        value={value}
        onChange={onChange}
      />
      <Text variant="caption" tone="faint">
        {INTENSITY_LABELS[value].hint}
      </Text>
    </Stack>
  );
}

/**
 * The maintenance method and how the estimate is built: activity level (standard) or the five
 * parts (detailed), behind one "How it’s built" toggle so the screen stays short.
 */
/**
 * How maintenance is built. `embedded`: the caller already offers the method choice and its own
 * "How it's built" toggle, so only the parts (and the activity level for the classic multiplier)
 * are shown.
 */
export function MaintenanceDetails({ plan, onMethod, onActivity, embedded }: { plan: Plan; onMethod: (m: TdeeMethod) => void; onActivity: (level: StandardActivity | null) => void; embedded?: boolean }) {
  const [openState, setOpen] = useState(false);
  const open = embedded || openState;
  const s = plan.estimate.standard;
  return (
    <Stack gap={space.md}>
      {!embedded && <MethodPicker value={plan.method} onChange={onMethod} />}
      {plan.method === 'standard' ? (
        <ActivityLevelPicker estimate={s} onChange={onActivity} />
      ) : plan.forge && !embedded ? (
        <Text variant="small" tone="muted">{`≈ ${kcal10(plan.forge.tdee)} kcal, likely ${kcal10(plan.range.low)}–${kcal10(plan.range.high)}. The classic multiplier gives ≈ ${kcal10(s.tdee)} kcal.`}</Text>
      ) : null}
      {!embedded && (
        <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((o) => !o)} style={{ minHeight: touch.min, justifyContent: 'center' }}>
          <Row gap={4}>
            <Text variant="smallStrong" tone="accent">
              {open ? 'Hide how it’s built' : 'How it’s built'}
            </Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} />
          </Row>
        </Pressable>
      )}
      {open &&
        (plan.method === 'standard' ? (
          <Stack gap={4}>
            <PartRow label="Resting energy" kcal={s.bmr} base color="transparent" />
            <Row gap={space.sm} style={{ minHeight: 36 }}>
              <View style={{ width: 8 }} />
              <Text variant="small" style={{ flex: 1 }}>{`× ${s.multiplier} (${STANDARD_ACTIVITY_LABELS[s.level].label.toLowerCase()})`}</Text>
              <Text variant="smallStrong" tabular>{`≈ ${kcal10(s.tdee)} kcal`}</Text>
            </Row>
            <Text variant="caption" tone="faint">
              The multiplier covers the whole day: walking, training and digestion are inside it, never added on top. Multipliers are conventional approximations, not measurements.
            </Text>
          </Stack>
        ) : plan.forge ? (
          <Stack gap={space.sm}>
            <ForgeBreakdown f={plan.forge} rangeLow={plan.range.low} rangeHigh={plan.range.high} />
            <ForgeWarnings f={plan.forge} />
            {embedded && (
              <Text variant="caption" tone="faint" tabular>{`For comparison, the classic multiplier gives ≈ ${kcal10(s.tdee)} kcal.`}</Text>
            )}
          </Stack>
        ) : (
          <AdvancedBreakdown t={plan.estimate.advanced} />
        ))}
    </Stack>
  );
}

// ───────────────────────── Calorie target ─────────────────────────

/**
 * Target options: maintenance, −100, −200, −300, −500, a custom deficit, a small surplus (+250)
 * or a custom surplus. Shows maintenance, the adjustment, the target and the expected rate.
 * An unsuitable option is marked and explained instead of applied.
 */
export function TargetOptionPicker({ ctx, value, onChange, unit }: { ctx: EnergyContext; value: number; onChange: (adjustment: number) => void; unit: WeightUnit }) {
  const { c } = useTheme();
  const range = safeAdjustmentRange(ctx);
  const preset = TARGET_OPTIONS.some((o) => o.kcal === value);
  const [custom, setCustom] = useState<'deficit' | 'surplus' | null>(preset ? null : value < 0 ? 'deficit' : value > 0 ? 'surplus' : null);
  const [explain, setExplain] = useState<string | null>(null);
  const current = evaluateAdjustment(ctx, value);
  const selectedId = custom ? (custom === 'deficit' ? 'custom_deficit' : 'custom_surplus') : targetOptionFor(value);
  const explained = explain ? TARGET_OPTIONS.find((o) => o.id === explain) : null;
  const explainedEval = explained?.kcal != null ? evaluateAdjustment(ctx, explained.kcal) : null;
  const deficitMax = Math.min(-25, range.max);
  const surplusMin = Math.max(25, range.min);
  return (
    <Stack gap={space.md}>
      <Row gap={space.xs} wrap>
        {TARGET_OPTIONS.map((o) => {
          const ev = o.kcal != null ? evaluateAdjustment(ctx, o.kcal) : null;
          const bad = ev?.status === 'unsuitable';
          const selected = selectedId === o.id;
          const disabled = (o.id === 'custom_deficit' && range.min >= 0) || (o.id === 'custom_surplus' && range.max <= 0);
          return (
            <Pressable
              key={o.id}
              accessibilityRole="button"
              accessibilityLabel={`${o.title}${bad ? ', not suitable for you' : ev?.status === 'caution' ? ', with a caution' : ''}`}
              aria-pressed={selected}
              disabled={disabled}
              onPress={() => {
                haptic('selection');
                setExplain(null);
                if (o.kcal == null) {
                  const kind = o.kind === 'deficit' ? 'deficit' : 'surplus';
                  setCustom(kind);
                  if (kind === 'deficit' && value >= 0) onChange(Math.max(range.min, -150));
                  if (kind === 'surplus' && value <= 0) onChange(Math.min(range.max, 150));
                  return;
                }
                if (bad) {
                  setExplain(o.id);
                  return;
                }
                setCustom(null);
                onChange(o.kcal);
              }}
              style={{ minHeight: touch.min, justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
            >
              {({ pressed }) => (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    minHeight: 36,
                    minWidth: touch.min,
                    paddingHorizontal: 12,
                    borderRadius: radius.pill,
                    justifyContent: 'center',
                    backgroundColor: selected ? c.accent : c.surface2,
                    borderWidth: 1,
                    borderColor: selected ? c.accent : explain === o.id ? c.danger : c.border,
                    opacity: pressed ? 0.8 : bad ? 0.75 : 1,
                  }}
                >
                  {bad && <Icon name="alert-circle-outline" size={14} color={selected ? c.onAccent : c.danger} />}
                  <Text variant="smallStrong" color={selected ? c.onAccent : bad ? c.textMuted : c.text} tabular>
                    {o.label}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </Row>
      {explained && explainedEval && (
        <Stack gap={space.xs}>
          <Text variant="small" tone="muted">{`${explained.title} would be ${kcal10(explainedEval.kcal)} kcal:`}</Text>
          <IssueList issues={explainedEval.issues.filter((i) => i.level === 'unsuitable')} />
        </Stack>
      )}
      {custom === 'deficit' && (
        <Stepper
          showLabel
          label="Daily deficit"
          hint={`Down to ${adjustmentText(range.min)}, within Forge’s safety limits`}
          value={Math.max(range.min, Math.min(deficitMax, value))}
          step={25}
          min={range.min}
          max={deficitMax}
          format={(v) => adjustmentText(v).replace(' kcal', '')}
          onChange={onChange}
        />
      )}
      {custom === 'surplus' && (
        <Stepper
          showLabel
          label="Daily surplus"
          hint={`Up to ${adjustmentText(range.max)}; beyond that most extra weight is fat`}
          value={Math.min(range.max, Math.max(surplusMin, value))}
          step={25}
          min={surplusMin}
          max={range.max}
          format={(v) => adjustmentText(v).replace(' kcal', '')}
          onChange={onChange}
        />
      )}
      <Row gap={space.sm} align="flex-start">
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            Maintenance
          </Text>
          <Text variant="smallStrong" tabular>
            {kcal10(ctx.maintenance)}
          </Text>
        </Stack>
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            Adjustment
          </Text>
          <Text variant="smallStrong" tabular>
            {value === 0 ? '±0' : adjustmentText(value).replace(' kcal', '')}
          </Text>
        </Stack>
        <Stack gap={2} style={{ flex: 1.2 }}>
          <Text variant="caption" tone="muted">
            Target
          </Text>
          <Text variant="h3" tabular>
            {`${kcal10(current.kcal)} kcal`}
          </Text>
        </Stack>
      </Row>
      <Row gap={4}>
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          {rateLabel(current.kgPerWeek, unit === 'lb' ? 'lb' : 'kg')}
        </Text>
        <InfoButton topic="weekly_rate" size={15} />
      </Row>
      <IssueList issues={current.issues} />
    </Stack>
  );
}

// ───────────────────────── Summary ─────────────────────────

function SummaryLine({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <Row gap={space.sm} align="flex-start" style={{ minHeight: 28 }}>
      <Text variant={strong ? 'bodyStrong' : 'small'} tone={strong ? 'default' : 'muted'} style={{ flex: 1 }}>
        {label}
      </Text>
      <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
        <Text variant={strong ? 'bodyStrong' : 'smallStrong'} tabular>
          {value}
        </Text>
        {sub ? (
          <Text variant="caption" tone="faint" tabular>
            {sub}
          </Text>
        ) : null}
      </View>
    </Row>
  );
}

/**
 * Compact plan summary for onboarding, Goals and anywhere a plan is previewed: maintenance
 * (with its likely range), the adjustment, the daily target, the expected rate and macros (with
 * g per kg), plus "How this is calculated" when `sections` are given (see `explainComputedPlan`).
 */
export function TargetSummary({
  plan,
  weightKg,
  unit,
  sections,
  maintenanceRange: rangeOverride,
}: {
  plan: Plan;
  weightKg: number;
  unit: WeightUnit;
  sections?: readonly ExplainSection[];
  maintenanceRange?: MaintenanceRange;
}) {
  const { c } = useTheme();
  const range = rangeOverride ?? plan.range;
  const adjustment = roundKcal(plan.calories.kcal - plan.maintenance);
  const m = plan.macros;
  const basis = m.basis;
  const level = plan.method === 'standard' ? STANDARD_ACTIVITY_LABELS[plan.estimate.standard.level].label.toLowerCase() : 'detailed estimate';
  return (
    <Stack gap={space.md}>
      <Stack gap={4}>
        <SummaryLine
          label="Maintenance"
          value={`≈ ${kcal10(plan.maintenance)} kcal`}
          sub={plan.maintenanceSource === 'custom' ? 'your number' : range.spread > 0 ? `likely ${kcal10(range.low)}–${kcal10(range.high)} · ${level}` : level}
        />
        <SummaryLine label={STRATEGY_LABELS[plan.strategy].label} value={adjustment === 0 ? '±0 kcal' : adjustmentText(adjustment)} />
        <SummaryLine label="Daily target" value={`${kcal10(plan.calories.kcal)} kcal`} sub={rateLabel(plan.calories.projectedKgPerWeek, unit === 'lb' ? 'lb' : 'kg')} strong />
      </Stack>
      <Row gap={space.md} wrap>
        <MacroTile label="Protein" grams={m.protein} color={c.protein} sub={`${perKg(m.protein, weightKg)} g/kg`} />
        <MacroTile label="Carbs" grams={m.carbs} color={c.carbs} sub={`${perKg(m.carbs, weightKg)} g/kg`} />
        <MacroTile label="Fat" grams={m.fat} color={c.fat} sub={`${perKg(m.fat, weightKg)} g/kg`} />
        <MacroTile label="Fiber" grams={m.fiber} color={c.fiber} sub="in carbs" />
      </Row>
      <MacroSplitBar m={{ kcal: plan.calories.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat }} />
      {basis && (
        <Text variant="caption" tone="faint">
          {`Protein for ${proteinGoalLabel(basis)}${basis.refReason === 'adjusted_weight' ? ', from an adjusted body weight' : basis.refReason === 'lean_mass' ? ', from lean mass' : ''}. Fiber is part of carbs.`}
        </Text>
      )}
      {sections && sections.length > 0 && <Explanation sections={sections} title="How this is calculated" />}
    </Stack>
  );
}

/** One line on how several goals shape nutrition (calories, protein, carbs). */
export function GoalNutritionNote({ plan }: { plan: Plan }) {
  if (plan.goals.length < 2) return null;
  return (
    <Row gap={4} align="flex-start">
      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
        {plan.nutrition.summary}
      </Text>
      <InfoButton topic="goals_primary" size={15} />
    </Row>
  );
}

