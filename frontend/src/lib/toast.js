/**
 * @file toast.js
 * @description User feedback notification system with support for success, error, and info toasts.
 */
let nextId = 1;
const listeners = new Set();

export function showToast(message, type = 'info', duration = 3500) {
  const toast = { id: nextId++, message, type, duration };
  listeners.forEach((listener) => listener(toast));
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Toast: Lightweight event-based notification dispatcher for user action feedback.
