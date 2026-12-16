/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { shellFixtures } from '../fixtures';
import { ServicesEmpty, ServicesList, ServicesLoadingState, ServicesOneCampus } from '@/v3/services/fixtures/ServicesFixtures';

// The renders import stylesheets, which Jest cannot load. Styles are build-time only.
jest.mock('../shell.css', () => ({}));
jest.mock('@/v3/services/services.css', () => ({}));
jest.mock('@/v3/templates/templates.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/dev/v3/services-one-campus'), useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }));

const sub = () => document.querySelector('.v3-top-sub')?.textContent;

describe('services-one-campus gallery fixture (SPEC 14.21 T3)', () => {
  it('is served by the shell fixtures and the registry', () => {
    expect(shellFixtures['services-one-campus']).toBeDefined();
    expect(fixtureRegistry['services-one-campus']).toBe(shellFixtures['services-one-campus']);
  });

  it('shows the campus line and no campus picker, where M12 counts services and has the picker', () => {
    const one = render(<ServicesOneCampus />);
    expect(sub()).toBe('Manila campus');
    expect(screen.queryByRole('button', { name: /^Campus:/ })).toBeNull();
    one.unmount();

    render(<ServicesList />);
    expect(sub()).toMatch(/^\d+ services you can open$/);
    expect(screen.getByRole('button', { name: 'Campus: Manila' })).toBeInTheDocument();
  });

  it('keeps the campus line while loading and when there are no services', () => {
    expect(shellFixtures['services-loading']).toBeDefined();
    expect(shellFixtures['services-empty']).toBeDefined();
    expect(fixtureRegistry['services-loading']).toBe(shellFixtures['services-loading']);
    expect(fixtureRegistry['services-empty']).toBe(shellFixtures['services-empty']);
    const loading = render(<ServicesLoadingState />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(sub()).toBe('Manila campus');
    loading.unmount();

    render(<ServicesEmpty />);
    expect(document.querySelector('.v3-svcs-empty')).not.toBeNull();
    expect(document.querySelector('.v3-svcs-grp')).toBeNull();
    expect(sub()).toBe('Manila campus');
  });
});
