import type { ReactNode } from 'react';

export function VisuallyHidden({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span className="v3-vh" id={id}>
      {children}
    </span>
  );
}
