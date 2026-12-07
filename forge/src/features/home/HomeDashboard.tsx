/**
 * Lays out the visible Home widgets for the window size:
 *   phone   — one column in the user's order; two small metric widgets in a row share it;
 *   tablet  — two balanced columns;
 *   desktop — a hero row (today's workout beside nutrition), then three balanced columns.
 */
import { View } from 'react-native';

import type { DayKey } from '@/core/dates';
import { HEALTH_TABLES, todayReadiness } from '@/db/repos/health';
import type { WidgetConfig, WidgetId } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { FadeIn } from '@/ui/components';
import { EmptyState } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { space } from '@/ui/tokens';

import { distributeColumns, packPhoneRows } from './layout';
import { renderWidget, WidgetBoundary, type WidgetContext } from './registry';
import { WIDGET_META } from './widgetMeta';

/** Widgets that form the desktop hero row, in this order of priority. */
const HERO: WidgetId[] = ['today_workout', 'nutrition'];
const HERO_FLEX: Partial<Record<WidgetId, number>> = { today_workout: 7, nutrition: 5 };

export function HomeDashboard({ date, widgets, onCustomize }: { date: DayKey; widgets: readonly WidgetConfig[]; onCustomize: () => void }) {
  const { bp } = useBreakpoint();
  const readiness = useLive(() => todayReadiness(date), [date], HEALTH_TABLES);
  const readinessHint = readiness && (readiness.adviceKey === 'reduce_volume' || readiness.adviceKey === 'lighter_session' || readiness.adviceKey === 'rest_day') ? readiness.advice : null;
  const visible = widgets.filter((w) => w.visible);
  const ctx: WidgetContext = { date, readinessHint };

  if (!visible.length)
    return <EmptyState icon="grid-outline" title="Your Home is empty" message="Add the widgets you want to see first thing: today’s workout, nutrition, sleep and more." action="Add widgets" onAction={onCustomize} />;

  let n = 0;
  const slot = (w: WidgetConfig, extra: Partial<WidgetContext> = {}, fill = false) => (
    <FadeIn key={w.id} delay={Math.min(n++, 6) * 35} style={fill ? { flex: 1 } : undefined}>
      <WidgetBoundary id={w.id}>{renderWidget(w, { ...ctx, ...extra })}</WidgetBoundary>
    </FadeIn>
  );

  if (bp === 'phone') {
    const byId = new Map(visible.map((w) => [w.id, w]));
    const rows = packPhoneRows(visible.map((w) => ({ id: w.id, small: !!WIDGET_META[w.id].small })));
    return (
      <View style={{ gap: space.md }}>
        {rows.map((ids) =>
          ids.length === 1 ? (
            slot(byId.get(ids[0])!)
          ) : (
            <View key={ids.join('+')} style={{ flexDirection: 'row', gap: space.md, alignItems: 'stretch' }}>
              {ids.map((id) => (
                <View key={id} style={{ flex: 1, minWidth: 0 }}>
                  {slot(byId.get(id)!, { style: { flex: 1 } }, true)}
                </View>
              ))}
            </View>
          ),
        )}
      </View>
    );
  }

  const hero = bp === 'desktop' ? visible.filter((w) => HERO.includes(w.id)) : [];
  const rest = visible.filter((w) => !hero.includes(w));
  const columns = distributeColumns(
    rest.map((w) => ({ w, weight: WIDGET_META[w.id].weight[w.size] })),
    bp === 'desktop' ? 3 : 2,
  );
  return (
    <View style={{ gap: space.md }}>
      {hero.length > 0 && (
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'stretch' }}>
          {hero.map((w) => (
            <View key={w.id} style={{ flex: HERO_FLEX[w.id] ?? 1, minWidth: 0 }}>
              {slot(w, { hero: true, style: { flex: 1 } }, true)}
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
        {columns.map((col, i) => (
          <View key={i} style={{ flex: 1, minWidth: 0, gap: space.md }}>
            {col.map(({ w }) => slot(w))}
          </View>
        ))}
      </View>
    </View>
  );
}
