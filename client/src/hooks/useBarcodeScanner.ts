import { useEffect, useRef, type KeyboardEvent } from 'react';

// USB HID scanners behave as keyboards: focus the input on open, submit on Enter.
// This is deliberately not a camera/decode flow — a commodity lab scanner needs
// no driver and no permission, and the same input accepts a hand-typed code.
export function useBarcodeScannerFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return ref;
}

/** Parse a scanner keystroke stream: Enter terminates the code. */
export function useBarcodeSubmit(onScan: (code: string) => void) {
  return {
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = e.currentTarget.value.trim().toUpperCase();
        if (v) onScan(v);
      }
    },
  };
}