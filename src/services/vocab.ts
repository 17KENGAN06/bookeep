import { getSupabaseClient } from '@/services/supabase';
import type { NewVocabCard, SrsState, VocabCard, VocabSet } from '@/types/vocab';

/**
 * Vocabulary storage. Signed-in accounts keep it in Supabase (migration 012); a local preview
 * without Supabase keeps it in this browser, so the whole section can be tried offline.
 */

export class VocabNotReadyError extends Error {
  constructor() {
    super('vocab_not_ready');
  }
}

const SET_COLUMNS = 'id, title, description, book_id, created_at, updated_at';
const CARD_COLUMNS =
  'id, set_id, term, definition, explanation, context, definition_lang, book_id, page, starred, ease, interval_days, reps, lapses, due_at, last_reviewed_at, created_at, updated_at';

type Backend = {
  load(): Promise<{ sets: VocabSet[]; cards: VocabCard[] }>;
  createSet(input: Pick<VocabSet, 'title' | 'description' | 'book_id'>): Promise<VocabSet>;
  updateSet(id: string, patch: Partial<Pick<VocabSet, 'title' | 'description'>>): Promise<void>;
  deleteSet(id: string): Promise<void>;
  createCards(setId: string, cards: NewVocabCard[]): Promise<VocabCard[]>;
  updateCard(id: string, patch: Partial<Omit<VocabCard, 'id' | 'created_at'>>): Promise<void>;
  deleteCards(ids: string[]): Promise<void>;
};

function isMissingTable(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' || /vocab_(sets|cards)/.test(error.message ?? '');
}

function check(error: { code?: string; message?: string } | null) {
  if (!error) return;
  if (isMissingTable(error)) throw new VocabNotReadyError();
  throw error;
}

function freshSrs(now: string): SrsState {
  return { ease: 2.5, interval_days: 0, reps: 0, lapses: 0, due_at: now, last_reviewed_at: null };
}

function cardRow(setId: string, card: NewVocabCard) {
  return {
    set_id: setId,
    term: card.term.trim().slice(0, 400),
    definition: (card.definition ?? '').trim().slice(0, 1000),
    explanation: (card.explanation ?? '').trim().slice(0, 1000),
    context: (card.context ?? '').trim().slice(0, 1000),
    definition_lang: card.definition_lang ?? null,
    book_id: card.book_id ?? null,
    page: card.page ?? null,
    starred: card.starred ?? false,
  };
}

function normalizeCard(row: VocabCard): VocabCard {
  return { ...row, ease: Number(row.ease), interval_days: Number(row.interval_days) };
}

const supabaseBackend: Backend = {
  async load() {
    const supabase = getSupabaseClient()!;
    const [sets, cards] = await Promise.all([
      supabase.from('vocab_sets').select(SET_COLUMNS).order('updated_at', { ascending: false }),
      supabase.from('vocab_cards').select(CARD_COLUMNS).order('created_at', { ascending: true }).limit(10000),
    ]);
    check(sets.error);
    check(cards.error);
    return {
      sets: (sets.data ?? []) as VocabSet[],
      cards: ((cards.data ?? []) as VocabCard[]).map(normalizeCard),
    };
  },
  async createSet(input) {
    const supabase = getSupabaseClient()!;
    const { data, error } = await supabase.from('vocab_sets').insert(input).select(SET_COLUMNS).single();
    check(error);
    return data as VocabSet;
  },
  async updateSet(id, patch) {
    const supabase = getSupabaseClient()!;
    const { error } = await supabase
      .from('vocab_sets')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    check(error);
  },
  async deleteSet(id) {
    const { error } = await getSupabaseClient()!.from('vocab_sets').delete().eq('id', id);
    check(error);
  },
  async createCards(setId, cards) {
    const supabase = getSupabaseClient()!;
    const created: VocabCard[] = [];
    // Big imports go in chunks so one request stays small.
    for (let i = 0; i < cards.length; i += 500) {
      const { data, error } = await supabase
        .from('vocab_cards')
        .insert(cards.slice(i, i + 500).map((card) => cardRow(setId, card)))
        .select(CARD_COLUMNS);
      check(error);
      created.push(...((data ?? []) as VocabCard[]).map(normalizeCard));
    }
    await supabase.from('vocab_sets').update({ updated_at: new Date().toISOString() }).eq('id', setId);
    return created;
  },
  async updateCard(id, patch) {
    const { error } = await getSupabaseClient()!
      .from('vocab_cards')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    check(error);
  },
  async deleteCards(ids) {
    if (!ids.length) return;
    const { error } = await getSupabaseClient()!.from('vocab_cards').delete().in('id', ids);
    check(error);
  },
};

const LOCAL_KEY = 'bookeep_vocab_local';

function readLocal(): { sets: VocabSet[]; cards: VocabCard[] } {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fall through
  }
  return { sets: [], cards: [] };
}

function writeLocal(data: { sets: VocabSet[]; cards: VocabCard[] }) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
  } catch {
    // storage full or private mode: the data lasts for this visit only
  }
}

const localBackend: Backend = {
  async load() {
    return readLocal();
  },
  async createSet(input) {
    const data = readLocal();
    const now = new Date().toISOString();
    const set: VocabSet = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...input };
    data.sets.unshift(set);
    writeLocal(data);
    return set;
  },
  async updateSet(id, patch) {
    const data = readLocal();
    data.sets = data.sets.map((set) => (set.id === id ? { ...set, ...patch, updated_at: new Date().toISOString() } : set));
    writeLocal(data);
  },
  async deleteSet(id) {
    const data = readLocal();
    data.sets = data.sets.filter((set) => set.id !== id);
    data.cards = data.cards.filter((card) => card.set_id !== id);
    writeLocal(data);
  },
  async createCards(setId, cards) {
    const data = readLocal();
    const now = new Date().toISOString();
    const created = cards.map(
      (card): VocabCard => ({
        id: crypto.randomUUID(),
        ...cardRow(setId, card),
        ...freshSrs(now),
        created_at: now,
        updated_at: now,
      }),
    );
    data.cards.push(...created);
    data.sets = data.sets.map((set) => (set.id === setId ? { ...set, updated_at: now } : set));
    writeLocal(data);
    return created;
  },
  async updateCard(id, patch) {
    const data = readLocal();
    data.cards = data.cards.map((card) => (card.id === id ? { ...card, ...patch, updated_at: new Date().toISOString() } : card));
    writeLocal(data);
  },
  async deleteCards(ids) {
    const data = readLocal();
    const drop = new Set(ids);
    data.cards = data.cards.filter((card) => !drop.has(card.id));
    writeLocal(data);
  },
};

export function vocabBackend(): Backend {
  return getSupabaseClient() ? supabaseBackend : localBackend;
}
