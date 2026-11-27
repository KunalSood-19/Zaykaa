import { useEffect, useState } from 'react';
import { subscribeToasts } from '../lib/toast.js';
import './toast.css';

export default function ToastViewport() {
  const [toasts, setToasts] = useState([]);

  useEffect(
    () =>
      subscribeToasts((toast) => {
        setToasts((current) => [...current, toast]);
        if (toast.duration > 0) {
          window.setTimeout(() => {
            setToasts((current) => current.filter((item) => item.id !== toast.id));
          }, toast.duration);
        }
      }),
    []
  );

  return (
    <div className="react-toast-container" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`}>
          <span>{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() =>
              setToasts((current) => current.filter((item) => item.id !== toast.id))
            }
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

// Viewport: Floating toast container rendering active notification queue with auto-dismiss.
