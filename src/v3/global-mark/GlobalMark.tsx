import { GlobeAsiaAustraliaIcon } from '@heroicons/react/24/outline';

/**
 * Issue 543 C: the one mark of a Global runsheet, a globe and the word, on the Services row, the Home card
 * and the runsheet's header. The word is what says Global without colour. Its styles (global-mark.css) come
 * in with tokens.css: a component cannot import a stylesheet, which Jest does not parse.
 */
export function GlobalMark() {
  return (
    <span className="v3-gm">
      <GlobeAsiaAustraliaIcon aria-hidden="true" />
      Global
    </span>
  );
}
