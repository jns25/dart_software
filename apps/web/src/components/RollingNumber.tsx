import { useEffect, useRef, useState } from 'react';

interface RollingNumberProps {
  value: number;
  /** Length of the count in milliseconds. */
  duration?: number;
}

/** A number that counts to its new value instead of jumping; shows the value at once on first render. */
export function RollingNumber({ value, duration = 320 }: RollingNumberProps) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    const start = current.current;
    if (start === value) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      current.current = value;
      setShown(value);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      current.current = Math.round(start + (value - start) * eased);
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A hidden tab pauses animation frames: make sure the final value is shown regardless.
    const done = window.setTimeout(() => {
      current.current = value;
      setShown(value);
    }, duration + 60);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
    };
  }, [value, duration]);

  return <>{shown}</>;
}
