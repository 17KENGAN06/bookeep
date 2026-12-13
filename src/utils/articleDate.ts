/** "13 December 2026" in the site language. */
export function formatArticleDate(date: string, language: string) {
  try {
    return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' }).format(
      new Date(`${date}T12:00:00Z`),
    );
  } catch {
    return date;
  }
}
