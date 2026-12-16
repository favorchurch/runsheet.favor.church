import { resolveMotionMode } from '../mode';

describe('resolveMotionMode', () => {
  it('is expressive by default', () => {
    expect(resolveMotionMode({ systemReduced: false, serviceRunning: false })).toBe('expressive');
  });

  it('is calm for a running service', () => {
    expect(resolveMotionMode({ systemReduced: false, serviceRunning: true })).toBe('calm');
    expect(resolveMotionMode({ preference: 'expressive', systemReduced: false, serviceRunning: true })).toBe('calm');
  });

  it('is reduced when the system asks for reduced motion and the preference follows the system', () => {
    expect(resolveMotionMode({ systemReduced: true, serviceRunning: false })).toBe('reduced');
    expect(resolveMotionMode({ preference: 'system', systemReduced: true, serviceRunning: false })).toBe('reduced');
  });

  it('lets reduced win over a running service', () => {
    expect(resolveMotionMode({ systemReduced: true, serviceRunning: true })).toBe('reduced');
    expect(resolveMotionMode({ preference: 'reduced', systemReduced: false, serviceRunning: true })).toBe('reduced');
  });

  it('honours an explicit Reduced pick without the system setting', () => {
    expect(resolveMotionMode({ preference: 'reduced', systemReduced: false, serviceRunning: false })).toBe('reduced');
  });

  it.each([null, undefined, 'calm', 'Reduced', ''])('follows the system for an unknown stored preference %p', (stored) => {
    const preference = stored as never;
    expect(resolveMotionMode({ preference, systemReduced: true, serviceRunning: false })).toBe('reduced');
    expect(resolveMotionMode({ preference, systemReduced: false, serviceRunning: false })).toBe('expressive');
  });

  it('honours an explicit Expressive pick over the system setting', () => {
    expect(resolveMotionMode({ preference: 'expressive', systemReduced: true, serviceRunning: false })).toBe('expressive');
  });
});
