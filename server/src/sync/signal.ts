import { EventEmitter } from 'events';

// A tiny, dependency-free write signal. The Mongoose metadata plugin emits it
// after marking a document dirty. The sync scheduler subscribes and debounces,
// but only when a cloud target is configured, so ordinary unit tests never make
// network calls.
export const localWriteEvents = new EventEmitter();
localWriteEvents.setMaxListeners(5);

export function signalLocalWrite(collection?: string): void {
  localWriteEvents.emit('write', collection);
}

export function onLocalWrite(listener: (collection?: string) => void): () => void {
  localWriteEvents.on('write', listener);
  return () => localWriteEvents.off('write', listener);
}
