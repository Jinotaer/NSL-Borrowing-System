import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';

let transporter: Transporter | null = null;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
  }
  return transporter;
}

export const EmailService = {
  isConfigured() {
    return Boolean(env.SMTP_USER && env.SMTP_PASS);
  },

  async sendPasswordResetCode(to: string, code: string, fullName: string) {
    if (!this.isConfigured()) {
      // Lab machines often run offline: never fail the reset flow in dev/test.
      // The code is server-logged so staff setup can continue without SMTP.
      if (env.NODE_ENV === 'production') {
        throw new AppError(ErrorCodes.EMAIL_SEND_FAILED, 'Email service is not configured', 503);
      }
      logger.warn({ to }, `[dev] password reset code for ${fullName}: ${code}`);
      return;
    }
    try {
      await getTransporter().sendMail({
        from: env.SMTP_FROM,
        to,
        subject: 'Your LabTrack password reset code',
        text:
          `Hi ${fullName},\n\n` +
          `Your LabTrack password reset code is: ${code}\n\n` +
          `It expires in ${env.RESET_CODE_TTL_MINUTES} minutes. ` +
          `If you did not request this, ignore this email.\n\n— LabTrack`,
      });
    } catch (e) {
      logger.error({ err: e, to }, 'Failed to send password reset email');
      throw new AppError(ErrorCodes.EMAIL_SEND_FAILED, 'Could not send the reset email. Try again later.', 503);
    }
  },
};
