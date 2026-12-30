import { useMemo, useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixturePrepClient } from '@/v3/prep/fixtures/client';
import { withStart } from '@/v3/prep/model';
import type { PrepHost } from '@/v3/prep/types';
import { Screen, world, type ScreenProps, type World } from './cardsDraft';

export { world };
export const EIGHT = 8 * 60;
export const NINE = 9 * 60;

export interface PrepProps extends ScreenProps {
  w: World;
  rock: ReturnType<typeof fixturePrepClient>;
  event?: number | null;
  dateKey?: string | null;
  personId?: number;
  from?: ServicePlan;
}

export function Prepped({ w, rock, event = NINE, dateKey = '2026-12-13', personId, from = w.plan, ...props }: PrepProps) {
  const [start, setStart] = useState(from.serviceStartMinutes);
  const plan = useMemo(() => withStart(from, start), [from, start]);
  const prep = useMemo<PrepHost>(() => ({ event, dateKey, personId, client: rock, onStart: setStart }), [event, dateKey, personId, rock]);
  return <Screen world={w} plan={plan} prep={prep} {...props} />;
}
