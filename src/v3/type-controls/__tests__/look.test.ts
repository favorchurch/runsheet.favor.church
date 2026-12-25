/**
 * @jest-environment jsdom
 */
import { DEFAULT_LOOK, LOOKS, LOOK_KEY, LOOK_NAMES, lookBoot, parseLook } from '../look';
import { applyLook } from '../useLook';

const COLORS = { green: '#aa0001', classic: '#bb0002' };
const html = () => document.documentElement;
const metas = () => [...document.head.querySelectorAll('meta[name="theme-color"]')] as HTMLMetaElement[];
const addMeta = (content: string) => {
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = content;
  document.head.appendChild(meta);
  return meta;
};
/** Runs the inline boot script as the root layout does, before paint. */
const boot = (saved?: string) => {
  if (saved === undefined) window.localStorage.removeItem(LOOK_KEY);
  else window.localStorage.setItem(LOOK_KEY, saved);
  new Function(lookBoot(COLORS))();
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  html().removeAttribute('data-look');
  document.head.innerHTML = '';
  window.localStorage.clear();
});

describe('parseLook', () => {
  it('reads classic and treats everything else as Green', () => {
    expect(parseLook('classic')).toBe('classic');
    for (const raw of ['green', 'Classic', 'plain', '', null, undefined]) expect(parseLook(raw)).toBe(DEFAULT_LOOK);
    expect(DEFAULT_LOOK).toBe('green');
  });

  it('names the two looks exactly Rosemary and Classic', () => {
    expect(LOOKS.map((look) => LOOK_NAMES[look])).toEqual(['Rosemary', 'Classic']);
  });
});

describe('LOOK boot script (before paint)', () => {
  it('sets data-look for a saved Classic', () => {
    boot('classic');
    expect(html().getAttribute('data-look')).toBe('classic');
  });

  it('sets nothing for Green, nothing saved or an unknown value, so Green never carries an attribute', () => {
    for (const saved of [undefined, 'green', 'plain', '{"look":"classic"}']) {
      boot(saved);
      expect(html().hasAttribute('data-look')).toBe(false);
    }
  });

  it('does not throw when storage is blocked', () => {
    const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => boot()).not.toThrow();
    spy.mockRestore();
    expect(html().hasAttribute('data-look')).toBe(false);
  });

  it('puts the look colour on both theme-color tags: the layout tag and the one Next renders per page', () => {
    const [layoutTag, nextTag] = [addMeta(COLORS.green), addMeta(COLORS.green)];
    boot('classic');
    expect(layoutTag.content).toBe(COLORS.classic);
    expect(nextTag.content).toBe(COLORS.classic);
  });

  it('leaves Green tags on the Green colour', () => {
    addMeta(COLORS.green);
    boot('green');
    expect(metas().map((meta) => meta.content)).toEqual([COLORS.green]);
  });

  it('follows a look picked later, in either direction, without a reload', async () => {
    addMeta(COLORS.green);
    boot(undefined);
    applyLook('classic');
    await flush();
    expect(metas()[0].content).toBe(COLORS.classic);
    applyLook('green');
    await flush();
    expect(metas()[0].content).toBe(COLORS.green);
  });

  it('recolours a theme-color tag that arrives after the boot, as Next renders on a client navigation', async () => {
    boot('classic');
    const late = addMeta(COLORS.green);
    await flush();
    expect(late.content).toBe(COLORS.classic);
  });

  it('follows a choice saved in another tab', () => {
    addMeta(COLORS.green);
    boot(undefined);
    window.dispatchEvent(new StorageEvent('storage', { key: LOOK_KEY, newValue: 'classic' }));
    expect(html().getAttribute('data-look')).toBe('classic');
    window.dispatchEvent(new StorageEvent('storage', { key: LOOK_KEY, newValue: null }));
    expect(html().hasAttribute('data-look')).toBe(false);
    window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'classic' }));
    expect(html().hasAttribute('data-look')).toBe(false);
  });
});
