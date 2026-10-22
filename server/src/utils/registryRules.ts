import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';

// Rules shared by registration and the edit/move flow. Keeping them here means
// serial handling cannot drift between services.

/**
 * Equipment serials are optional. A blank value becomes `undefined` so the
 * partial unique index on `units.serialNumber` never indexes an empty string —
 * otherwise only one serial-less unit could exist.
 */
export function normalizeEquipmentSerial(serial: string | undefined): string | undefined {
  const value = serial?.trim();
  if (!value) return undefined;
  if (value.length > 100) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Serial number must be 100 characters or fewer.', 400);
  }
  return value;
}

export function requireCatalogName(name: string | undefined): string {
  const value = name?.trim() ?? '';
  if (value.length < 2 || value.length > 150) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Name must be between 2 and 150 characters.',
      400,
    );
  }
  return value;
}

/** Mongo's duplicate-key error, raised by the unique indexes as a race backstop. */
export function isDuplicateKeyError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: number }).code === 11000;
}
