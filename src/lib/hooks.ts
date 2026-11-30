import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getDataVersion, subscribeDataChanges } from './api';

export function useDataVersion(): number {
  return useSyncExternalStore(subscribeDataChanges, getDataVersion);
}

export interface QueryState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Loads data and reloads it whenever the dependencies change or any data is saved.
 * While reloading, the previous data stays on screen (no flicker).
 */
export function useQuery<T>(fn: () => Promise<T>, deps: DependencyList): QueryState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean }>({
    data: undefined,
    error: null,
    loading: true,
  });
  const [tick, setTick] = useState(0);
  const version = useDataVersion();
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let cancelled = false;
    setState((s) => (s.loading ? s : { ...s, loading: true }));
    fnRef.current().then(
      (data) => {
        if (!cancelled) setState({ data, error: null, loading: false });
      },
      (error: Error) => {
        if (!cancelled) setState((s) => ({ data: s.data, error, loading: false }));
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** State that survives moving between screens (kept until the program is closed). */
export function useSessionState<T>(key: string, initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() =>
    readSession(`im:${key}`, typeof initial === 'function' ? (initial as () => T)() : initial),
  );
  useEffect(() => {
    try {
      sessionStorage.setItem(`im:${key}`, JSON.stringify(value));
    } catch {
      /* storage unavailable: keep in memory only */
    }
  }, [key, value]);
  return [value, setValue];
}

/** A tab stored in the address (?tab=...), so links can open a specific tab. */
export function useTab<T extends string>(defaultTab: T): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as T) || defaultTab;
  const setTab = useCallback(
    (next: T) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === defaultTab) p.delete('tab');
          else p.set('tab', next);
          p.delete('new');
          return p;
        },
        { replace: true },
      );
    },
    [defaultTab, setParams],
  );
  return [tab, setTab];
}

/** True when the address asks to open a "new ..." form (?new=1). Returns a function to clear it. */
export function useNewParam(): [boolean, () => void] {
  const [params, setParams] = useSearchParams();
  const isNew = params.get('new') === '1';
  const clear = useCallback(() => {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete('new');
        return p;
      },
      { replace: true },
    );
  }, [setParams]);
  return [isNew, clear];
}
