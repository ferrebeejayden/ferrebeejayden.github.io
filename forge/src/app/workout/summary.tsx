import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { PR_SHORT } from '@/core/training/prs';
import type { LoadType, MuscleGroup } from '@/core/types';
import { updateSessionMeta } from '@/db/repos/sessions';
import { loadSummaryComparison, loadSummaryCore } from '@/features/summary/data';
import { heatFills } from '@/features/summary/muscles';
import { normalizeRating } from '@/features/summary/rating';
import { SaveOptionsCard } from '@/features/summary/SaveOptionsCard';
import { compactSets } from '@/features/summary/setsText';
import type { ShareSource } from '@/features/summary/shareCard';
import { ShareSheet } from '@/features/summary/ShareSheet';
import { ComparisonCard, MuscleHeatCard, PrCard, RatingPicker, SummaryHero } from '@/features/summary/SummaryCards';
import { prValueText, sessionText } from '@/features/workout/format';
import { SessionView } from '@/features/workout/SessionView';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { TextField } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Row, Stack } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space, type MuscleGroupKey } from '@/ui/tokens';

export default function WorkoutSummary() {
  const { id, deload } = useLocalSearchParams<{ id: string; deload?: string }>();
  const deloadFlag = deload === '1';
  const { c } = useTheme();
  const { wide, desktop } = useBreakpoint();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const du = prefs.unit_distance;
  // Name, notes and rating edits touch the session row only; the comparison re-runs on set changes.
  const core = useLive(() => loadSummaryCore(id), [id], ['workout_sessions', 'exercise_logs', 'sets', 'personal_records']);
  const cmp = useLive(() => loadSummaryComparison(id, { deloadFlag }), [id, deloadFlag], ['exercise_logs', 'sets', 'personal_records']);
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [notesEdit, setNotesEdit] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [showLog, setShowLog] = useState(false);

  const s = core?.detail.session;
  const name = nameEdit ?? s?.name ?? '';
  const notes = notesEdit ?? s?.notes ?? '';

  const shareSource = useMemo<ShareSource | null>(() => {
    if (!core || !s) return null;
    const colorOf = (g: MuscleGroup) => c.muscle[g as MuscleGroupKey] ?? c.accent;
    return {
      name,
      date: s.date,
      startedAt: s.started_at,
      durationSec: s.duration_sec,
      volumeKg: core.detail.volumeKg,
      unit: u,
      workingSets: core.totals.workingSets,
      prs: core.prs.flatMap((g) => g.hits.map((p) => ({ exercise: g.name, label: PR_SHORT[p.kind], value: prValueText(p, u, du) }))),
      exercises: core.detail.logs.flatMap((l) => {
        const working = l.sets.filter((x) => x.completed && x.set_type !== 'warmup');
        if (!working.length) return [];
        const detail = l.metric === 'weight_reps' || l.metric === 'reps_only' ? compactSets(working.map((x) => ({ weightKg: x.weight_kg, reps: x.reps })), l.load_type as LoadType, u) : `${working.length} set${working.length === 1 ? '' : 's'}`;
        return [{ name: l.exercise_name, detail }];
      }),
      muscleFills: heatFills(core.muscles, colorOf, c.surface3),
      muscleGroups: core.muscles.groups.filter((g) => g.direct > 0).map((g) => g.group),
      bodyweightKg: s.bodyweight_kg,
      notes: notes || null,
      gymName: core.gymName,
    };
  }, [core, s, name, notes, u, du, c]);

  if (!core || !s) {
    return (
      <Screen title="Workout complete">
        <EmptyState icon="barbell-outline" title="Workout not found" message="It may have been deleted. Your other workouts are in Workout history." action="Go to Training" onAction={() => router.replace('/training')} />
      </Screen>
    );
  }

  const commitName = () => {
    const n = name.trim();
    if (n && n !== s.name) updateSessionMeta(id, { name: n });
    setNameEdit(null);
  };
  const commitNotes = () => {
    if (notes !== (s.notes ?? '')) updateSessionMeta(id, { notes: notes || null });
    setNotesEdit(null);
  };
  const finish = () => {
    commitName();
    commitNotes();
    router.replace('/training');
  };
  const fullLogText = (includeNotes: boolean) =>
    sessionText(
      {
        ...core.detail,
        session: { ...s, name: name.trim() || s.name, notes: includeNotes ? notes || null : null },
        logs: core.detail.logs.map((l) => ({ ...l, notes: includeNotes ? l.notes : null })),
      },
      u,
      du,
    );

  const prCount = core.prs.reduce((n, g) => n + g.hits.length, 0);
  const hero = (
    <SummaryHero
      name={name}
      onChangeName={setNameEdit}
      onCommitName={commitName}
      date={s.date}
      startedAt={s.started_at}
      durationSec={s.duration_sec}
      gymName={core.gymName}
      totals={core.totals}
      volumeKg={core.detail.volumeKg}
      unit={u}
      prCount={prCount}
      deload={!!cmp?.deload}
    />
  );
  const prs = <PrCard groups={core.prs} previous={cmp?.prPrevious} unit={u} distanceUnit={du} />;
  const muscles = <MuscleHeatCard muscles={core.muscles} />;
  const comparison = cmp && cmp.rows.length > 0 ? <ComparisonCard cmp={cmp} unit={u} /> : null;
  const reflect = (
    <Card style={{ gap: space.md }}>
      <RatingPicker value={normalizeRating(s.rating)} onChange={(r) => updateSessionMeta(id, { rating: r })} />
      <TextField label="Notes" value={notes} onChangeText={setNotesEdit} onBlur={commitNotes} multiline placeholder="Energy, sleep, anything notable" />
    </Card>
  );
  const save = <SaveOptionsCard sessionId={id} sessionName={name.trim() || s.name} sourceTemplateId={s.template_id} />;
  const log = (
    <Stack gap={space.sm}>
      <Button
        title={showLog ? 'Hide sets' : `Show all sets (${core.totals.workingSets + core.totals.warmupSets})`}
        icon={showLog ? 'chevron-up' : 'list-outline'}
        variant="secondary"
        onPress={() => setShowLog((v) => !v)}
        accessibilityState={{ expanded: showLog }}
      />
      {showLog && <SessionView detail={core.detail} />}
    </Stack>
  );

  return (
    <Screen
      title="Workout complete"
      width="wide"
      footer={
        <Row gap={space.sm}>
          <Button title="Share" icon="share-outline" variant="secondary" onPress={() => setShareOpen(true)} />
          <Button title="Finish and save" icon="checkmark" onPress={finish} accessibilityHint="Saves the name and notes and returns to Training" style={{ flex: 1 }} />
        </Row>
      }
    >
      {hero}
      {wide ? (
        <Row gap={space.lg} align="flex-start">
          <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
            {prs}
            {comparison}
            {log}
          </Stack>
          {/* A fixed side column on desktop; even halves on a tablet so the comparison isn't squeezed. */}
          <Stack gap={space.md} style={desktop ? { width: 380 } : { flex: 1, minWidth: 0 }}>
            {muscles}
            {reflect}
            {save}
          </Stack>
        </Row>
      ) : (
        <>
          {prs}
          {muscles}
          {comparison}
          {reflect}
          {save}
          {log}
        </>
      )}
      {shareSource && <ShareSheet visible={shareOpen} onClose={() => setShareOpen(false)} source={shareSource} fullLogText={fullLogText} />}
    </Screen>
  );
}
