import type { ClipBlock } from '../block/format';
import { readBlock } from '../block/read';

/** What a paste puts in (issue 671 D): a block Runsheet copied, or the words of any other copy. */
export type PasteSource = { block: ClipBlock } | { text: string };

/** The two forms of the clipboard; either may be empty. */
export interface ClipForms {
  html: string;
  text: string;
}

/** Windows hands line breaks back as two characters. */
const lines = (text: string) => text.replace(/\r\n/g, '\n');

/**
 * What was last copied here. It outlives the table, so that a browser which keeps its clipboard to itself still
 * pastes in another service of the day.
 */
let last: { block: ClipBlock; text: string } | null = null;

export function keepCopy(block: ClipBlock, text: string): void {
  last = { block, text: lines(text) };
}

export function forgetCopy(): void {
  last = null;
}

/** The clipboard as the browser lets it be read, or null when it does not. */
export async function readClipboard(): Promise<ClipForms | null> {
  const clipboard = navigator.clipboard;
  try {
    const items = await clipboard.read();
    const form = async (type: string) => {
      const item = items.find((one) => one.types.includes(type));
      return item ? (await item.getType(type)).text() : '';
    };
    return { html: await form('text/html'), text: await form('text/plain') };
  } catch {
    // Refused, or no reader for both forms: the words alone may still be had.
    const text = await clipboard?.readText?.().catch(() => '');
    return text ? { html: '', text } : null;
  }
}

/**
 * What a paste of this clipboard puts in: the block it carries, else words copied elsewhere since the last copy
 * here, else that copy. Null when there is nothing.
 */
export function pasteSource(clip: ClipForms | null): PasteSource | null {
  const block = clip ? readBlock(clip.html) : null;
  if (block) return { block };
  const text = lines(clip?.text ?? '');
  if (text && text !== last?.text) return { text };
  return last ? { block: last.block } : null;
}
