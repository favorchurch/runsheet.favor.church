'use client';

import { ArrowLeftIcon, CheckIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';
import { CREATE_MESSAGES } from '@/lib/v3/services/createServiceInput';
import ServicesLoading from '@/app/(v3)/services/loading';
import { SERVICE_FIXTURE } from '@/v3/fixtures/gallery/serviceFixture';
import { AppShell } from '@/v3/shell/AppShell';
import { ActivityRow, IconButton } from '@/v3/ui';
import { TemplateMoreMenu } from '@/v3/templates/TemplateMoreMenu';
import { EMPTY_START, NEW_SCHEDULE, templateValue, validateNewService, type NewServiceForm } from '../model';
import { ROCK_REJECTED_ALERT, type NewServiceSheetProps } from '../NewServiceSheet';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesPageData } from '../types';
import {
  FIXTURE_EVENT_GROUPS,
  FIXTURE_NOW,
  FIXTURE_TEMPLATES,
  PLANNER,
  fixtureData,
  fixtureServiceActions,
  fixtureTemplateActions,
  seededChoices,
} from './data';
import '@/v3/shell/shell.css';
import '../services.css';
import '@/v3/templates/templates.css';

const BASE_FORM: NewServiceForm = {
  startFrom: templateValue(901),
  campus: 'MNL',
  type: 'sunday',
  date: '2026-12-20',
  schedule: '',
  name: '',
  repeats: 'once',
  startTime: '',
  endTime: '',
  days: [],
  lastDate: '',
};

function Screen({
  canAddSchedules = true,
  sheet = null,
  form,
  sheetProps,
  scrollTo,
  campuses,
  groups,
  templates,
}: {
  canAddSchedules?: boolean;
  sheet?: 'newService' | 'newTemplate' | null;
  form?: Partial<NewServiceForm>;
  sheetProps?: Partial<NewServiceSheetProps>;
  scrollTo?: 'templates' | 'bottom';
  campuses?: ServicesPageData['campuses'];
  groups?: ServicesPageData['groups'];
  templates?: ServicesPageData['templates'];
}) {
  useEffect(() => {
    if (scrollTo === 'bottom') window.scrollTo(0, document.body.scrollHeight);
    if (scrollTo === 'templates') document.querySelector('.v3-tpl')?.scrollIntoView({ block: 'start' });
  }, [scrollTo]);
  const full = { ...BASE_FORM, ...form };
  return (
    <AppShell user={PLANNER} rosterCount={1} current="services">
      <ServicesScreen
        data={{ ...fixtureData(canAddSchedules), ...(campuses ? { campuses } : null), ...(groups ? { groups } : null), ...(templates ? { templates } : null) }}
        serviceActions={fixtureServiceActions(canAddSchedules)}
        templateActions={fixtureTemplateActions}
        initialSheet={sheet}
        now={FIXTURE_NOW}
        sheetProps={{
          initialForm: full,
          initialChoices: seededChoices(full, canAddSchedules),
          onCreated: () => undefined,
          ...sheetProps,
        }}
      />
    </AppShell>
  );
}

/** M12 and D04: Services, planner who also serves, Manila. */
export const ServicesList = () => <Screen />;
/** cards-event-services: a two-session special event is one card, beside two separate Sunday services. */
export const ServicesEventCard = () => <Screen campuses={['MNL']} groups={FIXTURE_EVENT_GROUPS} />;
/** Services for a planner with one campus: the second line reads "Manila campus" and there is no campus picker (T3). */
export const ServicesOneCampus = () => <Screen campuses={['MNL']} />;
/** Services with no services for a one-campus planner: the second line keeps "Manila campus" (T3). */
export const ServicesEmpty = () => (
  <AppShell user={PLANNER} rosterCount={1} current="services">
    <ServicesScreen
      data={{ ...fixtureData(true), campuses: ['MNL'], groups: [] }}
      serviceActions={fixtureServiceActions(true)}
      templateActions={fixtureTemplateActions}
      now={FIXTURE_NOW}
    />
  </AppShell>
);
/** The real Services loading route (src/app/(v3)/services/loading.tsx) inside the shell: the campus line shows while the list loads (T3). */
export const ServicesLoadingState = () => (
  <AppShell user={PLANNER} rosterCount={1} current="services">
    <ServicesLoading />
  </AppShell>
);
/** M51: the Templates section. */
export const TemplatesList = () => <Screen scrollTo="templates" />;
/** D19: Services scrolled to Templates, desktop. */
export const ServicesTemplates = () => <Screen scrollTo="bottom" />;
/** Runsheet 255: "Sunday with sections" beside the current Sunday Service template, which stays the default. */
export const SectionTemplates = () => (
  <Screen
    scrollTo="templates"
    templates={[
      FIXTURE_TEMPLATES[0],
      { ...FIXTURE_TEMPLATES[0], id: 904, name: 'Sunday with sections', isDefault: false, activityCount: 15, updated: '2026-12-13' },
      ...FIXTURE_TEMPLATES.slice(1),
    ]}
  />
);

/** M46: New service with Rock schedules for the date. */
export const NewServiceSchedules = () => <Screen sheet="newService" />;
/** M13: New service submitted with no schedule chosen. */
export const NewServiceError = () => (
  <Screen sheet="newService" sheetProps={{ initialErrors: { schedule: CREATE_MESSAGES.scheduleWithAdd } }} />
);

const ONE_TIME: Partial<NewServiceForm> = {
  type: 'events',
  date: '2026-12-31',
  schedule: NEW_SCHEDULE,
  name: 'New Year Eve Thanksgiving',
  startTime: '21:00',
  endTime: '23:30',
};
/** M47: New schedule, One time. */
export const NewScheduleOneTime = () => <Screen sheet="newService" form={ONE_TIME} />;

const WEEKLY_BAD: NewServiceForm = {
  ...BASE_FORM,
  type: 'youth',
  date: '2026-12-16',
  repeats: 'weekly',
  schedule: NEW_SCHEDULE,
  name: 'Youth Midweek',
  startTime: '19:00',
  endTime: '18:00',
};
/** M48: Weekly with an end before the start and no day chosen. */
export const NewScheduleWeeklyErrors = () => (
  <Screen
    sheet="newService"
    form={WEEKLY_BAD}
    sheetProps={{ initialErrors: validateNewService(WEEKLY_BAD, true) }}
  />
);
/** M49: Rock did not accept the schedule; entries kept. */
export const NewScheduleRockFailed = () => (
  <Screen sheet="newService" form={ONE_TIME} sheetProps={{ initialAlert: ROCK_REJECTED_ALERT }} />
);
/** M50: no permission to add schedules, and none in Rock for the date. */
export const NewServiceNoSchedulePermission = () => (
  <Screen sheet="newService" canAddSchedules={false} form={{ type: 'events', date: '2026-12-31' }} />
);
/** D18: New schedule, Weekly on Wednesday, desktop. */
export const NewScheduleWeekly = () => (
  <Screen
    sheet="newService"
    form={{ ...WEEKLY_BAD, endTime: '21:00', days: ['WE'] }}
  />
);
/** M52: New template. */
export const NewTemplate = () => <Screen sheet="newTemplate" form={{ startFrom: EMPTY_START }} />;

/** M53 to M55: a template open in the service workspace, with its More menu or a dialog. */
function TemplateWorkspace({ dialog, openMenu }: { dialog?: 'settings' | 'delete'; openMenu?: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const template = FIXTURE_TEMPLATES[0];
  useEffect(() => {
    if (openMenu) document.querySelector<HTMLButtonElement>('.v3-svc-tools [aria-haspopup="menu"]')?.click();
  }, [openMenu]);
  return (
    <AppShell user={PLANNER} rosterCount={1} current="services">
      <header className="v3-svc-top">
        <div className="v3-svc-bar">
          <IconButton label="Back to Services" icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} />
          <div className="v3-svc-ttl">
            <h1>{template.name}</h1>
            <p className="v3-svc-sub">Template · Manila. New services start from this.</p>
          </div>
          <div className="v3-svc-tools">
            <span className="v3-sync" role="status">
              <CheckIcon aria-hidden="true" className="v3-ic-s" />
              Saved
            </span>
            <TemplateMoreMenu
              template={template}
              templates={FIXTURE_TEMPLATES}
              campusOptions={{ campus: 'MNL', types: ['sunday', 'youth', 'kids', 'events'] }}
              actions={fixtureTemplateActions}
              initialDialog={dialog ?? null}
              navigate={() => undefined}
            />
          </div>
        </div>
      </header>
      <section className="v3-tl" aria-label="Cards">
        <ul>
          {SERVICE_FIXTURE.activities.map((act) => (
            <ActivityRow
              key={act.id}
              start={act.start}
              duration={act.duration}
              title={act.title}
              people={act.people}
              sub={act.sub}
              expanded={Boolean(open[act.id])}
              onToggle={() => setOpen((prev) => ({ ...prev, [act.id]: !prev[act.id] }))}
            >
              {act.sub ? <p>{act.sub}</p> : null}
            </ActivityRow>
          ))}
        </ul>
      </section>
    </AppShell>
  );
}

export const TemplateMoreMenuOpen = () => <TemplateWorkspace openMenu />;
export const TemplateSettings = () => <TemplateWorkspace dialog="settings" />;
export const TemplateDelete = () => <TemplateWorkspace dialog="delete" />;
