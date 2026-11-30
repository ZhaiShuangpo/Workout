import { useState, useCallback } from 'react';

export function useLocalStorageNumber(key: string, fallback: number): [number, (next: number) => void] {
  const [value, setValue] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null || raw === '') return fallback;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  });

  const update = useCallback((next: number) => {
    setValue(next);
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // Ignore quota errors
    }
  }, [key]);

  return [value, update];
}

export function useLocalStorageNullableNumber(key: string): [number | null, (next: number | null) => void] {
  const [value, setValue] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw === 'null') return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    } catch {
      return null;
    }
  });

  const update = useCallback((next: number | null) => {
    setValue(next);
    try {
      if (next === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, String(next));
      }
    } catch {
      // Ignore quota errors
    }
  }, [key]);

  return [value, update];
}
