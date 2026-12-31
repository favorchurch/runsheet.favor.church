import ServicesPage from '@/app/(v3)/(list)/services/page';
import { loadServicesList } from '../loadServicesPage';
import { requireV3User } from '@/v3/signin/gate';

const mockCookie = jest.fn();
jest.mock('next/headers', () => ({ cookies: async () => ({ get: mockCookie }) }));
jest.mock('@/v3/events/events.css', () => ({}));
jest.mock('@/v3/services/services.css', () => ({}));
jest.mock('@/v3/templates/templates.css', () => ({}));
jest.mock('@/v3/ui/mini-loading.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/lib/v3/services/servicePermissions', () => ({ plannerCampuses: () => [] }));
jest.mock('@/v3/events/access', () => ({ eventAccess: () => null }));
jest.mock('../loadServicesPage', () => ({ loadServicesList: jest.fn(), loadServicesTemplates: jest.fn() }));
jest.mock('../ServicesPageClient', () => ({ ServicesPageClient: () => null }));
jest.mock('@/server-actions/v3/batch/createBatch', () => ({}));
jest.mock('@/server-actions/v3/batch/getBatchOptions', () => ({}));
jest.mock('@/server-actions/v3/services/createService', () => ({}));
jest.mock('@/server-actions/v3/services/getScheduleChoices', () => ({}));
jest.mock('@/server-actions/v3/templates/templateActions', () => ({}));

it('passes the requested campus to the scoped Services list', async () => {
  const user = { contact: { id: 7 } };
  jest.mocked(requireV3User).mockResolvedValue(user as never);
  await ServicesPage({ searchParams: Promise.resolve({ campus: 'BNE' }) });
  expect(loadServicesList).toHaveBeenCalledWith(user, 'BNE');
});

it.each([[undefined, true], ['hidden', false]])('draws the list as this device left it (%s)', async (value, shown) => {
  jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
  mockCookie.mockReturnValue(value && { value });
  const page = await ServicesPage({ searchParams: Promise.resolve({}) });
  expect(page.props).toMatchObject({ awaitingShown: shown });
  expect(mockCookie).toHaveBeenCalledWith('runsheet-v3-awaiting');
});
