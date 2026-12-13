import { fixturePlan, ACT } from '@/v3/workspace/fixtures/data';
import { rippleText } from '../ripple';

const plan = fixturePlan({ canEdit: true });
const withSermon = (minutes: number) => plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, durationMinutes: minutes } : a));

describe('rippleText (D06)', () => {
  it('names the new start and end, how many later activities move and the new planned end', () => {
    expect(rippleText(withSermon(47), plan.serviceStartMinutes, ACT.sermon, 45, 47)).toEqual({
      lead: 'Starts 9:44 AM, ends 10:31 AM. Start time follows the activities before it.',
      effect: 'The 2 activities after this move 2 min later. Planned end is now 10:48 AM.',
    });
  });

  it('says earlier for a shorter activity and only the end for the last one', () => {
    expect(rippleText(withSermon(40), plan.serviceStartMinutes, ACT.sermon, 45, 40)?.effect).toBe(
      'The 2 activities after this move 5 min earlier. Planned end is now 10:41 AM.',
    );
    const last = plan.activities[plan.activities.length - 1];
    expect(rippleText(plan.activities.map((a) => (a.id === last.id ? { ...a, durationMinutes: 3 } : a)), plan.serviceStartMinutes, last.id, 2, 3)?.effect).toBe('Planned end is now 10:47 AM.');
    const one = plan.activities.slice(10, 12);
    expect(rippleText(one, 0, one[0].id, 45, 46)?.effect).toBe('The 1 activity after this moves 1 min later. Planned end is now 1:01 AM.');
  });

  it('shows no effect when the duration is back where it started, and nothing for an unknown activity', () => {
    expect(rippleText(withSermon(45), plan.serviceStartMinutes, ACT.sermon, 45, 45)?.effect).toBeNull();
    expect(rippleText(plan.activities, 0, 999, 1, 2)).toBeNull();
    expect(rippleText(plan.activities, plan.serviceStartMinutes, plan.activities[0].id, 10, 10)?.lead).toBe(
      'Starts 8:00 AM, ends 8:10 AM. Start time is the service start.',
    );
  });
});
