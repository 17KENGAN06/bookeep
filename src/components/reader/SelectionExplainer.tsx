import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { BookmarkCheck, BookmarkPlus, Languages, LoaderCircle, Lock, RotateCcw, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TRANSLATE_TO_STORAGE_KEY } from '@/config/storage';
import { supportedLanguages } from '@/i18n';
import { vocabActions, useVocab } from '@/hooks/useVocab';
import { VocabNotReadyError } from '@/services/vocab';
import { explainSelection, ExplainError, type ExplainErrorCode, type ExplainResult } from '@/services/explain';
import type { BookLanguage, CefrLevel, UiLanguage } from '@/types/book';
import { contextAround } from '@/utils/selectionContext';
import { cn } from '@/utils/cn';
import { normalizeAnswer } from '@/utils/vocabAnswer';

const MAX_SELECTION = 400;
const CARD_WIDTH = 360;
const GAP = 10;
const TOUCH_SETTLE_MS = 650;

type Picked = {
  text: string;
  context: string;
  rect: { top: number; bottom: number; left: number; right: number };
  /**
   * Parts of the first and last word a finger's selection left out. The selection itself is
   * not changed on touch (handles and menu stay the browser's), so these are painted to show
   * the whole words that are explained.
   */
  pad?: Range[];
};

type Answer =
  | { status: 'loading' }
  | { status: 'done'; result: ExplainResult }
  | { status: 'error'; code: ExplainErrorCode };

type Translation =
  | { status: 'loading'; lang: UiLanguage }
  | { status: 'done'; lang: UiLanguage; text: string }
  | { status: 'error'; lang: UiLanguage; code: ExplainErrorCode };

type SaveFailure = 'setup' | 'access' | 'other';

/** Why saving a word failed, in words the reader can act on. */
function saveFailure(error: unknown): SaveFailure {
  if (error instanceof VocabNotReadyError || vocabActions.loadStatus() === 'not_ready') return 'setup';
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code === '42501' || /row-level security|permission denied/i.test(message ?? '')) return 'access';
  return 'other';
}

type Saved =
  | { status: 'saving' }
  | { status: 'saved'; setId: string; setTitle: string; already: boolean; cardId: string | null }
  | { status: 'error'; reason?: SaveFailure };

type SelectionExplainerProps = {
  /** The reader stage; selections outside it are ignored. */
  stageRef: RefObject<HTMLElement | null>;
  /** Text of the page on screen, for the passage around the selection. */
  pageText: string;
  /** Changes when the page or zoom changes: anything open is closed. */
  resetKey: string;
  book: { id: string; language: BookLanguage; level: CefrLevel; title: string };
  /** Page on screen, saved with a word added to the vocabulary. */
  page?: number;
  /** Translation is part of the subscription; without it the card offers the plan instead. */
  canTranslate?: boolean;
};

const LANGUAGE_LABEL: Record<BookLanguage, string> = {
  en: 'Simple English',
};

/** The sentence of the passage that holds the words (for "fill the gap" practice). */
function sentenceWith(context: string, text: string) {
  const needle = text.toLowerCase();
  const sentences = context.split(/(?<=[.!?…])\s+/);
  return (sentences.find((sentence) => sentence.toLowerCase().includes(needle)) ?? context).trim();
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}'’-]/u;

/**
 * The selection grown to whole words, so half a word is never sent (or shown) on its own.
 * Only a mouse selection is changed to match; a finger's selection is left exactly as the
 * browser made it, and only the words read from it are whole.
 */
function wholeWords(range: Range) {
  let { startContainer, startOffset, endContainer, endOffset } = range;

  if (startContainer.nodeType === Node.TEXT_NODE) {
    const data = (startContainer as Text).data;
    // A selection that begins on a space or comma starts at the next word instead.
    while (startOffset < data.length && /\s/.test(data[startOffset])) startOffset += 1;
    while (startOffset > 0 && WORD_CHAR.test(data[startOffset - 1])) startOffset -= 1;
  }
  if (endContainer.nodeType === Node.TEXT_NODE) {
    const data = (endContainer as Text).data;
    while (endOffset > 0 && /\s/.test(data[endOffset - 1])) endOffset -= 1;
    while (endOffset < data.length && WORD_CHAR.test(data[endOffset])) endOffset += 1;
  }
  if (startContainer === endContainer && startOffset >= endOffset) return range;
  const words = document.createRange();
  words.setStart(startContainer, startOffset);
  words.setEnd(endContainer, endOffset);
  return words;
}

/**
 * The words of a range as one line of text. Range.toString() runs the text-layer pieces
 * together, so a phrase broken over two lines came out as "endof" + "line": a line change
 * (a <br> or a piece placed lower down) becomes a space, and a word hyphenated at the end
 * of a line is joined back.
 */
function rangeText(range: Range) {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) return range.toString().replace(/\s+/g, ' ').trim();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let out = '';
  let prev: DOMRect | null = null;
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    if (node.nodeName === 'BR') {
      if (out) out += '\n';
      continue;
    }
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const text = node as Text;
    let piece = text.data;
    if (text === range.endContainer) piece = piece.slice(0, range.endOffset);
    if (text === range.startContainer) piece = piece.slice(range.startOffset);
    if (!piece) continue;
    const box = text.parentElement?.getBoundingClientRect() ?? null;
    if (prev && box && out && box.height > 0 && box.top > prev.top + prev.height * 0.6) out += '\n';
    out += piece;
    if (box && box.height > 0) prev = box;
  }
  return out
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What the whole-word range adds before and after the selection (empty parts left out). */
function padRanges(selected: Range, words: Range) {
  const pads: Range[] = [];
  if (words.compareBoundaryPoints(Range.START_TO_START, selected) < 0) {
    const before = document.createRange();
    before.setStart(words.startContainer, words.startOffset);
    before.setEnd(selected.startContainer, selected.startOffset);
    if (!before.collapsed && before.toString().trim()) pads.push(before);
  }
  if (words.compareBoundaryPoints(Range.END_TO_END, selected) > 0) {
    const after = document.createRange();
    after.setStart(selected.endContainer, selected.endOffset);
    after.setEnd(words.endContainer, words.endOffset);
    if (!after.collapsed && after.toString().trim()) pads.push(after);
  }
  return pads;
}

function readSelection(stage: HTMLElement | null, snap: boolean): Omit<Picked, 'context'> | null {
  const selection = window.getSelection();
  if (!stage || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  if (!stage.contains(selection.getRangeAt(0).commonAncestorContainer)) return null;

  const selected = selection.getRangeAt(0);
  const range = wholeWords(selected);
  let pad: Range[] | undefined;
  if (range !== selected) {
    if (snap) selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
    else pad = padRanges(selected, range);
  }

  const text = rangeText(range);
  if (!text || text.length > MAX_SELECTION || !/\p{L}/u.test(text)) return null;

  const box = range.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return null;
  return { text, rect: { top: box.top, bottom: box.bottom, left: box.left, right: box.right }, pad };
}

function readTargetChoice(): UiLanguage | null {
  try {
    const value = localStorage.getItem(TRANSLATE_TO_STORAGE_KEY);
    return supportedLanguages.some((item) => item.code === value) ? (value as UiLanguage) : null;
  } catch {
    return null;
  }
}

function saveTargetChoice(value: UiLanguage) {
  try {
    localStorage.setItem(TRANSLATE_TO_STORAGE_KEY, value);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
}

type View = { scale: number; left: number; top: number; width: number; height: number };

function readView(): View {
  const vv = window.visualViewport;
  if (!vv) return { scale: 1, left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  return { scale: vv.scale, left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height };
}

/**
 * The part of the page on screen (the visual viewport). A pinch zoom on a phone or tablet
 * magnifies position: fixed elements with the page and lets them drift off screen; the card
 * layer uses this to stay on screen at its normal size.
 */
function useVisualViewport() {
  const [view, setView] = useState<View>(readView);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setView(readView()));
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return view;
}

function isCoarsePointer() {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

export function SelectionExplainer({ stageRef, pageText, resetKey, book, page, canTranslate = true }: SelectionExplainerProps) {
  const { t, i18n } = useTranslation();
  const uiLanguage = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  // The site's language unless the reader picked another one; never the book's own.
  const [chosenTarget, setChosenTarget] = useState<UiLanguage | null>(readTargetChoice);
  const preferred = chosenTarget ?? uiLanguage;
  const target: UiLanguage | null = !canTranslate || preferred === book.language ? null : preferred;
  const targets = supportedLanguages.filter((item) => item.code !== book.language);
  // Translations already fetched, by language + selection + passage.
  const translations = useRef(new Map<string, string>());
  const [translation, setTranslation] = useState<Translation | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  // Loads the account's vocabulary while reading, so saving a word is quick.
  const vocab = useVocab();
  const [saved, setSaved] = useState<Saved | null>(null);
  const translateAbortRef = useRef<AbortController | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [open, setOpen] = useState<Picked | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [isSheet, setIsSheet] = useState(false);
  const view = useVisualViewport();
  const zoomed = view.scale > 1.01;
  // Zoomed in, the card layer covers exactly the screen, at the size of an unzoomed screen.
  const screen = zoomed
    ? { width: view.width * view.scale, height: view.height * view.scale }
    : { width: window.innerWidth, height: window.innerHeight };
  const toScreen = (rect: Picked['rect']): Picked['rect'] =>
    zoomed
      ? {
          top: (rect.top - view.top) * view.scale,
          bottom: (rect.bottom - view.top) * view.scale,
          left: (rect.left - view.left) * view.scale,
          right: (rect.right - view.left) * view.scale,
        }
      : rect;

  const targetRef = useRef(target);
  targetRef.current = target;
  const pageTextRef = useRef(pageText);
  pageTextRef.current = pageText;
  const openRef = useRef(open);
  openRef.current = open;
  const openItemRef = useRef<(item: Picked) => void>(() => {});

  const close = useCallback(() => {
    abortRef.current?.abort();
    translateAbortRef.current?.abort();
    setOpen(null);
    setAnswer(null);
    setTranslation(null);
    setShowTranslation(false);
    setSaved(null);
  }, []);

  // Close everything when the page turns or the zoom changes: the rects are stale.
  useEffect(() => {
    setPicked(null);
    close();
  }, [resetKey, close]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      translateAbortRef.current?.abort();
    },
    [],
  );

  // Show the "Explain" chip once the selection settles. While the mouse button is held the
  // reader is still choosing, so nothing snaps yet. A finger's selection is never touched:
  // it stays the browser's own, handles and menu included, and the chip waits below it.
  useEffect(() => {
    let timer = 0;
    let mouseDown = false;
    let lastPointer = '';
    const settle = () => {
      window.clearTimeout(timer);
      if (mouseDown) {
        setPicked(null);
        return;
      }
      // No pointer seen yet (some phones send none for a long press): go by the screen.
      const byTouch = lastPointer === 'touch' || lastPointer === 'pen' || (!lastPointer && isCoarsePointer());
      timer = window.setTimeout(
        () => {
          const next = readSelection(stageRef.current, !byTouch);
          setPicked(next ? { ...next, context: '' } : null);
        },
        // Waits a little longer on touch, while the reader may still drag the handles.
        byTouch ? TOUCH_SETTLE_MS : 220,
      );
    };
    const onDown = (event: PointerEvent) => {
      lastPointer = event.pointerType;
      if (event.pointerType === 'mouse' && event.button === 0) mouseDown = true;
    };
    const onUp = () => {
      if (!mouseDown) return;
      mouseDown = false;
      settle();
    };
    document.addEventListener('selectionchange', settle);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('pointerup', onUp);
    window.addEventListener('blur', onUp);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', settle);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerup', onUp);
      window.removeEventListener('blur', onUp);
    };
  }, [stageRef]);

  // Scrolling moves the selection: the chip moves with it. Phones scroll and resize on their
  // own while a finger selects (the browser's bars slide in and out), so hiding the chip
  // there meant it never showed at all.
  const pickedShown = picked != null;
  useEffect(() => {
    if (!pickedShown) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
        const box = selection.getRangeAt(0).getBoundingClientRect();
        if (box.width === 0 && box.height === 0) return;
        setPicked((current) =>
          current ? { ...current, rect: { top: box.top, bottom: box.bottom, left: box.left, right: box.right } } : current,
        );
      });
    };
    window.addEventListener('scroll', follow, { passive: true, capture: true });
    window.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
    };
  }, [pickedShown]);

  const translationKey = (lang: UiLanguage, item: Picked) => JSON.stringify([lang, item.text, item.context]);

  const request = useCallback(
    (item: Picked, to: UiLanguage | null, signal: AbortSignal) =>
      explainSelection(
        {
          selection: item.text,
          context: item.context,
          language: book.language,
          target: to,
          level: book.level,
          title: book.title,
        },
        signal,
      ),
    [book.language, book.level, book.title],
  );

  // One call brings the explanation and, in the background, the translation for later.
  const ask = useCallback(
    (item: Picked, to: UiLanguage | null) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setAnswer({ status: 'loading' });
      request(item, to, controller.signal)
        .then((result) => {
          if (to && result.translation) translations.current.set(translationKey(to, item), result.translation);
          if (!controller.signal.aborted) setAnswer({ status: 'done', result });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setAnswer({ status: 'error', code: error instanceof ExplainError ? error.code : 'failed' });
        });
    },
    [request],
  );

  const translate = useCallback(
    (item: Picked, lang: UiLanguage) => {
      translateAbortRef.current?.abort();
      const known = translations.current.get(translationKey(lang, item));
      if (known) {
        setTranslation({ status: 'done', lang, text: known });
        return;
      }
      const controller = new AbortController();
      translateAbortRef.current = controller;
      setTranslation({ status: 'loading', lang });
      request(item, lang, controller.signal)
        .then((result) => {
          if (result.translation) translations.current.set(translationKey(lang, item), result.translation);
          if (!controller.signal.aborted) setTranslation({ status: 'done', lang, text: result.translation });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setTranslation({ status: 'error', lang, code: error instanceof ExplainError ? error.code : 'failed' });
        });
    },
    [request],
  );

  const openItem = (base: Picked) => {
    const item = { ...base, context: contextAround(pageTextRef.current, base.text) };
    setOpen(item);
    setPicked(null);
    setTranslation(null);
    setShowTranslation(false);
    setSaved(null);
    ask(item, targetRef.current);
  };
  openItemRef.current = openItem;

  const explain = () => {
    if (picked) openItem(picked);
  };

  const revealTranslation = () => {
    if (!open) return;
    setShowTranslation(true);
    if (target) translate(open, target);
  };

  // The word goes into this book's set with its translation (fetched now if not yet shown),
  // the short explanation and the sentence it came from.
  const addToVocabulary = async () => {
    if (!open || answer?.status !== 'done' || saved?.status === 'saving') return;
    const item = open;
    const result = answer.result;
    setSaved({ status: 'saving' });
    try {
      let definition = '';
      let definitionLang: string | null = null;
      const lang = translation?.status === 'done' && translation.text ? translation.lang : target;
      if (lang && canTranslate && !result.translationLocked) {
        let text = translations.current.get(translationKey(lang, item)) ?? '';
        if (!text) {
          text = await request(item, lang, new AbortController().signal)
            .then((fetched) => fetched.translation)
            .catch(() => '');
          if (text) translations.current.set(translationKey(lang, item), text);
        }
        if (text) {
          definition = text;
          definitionLang = lang;
        }
      }
      await vocabActions.ensureLoaded();
      const set = await vocabActions.targetSet({ id: book.id, title: book.title });
      const key = normalizeAnswer(item.text);
      const existing = vocabActions.currentCards().find((card) => card.set_id === set.id && normalizeAnswer(card.term) === key);
      let cardId = existing?.id ?? null;
      if (!existing) {
        const [created] = await vocabActions.addCards(set.id, [
          {
            term: item.text,
            definition: definition || result.explanation,
            explanation: result.explanation,
            example: result.example ?? '',
            context: sentenceWith(item.context, item.text),
            definition_lang: definitionLang ?? book.language,
            book_id: book.id,
            page: page ?? null,
          },
        ]);
        cardId = created?.id ?? null;
      }
      if (openRef.current?.text === item.text) {
        setSaved({ status: 'saved', setId: set.id, setTitle: set.title, already: Boolean(existing), cardId });
      }
    } catch (error) {
      console.error('[vocab] add failed', error);
      if (openRef.current?.text === item.text) setSaved({ status: 'error', reason: saveFailure(error) });
    }
  };

  // Another set for the word just saved; later words from this book go there too.
  const moveSaved = async (target: string) => {
    if (saved?.status !== 'saved' || !saved.cardId || !target || target === saved.setId) return;
    try {
      let set = vocab.sets.find((item) => item.id === target);
      if (target === '__new') {
        const name = new Intl.DateTimeFormat(uiLanguage, { day: 'numeric', month: 'long' }).format(new Date());
        set = await vocabActions.createSet(name);
      }
      if (!set) return;
      await vocabActions.moveCards([saved.cardId], set.id);
      vocabActions.rememberTarget(book.id, set.id);
      setSaved({ ...saved, setId: set.id, setTitle: set.title });
    } catch {
      setSaved({ status: 'error' });
    }
  };

  const changeTarget = (code: UiLanguage) => {
    saveTargetChoice(code);
    setChosenTarget(code);
    if (open) translate(open, code);
  };

  // Escape or a tap outside the card closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onDown = (event: PointerEvent) => {
      if (cardRef.current && event.target instanceof Node && cardRef.current.contains(event.target)) return;
      close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, close]);

  // Desktop: a popover beside the selection. Narrow screens: a sheet above the bottom bar.
  useLayoutEffect(() => {
    if (!open) {
      setCardPos(null);
      return;
    }
    // Zoomed in, the words move under the finger: the sheet at the bottom stays put.
    const sheet = zoomed || window.innerWidth < 640;
    setIsSheet(sheet);
    if (sheet) {
      setCardPos(null);
      return;
    }
    const card = cardRef.current;
    const rect = open.rect;
    // The card grows when the translation or the vocabulary row opens, so it is placed again on
    // every change of its content. It never runs past the screen: below the words if it fits,
    // else above them, else on the roomier side with its own scroll.
    const place = () => {
      const height = card ? card.scrollHeight + card.offsetHeight - card.clientHeight : 220;
      const width = Math.min(CARD_WIDTH, window.innerWidth - 32);
      const center = (rect.left + rect.right) / 2;
      const left = Math.min(Math.max(16, center - width / 2), window.innerWidth - width - 16);
      const bottomEdge = window.innerHeight - 16;
      const below = rect.bottom + GAP;
      const roomBelow = bottomEdge - below;
      const roomAbove = rect.top - GAP - 16;
      let top: number;
      let maxHeight: number;
      if (height <= roomBelow) {
        top = below;
        maxHeight = roomBelow;
      } else if (height <= roomAbove) {
        top = rect.top - GAP - height;
        maxHeight = roomAbove;
      } else if (Math.max(roomBelow, roomAbove) >= 200) {
        top = roomBelow >= roomAbove ? below : 16;
        maxHeight = Math.max(roomBelow, roomAbove);
      } else {
        top = Math.max(16, bottomEdge - height);
        maxHeight = bottomEdge - top;
      }
      setCardPos((current) =>
        current?.top === top && current.left === left && current.maxHeight === maxHeight
          ? current
          : { top, left, maxHeight },
      );
    };
    place();
    if (!card) return;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    resize?.observe(card);
    for (const child of Array.from(card.children)) resize?.observe(child);
    const mutations = new MutationObserver(() => {
      for (const child of Array.from(card.children)) resize?.observe(child);
      place();
    });
    mutations.observe(card, { childList: true, subtree: true, characterData: true });
    card.addEventListener('transitionend', place);
    window.addEventListener('resize', place);
    return () => {
      resize?.disconnect();
      mutations.disconnect();
      card.removeEventListener('transitionend', place);
      window.removeEventListener('resize', place);
    };
  }, [open, answer, zoomed]);

  // The left-out ends of a finger's selection, painted like the selection. The rects are read
  // on each render; scrolling re-renders through the chip's follow effect or the tick below.
  const padSource = picked?.pad ?? open?.pad;
  const [, setPadTick] = useState(0);
  useEffect(() => {
    if (!padSource?.length) return;
    const bump = () => setPadTick((value) => value + 1);
    window.addEventListener('scroll', bump, { passive: true, capture: true });
    window.addEventListener('resize', bump);
    return () => {
      window.removeEventListener('scroll', bump, { capture: true });
      window.removeEventListener('resize', bump);
    };
  }, [padSource]);
  const padRects = (padSource ?? []).flatMap((range) =>
    Array.from(range.getClientRects())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => toScreen({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })),
  );

  // No second chip for the words the open card already explains.
  const showChip = Boolean(picked) && picked?.text !== open?.text;
  // Touch screens: the system's own selection menu (copy, translate…) sits right next to the
  // words, above or below them, so the chip docks at the bottom of the screen instead.
  const docked = showChip && isCoarsePointer();
  const chip = showChip && !docked && picked ? chipPosition(toScreen(picked.rect), screen) : null;

  return (
    <div
      className="explain-layer"
      style={
        zoomed
          ? {
              width: screen.width,
              height: screen.height,
              transform: `translate(${view.left}px, ${view.top}px) scale(${1 / view.scale})`,
            }
          : undefined
      }
      data-zoomed={zoomed || undefined}
    >
      {padRects.map((rect, i) => (
        <span
          key={i}
          className="explain-pad"
          aria-hidden
          style={{ top: rect.top, left: rect.left, width: rect.right - rect.left, height: rect.bottom - rect.top }}
        />
      ))}
      {picked && chip ? (
        <button
          type="button"
          className="explain-chip"
          style={{ top: chip.top, left: chip.left }}
          // Keeps the selection alive on desktop: a mousedown on a button would clear it.
          onPointerDown={(event) => event.preventDefault()}
          onClick={explain}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {t('reader.explain.action')}
        </button>
      ) : null}
      {picked && docked ? (
        <div className="explain-dock">
          <button
            type="button"
            className="explain-dock-btn"
            onPointerDown={(event) => event.preventDefault()}
            onClick={explain}
          >
            <span className="explain-dock-icon" aria-hidden>
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="explain-dock-label">{t('reader.explain.action')}</span>
            <span className="explain-dock-quote" lang={book.language}>
              {picked.text.replace(/\s+/g, ' ')}
            </span>
          </button>
        </div>
      ) : null}

      {open ? (
        <div
          ref={cardRef}
          role="dialog"
          aria-modal="false"
          aria-label={t('reader.explain.title')}
          className={cn('explain-card', isSheet ? 'explain-card--sheet' : 'explain-card--pop')}
          style={!isSheet && cardPos ? { top: cardPos.top, left: cardPos.left, maxHeight: cardPos.maxHeight } : undefined}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="explain-eyebrow">
                {LANGUAGE_LABEL[book.language]}
                {answer?.status === 'done' && answer.result.level && answer.result.explanationLevel ? (
                  // Low to high: the level the explanation is written at, then the words' own level.
                  <span className="ml-1.5 opacity-70" title={`${answer.result.explanationLevel} ← ${answer.result.level}`}>
                    · {answer.result.explanationLevel} ← {answer.result.level}
                  </span>
                ) : null}
              </p>
              <p className="explain-phrase" lang={book.language}>
                {open.text}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm -mt-1 -mr-1"
              onClick={close}
              aria-label={t('reader.explain.close')}
              title={t('reader.explain.close')}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div aria-live="polite" className="mt-2">
            {answer?.status === 'loading' ? (
              <div className="space-y-2 pt-1" aria-busy="true">
                <p className="sr-only">{t('reader.explain.loading')}</p>
                <span className="explain-line w-[88%]" />
                <span className="explain-line w-[60%]" />
              </div>
            ) : null}

            {answer?.status === 'done' ? (
              <p className="explain-text" lang={book.language}>
                {answer.result.explanation || answer.result.translation}
              </p>
            ) : null}

            {answer?.status === 'error' ? (
              <div className="space-y-3 pt-1">
                <p className="text-sm text-muted">{t(`reader.explain.errors.${answer.code}`)}</p>
                {answer.code === 'daily_limit' && !canTranslate ? (
                  <Link to="/subscribe" className="btn btn-secondary !min-h-9 !px-3.5 text-sm" onClick={close}>
                    {t('subscribe.cta')}
                  </Link>
                ) : null}
                {answer.code !== 'not_configured' && answer.code !== 'daily_limit' ? (
                  <button
                    type="button"
                    className="btn btn-secondary !min-h-9 !px-3.5 text-sm"
                    onClick={() => ask(open, target)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                    {t('reader.explain.retry')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {answer?.status === 'done' ? (
            <div className="mt-3 flex flex-wrap items-center gap-2" aria-live="polite">
              {!canTranslate ? (
                <Link to="/subscribe" className="explain-reveal" onClick={close}>
                  <Lock className="h-3.5 w-3.5" aria-hidden />
                  {t('vocab.reader.locked')}
                </Link>
              ) : saved?.status === 'saved' ? (
                <>
                  <Link to={`/vocabulary/sets/${saved.setId}`} className="explain-reveal explain-saved" onClick={close}>
                    <BookmarkCheck className="h-3.5 w-3.5" aria-hidden />
                    {saved.already ? t('vocab.reader.already') : t('vocab.reader.saved')}
                  </Link>
                  {saved.cardId ? (
                    <select
                      className="explain-set-select"
                      value={saved.setId}
                      onChange={(event) => void moveSaved(event.target.value)}
                      aria-label={t('vocab.reader.chooseSet')}
                      title={t('vocab.reader.chooseSet')}
                    >
                      {vocab.sets.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                      <option value="__new">{t('vocab.select.newSet')}</option>
                    </select>
                  ) : (
                    <span className="max-w-[9rem] truncate text-xs text-muted">{saved.setTitle}</span>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="explain-reveal"
                  onClick={() => void addToVocabulary()}
                  disabled={saved?.status === 'saving'}
                >
                  {saved?.status === 'saving' ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {saved?.status === 'error' ? t('vocab.reader.retry') : t('vocab.reader.add')}
                </button>
              )}
            </div>
          ) : null}
          {saved?.status === 'error' && saved.reason ? (
            <p className="mt-1.5 text-xs leading-snug text-muted" role="status">
              {t(`vocab.reader.failed.${saved.reason}`)}
            </p>
          ) : null}

          {answer?.status === 'done' && (!canTranslate || answer.result.translationLocked) ? (
            <Link to="/subscribe" className="explain-reveal mt-2" onClick={close}>
              <Lock className="h-3.5 w-3.5" aria-hidden />
              {t('reader.explain.translationLocked')}
            </Link>
          ) : null}

          {answer?.status === 'done' && canTranslate && !answer.result.translationLocked && !showTranslation ? (
            <button type="button" className="explain-reveal mt-2" onClick={revealTranslation}>
              <Languages className="h-3.5 w-3.5" aria-hidden />
              {t('reader.explain.showTranslation')}
            </button>
          ) : null}

          {answer?.status === 'done' && showTranslation ? (
            <div className="mt-3">
              <div className="hairline mb-3" aria-hidden />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="explain-eyebrow">{t('reader.explain.translation')}</p>
                <div className="explain-langs" role="radiogroup" aria-label={t('reader.explain.translateTo')}>
                  {targets.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      role="radio"
                      aria-checked={translation?.lang === item.code}
                      className={cn('explain-lang', translation?.lang === item.code && 'is-active')}
                      onClick={() => changeTarget(item.code)}
                    >
                      {item.short}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-2" aria-live="polite">
                {!translation ? <p className="text-sm text-faint">{t('reader.explain.sameLanguage')}</p> : null}
                {translation?.status === 'loading' ? <span className="explain-line mt-1 h-4 w-[55%]" /> : null}
                {translation?.status === 'done' ? (
                  translation.text ? (
                    <p className="explain-translation" lang={translation.lang}>
                      {translation.text}
                    </p>
                  ) : (
                    <p className="text-sm text-faint">{t('reader.explain.noTranslation')}</p>
                  )
                ) : null}
                {translation?.status === 'error' ? (
                  <p className="text-sm text-muted">{t(`reader.explain.errors.${translation.code}`)}</p>
                ) : null}
              </div>
            </div>
          ) : null}

          {answer?.status === 'done' ? (
            <p className="mt-3 text-[0.6875rem] leading-snug text-faint">{t('reader.explain.disclaimer')}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Above the selection with a mouse; below it on touch, where the system menu sits above. */
function chipPosition(rect: Picked['rect'], screen: { width: number; height: number }) {
  const chipHeight = 36;
  const chipWidth = 132;
  const center = (rect.left + rect.right) / 2;
  const left = Math.min(Math.max(12, center - chipWidth / 2), screen.width - chipWidth - 12);
  // Phones keep the page buttons in a bar at the bottom: the chip stays above it.
  const floor = screen.height - chipHeight - (screen.width < 768 ? 104 : 12);
  const roomBelow = rect.bottom + GAP <= floor;
  const preferBelow = (isCoarsePointer() && roomBelow) || rect.top - chipHeight - GAP < 72;
  const top = preferBelow ? Math.min(rect.bottom + GAP, floor) : rect.top - chipHeight - GAP;
  return { top: Math.max(12, top), left };
}
