import { createHoldGate } from '../holdGate';

describe('hold gate (SPEC 14.2, 14.9)', () => {
  it('applies an update at once when nothing is held', () => {
    const gate = createHoldGate();
    const apply = jest.fn();
    gate.defer(apply);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(gate.waiting()).toBe(0);
  });

  it('defers every update while a finger is down and applies them in order on release', () => {
    const gate = createHoldGate();
    const order: string[] = [];
    const release = gate.hold('finger');
    gate.defer(() => order.push('text'), 'content');
    gate.defer(() => order.push('insert'), 'structural');
    expect(order).toEqual([]);
    expect(gate.waiting()).toBe(2);
    release();
    expect(order).toEqual(['text', 'insert']);
    expect(gate.waiting()).toBe(0);
  });

  it('defers while a swiped row is open', () => {
    const gate = createHoldGate();
    const apply = jest.fn();
    const release = gate.hold('open-row');
    gate.defer(apply);
    expect(apply).not.toHaveBeenCalled();
    release();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('holds a structural update while a swiped row is open and applies it when the row closes', () => {
    const gate = createHoldGate();
    const structural = jest.fn();
    const content = jest.fn();
    const release = gate.hold('open-row');
    gate.defer(structural, 'structural');
    gate.defer(content, 'content');
    expect(structural).not.toHaveBeenCalled();
    expect(content).not.toHaveBeenCalled();
    expect(gate.waiting('structural')).toBe(1);
    expect(gate.waiting('content')).toBe(1);
    release();
    expect(structural).toHaveBeenCalledTimes(1);
    expect(content).toHaveBeenCalledTimes(1);
  });

  it('applies content when the open row closes while still reordering, keeping structural waiting', () => {
    const gate = createHoldGate();
    const structural = jest.fn();
    const content = jest.fn();
    const reorder = gate.hold('reordering');
    const row = gate.hold('open-row');
    gate.defer(structural, 'structural');
    gate.defer(content, 'content');
    row();
    expect(content).toHaveBeenCalledTimes(1);
    expect(structural).not.toHaveBeenCalled();
    reorder();
    expect(structural).toHaveBeenCalledTimes(1);
  });

  it('stops applying the rest when an update takes a hold, and resumes on its release', () => {
    const gate = createHoldGate();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const hold = gate.hold('finger');
    gate.defer(() => {
      order.push('first');
      release = gate.hold('open-row');
    });
    gate.defer(() => order.push('second'));
    hold();
    expect(order).toEqual(['first']);
    expect(gate.waiting()).toBe(1);
    release();
    expect(order).toEqual(['first', 'second']);
  });

  it('applies queued updates even when a subscriber throws', () => {
    const gate = createHoldGate();
    const apply = jest.fn();
    gate.subscribe(() => {
      throw new Error('listener');
    });
    const release = gate.hold('finger');
    expect(() => gate.defer(apply)).toThrow('listener');
    expect(gate.waiting()).toBe(1);
    expect(() => release()).toThrow('listener');
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('while reordering, applies content changes at once and holds order, insert and delete', () => {
    const gate = createHoldGate();
    const content = jest.fn();
    const structural = jest.fn();
    const done = gate.hold('reordering');
    gate.defer(content, 'content');
    gate.defer(structural, 'structural');
    expect(content).toHaveBeenCalledTimes(1);
    expect(structural).not.toHaveBeenCalled();
    expect(gate.waiting('structural')).toBe(1);
    expect(gate.waiting('content')).toBe(0);
    done();
    expect(structural).toHaveBeenCalledTimes(1);
  });

  it('keeps structural updates waiting when a finger lifts but the order is still being rearranged', () => {
    const gate = createHoldGate();
    const content = jest.fn();
    const structural = jest.fn();
    const reorder = gate.hold('reordering');
    const finger = gate.hold('finger');
    gate.defer(content, 'content');
    gate.defer(structural, 'structural');
    finger();
    expect(content).toHaveBeenCalledTimes(1);
    expect(structural).not.toHaveBeenCalled();
    reorder();
    expect(structural).toHaveBeenCalledTimes(1);
  });

  it('waits for every hold, not just the first release', () => {
    const gate = createHoldGate();
    const apply = jest.fn();
    const a = gate.hold('finger');
    const b = gate.hold('open-row');
    gate.defer(apply);
    a();
    expect(apply).not.toHaveBeenCalled();
    expect(gate.isHeld()).toBe(true);
    b();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(gate.isHeld()).toBe(false);
  });

  it('counts two holds of one reason and ignores a repeated release', () => {
    const gate = createHoldGate();
    const apply = jest.fn();
    const first = gate.hold('finger');
    const second = gate.hold('finger');
    gate.defer(apply);
    first();
    first();
    expect(gate.isHeld('finger')).toBe(true);
    expect(apply).not.toHaveBeenCalled();
    second();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('notifies subscribers as updates queue and drain, and stops after unsubscribe', () => {
    const gate = createHoldGate();
    const seen: number[] = [];
    const off = gate.subscribe(() => seen.push(gate.waiting()));
    const release = gate.hold('finger');
    gate.defer(() => undefined);
    release();
    expect(seen).toEqual([1, 0]);
    off();
    const again = gate.hold('finger');
    gate.defer(() => undefined);
    again();
    expect(seen).toEqual([1, 0]);
  });

  it('still applies the rest and rethrows when a deferred update fails', () => {
    const gate = createHoldGate();
    const after = jest.fn();
    const release = gate.hold('finger');
    gate.defer(() => {
      throw new Error('boom');
    });
    gate.defer(after);
    expect(() => release()).toThrow('boom');
    expect(after).toHaveBeenCalledTimes(1);
    expect(gate.waiting()).toBe(0);
  });
});
