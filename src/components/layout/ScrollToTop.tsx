import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { jumpToScroll } from '@/utils/scroll';

const STORAGE_KEY = 'bookeep_scroll_positions';
const MAX_ENTRIES = 50;
/** How long a Back/Forward restore waits for the page to grow tall enough (data still loading). */
const RESTORE_WINDOW_MS = 1500;

function readPositions(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function writePositions(positions: Record<string, number>) {
  try {
    const entries = Object.entries(positions);
    const trimmed = entries.length > MAX_ENTRIES ? Object.fromEntries(entries.slice(-MAX_ENTRIES)) : positions;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Private mode or full storage: Back simply opens at the top.
  }
}

/**
 * Scroll handling between routes:
 * - a new page (link, redirect) opens at the very top;
 * - Back/Forward returns to where the reader left that page;
 * - a change of only the query string (filters, ?lang=) keeps the position.
 */
export function ScrollToTop() {
  const location = useLocation();
  const navigationType = useNavigationType();
  // Kept in sessionStorage too, so a reload or a return from another site still lands in place.
  const [savedPositions] = useState(readPositions);
  const positions = useRef(savedPositions);
  const currentKey = useRef(location.key);
  const lastPathname = useRef<string | null>(null);

  // The browser's own restoration would fight ours on Back/Forward.
  useEffect(() => {
    if (!('scrollRestoration' in window.history)) return;
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  // Remember the position of the entry on screen, so Back can return to it.
  useEffect(() => {
    // Scroll events arrive once per frame, so also take a reading right before a navigation can start:
    // a click (capture phase, before the router handles it) and a Back/Forward (popstate fires before
    // the router re-renders, while the old page is still on screen).
    const save = () => {
      positions.current[currentKey.current] = Math.round(window.scrollY);
    };
    const persist = () => writePositions(positions.current);
    window.addEventListener('scroll', save, { passive: true });
    document.addEventListener('click', save, true);
    window.addEventListener('popstate', save);
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('scroll', save);
      document.removeEventListener('click', save, true);
      window.removeEventListener('popstate', save);
      window.removeEventListener('pagehide', persist);
    };
  }, []);

  // Layout effect: move before the new page is painted, so the old position never flashes.
  useLayoutEffect(() => {
    const previousPathname = lastPathname.current;
    lastPathname.current = location.pathname;
    currentKey.current = location.key;

    if (navigationType === 'POP') {
      const saved = positions.current[location.key];
      if (saved === undefined) {
        // First load, or an entry from before this tab's history was tracked.
        if (previousPathname !== null) jumpToScroll(0);
        return;
      }
      return restore(saved);
    }

    if (previousPathname === location.pathname) return;
    writePositions(positions.current);

    const anchor = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    if (anchor) anchor.scrollIntoView({ block: 'start', behavior: 'instant' });
    else jumpToScroll(0);
    // location.key changes with every navigation, so this runs once per history entry.
  }, [location.key, location.pathname, location.hash, navigationType]);

  return null;
}

/**
 * Back/Forward: the page may still be loading its data and be too short to reach the old position.
 * Keep trying until it fits, the window runs out, or the reader scrolls on their own.
 */
function restore(top: number) {
  jumpToScroll(top);
  if (Math.abs(window.scrollY - top) < 2) return;

  const started = performance.now();
  let frame = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('wheel', stop);
    window.removeEventListener('touchstart', stop);
    window.removeEventListener('keydown', stop);
  };
  const tick = () => {
    if (stopped) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll >= top - 1) {
      jumpToScroll(top);
      stop();
      return;
    }
    if (performance.now() - started > RESTORE_WINDOW_MS) {
      stop();
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  window.addEventListener('wheel', stop, { passive: true });
  window.addEventListener('touchstart', stop, { passive: true });
  window.addEventListener('keydown', stop);
  frame = requestAnimationFrame(tick);
  return stop;
}
