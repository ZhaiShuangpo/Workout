import React, { useState } from 'react';

interface SmartNumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
  style?: React.CSSProperties;
}

export function SmartNumberInput({
  value,
  onChange,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  ariaLabel,
  style
}: SmartNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    if (raw.trim() === '' || raw === '-' || raw.endsWith('.')) return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onChange(parsed);
    }
  };

  const commitDraft = () => {
    if (draft === null) return;
    const trimmed = draft.trim();
    if (trimmed === '') {
      onChange(clamp(min));
    } else {
      const parsed = Number(trimmed);
      onChange(Number.isFinite(parsed) ? clamp(parsed) : clamp(value));
    }
    setDraft(null);
  };

  return (
    <input
      aria-label={ariaLabel}
      type="number"
      inputMode="decimal"
      min={min}
      step={step}
      value={draft !== null ? draft : String(value)}
      onFocus={e => {
        setDraft(String(value));
        e.currentTarget.select();
      }}
      onChange={handleChange}
      onBlur={commitDraft}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      style={style}
    />
  );
}
