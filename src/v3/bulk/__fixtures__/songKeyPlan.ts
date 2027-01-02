import type { ServicePlan } from '@/lib/v3/plan/types';
import { ACT } from '@/v3/workspace/fixtures/data';

/** The plan with a song and its key on Fast Songs, so the Table shows that song's key button. */
export function songKeyPlan(plan: ServicePlan): ServicePlan {
  return {
    ...plan,
    songKeysEnabled: true,
    activities: plan.activities.map((activity) =>
      activity.id === ACT.fastSongs ? { ...activity, songItemId: 555, songKeys: 'Bb', fields: { ...activity.fields, SONGITEMID: '555', SONGKEYS: 'Bb' } } : activity,
    ),
  };
}
