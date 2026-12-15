import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { fetchPublishedBooks } from '@/services/books';
import { VocabNotReadyError, vocabBackend } from '@/services/vocab';
import type { NewVocabCard, VocabCard, VocabFolder, VocabSet } from '@/types/vocab';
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
};

let state: State = { owner: null, status: 'idle', folders: [], sets: [], cards: [] };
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
  setState({ owner, status: 'loading', ...(state.owner !== owner ? { folders: [], sets: [], cards: [] } : {}) });
  loading = vocabBackend()
    .load()
    .then(async ({ folders, sets, cards }) => {
      // Which language each saved word is in (English or Finnish book), for read-aloud.
      await fetchPublishedBooks()
        .then(rememberBookLanguages)
        .catch(() => undefined);
      rememberCardLanguages(cards);
      if (state.owner === owner) setState({ status: 'ready', folders, sets, cards });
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
    setState({ sets: state.sets.filter((set) => set.id !== id), cards: state.cards.filter((card) => card.set_id !== id) });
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
    setState({
      cards: state.cards.map((card) => (move.has(card.id) ? { ...card, set_id: setId } : card)),
      sets: touchSet(setId),
    });
    await vocabBackend().moveCards(ids, setId).catch((error) => {
      resync();
      throw error;
    });
  },

  async deleteCards(ids: string[]) {
    const drop = new Set(ids);
    setState({ cards: state.cards.filter((card) => !drop.has(card.id)) });
    await vocabBackend().deleteCards(ids).catch((error) => {
      resync();
      throw error;
    });
  },

  /** Spaced-repetition answer: the card's next review date. */
  review(card: VocabCard, grade: Grade) {
    const next = schedule(card, grade);
    void vocabActions.updateCard(card.id, next).catch(() => undefined);
    return { ...card, ...next };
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

/** The vocabulary of the signed-in account (or of this browser in a local preview). */
export function useVocab() {
  const { user, isConfigured, isLoading } = useAuth();
  const owner = isConfigured ? (user?.id ?? null) : 'local';
  const snapshot = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    if (isLoading) return;
    if (!owner) {
      if (state.owner) setState({ owner: null, status: 'idle', folders: [], sets: [], cards: [] });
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
    signedIn: Boolean(owner),
    authLoading: isLoading,
    ...vocabActions,
  };
}
