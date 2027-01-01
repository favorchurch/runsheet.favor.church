/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { WorkspaceBar } from '../WorkspaceBar';

/** Issue 740: the tabs stand between Undo and Redo and the format tools; on a phone they lead the bar. */
describe('WorkspaceBar order beside the tabs', () => {
  const order = (props: { tabsFirst?: boolean; tabs?: boolean }) => {
    const { container } = render(
      <WorkspaceBar
        state="edit"
        layout="bulk"
        onEdit={() => undefined}
        onFinish={() => undefined}
        onLayoutChange={() => undefined}
        tools={<button>undo</button>}
        formatTools={props.tabs === false ? undefined : <button>format</button>}
        zoom={<button>zoom</button>}
        tabs={props.tabs === false ? undefined : <button>tabs</button>}
        tabsFirst={props.tabsFirst}
      />,
    );
    return [...container.querySelectorAll('button')].map((button) => button.textContent);
  };

  it('is undo, tabs, format, zoom, Cards, Table', () => {
    expect(order({})).toEqual(['undo', 'tabs', 'format', 'zoom', 'Cards', 'Table']);
  });
  it('has the tabs first on a phone', () => {
    expect(order({ tabsFirst: true })).toEqual(['tabs', 'undo', 'format', 'zoom', 'Cards', 'Table']);
  });
  it('keeps Undo and Redo on a phone when the day has no tabs', () => {
    expect(order({ tabsFirst: true, tabs: false })).toEqual(['undo', 'zoom', 'Cards', 'Table']);
  });
});
