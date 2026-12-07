import { useMemo, useState } from 'react';
import { Pressable, View, Platform } from 'react-native';

import { addDays, today, type DayKey } from '@/core/dates';
import { EQUIPMENT_LABELS, type EquipmentType } from '@/core/types';
import type { FilterOptions } from '@/db/repos/analytics';
import { OptionList, Sheet, TextField } from '@/ui/inputs';
import { Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { activeFilterCount, clearDimensions, filterChips, isDayKey, type FilterChipText, type ProgressFilters } from './filters';

const ANY = '__any';
const ICONS = { gym: 'business-outline', program: 'calendar-outline', equipment: 'barbell-outline', exercise: 'fitness-outline' } as const;

type Dim = FilterChipText['key'];

/** Gym / program / equipment / exercise filter chips + their pickers. Filters combine (AND). */
export function FilterBar({ filters, options, onChange }: { filters: ProgressFilters; options: FilterOptions; onChange: (f: ProgressFilters) => void }) {
  const [open, setOpen] = useState<Dim | null>(null);
  const chips = filterChips(filters, options);
  const n = activeFilterCount(filters);
  const close = () => setOpen(null);
  const set = (patch: Partial<ProgressFilters>) => {
    onChange({ ...filters, ...patch });
    close();
  };
  return (
    <>
      <Row gap={space.xs} wrap>
        {chips.map((ch) => (
          <Chip key={ch.key} icon={ICONS[ch.key]} label={ch.value ?? ch.label} selected={!!ch.value} onPress={() => setOpen(ch.key)} accessibilityLabel={`${ch.label} filter: ${ch.value ?? 'any'}`} />
        ))}
        {n > 0 && <Chip icon="close" label={n > 1 ? `Clear ${n}` : 'Clear'} onPress={() => onChange(clearDimensions(filters))} accessibilityLabel="Clear all filters" />}
      </Row>

      <Sheet visible={open === 'gym'} onClose={close} title="Gym">
        {options.gyms.length ? (
          <OptionList
            options={[{ value: ANY, label: 'Any gym' }, ...options.gyms.map((g) => ({ value: g.id, label: g.name, hint: `${g.sessions} workout${g.sessions === 1 ? '' : 's'}` }))]}
            value={filters.gymId ?? ANY}
            onChange={(v) => set({ gymId: v === ANY ? null : v })}
          />
        ) : (
          <Text tone="muted">No gyms yet. Add one in Profile → Gyms &amp; equipment and pick it when you start a workout.</Text>
        )}
      </Sheet>

      <Sheet visible={open === 'program'} onClose={close} title="Training plan">
        {options.programs.length ? (
          <OptionList
            options={[{ value: ANY, label: 'Any training plan' }, ...options.programs.map((p) => ({ value: p.id, label: p.name, hint: `${p.sessions} workout${p.sessions === 1 ? '' : 's'}` }))]}
            value={filters.programId ?? ANY}
            onChange={(v) => set({ programId: v === ANY ? null : v })}
          />
        ) : (
          <Text tone="muted">No workouts are linked to a training plan yet. Workouts started from a plan’s schedule show up here.</Text>
        )}
      </Sheet>

      <Sheet visible={open === 'equipment'} onClose={close} title="Equipment">
        {options.equipment.length ? (
          <OptionList
            options={[
              { value: ANY, label: 'Any equipment' },
              ...options.equipment.map((e) => ({ value: e.value as string, label: EQUIPMENT_LABELS[e.value], hint: `${e.sessions} exercise session${e.sessions === 1 ? '' : 's'}` })),
            ]}
            value={filters.equipment ?? ANY}
            onChange={(v) => set({ equipment: v === ANY ? null : (v as EquipmentType) })}
          />
        ) : (
          <Text tone="muted">Log a workout to filter by equipment.</Text>
        )}
      </Sheet>

      <ExerciseSheet visible={open === 'exercise'} onClose={close} filters={filters} options={options} onPick={(family, exerciseId) => set({ family, exerciseId })} />
    </>
  );
}

function ExerciseSheet({
  visible,
  onClose,
  filters,
  options,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  filters: ProgressFilters;
  options: FilterOptions;
  onPick: (family: string | null, exerciseId: string | null) => void;
}) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const groups = options.families;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return groups;
    return groups.filter((g) => g.label.toLowerCase().includes(s) || g.exercises.some((e) => e.name.toLowerCase().includes(s)));
  }, [groups, q]);
  const open = group != null ? groups.find((g) => (g.family || `exercise:${g.exercises[0]?.id}`) === group) : null;
  const keyOf = (g: FilterOptions['families'][number]) => g.family || `exercise:${g.exercises[0]?.id}`;
  const done = (family: string | null, id: string | null) => {
    setGroup(null);
    setQ('');
    onPick(family, id);
  };
  const row = (label: string, hint: string, selected: boolean, onPress: () => void, chevron = false) => (
    <Pressable
      key={label + hint}
      onPress={onPress}
      accessibilityRole="button"
      {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : { 'aria-selected': selected })}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.md,
        minHeight: 52,
        borderRadius: radius.lg,
        backgroundColor: selected ? c.accentDim : c.surface2,
        borderWidth: 1.5,
        borderColor: selected ? c.accent : 'transparent',
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      </View>
      {chevron && <Icon name="chevron-forward" size={18} color={c.textMuted} />}
    </Pressable>
  );
  return (
    <Sheet
      visible={visible}
      onClose={() => {
        setGroup(null);
        onClose();
      }}
      title={open ? open.label : 'Exercise'}
    >
      {open ? (
        <Stack gap={space.sm}>
          <Pressable onPress={() => setGroup(null)} accessibilityRole="button" hitSlop={8}>
            <Row gap={4}>
              <Icon name="chevron-back" size={16} color={c.accent} />
              <Text variant="smallStrong" tone="accent">
                All exercises
              </Text>
            </Row>
          </Pressable>
          {open.family
            ? row(
                `All ${open.label.toLowerCase()} variations`,
                `${open.exercises.length} variation${open.exercises.length === 1 ? '' : 's'} · ${open.sessions} sessions`,
                filters.family === open.family && !filters.exerciseId,
                () => done(open.family, null),
              )
            : null}
          {open.exercises.map((e) => row(e.name, `Only this variation · ${e.sessions} session${e.sessions === 1 ? '' : 's'}`, filters.exerciseId === e.id, () => done(open.family || null, e.id)))}
        </Stack>
      ) : (
        <Stack gap={space.sm}>
          <TextField icon="search" placeholder="Search exercises" value={q} onChangeText={setQ} autoCorrect={false} />
          {row('Any exercise', 'No exercise filter', !filters.family && !filters.exerciseId, () => done(null, null))}
          {shown.map((g) =>
            g.exercises.length > 1 || g.family
              ? row(
                  g.label,
                  g.exercises.length > 1 ? `${g.exercises.length} variations · ${g.sessions} sessions` : `${g.exercises[0]?.name} · ${g.sessions} sessions`,
                  filters.family === g.family && !!g.family,
                  () => setGroup(keyOf(g)),
                  true,
                )
              : row(g.exercises[0].name, `${g.sessions} sessions`, filters.exerciseId === g.exercises[0].id, () => done(null, g.exercises[0].id)),
          )}
          {!shown.length && <Text tone="muted">No logged exercise matches “{q}”.</Text>}
        </Stack>
      )}
    </Sheet>
  );
}

/** Custom date range picker (typed dates + quick ranges). */
export function DateRangeSheet({
  visible,
  onClose,
  initial,
  firstDay,
  onApply,
}: {
  visible: boolean;
  onClose: () => void;
  initial: { from: DayKey | null; to: DayKey | null };
  firstDay: DayKey | null;
  onApply: (from: DayKey, to: DayKey) => void;
}) {
  return visible ? <DateRangeForm onClose={onClose} initial={initial} firstDay={firstDay} onApply={onApply} /> : null;
}

function DateRangeForm({ onClose, initial, firstDay, onApply }: { onClose: () => void; initial: { from: DayKey | null; to: DayKey | null }; firstDay: DayKey | null; onApply: (from: DayKey, to: DayKey) => void }) {
  const t = today();
  const [from, setFrom] = useState<string>(initial.from ?? addDays(t, -29));
  const [to, setTo] = useState<string>(initial.to ?? t);
  const fromOk = isDayKey(from);
  const toOk = isDayKey(to);
  const order = fromOk && toOk && from > to;
  const y = Number(t.slice(0, 4));
  const quick: { label: string; from: DayKey; to: DayKey }[] = [
    { label: 'Last 30 days', from: addDays(t, -29), to: t },
    { label: 'This year', from: `${y}-01-01`, to: t },
    { label: `${y - 1}`, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
    ...(firstDay ? [{ label: 'Since first workout', from: firstDay, to: t }] : []),
  ];
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Date range"
      footer={
        <Button
          title="Show this range"
          full
          disabled={!fromOk || !toOk}
          onPress={() => {
            const [a, b] = from <= to ? [from, to] : [to, from];
            onApply(a, b);
          }}
        />
      }
    >
      <Row gap={space.xs} wrap>
        {quick.map((q) => (
          <Chip
            key={q.label}
            label={q.label}
            selected={from === q.from && to === q.to}
            onPress={() => {
              setFrom(q.from);
              setTo(q.to);
            }}
          />
        ))}
      </Row>
      <Row gap={space.sm} align="flex-start">
        <TextField containerStyle={{ flex: 1 }} label="From" value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" autoCorrect={false} inputMode="numeric" error={from && !fromOk ? 'Use YYYY-MM-DD' : undefined} />
        <TextField containerStyle={{ flex: 1 }} label="To" value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" autoCorrect={false} inputMode="numeric" error={to && !toOk ? 'Use YYYY-MM-DD' : undefined} />
      </Row>
      <Text variant="caption" tone="faint">
        {order ? 'From is after To — the dates will be swapped.' : 'Both days are included. Other filters still apply.'}
      </Text>
    </Sheet>
  );
}
