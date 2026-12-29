import { getSupabaseClient } from '@/services/supabase';
import type { NewVocabCard, SrsState, VocabCard, VocabFolder, VocabPlan, VocabSet, VocabSetLink } from '@/types/vocab';

/**
 * Vocabulary storage. Signed-in accounts keep it in Supabase (migration 012); a local preview
 * without Supabase keeps it in this browser, so the whole section can be tried offline.
 */

export class VocabNotReadyError extends Error {
  constructor() {
    super('vocab_not_ready');
  }
}

const SET_COLUMNS = 'id, title, description, book_id, folder_id, created_at, updated_at';
const FOLDER_COLUMNS = 'id, title, created_at, updated_at';
const PLAN_COLUMNS = 'id, set_id, language, target, start_date, end_date, per_day, words, created_at, updated_at';
const CARD_COLUMNS =
  'id, set_id, term, definition, explanation, context, example, definition_lang, book_id, page, starred, ease, interval_days, reps, lapses, due_at, last_reviewed_at, created_at, updated_at';

export type VocabData = {
  folders: VocabFolder[];
  sets: VocabSet[];
  cards: VocabCard[];
  /** Extra sets a word is in (migration 018). */
  links: VocabSetLink[];
  /** False while migration 018 is not run: words stay in one set each. */
  linksReady: boolean;
  /** Month plans of new words (migration 020). */
  plans: VocabPlan[];
  /** False while migration 020 is not run: everything but the plans works. */
  plansReady: boolean;
};

export type NewVocabPlan = Pick<VocabPlan, 'set_id' | 'language' | 'target' | 'start_date' | 'end_date' | 'per_day' | 'words'>;

type Backend = {
  load(): Promise<VocabData>;
  createFolder(title: string): Promise<VocabFolder>;
  updateFolder(id: string, title: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  createSet(input: Pick<VocabSet, 'title' | 'description' | 'book_id' | 'folder_id'>): Promise<VocabSet>;
  updateSet(id: string, patch: Partial<Pick<VocabSet, 'title' | 'description' | 'folder_id'>>): Promise<void>;
  deleteSet(id: string): Promise<void>;
  createCards(setId: string, cards: NewVocabCard[]): Promise<VocabCard[]>;
  updateCard(id: string, patch: Partial<Omit<VocabCard, 'id' | 'created_at'>>): Promise<void>;
  moveCards(ids: string[], setId: string): Promise<void>;
  deleteCards(ids: string[]): Promise<void>;
  addLinks(setId: string, cardIds: string[]): Promise<void>;
  removeLinks(setId: string, cardIds: string[]): Promise<void>;
  createPlan(input: NewVocabPlan): Promise<VocabPlan>;
  updatePlan(id: string, patch: Partial<Pick<VocabPlan, 'per_day' | 'words'>>): Promise<void>;
  deletePlan(id: string): Promise<void>;
};

function isMissingTable(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  // 42703 / PGRST204: a column from a newer migration (folders, example) is not there yet.
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /vocab_(sets|cards|folders)/.test(error.message ?? '')
  );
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
    example: (card.example ?? '').trim().slice(0, 500),
    definition_lang: card.definition_lang ?? null,
    book_id: card.book_id ?? null,
    page: card.page ?? null,
    starred: card.starred ?? false,
  };
}

function normalizePlan(row: VocabPlan): VocabPlan {
  return {
    ...row,
    start_date: String(row.start_date).slice(0, 10),
    end_date: String(row.end_date).slice(0, 10),
    per_day: Number(row.per_day) || 1,
    words: Array.isArray(row.words) ? row.words : [],
  };
}

function normalizeCard(row: VocabCard): VocabCard {
  return { ...row, ease: Number(row.ease), interval_days: Number(row.interval_days) };
}

const supabaseBackend: Backend = {
  async load() {
    const supabase = getSupabaseClient()!;
    const [folders, sets, cards, links, plans] = await Promise.all([
      supabase.from('vocab_folders').select(FOLDER_COLUMNS).order('title', { ascending: true }),
      supabase.from('vocab_sets').select(SET_COLUMNS).order('updated_at', { ascending: false }),
      supabase.from('vocab_cards').select(CARD_COLUMNS).order('created_at', { ascending: true }).limit(10000),
      supabase.from('vocab_set_cards').select('set_id, card_id').limit(20000),
      supabase.from('vocab_plans').select(PLAN_COLUMNS).order('start_date', { ascending: false }),
    ]);
    check(folders.error);
    check(sets.error);
    check(cards.error);
    // Without migration 018 the rest of the vocabulary still works; only "add to another set" waits.
    return {
      folders: (folders.data ?? []) as VocabFolder[],
      sets: (sets.data ?? []) as VocabSet[],
      cards: ((cards.data ?? []) as VocabCard[]).map(normalizeCard),
      links: links.error ? [] : ((links.data ?? []) as VocabSetLink[]),
      linksReady: !links.error,
      plans: plans.error ? [] : ((plans.data ?? []) as VocabPlan[]).map(normalizePlan),
      plansReady: !plans.error,
    };
  },
  async createFolder(title) {
    const { data, error } = await getSupabaseClient()!.from('vocab_folders').insert({ title }).select(FOLDER_COLUMNS).single();
    check(error);
    return data as VocabFolder;
  },
  async updateFolder(id, title) {
    const { error } = await getSupabaseClient()!
      .from('vocab_folders')
      .update({ title, updated_at: new Date().toISOString() })
      .eq('id', id);
    check(error);
  },
  async deleteFolder(id) {
    const { error } = await getSupabaseClient()!.from('vocab_folders').delete().eq('id', id);
    check(error);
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
  async moveCards(ids, setId) {
    if (!ids.length) return;
    const supabase = getSupabaseClient()!;
    const now = new Date().toISOString();
    const { error } = await supabase.from('vocab_cards').update({ set_id: setId, updated_at: now }).in('id', ids);
    check(error);
    await supabase.from('vocab_sets').update({ updated_at: now }).eq('id', setId);
  },
  async deleteCards(ids) {
    if (!ids.length) return;
    const { error } = await getSupabaseClient()!.from('vocab_cards').delete().in('id', ids);
    check(error);
  },
  async addLinks(setId, cardIds) {
    if (!cardIds.length) return;
    const supabase = getSupabaseClient()!;
    const { error } = await supabase
      .from('vocab_set_cards')
      .upsert(cardIds.map((card_id) => ({ set_id: setId, card_id })), { onConflict: 'set_id,card_id', ignoreDuplicates: true });
    if (error) throw error;
    await supabase.from('vocab_sets').update({ updated_at: new Date().toISOString() }).eq('id', setId);
  },
  async removeLinks(setId, cardIds) {
    if (!cardIds.length) return;
    const { error } = await getSupabaseClient()!.from('vocab_set_cards').delete().eq('set_id', setId).in('card_id', cardIds);
    if (error) throw error;
  },
  async createPlan(input) {
    const { data, error } = await getSupabaseClient()!.from('vocab_plans').insert(input).select(PLAN_COLUMNS).single();
    if (error) throw error;
    return normalizePlan(data as VocabPlan);
  },
  async updatePlan(id, patch) {
    const { error } = await getSupabaseClient()!
      .from('vocab_plans')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },
  async deletePlan(id) {
    const { error } = await getSupabaseClient()!.from('vocab_plans').delete().eq('id', id);
    if (error) throw error;
  },
};

const LOCAL_KEY = 'bookeep_vocab_local';

type LocalData = Omit<VocabData, 'linksReady' | 'plansReady'>;

function readLocal(): VocabData {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<LocalData>;
      return {
        folders: data.folders ?? [],
        sets: (data.sets ?? []).map((set) => ({ ...set, folder_id: set.folder_id ?? null })),
        cards: (data.cards ?? []).map((card) => ({ ...card, example: card.example ?? '' })),
        links: data.links ?? [],
        linksReady: true,
        plans: data.plans ?? [],
        plansReady: true,
      };
    }
  } catch {
    // fall through
  }
  return { folders: [], sets: [], cards: [], links: [], linksReady: true, plans: [], plansReady: true };
}

function writeLocal({ folders, sets, cards, links, plans }: VocabData) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ folders, sets, cards, links, plans }));
  } catch {
    // storage full or private mode: the data lasts for this visit only
  }
}

const localBackend: Backend = {
  async load() {
    return readLocal();
  },
  async createFolder(title) {
    const data = readLocal();
    const now = new Date().toISOString();
    const folder: VocabFolder = { id: crypto.randomUUID(), title, created_at: now, updated_at: now };
    data.folders.push(folder);
    writeLocal(data);
    return folder;
  },
  async updateFolder(id, title) {
    const data = readLocal();
    data.folders = data.folders.map((folder) => (folder.id === id ? { ...folder, title } : folder));
    writeLocal(data);
  },
  async deleteFolder(id) {
    const data = readLocal();
    data.folders = data.folders.filter((folder) => folder.id !== id);
    data.sets = data.sets.map((set) => (set.folder_id === id ? { ...set, folder_id: null } : set));
    writeLocal(data);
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
    data.plans = data.plans.filter((plan) => plan.set_id !== id);
    data.cards = data.cards.filter((card) => card.set_id !== id);
    const cardIds = new Set(data.cards.map((card) => card.id));
    data.links = data.links.filter((link) => link.set_id !== id && cardIds.has(link.card_id));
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
  async moveCards(ids, setId) {
    const data = readLocal();
    const move = new Set(ids);
    data.cards = data.cards.map((card) => (move.has(card.id) ? { ...card, set_id: setId } : card));
    writeLocal(data);
  },
  async deleteCards(ids) {
    const data = readLocal();
    const drop = new Set(ids);
    data.cards = data.cards.filter((card) => !drop.has(card.id));
    data.links = data.links.filter((link) => !drop.has(link.card_id));
    writeLocal(data);
  },
  async addLinks(setId, cardIds) {
    const data = readLocal();
    const have = new Set(data.links.filter((link) => link.set_id === setId).map((link) => link.card_id));
    data.links.push(...cardIds.filter((id) => !have.has(id)).map((card_id) => ({ set_id: setId, card_id })));
    writeLocal(data);
  },
  async removeLinks(setId, cardIds) {
    const data = readLocal();
    const drop = new Set(cardIds);
    data.links = data.links.filter((link) => !(link.set_id === setId && drop.has(link.card_id)));
    writeLocal(data);
  },
  async createPlan(input) {
    const data = readLocal();
    const now = new Date().toISOString();
    const plan: VocabPlan = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...input };
    data.plans.unshift(plan);
    writeLocal(data);
    return plan;
  },
  async updatePlan(id, patch) {
    const data = readLocal();
    data.plans = data.plans.map((plan) => (plan.id === id ? { ...plan, ...patch, updated_at: new Date().toISOString() } : plan));
    writeLocal(data);
  },
  async deletePlan(id) {
    const data = readLocal();
    data.plans = data.plans.filter((plan) => plan.id !== id);
    writeLocal(data);
  },
};

export function vocabBackend(): Backend {
  return getSupabaseClient() ? supabaseBackend : localBackend;
}
