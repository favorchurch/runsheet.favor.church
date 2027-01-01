/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { startTransition, useState } from 'react';
import { AccessGate } from '@/v3/arrival/AccessGate';
import { ShellContext, type ShellContextValue } from '@/v3/shell/ShellContext';
import { Streamed } from '../Streamed';

/*
 * A refresh keeps the list on screen until the new one is in, for the same access. When the server answers with
 * other access, what the earlier access showed goes at once, also while the new list is still being read (issue 647).
 */
jest.mock('next/navigation', () => ({ usePathname: () => '/services', useRouter: () => ({ refresh: jest.fn() }) }));

interface Read {
  stamp: string;
  list: Promise<string>;
  templates: Promise<string>;
}

function List({ name, templates }: { name: string; templates: Promise<string> }) {
  const [text, setText] = useState('');
  return (
    <>
      <p>{name}</p>
      <input value={text} onChange={(event) => setText(event.target.value)} />
      <Streamed value={templates} fallback={<p>Loading templates</p>}>
        {(found) => <p>{found}</p>}
      </Streamed>
    </>
  );
}

let show: (read: Read) => void;
function Page({ first }: { first: Read }) {
  const [read, setRead] = useState(first);
  show = setRead;
  // The same person throughout.
  const shell = { confirmed: { personId: 4021, campuses: [], accessStamp: read.stamp } } as unknown as ShellContextValue;
  return (
    <ShellContext.Provider value={shell}>
      <AccessGate stamp={read.stamp}>
        <Streamed value={read.list} fallback={<p>Loading services</p>}>
          {(name) => <List name={name} templates={read.templates} />}
        </Streamed>
      </AccessGate>
    </ShellContext.Provider>
  );
}

function later() {
  let settle!: (value: string) => void;
  const value = new Promise<string>((resolve) => {
    settle = resolve;
  });
  return { value, settle: (text: string) => act(async () => settle(text)) };
}

async function openThenRefresh(stamp: string) {
  await act(async () => void render(<Page first={{ stamp: 'both campuses', list: Promise.resolve('Old list'), templates: Promise.resolve('Old templates') }} />));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed' } });
  expect(screen.getByText('Old templates')).toBeVisible();
  const [list, templates] = [later(), later()];
  // As Next shows the answer to a refresh.
  await act(async () => startTransition(() => show({ stamp, list: list.value, templates: templates.value })));
  return { list, templates };
}

it('hides what the earlier access showed as soon as the answer names other access, and keeps what was typed', async () => {
  const { list, templates } = await openThenRefresh('one campus');
  expect(screen.getByText('Old list')).not.toBeVisible();
  expect(screen.getByText('Old templates')).not.toBeVisible();
  expect(screen.getByText('Loading services')).toBeVisible();

  await list.settle('New list');
  expect(screen.getByText('New list')).toBeVisible();
  expect(screen.getByText('Old templates')).not.toBeVisible();
  expect(screen.getByText('Loading templates')).toBeVisible();
  await templates.settle('New templates');
  expect(screen.getByText('New templates')).toBeVisible();
  expect(screen.queryByText(/Old/)).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('Typed');
});

it('keeps the list until the new one is in while the access is the same', async () => {
  const { list, templates } = await openThenRefresh('both campuses');
  expect(screen.getByText('Old list')).toBeVisible();
  expect(screen.queryByText('Loading services')).not.toBeInTheDocument();
  await templates.settle('New templates');
  await list.settle('New list');
  expect(screen.getByText('New list')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('Typed');
});
