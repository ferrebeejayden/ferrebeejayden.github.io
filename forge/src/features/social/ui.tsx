/** Building blocks shared by the Friends screens (src/app/social/*, src/app/invite/[code]). */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import type { AvatarFigure } from '@/core/avatar/figure';
import { formatDay } from '@/core/dates';
import type { Rank } from '@/core/progression/rules';
import { displayWeight, fromKg, type WeightUnit } from '@/core/units';
import { Avatar as ProfilePicture } from '@/ui/Avatar';
import { mixColor } from '@/ui/color';
import { Badge, Card, Chip, Icon, IconButton, Row, Stack, Text, Button } from '@/ui/primitives';
import { EmptyState, Group, ListRow } from '@/ui/layout';
import { TextField, toast } from '@/ui/inputs';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { socialApi } from './api';
import { rememberSettings } from './autopost';
import { AVATAR_COLORS, type Account, type AvatarColor, type ChallengeMetric, type FeedItem, type ProfileInput, type PublicProfile, type Result } from './types';

export const AVATAR_HEX: Record<AvatarColor, string> = { lime: '#C6F36B', blue: '#7AA7FF', violet: '#B59BFF', pink: '#FF7EB6', orange: '#FFB45C', teal: '#5EE6C8', red: '#FF8A80', yellow: '#FFD966' };

export const initialsOf = (p: Pick<PublicProfile, 'avatar_initials' | 'display_name'>) =>
  (
    p.avatar_initials ||
    p.display_name
      .split(/\s+/)
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
  ).toUpperCase() || '?';

/**
 * A Friends avatar: initials on the chosen colour, or the person's drawn avatar when they share
 * it (`figure`, option ids only; never a photo). The drawing comes from the app's profile picture
 * component, which shows the initials until it can draw figures.
 */
export function Avatar({ profile, size = 40, figure }: { profile: Pick<PublicProfile, 'avatar_color' | 'avatar_initials' | 'display_name'> | null; size?: number; figure?: AvatarFigure | null }) {
  if (figure && profile)
    return (
      <ProfilePicture
        avatar={{ kind: 'figure', figure, color: AVATAR_HEX[profile.avatar_color] ?? AVATAR_HEX.lime, initials: initialsOf(profile) }}
        name={profile.display_name}
        size={size}
        label={`${profile.display_name}’s avatar`}
      />
    );
  const bg = profile ? (AVATAR_HEX[profile.avatar_color] ?? AVATAR_HEX.lime) : '#555';
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant={size >= 56 ? 'h2' : 'smallStrong'} color="#0B0C0E">
        {profile ? initialsOf(profile) : '?'}
      </Text>
    </View>
  );
}

/** Loads a Result-returning call; `reload` re-runs it. Keeps the last good data while reloading. */
export function useResult<T>(fn: () => Promise<Result<T>>, deps: unknown[]): { data: T | undefined; error: string | null; loading: boolean; reload: () => Promise<void> } {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    const r = await run();
    if (!alive.current) return;
    setLoading(false);
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else setError(r.error);
  }, [run]);
  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);
  // Coming back to a screen (from a friend's post, a challenge, settings…) shows fresh data.
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  }, [reload]);
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) void latest.current();
      seen.current = true;
    }, []),
  );
  return { data, error, loading, reload };
}

export function ErrorCard({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <Card>
      <Stack gap={space.sm}>
        <Text variant="small" tone="warning">
          {error}
        </Text>
        {onRetry && <Button title="Try again" variant="secondary" size="sm" onPress={onRetry} />}
      </Stack>
    </Card>
  );
}

const HANDLE = /^[a-z0-9_]{3,20}$/;

export function ProfileForm({ initial, submitLabel, onSaved }: { initial?: PublicProfile | null; submitLabel: string; onSaved: (p: PublicProfile) => void }) {
  const { c } = useTheme();
  const [handle, setHandle] = useState(initial?.handle ?? '');
  const [name, setName] = useState(initial?.display_name ?? '');
  const [color, setColor] = useState<AvatarColor>(initial?.avatar_color ?? 'blue');
  const [initials, setInitials] = useState(initial?.avatar_initials ?? '');
  const [busy, setBusy] = useState(false);
  const validHandle = HANDLE.test(handle);
  const validName = name.trim().length >= 1 && name.trim().length <= 40;
  const preview: ProfileInput = { handle, display_name: name.trim() || 'You', avatar_color: color, avatar_initials: initials.trim() || null };
  return (
    <Stack gap={space.md}>
      <Row gap={space.md}>
        <Avatar profile={preview} size={56} />
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {preview.display_name}
          </Text>
          <Text variant="small" tone="muted">
            @{handle || 'handle'}
          </Text>
        </Stack>
      </Row>
      <TextField
        label="Handle"
        accessibilityLabel="Handle"
        value={handle}
        onChangeText={(v: string) =>
          setHandle(
            v
              .toLowerCase()
              .replace(/[^a-z0-9_]/g, '')
              .slice(0, 20),
          )
        }
        autoCapitalize="none"
        autoCorrect={false}
        hint="3–20 letters, numbers or _. Friends see it; nobody can search for it."
        error={handle && !validHandle ? 'Use at least 3 characters' : undefined}
      />
      <TextField label="Display name" accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={40} hint="Your first name or a nickname is plenty." />
      <Stack gap={space.xs}>
        <Text variant="smallStrong" tone="muted">
          Avatar colour
        </Text>
        <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Avatar colour">
          {AVATAR_COLORS.map((k) => {
            const on = color === k;
            return (
              <Pressable
                key={k}
                onPress={() => setColor(k)}
                accessibilityRole="radio"
                aria-checked={on}
                accessibilityLabel={k}
                style={{ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' }}
              >
                {/* A filled swatch with a darker rim, so pale colours stand out on a light background (3:1). */}
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: AVATAR_HEX[k],
                    borderWidth: on ? 2.5 : 1.5,
                    borderColor: on ? c.text : mixColor(AVATAR_HEX[k], '#000000', 0.45),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {on && <Icon name="checkmark" size={18} color="#0B0C0E" />}
                </View>
              </Pressable>
            );
          })}
        </Row>
      </Stack>
      <TextField
        label="Initials (optional)"
        value={initials}
        onChangeText={(v: string) => setInitials(v.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2))}
        autoCapitalize="characters"
        hint="Shown in your avatar instead of a photo."
      />
      <Button
        title={submitLabel}
        disabled={!validHandle || !validName || busy}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          const r = await socialApi().saveProfile({ handle, display_name: name.trim(), avatar_color: color, avatar_initials: initials.trim() || null });
          setBusy(false);
          if (!r.ok) return toast(r.error);
          onSaved(r.data);
        }}
      />
      <Text variant="caption" tone="faint">
        A Friends profile shares nothing by itself. You choose what friends see in Friends settings; everything starts off.
      </Text>
    </Stack>
  );
}

/**
 * Shows sign-in or profile creation until the person has a Friends profile, then renders children.
 * Signing in here does not turn on cloud sync.
 */
/**
 * Friends without a server: say so plainly, then offer the sharing that works without one
 * (a workout or plan as a code or file, a finished workout as text).
 */
function NoServer() {
  const { c } = useTheme();
  return (
    <Stack gap={space.lg}>
      <Card>
        <Row gap={space.md} align="flex-start">
          <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: mixColor(c.surface, c.category.mobility, 0.16), alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="people-outline" size={22} color={c.category.mobility} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text variant="h3">Friends isn’t set up in this copy</Text>
            <Text variant="small" tone="muted">
              The feed, friends list and challenges need a small free server, set up by whoever hosts Forge. Everything else works without one.
            </Text>
          </View>
        </Row>
      </Card>
      <Stack gap={space.sm}>
        <Text variant="overline" tone="muted">
          Share without an account
        </Text>
        <Group>
          <ListRow
            title="Share a workout or plan"
            subtitle="As a code or file a friend can import"
            icon="albums-outline"
            iconColor={c.category.strength}
            onPress={() => router.push('/templates')}
          />
          <ListRow
            title="Share a finished workout"
            subtitle="From Workout history, as text"
            icon="time-outline"
            iconColor={c.info}
            onPress={() => router.push('/history')}
          />
        </Group>
      </Stack>
    </Stack>
  );
}

export function SocialGate({ children, intro }: { children: (me: PublicProfile, account: Account, refresh: () => void) => ReactNode; intro?: ReactNode }) {
  const { c } = useTheme();
  const [state, setState] = useState<{ account: Account; profile: PublicProfile | null; error: string | null } | undefined>(undefined);
  const refresh = useCallback(async () => {
    const api = socialApi();
    const account = await api.account();
    if (!account.signedIn) return setState({ account, profile: null, error: null });
    const p = await api.myProfile();
    if (p.ok && p.data && account.userId) {
      const s = await api.getSettings();
      if (s.ok) rememberSettings(account.userId, s.data);
    }
    setState({ account, profile: p.ok ? p.data : null, error: p.ok ? null : p.error });
  }, []);
  // On focus too: coming back from signing in shows the signed-in state.
  useFocusEffect(useCallback(() => void refresh(), [refresh]));

  if (!state) return <ActivityIndicator color={c.accent} style={{ marginTop: space.xxl }} />;
  if (!state.account.configured) return <NoServer />;
  if (!state.account.signedIn)
    return (
      <Stack gap={space.md}>
        {intro}
        <Card>
          <Stack gap={space.md}>
            <Text variant="h3">Sign in to use Friends</Text>
            <Text variant="small" tone="muted">
              Friends needs a free Forge account so people you invite can find you. Nothing is shared until you choose to.
            </Text>
            <Button title="Sign in" icon="log-in-outline" onPress={() => router.push('/account/sign-in')} />
            <Button title="Create an account" variant="secondary" icon="person-add-outline" onPress={() => router.push('/account/create')} />
          </Stack>
        </Card>
      </Stack>
    );
  if (state.error) return <ErrorCard error={state.error} onRetry={() => void refresh()} />;
  if (!state.profile)
    return (
      <Stack gap={space.md}>
        {intro}
        <Card>
          <Stack gap={space.md}>
            <Text variant="h3">Create your Friends profile</Text>
            <ProfileForm submitLabel="Create profile" onSaved={() => void refresh()} />
          </Stack>
        </Card>
      </Stack>
    );
  return <>{children(state.profile, state.account, () => void refresh())}</>;
}

const PR_LABEL: Record<string, string> = {
  weight: 'Heaviest weight',
  e1rm: 'Best est. 1RM',
  reps_at_weight: 'Most reps at weight',
  set_volume: 'Best set volume',
  session_volume: 'Best session volume',
  reps: 'Most reps',
  duration: 'Longest duration',
  distance: 'Longest distance',
};

export function prLine(p: { pr_kind: string; pr_value: number; pr_weight_kg: number | null; pr_reps: number | null }, u: WeightUnit): string {
  const w = (kg: number) => `${displayWeight(kg, u, 1)} ${u}`;
  switch (p.pr_kind) {
    case 'weight':
      return `${w(p.pr_value)}${p.pr_reps ? ` × ${p.pr_reps}` : ''}`;
    case 'e1rm':
      return `${w(p.pr_value)} est. 1RM`;
    case 'reps_at_weight':
      return `${p.pr_reps ?? p.pr_value} reps at ${p.pr_weight_kg != null ? w(p.pr_weight_kg) : 'body weight'}`;
    case 'set_volume':
    case 'session_volume':
      return w(p.pr_value);
    case 'reps':
      return `${p.pr_value} reps`;
    case 'duration':
      return `${Math.round(p.pr_value / 60)} min`;
    case 'distance':
      return `${(p.pr_value / 1000).toFixed(2)} km`;
  }
  return String(p.pr_value);
}

export const prLabel = (kind: string) => PR_LABEL[kind] ?? 'Personal record';

const dur = (sec: number) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

/** A mastery rank ("Rank C"), shown only when its owner shares mastery. */
export function RankBadge({ rank }: { rank: Rank }) {
  return <Badge label={`Rank ${rank}`} tone="info" />;
}

export function PostCard({
  item,
  unit,
  onKudos,
  onMenu,
  rank,
  figure,
}: {
  item: FeedItem;
  unit: WeightUnit;
  onKudos?: () => void;
  onMenu?: () => void;
  /** The author's shared mastery rank for this PR's exercise (only when they share mastery). */
  rank?: Rank | null;
  figure?: AvatarFigure | null;
}) {
  const { c } = useTheme();
  const p = item.post;
  const who = item.mine ? 'You' : (item.author?.display_name ?? 'A friend');
  return (
    <Card>
      <Stack gap={space.sm}>
        <Row gap={space.md}>
          <Avatar profile={item.author} size={36} figure={figure} />
          <Stack gap={0} style={{ flex: 1 }}>
            <Text variant="smallStrong" numberOfLines={2}>
              {who}
              <Text variant="small" tone="muted">
                {p.kind === 'workout' ? ' finished a workout' : ' set a PR'}
              </Text>
            </Text>
            <Text variant="caption" tone="faint">
              {formatDay(p.performed_on, 'short')}
            </Text>
          </Stack>
          {onMenu && <IconButton name="ellipsis-horizontal" label="Post options" onPress={onMenu} />}
        </Row>
        <Text variant="bodyStrong">{p.title}</Text>
        {p.kind === 'workout' ? (
          <>
            <Text variant="small" tone="muted">
              {dur(p.duration_sec)} · {p.exercise_count} exercises · {p.set_count} sets{p.volume_kg > 0 ? ` · ${volumeText(p.volume_kg, unit)} lifted` : ''}
            </Text>
            {p.exercises.slice(0, 6).map((e, i) => (
              <Text key={i} variant="small" numberOfLines={1}>
                {e.sets} × {e.name}
                <Text variant="small" tone="faint">
                  {e.reps ? `  ${e.reps} reps` : ''}
                </Text>
              </Text>
            ))}
            {p.exercises.length > 6 && (
              <Text variant="caption" tone="faint">
                +{p.exercises.length - 6} more
              </Text>
            )}
          </>
        ) : (
          <Row gap={space.sm} wrap>
            <View style={{ paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.accentDim }}>
              <Text variant="caption" tone="accent">
                {prLabel(p.pr_kind)}
              </Text>
            </View>
            <Text variant="small">{prLine(p, unit)}</Text>
            {rank && <RankBadge rank={rank} />}
          </Row>
        )}
        {onKudos && (
          <Row>
            <Chip
              icon={item.kudosByMe ? 'flame' : 'flame-outline'}
              label={item.kudos ? `Kudos · ${item.kudos}` : 'Kudos'}
              selected={item.kudosByMe}
              onPress={onKudos}
              style={{ minHeight: 44, minWidth: 96 }}
              accessibilityLabel={item.kudosByMe ? `Remove kudos, ${item.kudos} total` : `Give kudos, ${item.kudos} so far`}
            />
          </Row>
        )}
      </Stack>
    </Card>
  );
}

/** Large volumes with thousands separators: "20,062 lb". */
export const volumeText = (kg: number, u: WeightUnit) => `${Math.round(fromKg(kg, u)).toLocaleString('en-US')} ${u}`;

export const METRIC_LABEL: Record<ChallengeMetric, string> = {
  workouts: 'Most workouts',
  sets: 'Most sets',
  volume: 'Most volume',
  consistency: 'Training days',
  improvement: 'Records and improvements',
  plan: 'Plan completion',
  mastery: 'Mastery gained',
};

/** A challenge's dates as people read them ("Fri, Nov 27 – Fri, Dec 25"), not "2026-11-27 → 2026-12-25". */
export const challengeDates = (ch: { starts_on: string; ends_on: string }) => `${formatDay(ch.starts_on)} – ${formatDay(ch.ends_on)}`;

/** Today as YYYY-MM-DD in local time, plus `days`. */
export function isoDay(days = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const INVITE_BASE = (process.env.EXPO_PUBLIC_INVITE_BASE_URL ?? 'https://ferrebeejayden.github.io/forge/invite/').replace(/\/?$/, '/');
export const inviteLink = (code: string) => `${INVITE_BASE}${code}`;
export const prettyCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');
