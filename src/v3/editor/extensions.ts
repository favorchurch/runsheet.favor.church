import TextAlign from '@tiptap/extension-text-align';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';

/**
 * The same Tiptap schema as the current runsheet cell editor (src/components/runsheet/RichTextCell.tsx):
 * bold, italic, underline, strikethrough, bulleted and numbered lists, hard breaks, text colour,
 * highlight and paragraph alignment. Keeping the schema identical is what makes every stored format
 * round-trip: anything the old editor wrote, this one reads and writes back unchanged. Headings, code,
 * quotes, rules and links stay off, as there; an attached cell link is carried outside the editor.
 */
export const RICH_TEXT_EXTENSIONS = [
  StarterKit.configure({
    heading: false,
    codeBlock: false,
    blockquote: false,
    horizontalRule: false,
    code: false,
    link: false,
  }),
  TextStyle,
  Color,
  BackgroundColor,
  TextAlign.configure({ types: ['paragraph'] }),
];
