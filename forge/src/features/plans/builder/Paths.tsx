import { Pressable, View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { EQUIPMENT_PLAN_LABELS, LEVEL_LABELS, type PremadePlan } from '@/core/training/planTypes';
import { IconTile, InfoButton } from '@/ui/components';
import { Group, ListRow } from '@/ui/layout';
import { Badge, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

import { categoryColor, EQUIPMENT_ICONS, SPLIT_ICONS } from '../format';
import { planMetaLabel } from '../PlanCard';
import { rankPlans, type BuilderAnswers, type BuilderPath, type Prefill } from './answers';
import { minutesLabel } from './Questions';

const PATHS: { value: BuilderPath; title: string; hint: string; icon: IconName }[] = [
  { value: 'recommended', title: 'Recommended for me', hint: 'Answer a few questions and Forge fills every day around your time, equipment and focus muscles.', icon: 'sparkles-outline' },
  { value: 'premade', title: 'Start from a premade plan', hint: 'Pick a plan from the library, then swap versions, edit exercises and move days.', icon: 'library-outline' },
  { value: 'scratch', title: 'Build from scratch', hint: 'The same questions, then you choose what goes on each day: premade versions or your own exercises.', icon: 'construct-outline' },
];

/** The three ways in, with what Forge already knows (so nothing is asked twice). */
export function PathPicker({ value, onChange, a, from }: { value: BuilderPath | null; onChange: (p: BuilderPath) => void; a: BuilderAnswers; from: Prefill['from'] }) {
  const { c } = useTheme();
  const known = [
    from.days ? `${a.days} day${a.days === 1 ? '' : 's'} a week${a.mode === 'calendar' && a.days < 7 && from.weekdays ? ` (${a.weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')})` : ''}` : null,
    from.minutes ? minutesLabel(a.minutes) : null,
    from.level ? LEVEL_LABELS[a.level] : null,
    from.place ? EQUIPMENT_PLAN_LABELS[a.place] : null,
    from.focus && Object.keys(a.focus).length ? `${Object.keys(a.focus).length} focus muscle${Object.keys(a.focus).length === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return (
    <Stack gap={space.lg}>
      <Row gap={4}>
        <Text variant="h3" accessibilityRole="header" style={{ flexShrink: 1 }}>
          How do you want to build it?
        </Text>
        <InfoButton topic="plan_paths" />
      </Row>
      <View accessibilityRole="radiogroup" style={{ gap: space.sm }}>
        {PATHS.map((p) => {
          const sel = value === p.value;
          return (
            <Pressable
              key={p.value}
              accessibilityRole="radio"
              aria-checked={sel}
              accessibilityLabel={`${p.title}. ${p.hint}`}
              onPress={() => onChange(p.value)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                padding: space.md,
                minHeight: touch.min + 20,
                borderRadius: 16,
                backgroundColor: sel ? c.accentDim : c.surface,
                borderWidth: sel ? 2 : 1,
                borderColor: sel ? c.accent : c.border,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <IconTile icon={p.icon} size={40} color={sel ? c.accent : c.textMuted} />
              <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong">{p.title}</Text>
                <Text variant="small" tone="muted">
                  {p.hint}
                </Text>
              </Stack>
              <Icon name={sel ? 'radio-button-on' : 'radio-button-off'} size={22} color={sel ? c.accent : c.textFaint} />
            </Pressable>
          );
        })}
      </View>
      {known.length > 0 && (
        <Row gap={space.sm} align="flex-start">
          <Icon name="checkmark-circle-outline" size={16} color={c.success} style={{ marginTop: 2 }} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            Already known from your profile: {known.join(' · ')}. You can change any of it on the way.
          </Text>
        </Row>
      )}
      <Text variant="caption" tone="faint">
        Free, offline and the same answers give the same plan. Nothing is saved until you save the plan.
      </Text>
    </Stack>
  );
}

/** Premade plans ordered by fit to the user's days, equipment, level and goal; the best few first, with why. */
export function PremadePicker({ plans, a, value, onPick }: { plans: readonly PremadePlan[]; a: BuilderAnswers; value: string | null; onPick: (id: string) => void }) {
  const { c } = useTheme();
  const ranked = rankPlans(plans, a);
  const top = ranked.filter((r) => r.score > 0).slice(0, 3);
  const rest = ranked.filter((r) => !top.includes(r));
  const row = (r: (typeof ranked)[number], withWhy: boolean) => {
    const p = r.plan;
    const sel = value === p.id;
    const why = withWhy && r.reasons.length ? `Fits: ${r.reasons.join(', ').toLowerCase()}` : null;
    return (
      <ListRow
        key={p.id}
        title={p.name}
        subtitle={[planMetaLabel(p), why ?? p.description].join('\n')}
        subtitleLines={withWhy ? 4 : 3}
        icon={p.equipment === 'gym' ? SPLIT_ICONS[p.split] : EQUIPMENT_ICONS[p.equipment]}
        iconColor={categoryColor(c, p.category)}
        chevron={false}
        right={sel ? <Icon name="checkmark-circle" size={22} color={c.accent} /> : <Icon name="chevron-forward" size={16} color={c.textFaint} />}
        onPress={() => onPick(p.id)}
        accessibilityLabel={`${p.name}. ${planMetaLabel(p)}${why ? `. ${why}` : ''}${sel ? '. Chosen' : ''}`}
      />
    );
  };
  return (
    <Stack gap={space.lg}>
      <Text variant="small" tone="muted">
        Ordered by how well each fits your {a.days} day{a.days === 1 ? '' : 's'}, {EQUIPMENT_PLAN_LABELS[a.place].toLowerCase()} and {LEVEL_LABELS[a.level].toLowerCase()} level. Tap one to customise it; the library plan itself never changes.
      </Text>
      {top.length > 0 && (
        <Stack gap={space.sm}>
          <Row gap={space.sm}>
            <Text variant="overline" tone="muted" accessibilityRole="header">
              Good fits for you
            </Text>
            <Badge label={String(top.length)} tone="muted" />
          </Row>
          <Group>{top.map((r) => row(r, true))}</Group>
        </Stack>
      )}
      <Stack gap={space.sm}>
        <Text variant="overline" tone="muted" accessibilityRole="header">
          {top.length ? 'All other plans' : 'All plans'}
        </Text>
        <Group>{rest.map((r) => row(r, false))}</Group>
      </Stack>
    </Stack>
  );
}
