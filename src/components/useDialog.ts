import { useEffect, useRef } from 'react';

/**
 * Modal basics: Escape closes it, focus moves into the dialog when it opens
 * and returns to the element that opened it when it closes.
 * Escape already handled by something inside (an image popup, a dropdown) is ignored.
 */
export function useDialog<T extends HTMLElement>(onClose: () => void, canClose = true) {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  const canCloseRef = useRef(canClose);
  onCloseRef.current = onClose;
  canCloseRef.current = canClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus({ preventScroll: true });
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !canCloseRef.current) return;
      event.preventDefault();
      onCloseRef.current();
    };
    // window listeners run after document ones, so inner popups get the key first.
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return dialogRef;
}
