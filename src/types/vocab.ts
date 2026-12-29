export type VocabFolder = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type VocabSet = {
  id: string;
  title: string;
  description: string;
  folder_id: string | null;
  /** Set made automatically for words saved while reading this book. */
  book_id: string | null;
  created_at: string;
  updated_at: string;
};

/** A word added to one more set (besides its own set). */
export type VocabSetLink = { set_id: string; card_id: string };

export type SrsState = {
  ease: number;
  interval_days: number;
  reps: number;
  lapses: number;
  due_at: string;
  last_reviewed_at: string | null;
};

export type VocabCard = SrsState & {
  id: string;
  set_id: string;
  term: string;
  definition: string;
  explanation: string;
  /** Sentence from the book the word came from. */
  context: string;
  /** A new, very easy example sentence (written by the explain service). */
  example: string;
  definition_lang: string | null;
  book_id: string | null;
  page: number | null;
  starred: boolean;
  created_at: string;
  updated_at: string;
};

export type NewVocabCard = Pick<VocabCard, 'term' | 'definition'> &
  Partial<Pick<VocabCard, 'explanation' | 'context' | 'example' | 'definition_lang' | 'book_id' | 'page' | 'starred'>>;

export type CardStatus = 'new' | 'learning' | 'mastered';

export const STUDY_MODES = [
  'flashcards',
  'learn',
  'test',
  'write',
  'match',
  'review',
  'gap',
  'listen',
  'scramble',
  'truefalse',
] as const;

export type StudyMode = (typeof STUDY_MODES)[number];

/** One word of a month plan: translated when the plan is made, a card once its day comes. */
export type PlanWord = {
  term: string;
  definition: string;
  example: string;
  card_id: string | null;
  /** Practice sentences, written by the AI the first time the day is practised. */
  sentences?: PlanSentence[];
};

/** A practice sentence: `form` is the word exactly as it is written in `text`. */
export type PlanSentence = { text: string; form: string; translation: string };

/** New words for a month or any dates: `per_day` words a day from `start_date` to `end_date`. */
export type VocabPlan = {
  id: string;
  set_id: string;
  language: 'en' | 'fi';
  /** Language the words were translated into (the site language when the plan was made). */
  target: string;
  /** First and last day of the plan, YYYY-MM-DD. */
  start_date: string;
  end_date: string;
  per_day: number;
  words: PlanWord[];
  created_at: string;
  updated_at: string;
};
