import { useEffect, useState } from 'react';

// A complete local preview takes eight seconds, whatever the estimated run time.
export function usePlayback(duration: number, active = true) {
  const [position, setPosition] = useState<number | null>(null);
  const [start, setStart] = useState<{ at: number; offset: number } | null>(null);
  const time = Math.min(position ?? duration, duration);

  function seek(to: number | null) {
    setStart(null);
    setPosition(to);
  }

  function toggle() {
    if (start) return setStart(null);
    if (!active || !duration) return;
    const offset = time >= duration ? 0 : time;
    setPosition(offset);
    setStart({ at: performance.now(), offset });
  }

  useEffect(() => {
    if (!active) {
      seek(null);
      return;
    }
    if (!start) return;
    const timer = window.setInterval(() => {
      const next = start.offset + ((performance.now() - start.at) / 8000) * duration;
      if (next >= duration) seek(null);
      else setPosition(next);
    }, 50);
    return () => window.clearInterval(timer);
  }, [active, start, duration]);

  return { time, playing: !!start, seek, toggle };
}
