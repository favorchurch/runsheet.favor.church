import { describe, expect, it } from '@jest/globals';
import { groupSchedulerUrl, rockWebOrigin } from './rockSchedulerLink';

describe('rockWebOrigin', () => {
  it.each([
    ['https://rock.favor.church/api', 'https://rock.favor.church'],
    ['https://rock-preview.favor.church/api/', 'https://rock-preview.favor.church'],
    [' https://rock-finance.favor.church ', 'https://rock-finance.favor.church'],
  ])('takes the host from %s', (api, origin) => {
    expect(rockWebOrigin(api)).toBe(origin);
  });

  it.each([[''], [undefined], [null], ['not a url'], ['javascript:alert(1)'], ['ftp://rock.favor.church']])(
    'gives no origin for %p',
    (value) => {
      expect(rockWebOrigin(value as string | null | undefined)).toBeNull();
    },
  );
});

describe('groupSchedulerUrl', () => {
  const origin = 'https://rock.favor.church';

  it("opens one team's page with the service time chosen", () => {
    expect(groupSchedulerUrl(origin, { scheduleId: 565, groupIds: [19100] })).toBe(
      'https://rock.favor.church/GroupScheduler/19100?ScheduleIds=565',
    );
  });

  it("narrows a team's page to the role's slots", () => {
    expect(groupSchedulerUrl(origin, { scheduleId: 565, groupIds: [19095], locationIds: [498, 499] })).toBe(
      'https://rock.favor.church/GroupScheduler/19095?ScheduleIds=565&LocationIds=498,499',
    );
  });

  it('opens several teams at once, each team once, without a role filter', () => {
    expect(groupSchedulerUrl(origin, { scheduleId: 565, groupIds: [19100, 19109, 19100], locationIds: [1] })).toBe(
      'https://rock.favor.church/GroupScheduler?GroupIds=19100,19109&ScheduleIds=565',
    );
  });

  it('follows the configured host, so preview links go to preview Rock', () => {
    expect(groupSchedulerUrl('https://rock-preview.favor.church', { scheduleId: 1109, groupIds: [19100] })).toBe(
      'https://rock-preview.favor.church/GroupScheduler/19100?ScheduleIds=1109',
    );
  });

  it.each([
    ['no host', null, { scheduleId: 565, groupIds: [19100] }],
    ['no schedule', origin, { scheduleId: 0, groupIds: [19100] }],
    ['no team', origin, { scheduleId: 565, groupIds: [] }],
    ['a team id that is not an id', origin, { scheduleId: 565, groupIds: [Number.NaN] }],
  ])('gives no link for %s', (_label, host, target) => {
    expect(groupSchedulerUrl(host, target)).toBeNull();
  });
});
