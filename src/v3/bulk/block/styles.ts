// The block's stylesheet, with the grid wherever it is bundled, so the offline shell carries it too. Jest cannot
// parse a stylesheet: there the require fails and the grid goes on without it.
try {
  require('./block.css');
} catch {
  // Jest only.
}

export {};
