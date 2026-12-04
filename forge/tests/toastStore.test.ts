import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { currentToast, hideToast, isTopToastLayer, pushToastLayer, registerToastBottom, reservedBottom, resetToasts, showToast, subscribeToasts, toastBottom, toastOffset, topToastLayer } from '@/ui/toastStore';

describe('toast placement', () => {
  beforeEach(() => resetToasts());

  it('sits above the home indicator when nothing is fixed to the bottom', () => {
    expect(toastBottom(34)).toBe(50);
    expect(toastBottom(0)).toBe(16);
  });

  it('clears the tallest registered bar (tab bar, footer, workout dock)', () => {
    const tabs = registerToastBottom(83);
    const dock = registerToastBottom(240);
    expect(toastBottom(34)).toBe(248);
    dock.remove();
    expect(toastBottom(34)).toBe(91);
    tabs.update(147); // the "workout in progress" bar appeared above the tabs
    expect(toastBottom(34)).toBe(155);
    tabs.remove();
    expect(toastBottom(34)).toBe(50);
  });

  it('only shows in the top-most layer (an open sheet covers the screen)', () => {
    expect(topToastLayer()).toBeNull();
    const root = pushToastLayer();
    expect(isTopToastLayer(root.id)).toBe(true);
    const sheet = pushToastLayer();
    expect(isTopToastLayer(root.id)).toBe(false);
    expect(topToastLayer()).toBe(sheet.id);
    sheet.remove();
    expect(topToastLayer()).toBe(root.id);
  });

  it('exposes snapshot values that change identity only when something changed', () => {
    // useSyncExternalStore needs stable snapshots between changes, and new ones after.
    expect(reservedBottom()).toBe(0);
    const bar = registerToastBottom(120);
    expect(reservedBottom()).toBe(120);
    expect(toastOffset(reservedBottom(), 34)).toBe(128);
    bar.remove();
    expect(toastOffset(reservedBottom(), 34)).toBe(50);
    showToast('A');
    const a = currentToast();
    expect(currentToast()).toBe(a);
    showToast('A');
    expect(currentToast()).not.toBe(a);
  });
});

describe('toast messages', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetToasts();
  });
  afterEach(() => vi.useRealTimers());

  it('hides on its own, later when it has an action', () => {
    showToast('Saved');
    expect(currentToast()?.message).toBe('Saved');
    vi.advanceTimersByTime(2700);
    expect(currentToast()).toBeNull();

    showToast('Set removed', { label: 'Undo', onPress: () => {} });
    vi.advanceTimersByTime(2700);
    expect(currentToast()?.action).toBe('Undo');
    vi.advanceTimersByTime(2400);
    expect(currentToast()).toBeNull();
  });

  it('a newer toast replaces the old one, and hiding a stale id does nothing', () => {
    const a = showToast('First');
    const b = showToast('Second');
    hideToast(a);
    expect(currentToast()?.id).toBe(b);
    hideToast(b);
    expect(currentToast()).toBeNull();
  });

  it('notifies subscribers on every change', () => {
    const seen: (string | null)[] = [];
    const off = subscribeToasts(() => seen.push(currentToast()?.message ?? null));
    showToast('One');
    hideToast();
    off();
    showToast('Two');
    expect(seen).toEqual(['One', null]);
  });
});
