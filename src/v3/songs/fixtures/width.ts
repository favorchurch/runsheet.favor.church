/** Tests: a window of this width, for what asks with matchMedia. Returns how to make it another width. */
export function windowOfWidth(start: number): (width: number) => void {
  let now = start;
  const lists = new Set<{ matches: boolean; listeners: Set<(event: MediaQueryListEvent) => void>; query: string }>();
  const fits = (query: string) => {
    const from = /\(min-width: (\d+)px\)/.exec(query);
    const to = /\(max-width: (\d+)px\)/.exec(query);
    return Boolean(from || to) && (!from || now >= Number(from[1])) && (!to || now <= Number(to[1]));
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => {
      const list = { matches: fits(query), listeners: new Set<(event: MediaQueryListEvent) => void>(), query };
      lists.add(list);
      return {
        get matches() {
          return fits(query);
        },
        media: query,
        addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => list.listeners.add(listener),
        removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => list.listeners.delete(listener),
      };
    },
  });
  return (width) => {
    now = width;
    for (const list of lists) {
      if (list.matches === fits(list.query)) continue;
      list.matches = fits(list.query);
      list.listeners.forEach((listener) => listener({ matches: list.matches } as MediaQueryListEvent));
    }
  };
}
