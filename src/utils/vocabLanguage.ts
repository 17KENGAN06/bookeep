import type { BookLanguage } from '@/types/book';
import type { VocabCard } from '@/types/vocab';

/**
 * Words can come from English or Finnish books. Cards don't store a language, so it comes from
 * the book the word was saved from; words added by hand fall back to a spelling guess.
 */

const bookLanguages = new Map<string, BookLanguage>();
const termLanguages = new Map<string, BookLanguage>();

const FINNISH_LETTERS = /[äöåÄÖÅ]/;

export function rememberBookLanguages(books: { id: string; language: BookLanguage }[]) {
  books.forEach((book) => bookLanguages.set(book.id, book.language));
}

export function rememberCardLanguages(cards: Pick<VocabCard, 'term' | 'book_id'>[]) {
  cards.forEach((card) => {
    const language = card.book_id ? bookLanguages.get(card.book_id) : undefined;
    if (language) termLanguages.set(card.term.trim().toLowerCase(), language);
  });
}

/** The language a saved word is in: from its book when known, else a guess from its letters. */
export function termLanguage(term: string): BookLanguage {
  return termLanguages.get(term.trim().toLowerCase()) ?? (FINNISH_LETTERS.test(term) ? 'fi' : 'en');
}

/** Words typed into a month plan carry the plan's language. */
export function rememberTermLanguage(terms: string[], language: BookLanguage) {
  terms.forEach((term) => termLanguages.set(term.trim().toLowerCase(), language));
}
