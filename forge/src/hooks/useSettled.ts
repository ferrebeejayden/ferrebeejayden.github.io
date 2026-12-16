import { useEffect, useRef, useState } from 'react';

/**
 * `value` for search fields: the first change after a pause shows at once, then while typing
 * continues the value follows once it has stopped changing for `ms`. Typing a word runs the
 * search for its first letter and when the typing pauses, not once per letter; a key pressed
 * after a pause (or clearing the field) updates straight away.
 */
export function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const now = Date.now();
    const typing = now - last.current < ms;
    last.current = now;
    if (!value || !typing) {
      setSettled(value);
      return;
    }
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return value ? settled : '';
}
