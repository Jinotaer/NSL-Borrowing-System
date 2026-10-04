import { isValidUnitQr } from '../utils/ids';
import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';

export function assertValidQr(qrCode: string): string {
  const normalized = qrCode.trim().toUpperCase();
  if (!isValidUnitQr(normalized)) {
    throw new AppError(ErrorCodes.INVALID_QR, 'Invalid QR format. Expected LT-UNIT-XXXXXX', 400);
  }
  return normalized;
}
