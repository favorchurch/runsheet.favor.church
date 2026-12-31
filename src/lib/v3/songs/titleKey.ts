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
