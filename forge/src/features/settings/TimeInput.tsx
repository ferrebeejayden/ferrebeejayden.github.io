import { useEffect, useState } from 'react';

import { readHm } from '@/core/health/time';
import { clockPlaceholder, formatHmText } from '@/core/timeFormat';
import { TextField } from '@/ui/inputs';

/** Strict-or-lenient time text as stored "HH:MM" (kept for existing callers; see core/health/time readHm). */
export const normalizeHm = readHm;

/**
 * Time text input. The value is stored as 24-hour "HH:MM"; it is shown in the user's 12/24-hour
 * format (Settings › Units) and accepts either style when typed. Only valid times are committed.
 */
export function TimeInput({ label, value, onChange, hint }: { label: string; value: string; onChange: (hm: string) => void; hint?: string }) {
  const shown = formatHmText(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const valid = readHm(text);
  return (
    <TextField
      label={label}
      value={text}
      onChangeText={setText}
      onBlur={() => {
        if (valid) {
          onChange(valid);
          setText(formatHmText(valid));
        } else setText(shown);
      }}
      keyboardType="numbers-and-punctuation"
      placeholder={clockPlaceholder()}
      maxLength={8}
      hint={hint}
      error={text && !valid ? 'Use a time like 23:30 or 7:15 pm' : undefined}
      containerStyle={{ flex: 1 }}
    />
  );
}
