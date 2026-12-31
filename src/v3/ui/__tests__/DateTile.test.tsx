/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { DateTile } from '../Typography';

it.each([
  ['Sat', 'v3-dt-w v3-dt-sat'],
  ['Sun', 'v3-dt-w v3-dt-sun'],
  ['Wed', 'v3-dt-w'],
  ['Today', 'v3-dt-w'],
])('colours only the word of %s', (weekday, classes) => {
  const { container } = render(<DateTile weekday={weekday} day={3} month="Jan" label="x" />);
  expect(container.querySelector('.v3-dt-w')).toHaveAttribute('class', classes);
  expect(container.querySelector('.v3-dt')).toHaveAttribute('class', 'v3-dt');
  expect(container.querySelector('.v3-dt-mo')).toHaveAttribute('class', 'v3-dt-mo');
});
