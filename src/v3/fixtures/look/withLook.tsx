import type { ComponentType } from 'react';
import type { Look } from '@/v3/type-controls/look';
import { LookStamp } from './LookStamp';

/** The fixture, rendered in this look from the first paint. */
export function withLook(look: Look, Fixture: ComponentType): ComponentType {
  return function LookFixture() {
    return (
      <>
        <LookStamp look={look} />
        <Fixture />
      </>
    );
  };
}
