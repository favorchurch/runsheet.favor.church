'use client';

import { EllipsisHorizontalIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import {
  ActivityRow,
  AssignmentRow,
  Button,
  ConflictChoice,
  DateTile,
  Dialog,
  Menu,
  Note,
  PageTitle,
  RunsheetIcon,
  RunsheetLockup,
  SegmentedSwitch,
  Select,
  Stepper,
  Tag,
  TextArea,
  TextField,
} from '@/v3/ui';

const today = <DateTile weekday="Sun" day={13} month="Dec" label="Sunday 13 December" />;

/** Every primitive in every SPEC section 7 state, from fixture data. */
export function PrimitivesGallery() {
  const [dialog, setDialog] = useState(false);
  const [seg, setSeg] = useState<'timeline' | 'bulk'>('timeline');
  const [open, setOpen] = useState(true);
  const [choice, setChoice] = useState<'mine' | 'theirs' | null>('mine');
  const [minutes, setMinutes] = useState(15);
  const [view, setView] = useState('All');

  return (
    <main id="main" className="v3-gallery">
      <PageTitle>Primitives</PageTitle>

      <section aria-labelledby="g-btn">
        <h2 id="g-btn">Buttons</h2>
        <div className="v3-btns">
          <Button variant="primary">Create runsheet</Button>
          <Button variant="primary" busy busyLabel="Creating in Rock">
            Create runsheet
          </Button>
          <Button variant="primary" disabled disabledReason="Needs a connection">
            Accept
          </Button>
          <Button icon={<PlusIcon aria-hidden="true" className="v3-ic" />}>Add below</Button>
          <Button busy>Saving</Button>
          <Button disabled>Duplicate</Button>
          <Button variant="danger" icon={<TrashIcon aria-hidden="true" className="v3-ic" />}>
            Delete
          </Button>
          <Button variant="quiet">Mark as seen</Button>
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
        </div>
      </section>

      <section aria-labelledby="g-seg">
        <h2 id="g-seg">Segmented switch and menus</h2>
        <div className="v3-btns">
          <SegmentedSwitch
            label="Layout"
            value={seg}
            onChange={setSeg}
            options={[
              { value: 'timeline', label: 'Timeline' },
              { value: 'bulk', label: 'Bulk edit' },
            ]}
          />
          <Menu
            label="More actions"
            placement="start"
            trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
            items={[
              { id: 'up', label: 'Move up' },
              { id: 'down', label: 'Move down', disabled: true },
              { id: 'dup', label: 'Duplicate' },
              { id: 'del', label: 'Delete', danger: true, separatorBefore: true },
            ]}
          />
          <Menu
            label={`View: ${view}`}
            placement="start"
            selectable
            triggerClassName="v3-btn"
            trigger={<span>View: {view}</span>}
            items={['All', 'Platform', 'Band'].map((name) => ({
              id: name,
              label: name,
              selected: name === view,
              onSelect: () => setView(name),
            }))}
          />
        </div>
      </section>

      <section aria-labelledby="g-fields" className="v3-panel">
        <h2 id="g-fields">Fields</h2>
        <TextField label="Schedule name" defaultValue="Sunday 9:00 AM" />
        <TextField label="Title" hint="Required" error="Enter a title." defaultValue="" />
        <TextField label="Detail" status={<span className="v3-fstate">Saving</span>} defaultValue="Pray out of worship" />
        <Select label="Campus" defaultValue="manila">
          <option value="manila">Manila</option>
          <option value="brisbane">Brisbane</option>
        </Select>
        <TextArea label="Team note" defaultValue="Lights to 40% for prayer." />
        <Stepper label="Duration" value={minutes} onChange={setMinutes} />
      </section>

      <section aria-labelledby="g-status">
        <h2 id="g-status">Status</h2>
        <div className="v3-btns">
          <Tag tone="ok">Confirmed</Tag>
          <Tag tone="warn">Needs response</Tag>
          <Tag tone="bad">Not saved</Tag>
          <Tag tone="quiet">Declined</Tag>
        </div>
        <Note tone="warn">Rock is not answering. Showing the last saved names.</Note>
      </section>

      <section aria-labelledby="g-rows">
        <h2 id="g-rows">Rows</h2>
        <ul className="v3-rows">
          <ActivityRow
            start="9:00 AM"
            duration="15 min"
            title="Fast Songs"
            people="Ana Lopez, Carlo Mendoza"
            sub="Morning Mercies · Higher Than the Hills"
            expanded={open}
            onToggle={() => setOpen((value) => !value)}
          >
            <p>Band intro then straight into the first song.</p>
          </ActivityRow>
          <ActivityRow start="9:15 AM" duration="3 min" title="MC1" sync="saving" expanded={false} onToggle={() => {}} />
          <ActivityRow start="9:18 AM" duration="20 min" title="Slow Songs" sync="notSaved" expanded={false} onToggle={() => {}} />
          <ActivityRow start="9:38 AM" duration="5 min" title="MC2" quiet expanded={false} onToggle={() => {}} />
        </ul>
        <ul className="v3-rows">
          <AssignmentRow date={today} title="Sunday Service · 9:00 AM" meta="Camera 2 · Broadcast" state="needsResponse" />
          <AssignmentRow date={today} title="Sunday Service · 11:00 AM" meta="Camera 2" state="sending" />
          <AssignmentRow date={today} title="Youth Service" meta="Lights" state="failed" onRetry={() => {}} />
          <AssignmentRow
            date={today}
            title="Sunday Service · 5:00 PM"
            meta="Audio"
            state="needsResponse"
            offlineReason="You are offline. Responses need a connection."
          />
          <AssignmentRow date={today} title="Sunday Service · 7:00 PM" meta="Audio" state="confirmed" />
        </ul>
        <div role="radiogroup" aria-label="Detail of MC2" className="v3-panel">
          <ConflictChoice who="Yours" value="Pray out of worship" checked={choice === 'mine'} onChoose={() => setChoice('mine')} />
          <ConflictChoice
            who="Paolo Reyes, 9:31 AM"
            value="Pray out of worship, then offering"
            checked={choice === 'theirs'}
            onChoose={() => setChoice('theirs')}
          />
        </div>
      </section>

      <section aria-labelledby="g-logo">
        <h2 id="g-logo">Logo</h2>
        <div className="v3-btns">
          <RunsheetIcon />
          <RunsheetLockup />
        </div>
      </section>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Delete activity"
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Delete
            </Button>
          </>
        }
      >
        <p>MC2 will be removed from this runsheet. You can undo right after.</p>
      </Dialog>
    </main>
  );
}
