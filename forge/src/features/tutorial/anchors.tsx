/**
 * Marks elements the app tour can highlight, and measures them.
 *
 *   <View {...useTutorialAnchor('training.createPlan')}>…</View>
 *   <TutorialAnchor id="nutrition.main"><HubHeader title="Nutrition" /></TutorialAnchor>
 *   <Pressable {...tutorialAnchor(TAB_ANCHOR[key])} />   // outside a component body (lists)
 *
 * The props are a callback ref (registers the element while it is mounted), `collapsable={false}`
 * (native keeps the view so it can be measured) and `onLayout` (tells the tour to measure again).
 * Several elements may share an id (the tab bar and the sidebar); the tour uses the one that is
 * on screen. Measuring: `getBoundingClientRect` on the web, `measureInWindow` on iOS and Android.
 */
import { useMemo, useSyncExternalStore, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Platform, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import type { TutorialAnchorId } from './ids';
import type { Rect } from './placement';

/** A mounted native view (or a DOM element on the web). */
export type AnchorNode = ComponentRef<typeof View>;

export interface TutorialAnchorProps {
  ref: Ref<AnchorNode>;
  collapsable: false;
  onLayout: (e: LayoutChangeEvent) => void;
}

const nodes = new Map<TutorialAnchorId, Set<AnchorNode>>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version++;
  for (const l of listeners) l();
}

/** Re-render when an anchor mounts, unmounts or moves. */
export function subscribeAnchors(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const anchorsVersion = () => version;
export const useAnchorsVersion = () => useSyncExternalStore(subscribeAnchors, anchorsVersion, anchorsVersion);

const cache = new Map<TutorialAnchorId, TutorialAnchorProps>();

/** Props that mark an element as `id` (stable per id; safe to call while rendering a list). */
export function tutorialAnchor(id: TutorialAnchorId): TutorialAnchorProps {
  let p = cache.get(id);
  if (!p) {
    p = {
      ref: (node: AnchorNode | null) => {
        if (!node) return;
        let set = nodes.get(id);
        if (!set) nodes.set(id, (set = new Set()));
        set.add(node);
        changed();
        return () => {
          nodes.get(id)?.delete(node);
          changed();
        };
      },
      collapsable: false,
      onLayout: changed,
    };
    cache.set(id, p);
  }
  return p;
}

export function useTutorialAnchor(id: TutorialAnchorId): TutorialAnchorProps {
  return useMemo(() => tutorialAnchor(id), [id]);
}

/** A plain wrapper View marked as `id` (for one-line anchors around an existing header). */
export function TutorialAnchor({ id, children, style }: { id: TutorialAnchorId; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View {...useTutorialAnchor(id)} style={style}>
      {children}
    </View>
  );
}

type WebNode = { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number }; isConnected?: boolean; scrollIntoView?: (o: object) => void };

/** How much of an element must show above a bar covering the bottom of the window. */
const MIN_SHOWN = 48;

function measureNode(node: AnchorNode, reveal: boolean, covered: number): Promise<Rect | null> {
  if (Platform.OS === 'web') {
    const el = node as unknown as WebNode;
    if (!el.getBoundingClientRect || el.isConnected === false) return Promise.resolve(null);
    let r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return Promise.resolve(null);
    // Below or above the fold inside a scroll view, or almost all of it behind the phone tab bar
    // (`covered`: the bar's height from the bottom of the window): bring it into view first.
    const hidden = (h: number) => r.top < 0 || r.top + r.height > h || r.top > h - covered - MIN_SHOWN;
    if (reveal && typeof window !== 'undefined' && hidden(window.innerHeight) && el.scrollIntoView) {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      r = el.getBoundingClientRect();
    }
    return Promise.resolve({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Where element `id` is on screen (window coordinates), or null when nothing with that id is
 * mounted and visible. The most recently mounted visible element wins. `reveal` scrolls it into
 * view first when it is off screen or `covered` (a bar over the bottom of the window) hides it.
 */
export async function measureAnchor(id: TutorialAnchorId, { reveal = false, covered = 0 }: { reveal?: boolean; covered?: number } = {}): Promise<Rect | null> {
  const set = nodes.get(id);
  if (!set?.size) return null;
  for (const node of [...set].reverse()) {
    const r = await measureNode(node, reveal, covered);
    if (r) return r;
  }
  return null;
}

/** For tests and debugging: how many elements carry `id` now. */
export const anchorCount = (id: TutorialAnchorId): number => nodes.get(id)?.size ?? 0;
