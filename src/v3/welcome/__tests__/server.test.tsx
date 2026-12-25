import { renderToStaticMarkup } from 'react-dom/server';
import { Welcome } from '../Welcome';

describe('the welcome on the server (A2)', () => {
  it.each(['/', '/services', '/roster'])('renders nothing at all for %s', (path) => {
    expect(renderToStaticMarkup(<Welcome path={path} live="quiet" />)).toBe('');
  });
});
