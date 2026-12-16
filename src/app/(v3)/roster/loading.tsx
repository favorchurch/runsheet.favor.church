import { PageSkeleton } from '@/v3/shell/PageSkeleton';

// The same line RosterScreen shows. It is repeated here because RosterScreen is a client module,
// and a server file cannot read a value exported from one.
const ROSTER_SUB = 'Your Rock roster assignments';

export default function RosterLoading() {
  return <PageSkeleton title="Roster" sub={ROSTER_SUB} />;
}
