// Chess.com links drop apostrophes and some hyphens, so common names are restored here.
const FIXES: [RegExp, string][] = [
  [/\b(Queen|King|Bishop|Petrov|Alekhine|Bird|Philidor|Damiano|Anderssen|Grob|Larsen)s\b/g, "$1's"],
  [/\bCaro Kann\b/, 'Caro-Kann'],
  [/\bSemi Slav\b/, 'Semi-Slav'],
  [/\bNimzo Indian\b/, 'Nimzo-Indian'],
  [/\bNimzowitsch Larsen\b/, 'Nimzowitsch-Larsen'],
  [/\bBogo Indian\b/, 'Bogo-Indian'],
  [/\bVan t Kruijs\b/, "Van't Kruijs"],
];
const LAST_WORD = /^(Defense|Opening|Game|Gambit|Countergambit|Attack|System)$/;

/** The opening's main name, without its variation. */
export function openingOf(headers: Record<string, string>): string | undefined {
  const slug = /\/openings\/([^/?#]+)/.exec(headers.ECOUrl ?? '')?.[1];
  if (slug) {
    let words: string[];
    try {
      words = decodeURIComponent(slug).split('-');
    } catch {
      return undefined;
    }
    const digits = words.findIndex((w) => /\d/.test(w));
    if (digits >= 0) words = words.slice(0, digits);
    const end = words.findIndex((w) => LAST_WORD.test(w));
    const name = (end >= 0 ? words.slice(0, end + 1) : words).join(' ').trim();
    if (!name || name === 'Undefined') return undefined;
    return FIXES.reduce((n, [from, to]) => n.replace(from, to), name);
  }
  // Lichess writes the name in a tag, with the variation after a colon.
  const tag = headers.Opening?.split(':')[0].trim();
  return tag && tag !== '?' ? tag : undefined;
}
