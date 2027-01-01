// The look of the tools for the selected words (issue 671), with the grid wherever it is bundled, so the offline shell
// carries it too. Jest cannot parse a stylesheet: there the require fails and the tools go on without it.
try {
  require('./words.css');
} catch {
  // Jest only.
}

export {};
