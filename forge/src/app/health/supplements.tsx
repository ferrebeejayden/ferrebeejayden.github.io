import { useState } from 'react';

import { formatClock, today, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { scheduleLabel } from '@/core/health/habits';
import { deleteSupplementLog, listSupplements, supplementAdherence, supplementLogs, supplementsForDay, type Supplement } from '@/db/repos/health';
import { doseText, SupplementRow, SupplementSheet } from '@/features/health/SupplementParts';
import { DayStepper, Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { IconButton, Text } from '@/ui/primitives';

const TABLES = ['supplements', 'supplement_logs'];

export default function SupplementsScreen() {
  const prefs = usePrefs();
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [sheet, setSheet] = useState<{ s: Supplement | null } | null>(null);
  const items = useLive(() => supplementsForDay(date), [date], TABLES);
  const logs = useLive(() => supplementLogs(date), [date], TABLES);
  const all = useLive(() => listSupplements({ includeInactive: true }), [], TABLES);
  const adherence = useLive(() => new Map(all.filter((s) => s.active).map((s) => [s.id, supplementAdherence(s.id, t, 30)])), [all, t], TABLES);
  const byId = new Map(all.map((s) => [s.id, s]));
  const paused = all.filter((s) => !s.active);

  return (
    <Screen title="Supplements" back right={<IconButton name="add" label="Add supplement" onPress={() => setSheet({ s: null })} />}>
      <DayStepper date={date} onChange={setDate} />
      {items.length ? (
        <Group>
          {items.map((x) => (
            <SupplementRow key={x.supplement.id} item={x} date={date} onEdit={() => setSheet({ s: x.supplement })} />
          ))}
        </Group>
      ) : (
        <EmptyState
          icon="medkit-outline"
          title="Nothing tracked"
          message="Add the supplements or medication you already take to keep a simple log and optional reminders."
          action="Add supplement"
          onAction={() => setSheet({ s: null })}
        />
      )}
      {!prefs.notifications.supplements.enabled && all.some((s) => s.reminders) && (
        <Text variant="small" tone="warning">
          Supplement reminders are turned off in Settings → Notifications.
        </Text>
      )}

      {logs.length > 0 && (
        <Section title="Taken">
          <Group>
            {logs.map((l) => {
              const s = byId.get(l.supplement_id);
              const name = s?.name ?? 'Deleted supplement';
              return (
                <ListRow
                  key={l.id}
                  title={name}
                  subtitle={l.dose != null ? doseText({ dose: l.dose, unit: s?.unit ?? null }) : undefined}
                  value={formatClock(l.taken_at)}
                  chevron={false}
                  accessibilityLabel={`${name} at ${formatClock(l.taken_at)}. Double tap to remove.`}
                  onPress={async () => {
                    if (await confirm({ title: `Remove this ${name} entry?`, confirm: 'Remove', destructive: true })) deleteSupplementLog(l.id);
                  }}
                />
              );
            })}
          </Group>
        </Section>
      )}

      {adherence.size > 0 && (
        <Section title="Last 30 days">
          <Group>
            {all
              .filter((s) => s.active)
              .map((s) => {
                const a = adherence.get(s.id);
                return (
                  <ListRow
                    key={s.id}
                    title={s.name}
                    subtitle={`${scheduleLabel(s.days, WEEKDAY_SHORT)}${s.times.length > 1 ? ` · ${s.times.length}× a day` : ''}`}
                    value={a?.pct == null ? '—' : `${Math.round(a.pct * 100)}% of doses`}
                  />
                );
              })}
          </Group>
        </Section>
      )}

      {paused.length > 0 && (
        <Section title="Paused">
          <Group>
            {paused.map((s) => (
              <ListRow key={s.id} title={s.name} subtitle="Tap to edit or resume" onPress={() => setSheet({ s })} />
            ))}
          </Group>
        </Section>
      )}

      <Note>Forge only records the names and doses you enter. It doesn’t recommend supplements or amounts — ask a doctor or pharmacist about what’s right for you.</Note>
      <SupplementSheet visible={!!sheet} supplement={sheet?.s} onClose={() => setSheet(null)} />
    </Screen>
  );
}
