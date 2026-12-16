import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { DayKey } from '@/core/dates';
import { toHm } from '@/core/health/time';
import { deleteHabit, incrementHabit, saveHabit, setHabitValue, type Habit, type HabitDay } from '@/db/repos/health';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { confirm, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Button, Chip, Icon, IconButton, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { cancelHabitReminder, REMINDER_MESSAGES, REMINDERS_SUPPORTED, syncHabitReminder } from './reminders';
import { ClockField, WeekdayField } from './ui';

export const HABIT_ICONS: IconName[] = [
  'checkmark-circle-outline',
  'walk-outline',
  'water-outline',
  'bed-outline',
  'book-outline',
  'leaf-outline',
  'barbell-outline',
  'nutrition-outline',
  'sunny-outline',
  'body-outline',
  'phone-portrait-outline',
  'happy-outline',
];

/** One habit for a day: tap to check off (target 1) or −/+ to count. */
export function HabitRow({ item, date, onEdit }: { item: HabitDay; date: DayKey; onEdit?: () => void }) {
  const { c, ui } = useTheme();
  const { habit: h, value, done, streak, scheduled } = item;
  const counted = h.target > 1;
  const sub = [counted ? `${value}/${h.target}${h.unit ? ` ${h.unit}` : ''}` : done ? 'Done' : scheduled ? 'Not done yet' : 'Not scheduled today', streak.current > 0 ? `${streak.current}\u2011day\u00a0streak` : null]
    .filter(Boolean)
    .join(' · ');
  const toggle = () => {
    haptic(done ? 'selection' : 'success');
    setHabitValue(h.id, date, done ? 0 : h.target);
  };
  return (
    <Row gap={space.md} style={{ minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, opacity: scheduled || value > 0 ? 1 : 0.6 }}>
      <Pressable onPress={onEdit} disabled={!onEdit} accessibilityRole="button" accessibilityLabel={`Edit ${h.name}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch.min }}>
        <IconTile icon={(h.icon as IconName) ?? 'checkmark-circle-outline'} color={c.accent} size={36} iconSize={18} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {h.name}
          </Text>
          <Text variant="small" tone="muted" tabular numberOfLines={2}>
            {sub}
          </Text>
        </View>
      </Pressable>
      {counted ? (
        <Row gap={4}>
          <IconButton name="remove" label={`Decrease ${h.name}`} bg={c.surface2} disabled={value === 0} onPress={() => incrementHabit(h.id, date, -1)} />
          <IconButton
            name={done ? 'checkmark' : 'add'}
            label={`Increase ${h.name}, now ${value} of ${h.target}`}
            bg={done ? c.accent : c.surface2}
            color={done ? c.onAccent : c.text}
            onPress={() => incrementHabit(h.id, date, 1)}
          />
        </Row>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          aria-checked={done}
          accessibilityLabel={h.name}
          onPress={toggle}
          hitSlop={4}
          style={{ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' }}
        >
          {/* A round check like a to-do list: a faint tick until it's done, filled when it is. */}
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: Math.min(ui.chipRadius, 16),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: done ? c.accent : 'transparent',
              borderWidth: 2,
              borderColor: done ? c.accent : c.borderStrong,
            }}
          >
            <Icon name="checkmark" size={18} color={done ? c.onAccent : c.textFaint} />
          </View>
        </Pressable>
      )}
    </Row>
  );
}

/** Create / edit a habit. */
export function HabitSheet({ visible, onClose, habit }: { visible: boolean; onClose: () => void; habit?: Habit | null }) {
  return visible ? <HabitForm onClose={onClose} habit={habit ?? null} /> : null;
}

function HabitForm({ onClose, habit }: { onClose: () => void; habit: Habit | null }) {
  const { c } = useTheme();
  const [name, setName] = useState(habit?.name ?? '');
  const [icon, setIcon] = useState<IconName>((habit?.icon as IconName) ?? HABIT_ICONS[0]);
  const [target, setTarget] = useState(habit?.target ?? 1);
  const [unit, setUnit] = useState(habit?.unit ?? '');
  const [days, setDays] = useState<number[]>(habit?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [remind, setRemind] = useState(!!habit?.reminder_time);
  const [time, setTime] = useState(habit?.reminder_time ? Number(habit.reminder_time.slice(0, 2)) * 60 + Number(habit.reminder_time.slice(3)) : 20 * 60);
  const [active, setActive] = useState(habit?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    try {
      const id = saveHabit({ name, icon, target, unit, days, reminderTime: remind ? toHm(time) : null, active }, habit?.id);
      onClose();
      const out = await syncHabitReminder({ ...(habit ?? { position: 0, created_at: Date.now() }), id, name: name.trim(), icon, target, unit: unit || null, days, reminder_time: remind ? toHm(time) : null, active });
      const msg = REMINDER_MESSAGES[out];
      if (msg && out !== 'scheduled') toast(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async () => {
    if (!habit) return;
    if (!(await confirm({ title: `Delete “${habit.name}”?`, message: 'Its history and streak will be removed.', confirm: 'Delete', destructive: true }))) return;
    deleteHabit(habit.id);
    void cancelHabitReminder(habit.id);
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={habit ? 'Edit habit' : 'New habit'}
      footer={
        <Row gap={space.sm}>
          {habit && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Morning walk" autoFocus={!habit} error={error} />
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Icon
        </Text>
        <Row gap={6} wrap>
          {HABIT_ICONS.map((i) => (
            <IconButton
              key={i}
              name={i}
              label={`Icon ${i.replace('-outline', '').replace(/-/g, ' ')}${icon === i ? ', selected' : ''}`}
              onPress={() => setIcon(i)}
              bg={icon === i ? c.accentDim : c.surface2}
              color={icon === i ? c.accent : c.textMuted}
              style={icon === i ? { borderWidth: 2, borderColor: c.accent } : undefined}
            />
          ))}
        </Row>
      </View>
      <Row justify="space-between">
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Daily target</Text>
          <Text variant="small" tone="muted">
            How many times counts as done
          </Text>
        </View>
        <Stepper value={target} onChange={setTarget} min={1} max={100} label="Daily target" />
      </Row>
      {target > 1 && <TextField label="Unit (optional)" value={unit} onChangeText={setUnit} placeholder="e.g. glasses, pages, minutes" />}
      <WeekdayField value={days} onChange={setDays} />
      <View style={{ marginHorizontal: -space.lg }}>
        <SwitchRow label="Reminder" hint={REMINDERS_SUPPORTED ? undefined : 'Saved. Only the iPhone and Android apps can send it.'} value={remind} onChange={setRemind} icon="notifications-outline" />
      </View>
      {remind && <ClockField label="Reminder time" minutes={time} onChange={setTime} />}
      {habit && (
        <View style={{ marginHorizontal: -space.lg }}>
          <SwitchRow label="Active" hint="Paused habits are hidden from today's list" value={active} onChange={setActive} />
        </View>
      )}
      {!habit && (
        <Row gap={6} wrap>
          {['Drink water', 'Walk 10 min', 'Stretch', 'Read', 'No phone in bed'].map((s) => (
            <Chip key={s} label={s} onPress={() => setName(s)} style={{ minHeight: touch.min }} />
          ))}
        </Row>
      )}
    </Sheet>
  );
}
