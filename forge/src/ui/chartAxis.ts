/**
 * Axis label position: centred under its mark, but kept inside the chart when a label at either
 * edge ("Sep 21" under a narrow first bar) would be cut off. 10 px text is about 5.6 px a character.
 */
export function edgeLabel(cx: number, label: string, width: number): { x: number; textAnchor: 'start' | 'middle' | 'end' } {
  const half = (label.length * 5.6) / 2;
  if (cx - half < 0) return { x: 0, textAnchor: 'start' };
  if (cx + half > width) return { x: width, textAnchor: 'end' };
  return { x: cx, textAnchor: 'middle' };
}
