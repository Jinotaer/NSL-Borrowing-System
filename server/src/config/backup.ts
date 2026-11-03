// Local file backup format. This feature is deliberately offline-only: the
// services below read and write the local MongoDB, never Atlas.
export const BACKUP_FORMAT = 'labtrack-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_MANIFEST_FILE = 'manifest.json';
export const BACKUP_FILE_PREFIX = 'labtrack-backup';

// A lab database is text-only. 50 MB compressed is far above a normal semester
// and keeps the base64 upload inside the existing 100 MB JSON transport limit.
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
export const MAX_BACKUP_BASE64_CHARS = Math.ceil((MAX_BACKUP_BYTES * 4) / 3) + 4;
// Decompression guard: a small ZIP must not expand into an unbounded string.
export const MAX_BACKUP_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;

export const backupCollectionFile = (name: string) => `${name}.json`;
