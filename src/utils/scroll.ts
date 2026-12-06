import type Lenis from 'lenis';

/** The active smooth-scroll engine, if one is running on this page (desktop, motion allowed). */
let lenis: Lenis | null = null;

export function setSmoothScroller(instance: Lenis | null) {
  lenis = instance;
}

/**
 * Jump to a vertical position at once, with no glide. Used on route changes.
 *
 * Two steps, because either alone can miss:
 * - Lenis keeps its own idea of where the page is. Its immediate scrollTo cancels a glide that is
 *   still running (otherwise the glide carries on into the next page), but it does nothing when it
 *   believes it is already at the target, and that belief can be stale.
 * - The native jump then moves the page for real. 'instant' overrides the html scroll-smooth rule
 *   that applies on routes without Lenis (reader, admin). Lenis picks the new position up from the
 *   native scroll event.
 */
export function jumpToScroll(top: number) {
  if (lenis) lenis.scrollTo(top, { immediate: true, force: true });
  window.scrollTo({ top, left: 0, behavior: 'instant' });
}

export function scrollToPageTop(behavior: ScrollBehavior = 'smooth') {
  if (behavior !== 'smooth') {
    jumpToScroll(0);
    return;
  }
  if (lenis) {
    lenis.scrollTo(0, { force: true });
    return;
  }
  window.scrollTo({ top: 0, left: 0, behavior });
}
