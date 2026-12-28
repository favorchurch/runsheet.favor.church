/**
 * @jest-environment jsdom
 */
let mockSheetLoaded = false;
jest.mock('@/v3/services/services.css', () => {
  mockSheetLoaded = true;
  return {};
});

it('loads the stylesheet with the Services loading route, which draws the filter line before the page does', () => {
  require('@/app/(v3)/services/loading');
  expect(mockSheetLoaded).toBe(true);
});
