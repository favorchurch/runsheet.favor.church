import { createNodeFromContent, getSchema } from '@tiptap/react';
import { RICH_TEXT_EXTENSIONS } from '@/v3/editor/extensions';

let schema: ReturnType<typeof getSchema> | null = null;

/** The editor's reading of some cell HTML, without the empty paragraph it keeps after the last block. */
function canonical(html: string): string {
  schema ??= getSchema(RICH_TEXT_EXTENSIONS);
  const node = createNodeFromContent(html, schema, { slice: false });
  const json = node.toJSON() as Array<{ type: string; content?: unknown[] }> | { content?: Array<{ type: string; content?: unknown[] }> };
  const content = [...(Array.isArray(json) ? json : (json.content ?? []))];
  while (content.length > 1 && content[content.length - 1].type === 'paragraph' && !content[content.length - 1].content?.length) content.pop();
  return JSON.stringify(content);
}

/**
 * Whether two stored values of a text cell read the same in the editor. A cell opens with its content tidied
 * (list items wrapped in paragraphs, a paragraph after the last block) and saves that: it is not an edit of the
 * person's and no step of the table's.
 */
export function sameContent(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return canonical(a) === canonical(b);
  } catch {
    return false;
  }
}
