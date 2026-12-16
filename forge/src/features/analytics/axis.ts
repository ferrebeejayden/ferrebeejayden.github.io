/**
 * Week labels on bar charts are "Dec 14". Past 8 bars there is room for less, so a label keeps
 * its month only on the first labelled bar and where the month changed since the previous
 * labelled bar ("Sep 21 · Oct 5 · 19 · Nov 2"). Month and quarter buckets ("Nov", "Q3 ’26") are
 * left as they are.
 */
export function compactWeekLabel(labels: readonly string[], i: number, every = 1): string {
  const label = labels[i]!;
  if (labels.length <= 8) return label;
  const [month, day] = label.split(' ');
  if (!day || !/^\d+$/.test(day)) return label;
  const prev = i - every >= 0 ? labels[i - every]!.split(' ')[0] : null;
  return prev !== month ? label : day;
}
