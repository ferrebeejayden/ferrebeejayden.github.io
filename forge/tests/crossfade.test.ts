/**
 * The two-frame cross-fade of a checked illustration (features/exercises/crossfade.ts): when it
 * plays, how many frame changes it makes before it stops, when its timer may run, and where the
 * two frames sit in the panel. Expected values are worked out by hand in the comments.
 */
import { describe, expect, it } from 'vitest';

import type { DemoAlign } from '@/data/exercises/demoImages';
import { AUTO_CYCLES, cyclesOnTap, FADE_MS, fadePanelWidth, fitAligned, HOLD_MS, initialPlayback, nextAction, phaseAt, shouldRun, STEP_MS, stepsFor } from '@/features/exercises/crossfade';

/** Runs the timer as DemoIllustration does: one step every STEP_MS until nextAction says stop. */
function run(cycles: number): { phases: (0 | 1)[]; ms: number } {
  const phases: (0 | 1)[] = [phaseAt(0)];
  let step = 0;
  let ms = 0;
  for (let guard = 0; guard < 100; guard++) {
    ms += STEP_MS;
    if (nextAction(step, cycles) === 'stop') break;
    step += 1;
    phases.push(phaseAt(step));
  }
  return { phases, ms };
}

describe('cross-fade timing', () => {
  it('holds each frame 1.2 s and fades over 0.6 s', () => {
    expect(HOLD_MS).toBe(1200);
    expect(FADE_MS).toBe(600);
    expect(STEP_MS).toBe(1800);
    expect(AUTO_CYCLES).toBe(3);
  });

  it('plays by itself only with full motion', () => {
    expect(initialPlayback('full')).toEqual({ playing: true, cycles: 3 });
    expect(initialPlayback('reduced')).toEqual({ playing: false, cycles: 1 });
    expect(initialPlayback('off')).toEqual({ playing: false, cycles: 1 });
  });

  it('plays three cycles on Play with full motion, one on Play once otherwise', () => {
    expect(cyclesOnTap('full')).toBe(3);
    expect(cyclesOnTap('reduced')).toBe(1);
    expect(cyclesOnTap('off')).toBe(1);
  });

  it('counts two frame changes per cycle', () => {
    expect(stepsFor(3)).toBe(6);
    expect(stepsFor(1)).toBe(2);
    expect(stepsFor(0)).toBe(0);
    expect(stepsFor(-2)).toBe(0);
    expect(stepsFor(2.7)).toBe(4);
  });

  it('alternates start and end', () => {
    expect([0, 1, 2, 3, 4, 5].map(phaseAt)).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('plays one cycle start → end → start, then stops after 5.4 s', () => {
    // Steps 0, 1, 2 are shown; after step 2 (back at the start) the timer stops: 3 × 1.8 s.
    expect(run(1)).toEqual({ phases: [0, 1, 0], ms: 5400 });
  });

  it('plays three cycles and comes back to the start before stopping (12.6 s, not endless)', () => {
    // 6 changes after the first frame = 7 frames shown, 7 × 1.8 s.
    expect(run(3)).toEqual({ phases: [0, 1, 0, 1, 0, 1, 0], ms: 12600 });
  });

  it('runs only while playing, on screen and with the page visible', () => {
    expect(shouldRun({ playing: true, onScreen: true, pageVisible: true })).toBe(true);
    expect(shouldRun({ playing: false, onScreen: true, pageVisible: true })).toBe(false);
    expect(shouldRun({ playing: true, onScreen: false, pageVisible: true })).toBe(false);
    expect(shouldRun({ playing: true, onScreen: true, pageVisible: false })).toBe(false);
    expect(shouldRun({ playing: true, onScreen: false, pageVisible: false })).toBe(false);
  });
});

describe('cross-fade layout', () => {
  const wide: DemoAlign = {
    aspect: 2,
    boxes: [
      { left: 0, top: 0, width: 0.5, height: 1 },
      { left: 0.5, top: 0.5, width: 0.5, height: 0.5 },
    ],
  };

  it('fills the box with both frames when there is no alignment', () => {
    expect(fitAligned(null, 120, 80)).toEqual([
      { left: 0, top: 0, width: 120, height: 80 },
      { left: 0, top: 0, width: 120, height: 80 },
    ]);
  });

  it('fits a wide union to the width and centres it vertically', () => {
    // 100 × 100 box, union 2:1 → 100 × 50 at y = 25.
    // First frame: left half, full height → (0, 25, 50, 50).
    // Second frame: bottom-right quarter → (50, 25 + 25, 50, 25).
    expect(fitAligned(wide, 100, 100)).toEqual([
      { left: 0, top: 25, width: 50, height: 50 },
      { left: 50, top: 50, width: 50, height: 25 },
    ]);
  });

  it('fits a tall union to the height and centres it horizontally', () => {
    const tall: DemoAlign = {
      aspect: 0.5,
      boxes: [
        { left: 0, top: 0, width: 1, height: 0.5 },
        { left: 0, top: 0.5, width: 1, height: 0.5 },
      ],
    };
    // 100 × 100 box, union 1:2 → 50 × 100 at x = 25.
    expect(fitAligned(tall, 100, 100)).toEqual([
      { left: 25, top: 0, width: 50, height: 50 },
      { left: 25, top: 50, width: 50, height: 50 },
    ]);
  });

  it('never returns negative sizes', () => {
    expect(fitAligned(wide, -10, 40)).toEqual([
      { left: 0, top: 20, width: 0, height: 0 },
      { left: 0, top: 20, width: 0, height: 0 },
    ]);
    expect(fitAligned({ aspect: 0, boxes: wide.boxes }, 30, 20)[0]).toEqual({ left: 0, top: 0, width: 30, height: 20 });
  });

  it('sizes the panel to the union, between the frame size and the card width', () => {
    // inner height 100, padding 6: aspect 2 → 200 + 12 = 212.
    expect(fadePanelWidth(wide, 100, 6, 120, 300)).toBe(212);
    expect(fadePanelWidth({ ...wide, aspect: 4 }, 100, 6, 120, 300)).toBe(300);
    expect(fadePanelWidth({ ...wide, aspect: 0.5 }, 100, 6, 120, 300)).toBe(120);
    expect(fadePanelWidth(null, 100, 6, 120, 300)).toBe(120);
    expect(fadePanelWidth({ ...wide, aspect: 1.333 }, 100, 6, 120, 300)).toBe(145);
  });
});
