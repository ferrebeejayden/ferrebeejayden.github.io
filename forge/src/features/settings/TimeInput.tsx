import { useEffect, useState } from 'react';

import { TextField } from '@/ui/inputs';

const HM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function normalizeHm(text: string): string | null {
  const t = text.trim().replace('.', ':');
  const m = HM.exec(t.length === 4 && !t.includes(':') ? `${t.slice(0, 2)}:${t.slice(2)}` : t);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

/** 24-hour HH:MM text input that only commits valid times. */
export function TimeInput({ label, value, onChange, hint }: { label: string; value: string; onChange: (hm: string) => void; hint?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = normalizeHm(text);
  return (
    <TextField
      label={label}
      value={text}
      onChangeText={setText}
      onBlur={() => (valid ? onChange(valid) : setText(value))}
      keyboardType="numbers-and-punctuation"
      placeholder="HH:MM"
      maxLength={5}
      hint={hint}
      error={text && !valid ? 'Use 24-hour HH:MM' : undefined}
      containerStyle={{ flex: 1 }}
    />
  );
}
