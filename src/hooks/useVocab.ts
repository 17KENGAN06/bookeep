import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { fetchPublishedBooks } from '@/services/books';
import { VocabNotReadyError, vocabBackend } from '@/services/vocab';
import { fetchSentences } from '@/services/vocabPlan';
import type { NewVocabCard, PlanWord, VocabCard, VocabFolder, VocabPlan, VocabSet, VocabSetLink } from '@/types/vocab';
import { schedule, type Grade } from '@/utils/srs';
import { rememberBookLanguages, rememberCardLanguages, rememberTermLanguage } from '@/utils/vocabLanguage';
import { lastOpenDay, wordIndexesFor } from '@/utils/vocabPlan';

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
  plans: VocabPlan[];
  plansReady: boolean;
};

const EMPTY = { folders: [], sets: [], cards: [], links: [], linksReady: true, plans: [], plansReady: true };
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
    .then(async ({ folders, sets, cards, links, linksReady, plans, plansReady }) => {
      // Which language each saved word is in (English or Finnish book), for read-aloud.
      await fetchPublishedBooks()
        .then(rememberBookLanguages)
        .catch(() => undefined);
      rememberCardLanguages(cards);
      plans.forEach((plan) => rememberTermLanguage(plan.words.map((word) => word.term), plan.language));
      if (state.owner === owner) setState({ status: 'ready', folders, sets, cards, links, linksReady, plans, plansReady });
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
    setState({ plans: state.plans.filter((plan) => plan.set_id !== id) });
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

const delivering = new Map<string, Promise<void>>();

export const planActions = {
  /** A new month plan: its own set, and the translated words waiting for their days. */
  async createPlan(input: Pick<VocabPlan, 'language' | 'target' | 'start_date' | 'end_date' | 'per_day'> & { title: string; words: Omit<PlanWord, 'card_id'>[] }) {
    const set = await vocabActions.createSet(input.title);
    try {
      const plan = await vocabBackend().createPlan({
        set_id: set.id,
        language: input.language,
        target: input.target,
        start_date: input.start_date,
        end_date: input.end_date,
        per_day: input.per_day,
        words: input.words.map((word) => ({ ...word, card_id: null })),
      });
      rememberTermLanguage(plan.words.map((word) => word.term), plan.language);
      setState({ plans: [plan, ...state.plans] });
      await planActions.deliver(plan.id);
      return plan;
    } catch (error) {
      // No plans table yet (migration 020): don't leave an empty set behind.
      await vocabActions.deleteSet(set.id).catch(() => undefined);
      throw error;
    }
  },

  async updatePlan(id: string, patch: Partial<Pick<VocabPlan, 'per_day' | 'words'>>) {
    setState({ plans: state.plans.map((plan) => (plan.id === id ? { ...plan, ...patch } : plan)) });
    await vocabBackend().updatePlan(id, patch).catch((error) => {
      resync();
      throw error;
    });
  },

  /** More words at the end of the plan: they fill the days that had none. */
  async addPlanWords(id: string, words: Omit<PlanWord, 'card_id'>[]) {
    const plan = state.plans.find((item) => item.id === id);
    if (!plan) return 0;
    const have = new Set(plan.words.map((word) => word.term.toLowerCase()));
    const fresh = words.filter((word) => !have.has(word.term.toLowerCase())).map((word) => ({ ...word, card_id: null }));
    if (!fresh.length) return 0;
    rememberTermLanguage(fresh.map((word) => word.term), plan.language);
    await planActions.updatePlan(id, { words: [...plan.words, ...fresh] });
    await planActions.deliver(id);
    return fresh.length;
  },

  /** Practice sentences for these words of the plan, asked from the AI once and kept in the plan. */
  async ensureSentences(id: string, indexes: number[]) {
    const plan = state.plans.find((item) => item.id === id);
    if (!plan) return;
    const need = indexes.filter((index) => plan.words[index] && !plan.words[index].sentences?.length);
    if (!need.length) return;
    const found = await fetchSentences(
      need.map((index) => ({ term: plan.words[index].term, definition: plan.words[index].definition })),
      plan.language,
      plan.target,
    );
    const latest = state.plans.find((item) => item.id === id) ?? plan;
    const words = latest.words.map((word) => ({ ...word }));
    need.forEach((index, i) => {
      if (words[index] && found[i]?.length) words[index].sentences = found[i];
    });
    await planActions.updatePlan(id, { words });
  },

  /** Removes the plan; the words of days already given stay in its set. */
  async deletePlan(id: string) {
    setState({ plans: state.plans.filter((plan) => plan.id !== id) });
    await vocabBackend().deletePlan(id).catch((error) => {
      resync();
      throw error;
    });
  },

  /**
   * Gives out the words of today and of earlier days that are still waiting: they become cards
   * in the plan's set (dated today), so games, the list by date and the review see them.
   */
  deliver(id: string, day?: number): Promise<void> {
    // One delivery per plan at a time; a later call (e.g. for a day opened early) waits its turn.
    const previous = delivering.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => planActions.deliverNow(id, day));
    delivering.set(id, next);
    void next.finally(() => {
      if (delivering.get(id) === next) delivering.delete(id);
    }).catch(() => undefined);
    return next;
  },

  /** Also gives out the words of `day` when it is played ahead of its date. */
  async deliverNow(id: string, day?: number) {
    const plan = state.plans.find((item) => item.id === id);
    if (!plan || !state.sets.some((set) => set.id === plan.set_id)) return;
    const upTo = lastOpenDay(plan);
    const waiting: number[] = [];
    const days = new Set<number>();
    for (let d = 1; d <= upTo; d += 1) days.add(d);
    if (day && day >= 1) days.add(day);
    for (const d of [...days].sort((a, b) => a - b)) {
      for (const index of wordIndexesFor(plan, d)) if (!plan.words[index].card_id) waiting.push(index);
    }
    if (!waiting.length) return;
    {
      const created = await vocabActions.addCards(
        plan.set_id,
        waiting.map((index) => ({
          term: plan.words[index].term,
          definition: plan.words[index].definition,
          example: plan.words[index].example,
          definition_lang: plan.target,
        })),
      );
      if (created.length !== waiting.length) return;
      const latest = state.plans.find((item) => item.id === id) ?? plan;
      const words = latest.words.map((word) => ({ ...word }));
      waiting.forEach((index, i) => {
        if (words[index]) words[index].card_id = created[i].id;
      });
      await planActions.updatePlan(id, { words });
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

/**
 * The vocabulary has two separate parts: words saved while reading a book ("Words" and its own
 * review) and the words of word plans (the "Plan" tab with its own review). Older words that are
 * neither (hand-made sets, imports, the AI trainer) are kept and shown apart.
 */
export function splitCards(vocab: { cards: VocabCard[]; sets: VocabSet[]; plans: VocabPlan[] }) {
  const planSets = new Set(vocab.plans.map((plan) => plan.set_id));
  const bookSets = new Set(vocab.sets.filter((set) => set.book_id).map((set) => set.id));
  const book: VocabCard[] = [];
  const plan: VocabCard[] = [];
  const other: VocabCard[] = [];
  for (const card of vocab.cards) {
    if (planSets.has(card.set_id)) plan.push(card);
    else if (card.book_id || bookSets.has(card.set_id)) book.push(card);
    else other.push(card);
  }
  return { book, plan, other, planSets };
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
    plans: mine ? snapshot.plans : [],
    plansReady: mine ? snapshot.plansReady : true,
    signedIn: Boolean(owner),
    authLoading: isLoading,
    ...vocabActions,
    ...planActions,
  };
}
