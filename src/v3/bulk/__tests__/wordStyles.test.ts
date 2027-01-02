/**
 * @jest-environment jsdom
 */
const mockSheet = jest.fn(() => ({}));
jest.mock('@/v3/bulk/words/words.css', () => mockSheet(), { virtual: true });

// The offline shell caches only what its own page names: a sheet asked for when the tools first show is not there
// offline. It has to come with the grid's code, as the block's sheet does.
it('brings the sheet of the tools for the selected words with the grid, before anything is drawn', () => {
  jest.isolateModules(() => void require('../BulkGrid'));
  expect(mockSheet).toHaveBeenCalled();
});
