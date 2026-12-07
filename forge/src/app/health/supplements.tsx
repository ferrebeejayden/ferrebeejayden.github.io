import { router } from 'expo-router';
import { useState } from 'react';

import { formatClock, today, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { scheduleLabel } from '@/core/health/habits';
import { listSupplements, supplementAdherence, supplementLogs, supplementsForDay, type Supplement, type SupplementLog } from '@/db/repos/health';
import { doseText, SupplementLogSheet, SupplementRow, SupplementSheet } from '@/features/health/SupplementParts';
import { DayStepper, Note } from '@/features/health/ui';
import { DetailSplit, InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useTheme } from '@/ui/theme';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Card, IconButton } from '@/ui/primitives';

const TABLES = ['supplements', 'supplement_logs'];

export default function SupplementsScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [sheet, setSheet] = useState<{ s: Supplement | null } | null>(null);
  const [editLog, setEditLog] = useState<SupplementLog | null>(null);
  const items = useLive(() => supplementsForDay(date), [date], TABLES);
  const logs = useLive(() => supplementLogs(date), [date], TABLES);
  const all = useLive(() => listSupplements({ includeInactive: true }), [], TABLES);
  const adherence = useLive(() => new Map(all.filter((s) => s.active).map((s) => [s.id, supplementAdherence(s.id, t, 30)])), [all, t], TABLES);
  const byId = new Map(all.map((s) => [s.id, s]));
  const paused = all.filter((s) => !s.active);

  return (
    <Screen title="Supplements" subtitle="A simple log with optional reminders" back width="default" right={<IconButton name="add" label="Add supplement" onPress={() => setSheet({ s: null })} />}>
      <DayStepper date={date} onChange={setDate} />
      <DetailSplit
        main={
          <>
            {items.length ? (
              <Group>
                {items.map((x) => (
                  <SupplementRow key={x.supplement.id} item={x} date={date} onEdit={() => setSheet({ s: x.supplement })} />
                ))}
              </Group>
            ) : (
              <Card padded={false}>
                <EmptyState
                  icon="medkit-outline"
                  title="Nothing tracked"
                  message="Add the supplements or medication you already take to keep a simple log and optional reminders."
                  action="Add supplement"
                  onAction={() => setSheet({ s: null })}
                />
              </Card>
            )}
            {!prefs.notifications.supplements.enabled && all.some((s) => s.reminders) && (
              <Group>
                <ListRow icon="notifications-off-outline" iconColor={c.warning} title="Supplement reminders are off" subtitle="Turn them on in Notifications" onPress={() => router.push('/settings/notifications')} />
              </Group>
            )}

            {logs.length > 0 && (
              <InfoSection title="Taken">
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
                        accessibilityLabel={`${name} at ${formatClock(l.taken_at)}. Edit or delete`}
                        onPress={() => setEditLog(l)}
                      />
                    );
                  })}
                </Group>
              </InfoSection>
            )}
          </>
        }
        side={
          <>
            {adherence.size > 0 && (
              <InfoSection title="Last 30 days" hint="Doses taken ÷ doses due on scheduled days (today counts once taken).">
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
                          accessibilityLabel={`${s.name}, ${a?.pct == null ? 'no doses due yet' : `${a.taken} of ${a.due} doses taken, ${Math.round(a.pct * 100)} percent`}`}
                        />
                      );
                    })}
                </Group>
              </InfoSection>
            )}

            {paused.length > 0 && (
              <InfoSection title="Paused">
                <Group>
                  {paused.map((s) => (
                    <ListRow key={s.id} title={s.name} subtitle="Tap to edit or resume" onPress={() => setSheet({ s })} />
                  ))}
                </Group>
              </InfoSection>
            )}

            <Note>Forge only records the names and doses you enter. It doesn’t recommend supplements or amounts. Ask a doctor or pharmacist about what’s right for you.</Note>
          </>
        }
      />
      <SupplementSheet visible={!!sheet} supplement={sheet?.s} onClose={() => setSheet(null)} />
      <SupplementLogSheet log={editLog} supplement={editLog ? (byId.get(editLog.supplement_id) ?? null) : null} onClose={() => setEditLog(null)} />
    </Screen>
  );
}
