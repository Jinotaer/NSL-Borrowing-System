import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createScanDeduper, isUnitCode, normalizeScan, type ScanDeduper } from '../lib/scan';

// USB HID scanners behave as keyboards: focus the input on open and submit as
// soon as a complete unit code arrives. Enter/Tab still work as fallbacks for
// hand entry and scanners with a suffix, but they are not required.
export function useBarcodeScannerFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return ref;
}

export function useBarcodeSubmit(onScan: (code: string) => void) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const dedupeRef = useRef<ScanDeduper | null>(null);
  if (!dedupeRef.current) dedupeRef.current = createScanDeduper();
  const lastSubmitAt = useRef(0);

  const submit = useCallback((raw: string) => {
    const code = normalizeScan(raw);
    if (!code) return;
    if (!dedupeRef.current?.(code)) return;
    lastSubmitAt.current = Date.now();
    onScanRef.current(code);
  }, []);

  return {
    submit,
    onKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit(e.currentTarget.value);
        return;
      }
      // Tab is a common scanner suffix. Do not steal Tab from keyboard users
      // unless the value is a complete code (or we just submitted one and the
      // scanner's suffix arrived after the field was cleared).
      if (e.key === 'Tab' && !e.shiftKey) {
        const value = e.currentTarget.value;
        if (isUnitCode(value)) {
          e.preventDefault();
          submit(value);
          return;
        }
        if (Date.now() - lastSubmitAt.current <= 300) {
          e.preventDefault();
        }
      }
    },
  };
}

// Safety net for scans that arrive while focus is on a button, the page
// background, or a select. It deliberately ignores text controls so borrower
// details and return notes are never hijacked.
export function useGlobalScanFallback(onScan: (code: string) => void, enabled = true) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    let buffer = '';
    let resetTimer: number | undefined;
    let suppressTerminatorUntil = 0;

    const clearTimer = () => {
      if (resetTimer !== undefined) {
        window.clearTimeout(resetTimer);
        resetTimer = undefined;
      }
    };
    const reset = () => {
      buffer = '';
      clearTimer();
    };
    const flush = () => {
      const code = normalizeScan(buffer);
      reset();
      if (!isUnitCode(code)) return;
      // A scanner normally sends Enter/Tab after the data. Swallow that
      // terminator so it cannot activate a focused button (e.g. Confirm return).
      suppressTerminatorUntil = Date.now() + 300;
      onScanRef.current(code);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;

      const target = event.target as HTMLElement | null;
      if (target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      )) return;

      const now = Date.now();
      if ((event.key === 'Enter' || event.key === 'Tab') && now < suppressTerminatorUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (event.key === 'Escape' || event.key === 'Backspace') {
        reset();
        return;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        if (isUnitCode(buffer)) {
          event.preventDefault();
          event.stopPropagation();
          flush();
        } else {
          reset();
        }
        return;
      }

      if (event.key.length !== 1) return;
      buffer += event.key;
      if (isUnitCode(buffer)) {
        event.preventDefault();
        event.stopPropagation();
        flush();
        return;
      }

      clearTimer();
      resetTimer = window.setTimeout(reset, 400);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      reset();
    };
  }, [enabled]);
}
