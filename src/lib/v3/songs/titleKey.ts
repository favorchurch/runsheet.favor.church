/** Extract the played keys from a parenthesized suffix of an activity title. */
export function titleKeys(titleText: string): { name: string; keys: string[]; text: string } | null {
  const match = /^(.*\S)\s+\(\s*([A-G](?:[#b♯♭])?m?(?:\s*(?:-|–|→)\s*[A-G](?:[#b♯♭])?m?)*)\s*\)$/.exec(titleText);
  if (!match) return null;
  const keys = match[2].split(/\s*(?:-|–|→)\s*/).map((key) => key.replace(/♯/g, '#').replace(/♭/g, 'b'));
  return { name: match[1], keys, text: keys.join('-') };
}
