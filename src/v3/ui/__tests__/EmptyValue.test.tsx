/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { EmptyValue } from '../EmptyValue';

describe('EmptyValue (#362)', () => {
  it('shows one muted dash and keeps what it stands for for screen readers', () => {
    const { container } = render(<p><EmptyValue label="None" /></p>);
    expect(container.querySelector('.v3-muted')).toHaveTextContent('–');
    expect(container.querySelector('.v3-muted')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('None')).toBeInTheDocument();
  });
});
