/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesListData, ServicesTemplates } from '../types';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/services',
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const { templates, templatesError, ...LIST } = fixtureData();

async function setup() {
  const list = deferred<ServicesListData>();
  const tpl = deferred<ServicesTemplates>();
  await act(async () => {
    render(
      <ServicesScreen
        data={list.promise}
        templates={tpl.promise}
        serviceActions={fixtureServiceActions()}
        templateActions={fixtureTemplateActions}
        now={new Date('2026-12-13T09:47:00+08:00')}
        online
      />,
    );
  });
  return { list, tpl };
}

describe('Services while its reads are in flight', () => {
  it('shows the page bar, a disabled filter line and one loading line before any data arrives', async () => {
    await setup();
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading services' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Filter services' })).toBeDisabled();
  });

  it('fills the list without waiting for the templates, which keep their own heading and loading line', async () => {
    const { list } = await setup();
    await act(async () => list.resolve(LIST));
    expect(screen.queryByRole('status', { name: 'Loading services' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Templates' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading templates' })).toBeInTheDocument();
    // New service waits for the templates it offers.
    expect(screen.getByRole('button', { name: 'New service' })).toBeDisabled();
  });

  it('shows the templates and enables New service once they arrive', async () => {
    const { list, tpl } = await setup();
    await act(async () => list.resolve(LIST));
    await act(async () => tpl.resolve({ templates, templatesError }));
    expect(screen.queryByRole('status', { name: 'Loading templates' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New service' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'New template' })).toBeInTheDocument();
  });
});
