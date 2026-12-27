import { useCallback, useLayoutEffect, useRef } from 'react';

/** A callback that never changes identity but always runs the latest version. */
export function useEvent<A extends any[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
