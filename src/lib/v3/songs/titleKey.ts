const KEYS = '[A-G][#b♯♭]?m?(?:\\s*(?:-|–|→)\\s*[A-G][#b♯♭]?m?)*';
/** "Manger Throne (Bb-B)" */
const IN_BRACKETS = new RegExp(`^(.*\\S)\\s+(\\()\\s*(${KEYS})\\s*(\\))$`);
/** "Manger Throne - Key C#", also "– key of C#" and "- Key: C#-D" */
const AFTER_DASH = new RegExp(`^(.*?\\S)\\s*([-–—]\\s*key(?:\\s+of\\s+|\\s*:\\s*|\\s+))(${KEYS})()$`, 'i');

export interface TitleKeys {
  /** The title without the key as it was typed. */
  name: string;
  /** In the order they are played. */
  keys: string[];
  /** The keys joined by a plain hyphen: "Bb-B-C". */
  text: string;
  /** What was typed right before and after the keys: "(" and ")", or "- Key " and nothing. */
  lead: string;
  tail: string;
}

/** The played keys typed at the end of an activity title, in brackets or after "- Key". */
export function titleKeys(titleText: string): TitleKeys | null {
  const match = IN_BRACKETS.exec(titleText) ?? AFTER_DASH.exec(titleText);
  if (!match) return null;
  const keys = match[3].split(/\s*(?:-|–|→)\s*/).map((key) => {
    const plain = key.replace(/♯/g, '#').replace(/♭/g, 'b');
    return plain[0].toUpperCase() + plain.slice(1).toLowerCase();
  });
  return { name: match[1], keys, text: keys.join('-'), lead: match[2], tail: match[4] };
}

/** Match free rows only when their keyless names are unique across both complete services. */
export function uniqueKeylessPairs<T>(left: readonly T[], right: readonly T[], freeLeft: ReadonlySet<T>, freeRight: ReadonlySet<T>, title: (row: T) => string, normalize: (name: string) => string = (name) => name): Map<T, T> {
  const index = (rows: readonly T[]) => {
    const result = new Map<string, { row: T; keyed: boolean }[]>();
    for (const row of rows) {
      const value = title(row).trimEnd();
      const parsed = titleKeys(value);
      const name = normalize(parsed?.name ?? value);
      if (name) result.set(name, [...(result.get(name) ?? []), { row, keyed: !!parsed }]);
    }
    return result;
  };
  const a = index(left);
  const b = index(right);
  const pairs = new Map<T, T>();
  for (const [name, rows] of a) {
    const other = b.get(name);
    if (rows.length === 1 && other?.length === 1 && rows[0].keyed !== other[0].keyed && freeLeft.has(rows[0].row) && freeRight.has(other[0].row)) pairs.set(rows[0].row, other[0].row);
  }
  return pairs;
}
