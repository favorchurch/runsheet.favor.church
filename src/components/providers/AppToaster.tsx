'use client';

import { Toaster } from 'react-hot-toast';

/** Toasts from the classic forms. Mounted for every route: V3 opens the classic event forms in its dialogs. */
export function AppToaster() {
  return (
    <Toaster
      position="bottom-right"
      toastOptions={{
        duration: 3500,
        style: {
          background: '#0f172a',
          color: '#ffffff',
          fontSize: '13px',
          fontWeight: 500,
          borderRadius: '8px',
          padding: '10px 14px',
          boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
        },
        success: {
          iconTheme: {
            primary: '#10b981',
            secondary: '#ffffff',
          },
        },
        error: {
          iconTheme: {
            primary: '#ef4444',
            secondary: '#ffffff',
          },
        },
      }}
    />
  );
}
