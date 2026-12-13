/**
 * @file useDialogA11y.js
 * @description Keyboard and focus behaviour shared by every modal dialog.
 *
 * A dialog that only looks modal is a trap for keyboard and screen-reader users.
 * This hook:
 *  - moves focus inside the dialog when it opens,
 *  - keeps Tab / Shift+Tab cycling within the dialog,
 *  - closes on Escape,
 *  - restores focus to the trigger when it closes.
 */
import { useEffect, useRef } from 'react';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * @param {Element|null|undefined} root
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute?.('disabled') &&
      element.getAttribute?.('aria-hidden') !== 'true'
  );
}

/**
 * @param {{
 *   active?: boolean,
 *   onClose?: () => void,
 *   containerRef?: { current: HTMLElement|null },
 *   initialFocusRef?: { current: HTMLElement|null },
 * }} [options]
 */
export function useDialogA11y({
  active = true,
  onClose,
  containerRef,
  initialFocusRef,
} = {}) {
  const previouslyFocused = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active || typeof document === 'undefined') return undefined;

    const container =
      containerRef?.current || document.querySelector('[role="dialog"][aria-modal="true"]');
    previouslyFocused.current = document.activeElement;

    const focusables = getFocusableElements(container);
    const initial = initialFocusRef?.current || focusables[0] || container;
    initial?.focus?.();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;

      const items = getFocusableElements(container);
      if (items.length === 0) {
        event.preventDefault();
        container?.focus?.();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const activeElement = document.activeElement;
      const inside = typeof container?.contains === 'function' && container.contains(activeElement);

      if (event.shiftKey && (activeElement === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeElement === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      const trigger = previouslyFocused.current;
      if (trigger && typeof trigger.focus === 'function') trigger.focus();
    };
  }, [active, containerRef, initialFocusRef]);
}

export default useDialogA11y;

// End of useDialogA11y.js

// Accessibility: Manages Escape-key dismissal and focus restoration for dialog modals.
