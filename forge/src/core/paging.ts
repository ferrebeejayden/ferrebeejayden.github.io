/**
 * "Show more" paging for long lists rendered inside a scrolling screen: the first `page` items
 * render, and each tap reveals up to `page` more. `shown` is what the user has revealed so far.
 */
export function pageWindow(total: number, shown: number, page: number): { visible: number; remaining: number; next: number } {
  const visible = Math.min(total, Math.max(page, shown));
  return { visible, remaining: total - visible, next: Math.min(total, visible + page) };
}
