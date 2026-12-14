/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FIXTURE_TEMPLATES } from '@/v3/services/fixtures/data';
import type { TemplateRecord } from '@/lib/v3/templates/model';
import { DeleteTemplateDialog, TemplateFormDialog } from '../TemplateDialogs';
import { TemplateMoreMenu } from '../TemplateMoreMenu';
import { TemplatesSection } from '../TemplatesSection';
import type { TemplateActions } from '../types';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const RECORD = (id: number): TemplateRecord => ({
  id,
  channelName: 'MNL // Communion Sunday // Runsheet Master Template',
  campus: 'MNL',
  name: 'Communion Sunday',
  type: 'sunday',
  isDefault: false,
  isLegacyMaster: false,
  migrated: true,
  modifiedDateTime: null,
});

type Result<K extends keyof TemplateActions> = ReturnType<TemplateActions[K]>;

function fakeActions() {
  return {
    createTemplate: jest.fn(async (_input: Parameters<TemplateActions['createTemplate']>[0]): Result<'createTemplate'> => ({
      success: true,
      template: RECORD(950),
    })),
    updateTemplateSettings: jest.fn(
      async (_id: number, _input: Parameters<TemplateActions['updateTemplateSettings']>[1]): Result<'updateTemplateSettings'> => ({
        success: true,
        template: RECORD(901),
      }),
    ),
    duplicateTemplate: jest.fn(async (_id: number, _input?: { name?: string }): Result<'duplicateTemplate'> => ({
      success: true,
      template: RECORD(951),
    })),
    deleteTemplate: jest.fn(async (_id: number): Result<'deleteTemplate'> => ({
      success: true,
      wasDefault: true,
      campus: 'MNL',
      type: 'sunday',
    })),
  } satisfies TemplateActions;
}

const CAMPUSES = [
  { campus: 'MNL' as const, types: ['sunday', 'youth', 'kids', 'events'] as const },
  { campus: 'BNE' as const, types: ['sunday'] as const },
].map((c) => ({ campus: c.campus, types: [...c.types] }));

beforeEach(() => push.mockReset());

describe('Templates section', () => {
  it('lists the campus templates with their details and opens them in the workspace', () => {
    render(<TemplatesSection campus="MNL" templates={FIXTURE_TEMPLATES} onNew={jest.fn()} currentYear={2026} />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
      ['/services/901', 'Sunday ServiceSunday · 18 activities · updated 2 Dec · Default for new Sunday services'],
      ['/services/902', 'Youth NightYouth · 11 activities · updated 14 Nov · Default for new Youth services'],
    ]);
  });

  it('shows an empty state and New template', () => {
    const onNew = jest.fn();
    render(<TemplatesSection campus="SEL" templates={FIXTURE_TEMPLATES} onNew={onNew} />);
    expect(screen.getByText('No templates for Seoul yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New template' }));
    expect(onNew).toHaveBeenCalled();
  });
});

describe('New template', () => {
  function open(actions = fakeActions(), onSaved = jest.fn()) {
    render(
      <TemplateFormDialog
        open
        mode="new"
        onClose={jest.fn()}
        campuses={CAMPUSES}
        initialCampus="MNL"
        templates={FIXTURE_TEMPLATES}
        serviceSources={[{ id: 101, campus: 'MNL', label: 'Sunday Service · 9:00 AM, Sun 13 Dec' }]}
        actions={actions}
        onSaved={onSaved}
      />,
    );
    return { actions, onSaved };
  }

  it('has Name, Campus, Type, Start from and the default checkbox', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'New template' })).toBeInTheDocument();
    expect(Array.from(screen.getByLabelText('Start from').querySelectorAll('option'), (o) => o.textContent)).toEqual([
      'Empty template',
      'Copy of Sunday Service template',
      'Copy of Youth Night template',
      'Copy of Sunday Service · 9:00 AM, Sun 13 Dec',
    ]);
    expect(screen.getByText(/Copying a service keeps its activities, durations and team notes/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Default for new Sunday services runsheets at Manila' })).not.toBeChecked();
  });

  it('requires a name before calling Rock', () => {
    const { actions } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    expect(screen.getByText('Enter a template name.')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(actions.createTemplate).not.toHaveBeenCalled();
  });

  it('creates from a copy, as the new default, and hands back the template', async () => {
    const { actions, onSaved } = open();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Communion Sunday' } });
    fireEvent.change(screen.getByLabelText('Start from'), { target: { value: 's:101' } });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText('Replaces Sunday Service as the default.')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create template' })));
    expect(actions.createTemplate).toHaveBeenCalledWith({
      name: 'Communion Sunday',
      campus: 'MNL',
      type: 'sunday',
      startFrom: { kind: 'service', channelId: 101 },
      isDefault: true,
    });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 950 }));
  });

  it('says what Rock left undone before opening a template created in part', async () => {
    const actions = fakeActions();
    actions.createTemplate.mockResolvedValueOnce({ success: true, template: RECORD(952), copyFailed: true });
    const { onSaved } = open(actions);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Communion Sunday' } });
    fireEvent.change(screen.getByLabelText('Start from'), { target: { value: 's:101' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create template' })));
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('The template was created, but its activities were not copied.');
    fireEvent.click(screen.getByRole('button', { name: 'Open template' }));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 952 }));
  });

  it('says when a new template was not made the default', async () => {
    const actions = fakeActions();
    actions.createTemplate.mockResolvedValueOnce({ success: true, template: RECORD(953), defaultFailed: true });
    const { onSaved } = open(actions);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Communion Sunday' } });
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create template' })));
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('it was not made the default');
  });

  it('keeps the form open with Rock\'s reason when it refuses', async () => {
    const actions = fakeActions();
    actions.createTemplate.mockResolvedValueOnce({ success: false, error: 'Template names cannot mention another campus.' });
    const { onSaved } = open(actions);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'BNE copy' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create template' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Template names cannot mention another campus.');
    expect(screen.getByLabelText('Name')).toHaveValue('BNE copy');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('limits types and copies to the chosen campus', () => {
    open();
    fireEvent.change(screen.getByLabelText('Campus'), { target: { value: 'BNE' } });
    expect(Array.from(screen.getByLabelText('Type').querySelectorAll('option'), (o) => o.textContent)).toEqual(['Sunday services']);
    expect(Array.from(screen.getByLabelText('Start from').querySelectorAll('option'), (o) => o.textContent)).toEqual([
      'Empty template',
      'Copy of Sunday Service template',
    ]);
  });
});

describe('Template settings and delete', () => {
  it('fixes the campus and saves name, type and default', async () => {
    const actions = fakeActions();
    const onSaved = jest.fn();
    render(
      <TemplateFormDialog
        open
        mode="settings"
        template={FIXTURE_TEMPLATES[0]}
        onClose={jest.fn()}
        campuses={CAMPUSES}
        templates={FIXTURE_TEMPLATES}
        actions={actions}
        onSaved={onSaved}
      />,
    );
    expect(screen.getByLabelText(/Campus/)).toBeDisabled();
    expect(screen.queryByLabelText('Start from')).toBeNull();
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.queryByText(/Replaces/)).toBeNull();
    expect(screen.getByText('Renaming or retyping a template does not change services already created from it.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sunday Main' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'events' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(actions.updateTemplateSettings).toHaveBeenCalledWith(901, { name: 'Sunday Main', type: 'events', isDefault: true });
    expect(onSaved).toHaveBeenCalled();
  });

  it('confirms delete, says what happens to the default, then deletes', async () => {
    const actions = fakeActions();
    const onDeleted = jest.fn();
    render(<DeleteTemplateDialog open template={FIXTURE_TEMPLATES[0]} onClose={jest.fn()} actions={actions} onDeleted={onDeleted} />);
    const dialog = screen.getByRole('dialog', { name: 'Delete this template?' });
    expect(dialog).toHaveTextContent('Sunday Service template, Manila. The template and its activities are removed for every planner.');
    expect(dialog).toHaveTextContent('It is the default for new Sunday services, so new ones will start from an empty runsheet');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete template' })));
    expect(actions.deleteTemplate).toHaveBeenCalledWith(901);
    expect(onDeleted).toHaveBeenCalled();
  });

  it('starts each open of the delete confirm fresh', async () => {
    const actions = fakeActions();
    actions.deleteTemplate.mockResolvedValueOnce({ success: false, error: 'You are not authorized for this template.' });
    const props = { template: FIXTURE_TEMPLATES[1], onClose: jest.fn(), actions, onDeleted: jest.fn() };
    const { rerender } = render(<DeleteTemplateDialog open {...props} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete template' })));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(<DeleteTemplateDialog open={false} {...props} />);
    rerender(<DeleteTemplateDialog open {...props} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the confirm open when Rock refuses the delete', async () => {
    const actions = fakeActions();
    actions.deleteTemplate.mockResolvedValueOnce({ success: false, error: 'You are not authorized for this template.' });
    const onDeleted = jest.fn();
    render(<DeleteTemplateDialog open template={FIXTURE_TEMPLATES[1]} onClose={jest.fn()} actions={actions} onDeleted={onDeleted} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete template' })));
    expect(screen.getByRole('alert')).toHaveTextContent('You are not authorized for this template.');
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('Template More menu', () => {
  function renderMenu(over: Partial<Parameters<typeof TemplateMoreMenu>[0]> = {}) {
    const actions = fakeActions();
    const navigate = jest.fn();
    const utils = render(
      <div className="v3">
        <TemplateMoreMenu
          template={FIXTURE_TEMPLATES[0]}
          templates={FIXTURE_TEMPLATES}
          campusOptions={CAMPUSES[0]}
          actions={actions}
          navigate={navigate}
          {...over}
        />
      </div>,
    );
    return { ...utils, actions, navigate };
  }

  it('offers settings, duplicate and delete', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'Template settings',
      'Duplicate template',
      'Delete template',
    ]);
  });

  it('opens settings and the delete confirm from the menu, in the V3 root', async () => {
    const { navigate, container } = renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Template settings' }));
    const settings = await screen.findByRole('dialog', { name: 'Template settings' });
    expect(container.querySelector('.v3')).toContainElement(settings);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete template' }));
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Delete template' })));
    expect(navigate).toHaveBeenCalledWith('/services');
  });

  it('duplicates and opens the copy', async () => {
    const { actions, navigate } = renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate template' })));
    expect(actions.duplicateTemplate).toHaveBeenCalledWith(901);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services/951'));
    expect(screen.getByRole('status')).toHaveTextContent('Template duplicated.');
  });

  it('renders nothing for someone who cannot edit the template', () => {
    renderMenu({ template: { ...FIXTURE_TEMPLATES[0], canEdit: false } });
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });
});
