import { loadServicesList, loadServicesPage } from '../loadServicesPage';
import { listServices } from '@/server-actions/v3/services/listServices';
import { getServicePlanningOptions } from '@/server-actions/v3/services/planningOptions';
import { listTemplates } from '@/server-actions/v3/templates/templateActions';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import type { AuthUser } from '@/types/AuthUser';

jest.mock('@/server-actions/v3/services/listServices', () => ({ listServices: jest.fn() }));
jest.mock('@/server-actions/v3/services/planningOptions', () => ({ getServicePlanningOptions: jest.fn() }));
jest.mock('@/server-actions/v3/templates/templateActions', () => ({ listTemplates: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/lib/runsheetChannelAccess', () => ({ runsheetHomeCampus: () => 'MNL' }));

const TEMPLATES = 30;

describe('loadServicesPage', () => {
  it('reads the activity count of every template, a bounded number at a time', async () => {
    (listServices as jest.Mock).mockResolvedValue({ ok: true, canPlan: true, groups: [], campuses: ['MNL'] });
    (getServicePlanningOptions as jest.Mock).mockResolvedValue({ campuses: [] });
    (listTemplates as jest.Mock).mockResolvedValue({
      success: true,
      defaults: [],
      templates: Array.from({ length: TEMPLATES }, (_, i) => ({
        id: 1000 + i,
        name: `Template ${i}`,
        campus: 'MNL',
        type: 'sunday',
        modifiedDateTime: null,
        canEdit: true,
      })),
    });
    let inFlight = 0;
    let peak = 0;
    (rockGetRunsheetDetails as jest.Mock).mockImplementation(async (id: number) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      const items = Array.from({ length: id - 1000 + 1 }, () => ({ isDeleted: false }));
      return { success: true, data: { items: [...items, { isDeleted: true }] } };
    });

    const page = await loadServicesPage({} as AuthUser);

    expect(page.templates).toHaveLength(TEMPLATES);
    expect(page.templates.map((t) => t.activityCount)).toEqual(Array.from({ length: TEMPLATES }, (_, i) => i + 1));
    expect(rockGetRunsheetDetails).toHaveBeenCalledTimes(TEMPLATES);
    expect(peak).toBeLessThanOrEqual(6);
  });
});


describe('requested campus', () => {
  beforeEach(() => {
    (listServices as jest.Mock).mockResolvedValue({ ok: true, canPlan: true, groups: [], campuses: ['MNL', 'BNE'] });
    (getServicePlanningOptions as jest.Mock).mockResolvedValue({ campuses: [] });
  });

  it('opens an offered campus and rejects out-of-scope, malformed and repeated values', async () => {
    expect((await loadServicesList({} as AuthUser, 'BNE')).initialCampus).toBe('BNE');
    for (const requested of ['SEL', 'bne', '', ['BNE', 'MNL']]) {
      expect((await loadServicesList({} as AuthUser, requested)).initialCampus).toBe('MNL');
    }
  });

  it('keeps the single offered campus', async () => {
    (listServices as jest.Mock).mockResolvedValue({ ok: true, canPlan: true, groups: [], campuses: ['MNL'] });
    expect((await loadServicesList({} as AuthUser, 'BNE')).initialCampus).toBe('MNL');
  });
});
