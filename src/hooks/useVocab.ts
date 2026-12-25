import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { fetchPublishedBooks } from '@/services/books';
import { VocabNotReadyError, vocabBackend } from '@/services/vocab';
import type { NewVocabCard, VocabCard, VocabFolder, VocabSet, VocabSetLink } from '@/types/vocab';
import { schedule, type Grade } from '@/utils/srs';
import { rememberBookLanguages, rememberCardLanguages } from '@/utils/vocabLanguage';

/**
 * One shared copy of the account's vocabulary for the reader and the vocabulary pages.
 * Changes show at once and are written in the background; a failed write reloads from the server.
 */

export type VocabStatus = 'idle' | 'loading' | 'ready' | 'not_ready' | 'error';

type State = {
  owner: string | null;
  status: VocabStatus;
  folders: VocabFolder[];
  sets: VocabSet[];
  cards: VocabCard[];
  links: VocabSetLink[];
  linksReady: boolean;
};

const EMPTY = { folders: [], sets: [], cards: [], links: [], linksReady: true };
let state: State = { owner: null, status: 'idle', ...EMPTY };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function setState(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load(owner: string, force = false) {
  if (!force && state.owner === owner && (state.status === 'ready' || loading)) return loading ?? undefined;
  setState({ owner, status: 'loading', ...(state.owner !== owner ? EMPTY : {}) });
  loading = vocabBackend()
    .load()
    .then(async ({ folders, sets, cards, links, linksReady }) => {
      // Which language each saved word is in (English or Finnish book), for read-aloud.
      await fetchPublishedBooks()
        .then(rememberBookLanguages)
        .catch(() => undefined);
      rememberCardLanguages(cards);
      if (state.owner === owner) setState({ status: 'ready', folders, sets, cards, links, linksReady });
    })
    .catch((error: unknown) => {
      if (state.owner === owner) setState({ status: error instanceof VocabNotReadyError ? 'not_ready' : 'error' });
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

function resync() {
  if (state.owner) void load(state.owner, true);
}

const TARGETS_KEY = 'bookeep_vocab_targets';

function readTargets(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TARGETS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function touchSet(setId: string) {
  const now = new Date().toISOString();
  return state.sets.map((set) => (set.id === setId ? { ...set, updated_at: now } : set));
}

export const vocabActions = {
  loadStatus() {
    return state.status;
  },

  reload: () => resync(),

  /** Cards as stored right now (not as of the last render). */
  currentCards: () => state.cards,

  async ensureLoaded() {
    if (state.owner) await load(state.owner);
    return state.status;
  },

  async createFolder(title: string) {
    const folder = await vocabBackend().createFolder(title.trim().slice(0, 120) || '—');
    setState({ folders: [...state.folders, folder].sort((a, b) => a.title.localeCompare(b.title)) });
    return folder;
  },

  async renameFolder(id: string, title: string) {
    setState({ folders: state.folders.map((folder) => (folder.id === id ? { ...folder, title } : folder)) });
    await vocabBackend().updateFolder(id, title).catch((error) => {
      resync();
      throw error;
    });
  },

  /** The folder goes; its sets stay, outside any folder. */
  async deleteFolder(id: string) {
    setState({
      folders: state.folders.filter((folder) => folder.id !== id),
      sets: state.sets.map((set) => (set.folder_id === id ? { ...set, folder_id: null } : set)),
    });
    await vocabBackend().deleteFolder(id).catch((error) => {
      resync();
      throw error;
    });
  },

  async createSet(title: string, description = '', bookId: string | null = null, folderId: string | null = null) {
    const set = await vocabBackend().createSet({
      title: title.trim().slice(0, 120) || '—',
      description,
      book_id: bookId,
      folder_id: folderId,
    });
    setState({ sets: [set, ...state.sets] });
    return set;
  },

  async updateSet(id: string, patch: Partial<Pick<VocabSet, 'title' | 'description' | 'folder_id'>>) {
    setState({ sets: state.sets.map((set) => (set.id === id ? { ...set, ...patch } : set)) });
    await vocabBackend().updateSet(id, patch).catch((error) => {
      resync();
      throw error;
    });
  },

  async deleteSet(id: string) {
    const cards = state.cards.filter((card) => card.set_id !== id);
    const left = new Set(cards.map((card) => card.id));
    setState({
      sets: state.sets.filter((set) => set.id !== id),
      cards,
      links: state.links.filter((link) => link.set_id !== id && left.has(link.card_id)),
    });
    await vocabBackend().deleteSet(id).catch((error) => {
      resync();
      throw error;
    });
  },

  async addCards(setId: string, cards: NewVocabCard[]) {
    const clean = cards.filter((card) => card.term.trim());
    if (!clean.length) return [];
    const created = await vocabBackend().createCards(setId, clean);
    rememberCardLanguages(created);
    setState({ cards: [...state.cards, ...created], sets: touchSet(setId) });
    return created;
  },

  async updateCard(id: string, patch: Partial<Omit<VocabCard, 'id' | 'created_at'>>) {
    setState({ cards: state.cards.map((card) => (card.id === id ? { ...card, ...patch } : card)) });
    await vocabBackend().updateCard(id, patch).catch((error) => {
      resync();
      throw error;
    });
  },

  async moveCards(ids: string[], setId: string) {
    const move = new Set(ids);
    const linked = state.links.filter((link) => link.set_id === setId && move.has(link.card_id)).map((link) => link.card_id);
    setState({
      cards: state.cards.map((card) => (move.has(card.id) ? { ...card, set_id: setId } : card)),
      links: state.links.filter((link) => !(link.set_id === setId && move.has(link.card_id))),
      sets: touchSet(setId),
    });
    const backend = vocabBackend();
    await Promise.all([backend.moveCards(ids, setId), linked.length ? backend.removeLinks(setId, linked) : null]).catch((error) => {
      resync();
      throw error;
    });
  },

  async deleteCards(ids: string[]) {
    const drop = new Set(ids);
    setState({ cards: state.cards.filter((card) => !drop.has(card.id)), links: state.links.filter((link) => !drop.has(link.card_id)) });
    await vocabBackend().deleteCards(ids).catch((error) => {
      resync();
      throw error;
    });
  },

  /** Review answer: the word moves along 3 → 7 → 30 days (or back). */
  review(card: VocabCard, grade: Grade) {
    const next = schedule(card, grade);
    void vocabActions.updateCard(card.id, next).catch(() => undefined);
    return { ...card, ...next };
  },

  /**
   * Adds words to one more set. They keep their own set and their date, and stay one word:
   * the same review steps wherever they are shown.
   */
  async addToSet(cardIds: string[], setId: string) {
    const own = new Set(state.cards.filter((card) => card.set_id === setId).map((card) => card.id));
    const have = new Set(state.links.filter((link) => link.set_id === setId).map((link) => link.card_id));
    const add = [...new Set(cardIds)].filter((id) => !own.has(id) && !have.has(id));
    if (!add.length) return 0;
    setState({ links: [...state.links, ...add.map((card_id) => ({ set_id: setId, card_id }))], sets: touchSet(setId) });
    await vocabBackend().addLinks(setId, add).catch((error) => {
      resync();
      throw error;
    });
    return add.length;
  },

  /** Takes words out of a set they were added to; the words themselves stay. */
  async removeFromSet(cardIds: string[], setId: string) {
    const drop = new Set(cardIds);
    setState({ links: state.links.filter((link) => !(link.set_id === setId && drop.has(link.card_id))) });
    await vocabBackend().removeLinks(setId, cardIds).catch((error) => {
      resync();
      throw error;
    });
  },

  /**
   * Where a word saved while reading this book goes: the set the reader last chose for it,
   * or else the book's own set.
   */
  async targetSet(book: { id: string; title: string }) {
    const chosen = readTargets()[book.id];
    const set = chosen ? state.sets.find((item) => item.id === chosen) : undefined;
    return set ?? vocabActions.bookSet(book);
  },

  rememberTarget(bookId: string, setId: string) {
    const targets = readTargets();
    targets[bookId] = setId;
    try {
      localStorage.setItem(TARGETS_KEY, JSON.stringify(targets));
    } catch {
      // Private mode: the choice lasts for this card only.
    }
  },

  /** The set for words saved while reading this book, made on first use. */
  async bookSet(book: { id: string; title: string }) {
    const existing = state.sets.find((set) => set.book_id === book.id);
    if (existing) return existing;
    try {
      return await vocabActions.createSet(book.title, '', book.id);
    } catch (error) {
      // Made meanwhile in another tab (unique per book): load it.
      resync();
      await loading;
      const made = state.sets.find((set) => set.book_id === book.id);
      if (made) return made;
      throw error;
    }
  },
};

/** Words in these sets: their own words and words added to them, each once. */
export function cardsInSets(
  vocab: { cards: VocabCard[]; links: VocabSetLink[] },
  setIds: Iterable<string>,
): VocabCard[] {
  const ids = new Set(setIds);
  const linked = new Set(vocab.links.filter((link) => ids.has(link.set_id)).map((link) => link.card_id));
  return vocab.cards.filter((card) => ids.has(card.set_id) || linked.has(card.id));
}

/** Every set a word is in: its own first, then the ones it was added to. */
export function setsOfCard(vocab: { links: VocabSetLink[] }, card: VocabCard): string[] {
  return [card.set_id, ...vocab.links.filter((link) => link.card_id === card.id && link.set_id !== card.set_id).map((link) => link.set_id)];
}

/** The vocabulary of the signed-in account (or of this browser in a local preview). */
export function useVocab() {
  const { user, isConfigured, isLoading } = useAuth();
  const owner = isConfigured ? (user?.id ?? null) : 'local';
  const snapshot = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    if (isLoading) return;
    if (!owner) {
      if (state.owner) setState({ owner: null, status: 'idle', ...EMPTY });
      return;
    }
    void load(owner);
  }, [owner, isLoading]);

  const mine = snapshot.owner === owner;
  return {
    status: mine ? snapshot.status : ('loading' as VocabStatus),
    folders: mine ? snapshot.folders : [],
    sets: mine ? snapshot.sets : [],
    cards: mine ? snapshot.cards : [],
    links: mine ? snapshot.links : [],
    linksReady: mine ? snapshot.linksReady : true,
    signedIn: Boolean(owner),
    authLoading: isLoading,
    ...vocabActions,
  };
}
