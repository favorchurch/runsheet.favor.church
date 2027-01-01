import type { ClipBlock } from '../block/format';
import { blockHtml } from '../block/format';
import { readBlock } from '../block/read';

/** What a paste puts in (issue 671 D): a block Runsheet copied, or the words of any other copy. */
export type PasteSource = { block: ClipBlock } | { text: string };

/** The two forms of the clipboard; either may be empty. */
export interface ClipForms {
  html: string;
  text: string;
  /** It also holds something that is no text: a picture, a file. */
  other?: true;
}

/**
 * How long a Cmd paste key waits for the browser's own paste event. macOS hands the paste over after the key event,
 * through the browser's menu; elsewhere it runs as part of the key, and no wait is needed.
 */
export const PASTE_EVENT_MS = 400;

/**
 * How long a paste key waits for the browser's own paste event before the clipboard is read, in ms. Null is no wait:
 * no browser pastes for a key a script made, so no event follows it.
 */
export const pasteKeyWait = (key: { isTrusted: boolean; metaKey: boolean }): number | null => (!key.isTrusted ? null : key.metaKey ? PASTE_EVENT_MS : 0);

/** What a block holds, told the same way whether it was read from the clipboard or is the copy kept here. */
export const blockContent = (block: ClipBlock): string => JSON.stringify(readBlock(blockHtml(block)) ?? block);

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
    const other = items.some((item) => item.types.some((type) => !type.startsWith('text/')));
    return { html: await form('text/html'), text: await form('text/plain'), ...(other ? { other: true as const } : {}) };
  } catch {
    // Refused, or no reader for both forms: the words alone may still be had.
    const text = await clipboard?.readText?.().catch(() => '');
    return text ? { html: '', text } : null;
  }
}

/**
 * What a paste of this clipboard puts in: the block it carries, else words copied elsewhere since the last copy
 * here, else that copy. Null when there is nothing, or when the clipboard holds something that is no words.
 */
export function pasteSource(clip: ClipForms | null): PasteSource | null {
  const block = clip ? readBlock(clip.html) : null;
  if (block) return { block };
  const text = lines(clip?.text ?? '');
  if (text && text !== last?.text) return { text };
  // A picture, a file, or markup with no words was copied since: the last copy here is not what is asked for.
  if (!text && (clip?.html || clip?.other)) return null;
  return last ? { block: last.block } : null;
}
