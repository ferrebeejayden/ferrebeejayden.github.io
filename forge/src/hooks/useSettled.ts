import { useEffect, useState } from 'react';

/**
 * `value` once it has stopped changing for `ms` (at once when it becomes empty). For search
 * fields: typing a word runs the search once when the typing pauses, not once per letter, and
 * clearing the field shows everything again straight away.
 */
export function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (!value) {
      setSettled('');
      return;
    }
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return value ? settled : '';
}
