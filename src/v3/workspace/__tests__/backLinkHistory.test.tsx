/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { recordPath, resetNavTrail } from '@/v3/shell/navTrail';
import { useOverlayHistory } from '@/v3/ui/overlayHistory';
import { BackLink } from '../states';

describe('the header back arrow goes back when it would land on the page this tab came from (issue 342 F5)', () => {
  beforeEach(() => {
    resetNavTrail();
    window.history.replaceState(null, '', '/services/12');
  });

  it('goes back one step after arriving from Services', () => {
    recordPath('/services');
    recordPath('/services/12');
    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    render(<BackLink href="/services" />);
    fireEvent.click(screen.getByRole('link', { name: 'Back to Services' }));
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it('follows its link after arriving from elsewhere (a deep link, or another page)', () => {
    recordPath('/roster');
    recordPath('/services/12');
    const back = jest.spyOn(window.history, 'go').mockImplementation(() => undefined);
    render(<BackLink href="/services" />);
    fireEvent.click(screen.getByRole('link', { name: 'Back to Services' }));
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it('steps past an editor or sheet open on the page, so one tap leaves it (review S1)', () => {
    recordPath('/services');
    recordPath('/services/12');
    function Open() {
      useOverlayHistory(true, () => undefined);
      return null;
    }
    const go = jest.spyOn(window.history, 'go').mockImplementation(() => undefined);
    render(
      <>
        <Open />
        <BackLink href="/services" />
      </>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Back to Services' }));
    expect(go).toHaveBeenCalledWith(-2);
    go.mockRestore();
  });
});
