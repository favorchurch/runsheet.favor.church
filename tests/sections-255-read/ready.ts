import type { Locator, Page } from 'playwright/test';

/**
 * What shows that a screen which sets itself up has reached the state it is named for. Undefined for the
 * other fixtures. Below 768 the Classic editor shows cards, so the heading edit is the open card editor.
 */
export function setUpState(page: Page, id: string, width: number): Locator | undefined {
  switch (id) {
    case 'S255-classic-compare-full':
      return page.locator('[data-section]').first();
    case 'S255-classic-diff':
      return page.getByTestId('inline-service-diff-container');
    case 'S255-classic-live':
      return page.locator('[data-progress="current"]').filter({ visible: true }).first();
    case 'S255-classic-heading-edit':
      return width < 768 ? page.getByText('Section heading · Ends 9:15 AM') : page.getByTestId('fixture-note').filter({ hasText: 'Inputs opened in the table: 0.' });
    default:
      return undefined;
  }
}
