/**
 * Error boundary for part of a screen: if its children throw while rendering, a small card with
 * "Try again" replaces them instead of the whole screen going blank. The root layout has its own
 * full-screen version (features/app/CrashScreen) with reload, export and report.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button, Card, Icon, Row, Stack, Text } from './primitives';
import { useTheme } from './theme';
import { space } from './tokens';

/** Anything thrown, as an Error. */
export function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  if (typeof e === 'string') return new Error(e);
  try {
    return new Error(JSON.stringify(e) ?? String(e));
  } catch {
    return new Error(String(e));
  }
}

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** What to show instead; defaults to <ErrorFallback/>. */
  fallback?: (p: { error: Error; retry: () => void }) => ReactNode;
  /** Called once per caught error (e.g. to log it locally). Never sends anything anywhere. */
  onError?: (error: Error, info: ErrorInfo) => void;
  /** When this value changes, a shown error is cleared and the children are tried again. */
  resetKey?: unknown;
  /** Names the part that failed in the fallback ("the preview"). */
  label?: string;
}

interface State {
  error: Error | null;
  key: unknown;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(e: unknown): Partial<State> {
    return { error: toError(e) };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }

  retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return this.props.fallback ? this.props.fallback({ error, retry: this.retry }) : <ErrorFallback error={error} retry={this.retry} label={this.props.label} />;
  }
}

/** Compact "couldn't show this" card. */
export function ErrorFallback({ error, retry, label }: { error: Error; retry: () => void; label?: string }) {
  const { c } = useTheme();
  return (
    <Card level={2} accessibilityRole="alert">
      <Stack gap={space.sm}>
        <Row gap={space.sm} align="flex-start">
          <Icon name="alert-circle-outline" size={20} color={c.warning} />
          <Stack gap={space.xs} style={{ flex: 1, minWidth: 0 }}>
            <Text variant="bodyStrong">{label ? `Couldn’t show ${label}` : 'Couldn’t show this part'}</Text>
            <Text variant="small" tone="muted" numberOfLines={3}>
              {error.message || 'Something went wrong.'} Your saved data hasn’t been changed.
            </Text>
          </Stack>
        </Row>
        <Button title="Try again" icon="refresh" variant="secondary" size="sm" onPress={retry} />
      </Stack>
    </Card>
  );
}
