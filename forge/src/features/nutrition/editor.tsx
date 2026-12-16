/**
 * Building blocks of the nutrition target editor, shared by Nutrition › Targets and the last
 * onboarding step: maintenance with its likely range, the maintenance breakdown, quick
 * deficit/surplus adjustments with safety explanations, the macro editor (calories always equal
 * 4P + 4C + 9F) and what-ifs. All maths lives in core/nutrition/targetEditor.ts.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { TdeeBreakdown } from '@/core/nutrition/energy';
import { ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { checkTargetEnergy, gramsFrom, MACRO_UNIT_LABELS, MACRO_UNITS, valueIn, type MacroUnit } from '@/core/nutrition/macroFormats';
import { formatKcal } from '@/core/nutrition/servings';
import {
  evaluateAdjustment,
  macroIssues,
  macroPercents,
  MAINTENANCE_SOURCE_LABELS,
  QUICK_ADJUSTMENTS,
  rebalanceMacros,
  safeAdjustmentRange,
  type EnergyContext,
  type MacroKey,
  type MacroSet,
  type MaintenanceRange,
  type MaintenanceSource,
  type TargetIssue,
} from '@/core/nutrition/targetEditor';
import type { ActivityLevel, FitnessGoal } from '@/core/types';
import { fromKg, type WeightUnit } from '@/core/units';
import { InfoButton } from '@/ui/components';
import { NumberField, Segmented, Stepper } from '@/ui/inputs';
import { Badge, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import type { PlanWhatIf } from './plan';

const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;

/** "−0.27 kg a week (0.3% of body weight)". */
export function weeklyLabel(kgPerWeek: number, pctPerWeek: number, unit: WeightUnit): string {
  if (Math.abs(kgPerWeek) < 0.02) return 'About stable';
  return `${signed(fromKg(kgPerWeek, unit), 2)} ${unit} a week (${Math.abs(pctPerWeek).toFixed(1)}% of body weight)`;
}

// ───────────────────────── Maintenance ─────────────────────────

/** Likely range as a track with the estimate marked in the middle (labels carry the numbers). */
export function RangeBar({ range }: { range: MaintenanceRange }) {
  const { c } = useTheme();
  if (range.spread === 0) return null;
  // The estimate sits where it really is inside the range (a range that reaches up to a plan is lopsided).
  const at = range.high > range.low ? Math.max(0, Math.min(1, (range.mid - range.low) / (range.high - range.low))) : 0.5;
  return (
    <View accessible accessibilityLabel={`Likely range ${formatKcal(range.low)} to ${formatKcal(range.high)} kcal`} style={{ gap: 6 }}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.surface3, justifyContent: 'center' }}>
        <View style={{ position: 'absolute', left: '12%', right: '12%', height: 8, borderRadius: 4, backgroundColor: c.accentSoft }} />
        <View style={{ position: 'absolute', left: `${12 + 76 * at}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: c.accent, borderWidth: 2, borderColor: c.surface }} />
      </View>
      <Row justify="space-between">
        <Text variant="caption" tone="muted" tabular>
          {formatKcal(range.low)}
        </Text>
        <Text variant="caption" tone="muted" tabular>
          {formatKcal(range.high)}
        </Text>
      </Row>
    </View>
  );
}

export function MaintenanceSummary({ kcal, range, source, confidence, children }: { kcal: number; range: MaintenanceRange; source: MaintenanceSource; confidence?: number; children?: React.ReactNode }) {
  return (
    <Card>
      <Stack gap={space.md}>
        <Row justify="space-between" align="flex-start">
          <Stack gap={2} style={{ flex: 1 }}>
            <Row gap={4}>
              <Text variant="overline" tone="muted">
                Maintenance
              </Text>
              <InfoButton topic="maintenance" size={16} />
            </Row>
            <Row gap={6} align="flex-end">
              <Text variant="metric" tabular>
                {formatKcal(kcal)}
              </Text>
              <Text variant="small" tone="muted" style={{ marginBottom: 4 }}>
                kcal a day
              </Text>
            </Row>
          </Stack>
          <Badge label={source === 'adaptive' && confidence != null ? `${MAINTENANCE_SOURCE_LABELS.adaptive} · ${Math.round(confidence * 100)}%` : MAINTENANCE_SOURCE_LABELS[source]} tone={source === 'formula' ? 'muted' : 'accent'} />
        </Row>
        {range.spread > 0 && (
          <Stack gap={4}>
            <Row gap={4}>
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                {`Likely between ${formatKcal(range.low)} and ${formatKcal(range.high)} kcal`}
              </Text>
              <InfoButton topic="maintenance_range" size={16} />
            </Row>
            <RangeBar range={range} />
          </Stack>
        )}
        {children}
      </Stack>
    </Card>
  );
}

function Part({ label, hint, kcal, topic, color, base }: { label: string; hint?: string; kcal: number; topic?: Parameters<typeof InfoButton>[0]['topic']; color: string; base?: boolean }) {
  return (
    <Row gap={space.sm} style={{ minHeight: 40 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row gap={4}>
          <Text variant="small">{label}</Text>
          {topic && <InfoButton topic={topic} size={15} />}
        </Row>
        {hint && (
          <Text variant="caption" tone="faint">
            {hint}
          </Text>
        )}
      </View>
      <Text variant="smallStrong" tabular>
        {base ? formatKcal(kcal) : `${kcal >= 0 ? '+' : '−'}${formatKcal(Math.abs(kcal))}`}
      </Text>
    </Row>
  );
}

/** The five parts of maintenance, each counted once, with a proportional bar. */
export function MaintenanceBreakdown({
  t,
  activity,
  sessionMinutes,
  plannedSessions,
}: {
  t: TdeeBreakdown;
  activity: ActivityLevel;
  sessionMinutes: number;
  plannedSessions?: number | null;
}) {
  const { c } = useTheme();
  const parts = [
    { key: 'bmr', label: 'Resting (BMR)', hint: t.bmrMethod === 'katch_mcardle' ? 'Katch–McArdle, from your body fat' : 'Mifflin–St Jeor', kcal: t.bmr, color: c.textFaint, topic: undefined },
    { key: 'life', label: 'Everyday movement', hint: ACTIVITY_LABELS[activity].label, kcal: t.lifestyle, color: c.info, topic: 'daily_life' as const },
    { key: 'steps', label: 'Walking', hint: `${t.stepsUsed.toLocaleString('en-US')} steps a day${t.stepsAssumed ? ' (typical for your activity)' : ' now'}`, kcal: t.steps, color: c.success, topic: 'steps' as const },
    {
      key: 'training',
      label: 'Training',
      hint: `${t.sessionsPerWeek}× a week now × ${sessionMinutes} min${plannedSessions != null && plannedSessions !== t.sessionsPerWeek ? ` · plan: ${plannedSessions}×` : ''}`,
      kcal: t.training,
      color: c.accent,
      topic: 'training_energy' as const,
    },
    { key: 'tef', label: 'Digestion', hint: 'About 10% of what you eat', kcal: t.tef, color: c.warning, topic: 'digestion' as const },
  ];
  return (
    <Stack gap={space.sm}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.surface3 }}>
        {parts.map((p) => (p.kcal > 0 ? <View key={p.key} style={{ flex: p.kcal, backgroundColor: p.color }} /> : null))}
      </View>
      {parts.map((p) => (
        <Part key={p.key} label={p.label} hint={p.hint} kcal={p.kcal} topic={p.topic} color={p.color} base={p.key === 'bmr'} />
      ))}
      <Row justify="space-between" style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
        <Text variant="bodyStrong">Estimated maintenance</Text>
        <Text variant="bodyStrong" tabular>
          {`${formatKcal(t.tdee)} kcal`}
        </Text>
      </Row>
    </Stack>
  );
}

// ───────────────────────── Adjustment ─────────────────────────

export function IssueList({ issues }: { issues: readonly TargetIssue[] }) {
  const { c } = useTheme();
  if (!issues.length) return null;
  return (
    <Stack gap={space.xs}>
      {issues.map((i) => (
        <Row key={i.code + i.message} gap={space.sm} align="flex-start" style={{ backgroundColor: c.surface2, borderRadius: radius.md, padding: space.md }}>
          <Icon name={i.level === 'unsuitable' ? 'alert-circle-outline' : 'warning-outline'} size={18} color={i.level === 'unsuitable' ? c.danger : c.warning} style={{ marginTop: 1 }} />
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong" tone={i.level === 'unsuitable' ? 'danger' : 'warning'}>
              {i.level === 'unsuitable' ? 'Not suitable' : 'Worth knowing'}
            </Text>
            <Text variant="small">{i.message}</Text>
          </View>
        </Row>
      ))}
    </Stack>
  );
}

/**
 * Quick adjustments (maintenance, −100 … −500, +150 … +300, custom). An unsuitable one is
 * marked and, when tapped, explains why instead of being applied.
 */
export function AdjustmentPicker({ ctx, value, onChange, unit }: { ctx: EnergyContext; value: number; onChange: (adjustment: number) => void; unit: WeightUnit }) {
  const { c } = useTheme();
  const preset = QUICK_ADJUSTMENTS.find((q) => q.kcal === value);
  const [customOpen, setCustomOpen] = useState(!preset);
  const [explain, setExplain] = useState<string | null>(null);
  const range = safeAdjustmentRange(ctx);
  const current = evaluateAdjustment(ctx, value);
  const explained = explain ? QUICK_ADJUSTMENTS.find((q) => q.id === explain) : null;
  const explainedEval = explained?.kcal != null ? evaluateAdjustment(ctx, explained.kcal) : null;
  return (
    <Stack gap={space.md}>
      <Row gap={space.xs} wrap>
        {QUICK_ADJUSTMENTS.map((q) => {
          const ev = q.kcal != null ? evaluateAdjustment(ctx, q.kcal) : null;
          const selected = q.kcal == null ? customOpen : !customOpen && value === q.kcal;
          const bad = ev?.status === 'unsuitable';
          return (
            <Pressable
              key={q.id}
              accessibilityRole="button"
              accessibilityLabel={`${q.kcal == null ? 'Custom adjustment' : q.kcal === 0 ? 'Eat at maintenance' : `${q.label} kcal a day`}${bad ? ', not suitable for you' : ev?.status === 'caution' ? ', with a caution' : ''}`}
              aria-pressed={selected}
              onPress={() => {
                if (q.kcal == null) {
                  setCustomOpen(true);
                  setExplain(null);
                  return;
                }
                if (bad) {
                  setExplain(q.id);
                  return;
                }
                setCustomOpen(false);
                setExplain(null);
                onChange(q.kcal);
              }}
              style={{ minHeight: touch.min, justifyContent: 'center' }}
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
                    borderColor: selected ? c.accent : explain === q.id ? c.danger : c.border,
                    opacity: pressed ? 0.8 : bad ? 0.75 : 1,
                  }}
                >
                  {bad && <Icon name="alert-circle-outline" size={14} color={selected ? c.onAccent : c.danger} />}
                  <Text variant="smallStrong" color={selected ? c.onAccent : bad ? c.textMuted : c.text} tabular>
                    {q.label}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </Row>
      {explained && explainedEval && (
        <Stack gap={space.xs}>
          <Text variant="small" tone="muted">{`${explained.label} kcal a day would be ${formatKcal(explainedEval.kcal)} kcal:`}</Text>
          <IssueList issues={explainedEval.issues.filter((i) => i.level === 'unsuitable')} />
        </Stack>
      )}
      {customOpen && (
        <Stepper
          showLabel
          label="Daily adjustment"
          hint={`From ${signed(range.min)} to ${signed(range.max)} kcal, within Forge’s safety limits`}
          value={Math.max(range.min, Math.min(range.max, value))}
          step={25}
          min={range.min}
          max={range.max}
          format={(v) => signed(v)}
          onChange={onChange}
        />
      )}
      <Row gap={space.md} align="flex-start">
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            Daily target
          </Text>
          <Text variant="h2" tabular>
            {`${formatKcal(current.kcal)} kcal`}
          </Text>
        </Stack>
        <Stack gap={2} style={{ flex: 1.4 }}>
          <Row gap={4}>
            <Text variant="caption" tone="muted">
              Expected change
            </Text>
            <InfoButton topic="weekly_rate" size={15} />
          </Row>
          <Text variant="smallStrong" tabular>
            {weeklyLabel(current.kgPerWeek, current.pctPerWeek, unit)}
          </Text>
        </Stack>
      </Row>
      <IssueList issues={current.issues} />
    </Stack>
  );
}

// ───────────────────────── Macros ─────────────────────────

const MACRO_ROWS: { key: Exclude<MacroKey, 'kcal'>; label: string; perG: number; topic: 'protein' | 'carbs' | 'fat' }[] = [
  { key: 'protein', label: 'Protein', perG: 4, topic: 'protein' },
  { key: 'carbs', label: 'Carbs', perG: 4, topic: 'carbs' },
  { key: 'fat', label: 'Fat', perG: 9, topic: 'fat' },
];

/** Energy split as one stacked bar; the legend carries the numbers (colour is never the only signal). */
export function MacroSplitBar({ m }: { m: Pick<MacroSet, 'kcal' | 'protein' | 'carbs' | 'fat'> }) {
  const { c } = useTheme();
  const pct = macroPercents(m);
  const color = { protein: c.protein, carbs: c.carbs, fat: c.fat };
  return (
    <Stack gap={6}>
      <View
        accessibilityLabel={`Calories from protein ${pct.protein}%, carbs ${pct.carbs}%, fat ${pct.fat}%`}
        style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.surface3, gap: 2 }}
      >
        {(['protein', 'carbs', 'fat'] as const).map((k) => (m[k] > 0 ? <View key={k} style={{ flex: m[k] * (k === 'fat' ? 9 : 4), backgroundColor: color[k] }} /> : null))}
      </View>
      <Row gap={space.md} wrap>
        {(['protein', 'carbs', 'fat'] as const).map((k) => (
          <Row key={k} gap={6}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color[k] }} />
            <Text variant="caption" tone="muted" tabular>
              {`${k === 'protein' ? 'Protein' : k === 'carbs' ? 'Carbs' : 'Fat'} ${pct[k]}%`}
            </Text>
          </Row>
        ))}
      </Row>
    </Stack>
  );
}

/**
 * Calories and macros. Changing protein or fat moves carbs, changing carbs moves fat, changing
 * calories moves carbs (protein kept), so 4P + 4C + 9F always equals the calorie target.
 */
/**
 * Calories and macros. Macros can be typed in g a day, g per kg, g per lb or % of calories
 * (`unit`); they are always kept in grams. Editing one rebalances the others so calories hold.
 * `simple` shows calories and protein only.
 */
export function MacroEditor({
  value,
  onChange,
  weightKg,
  goal,
  showCalories = true,
  unit = 'g',
  onUnit,
  simple = false,
}: {
  value: MacroSet;
  onChange: (m: MacroSet, moved: string[]) => void;
  weightKg: number | null;
  goal?: FitnessGoal | null;
  showCalories?: boolean;
  unit?: MacroUnit;
  onUnit?: (u: MacroUnit) => void;
  simple?: boolean;
}) {
  const { c } = useTheme();
  const color = { protein: c.protein, carbs: c.carbs, fat: c.fat };
  const minFat = weightKg ? Math.round(weightKg * 0.5) : 30;
  const ctx = { weightKg: weightKg ?? 0, kcal: value.kcal };
  const perWeight = unit === 'g_per_kg' || unit === 'g_per_lb';
  const u: MacroUnit = perWeight && !weightKg ? 'g' : unit;
  const edit = (key: MacroKey, v: number | null) => {
    if (v == null) return;
    const grams = key === 'kcal' || u === 'g' ? v : gramsFrom(key, { unit: u, value: v }, ctx);
    const r = rebalanceMacros(value, key, Math.round(grams), { minCarbs: 0, minFat });
    onChange({ kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fiber: r.fiber }, r.moved);
  };
  const pct = macroPercents(value);
  const issues = macroIssues(value, weightKg, goal);
  const energy = checkTargetEnergy(value);
  const rows = simple ? MACRO_ROWS.filter((r) => r.key === 'protein') : MACRO_ROWS;
  const decimals = u === 'g' || u === 'pct' ? 0 : 2;
  return (
    <Stack gap={space.md}>
      {showCalories && <NumberField label="Calories" value={value.kcal} onChangeValue={(v) => edit('kcal', v)} suffix="kcal" decimals={0} allowEmpty={false} keyboardType="number-pad" />}
      {onUnit && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Enter macros as</Text>
          <Segmented<MacroUnit>
            size="sm"
            accessibilityLabel="Macro entry format"
            value={u}
            onChange={onUnit}
            options={MACRO_UNITS.filter((x) => weightKg || (x !== 'g_per_kg' && x !== 'g_per_lb')).map((x) => ({ value: x, label: MACRO_UNIT_LABELS[x] }))}
          />
        </Stack>
      )}
      {!simple && <MacroSplitBar m={value} />}
      {rows.map((row) => (
        <Row key={row.key} gap={space.md} align="flex-end">
          <View style={{ flex: 1, minWidth: 0 }}>
            <NumberField
              label={row.label}
              value={u === 'g' ? value[row.key] : Math.round(valueIn(row.key, value[row.key], u, ctx) * 10 ** decimals) / 10 ** decimals}
              onChangeValue={(v) => edit(row.key, v)}
              suffix={MACRO_UNIT_LABELS[u].replace('/day', '').replace('% kcal', '%')}
              decimals={decimals}
              allowEmpty={false}
              keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
              hint={`${value[row.key]} g · ${pct[row.key]}% of calories${weightKg && row.key !== 'carbs' ? ` · ${(value[row.key] / weightKg).toFixed(1)} g/kg` : ''}`}
            />
          </View>
          <View style={{ width: 4, alignSelf: 'stretch', marginBottom: 26, marginTop: 28, borderRadius: 2, backgroundColor: color[row.key] }} />
        </Row>
      ))}
      {!simple && (
        <NumberField
          label="Fiber"
          value={value.fiber}
          onChangeValue={(v) => v != null && onChange({ ...value, fiber: Math.max(0, Math.round(v)) }, [])}
          suffix="g"
          decimals={0}
          allowEmpty={false}
          keyboardType="number-pad"
          hint="About 14 g per 1,000 kcal, at most a quarter of your carbs. Fiber is part of carbs."
        />
      )}
      {!simple && (
        <Row gap={space.xs}>
          <Icon name={energy.ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={energy.ok ? c.success : c.warning} />
          <Text variant="caption" tone="muted" tabular style={{ flex: 1 }}>
            {`${value.protein} × 4 + ${value.carbs} × 4 + ${value.fat} × 9 = ${formatKcal(energy.macroKcal)} kcal${energy.ok ? ' (matches within 10 kcal)' : ''}`}
          </Text>
          <InfoButton topic="macro_balance" size={16} />
        </Row>
      )}
      {!simple &&
        energy.notes.map((n) => (
          <Text key={n} variant="caption" tone="warning">
            {n}
          </Text>
        ))}
      <IssueList issues={simple ? issues.filter((i) => /protein|kcal|calor/i.test(i.code)) : issues} />
    </Stack>
  );
}

// ───────────────────────── What-if ─────────────────────────

export function WhatIfList({ items, maintenance }: { items: readonly PlanWhatIf[]; maintenance: number }) {
  const { c } = useTheme();
  if (!items.length) return null;
  return (
    <Card level={2}>
      <Stack gap={space.md}>
        <Row gap={4}>
          <Icon name="flask-outline" size={16} color={c.textMuted} />
          <Text variant="smallStrong" style={{ flex: 1 }}>
            What if…
          </Text>
          <InfoButton topic="maintenance_what_if" size={16} />
        </Row>
        {items.map((w) => (
          <Row key={w.id} gap={space.md} align="flex-start">
            <View style={{ flex: 1 }}>
              <Text variant="small">{w.title}</Text>
              <Text variant="caption" tone="faint">
                {w.detail}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text variant="smallStrong" tabular>
                {`${formatKcal(w.tdee)} kcal`}
              </Text>
              <Text variant="caption" tone="muted" tabular>
                {`${signed(Math.round(w.delta))} vs ${formatKcal(maintenance)}`}
              </Text>
            </View>
          </Row>
        ))}
        <Text variant="caption" tone="faint">
          What-ifs never change your targets.
        </Text>
      </Stack>
    </Card>
  );
}

/** Small macro tile: colour bar + grams + label (onboarding plan, Nutrition side panel). */
export function MacroTile({ label, grams, color, sub }: { label: string; grams: number; color: string; sub?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 64, gap: 2 }}>
      <View style={{ height: 3, borderRadius: 2, backgroundColor: color, width: 20 }} />
      <Text variant="h3" tabular>
        {`${grams} g`}
      </Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      {sub ? (
        <Text variant="caption" tone="faint" tabular>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}
