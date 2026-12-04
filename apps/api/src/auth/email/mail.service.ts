import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { OtpPurpose } from './otp.service.js';

const SUBJECTS: Record<OtpPurpose, string> = {
    signup: 'Your verification code',
    reset: 'Your password reset code',
};

const INTROS: Record<OtpPurpose, string> = {
    signup: 'Use this code to confirm your email address:',
    reset: 'Use this code to choose a new password:',
};

/**
 * Sends one-time codes over SMTP (any provider: Brevo, Resend, Mailjet...).
 *
 * Without SMTP_HOST, development writes the code to the server log so the
 * flow can be tested locally. Production never logs codes: it answers 503.
 */
@Injectable()
export class MailService {
    private readonly logger = new Logger(MailService.name);
    private readonly transporter: Transporter | null;
    private readonly from: string;
    private readonly production: boolean;

    constructor(config: ConfigService) {
        this.production = config.get<string>('NODE_ENV') === 'production';
        const host = config.get<string>('SMTP_HOST')?.trim();
        const user = config.get<string>('SMTP_USER')?.trim();
        this.from = config.get<string>('MAIL_FROM')?.trim() || user || '';
        this.transporter = host
            ? nodemailer.createTransport({
                host,
                port: Number(config.get('SMTP_PORT') ?? 587),
                // Port 465 is TLS from the start; 587 upgrades with STARTTLS.
                secure: Number(config.get('SMTP_PORT') ?? 587) === 465,
                auth: user ? { user, pass: config.get<string>('SMTP_PASSWORD') ?? '' } : undefined,
            })
            : null;
        if (!this.transporter && this.production) {
            this.logger.warn('SMTP_HOST is empty: email signup and password reset are unavailable.');
        }
    }

    async sendVerificationCode(
        email: string,
        code: string,
        ttlMinutes: number,
        purpose: OtpPurpose = 'signup',
    ): Promise<void> {
        if (!this.transporter) {
            if (this.production) {
                throw new ServiceUnavailableException(
                    'Email delivery is not configured. Please sign in with Google or try again later.',
                );
            }
            // DEV ONLY: no mail server, so the code goes to the log.
            this.logger.log(
                `[DEV ONLY] ${purpose} code for ${email}: ${code} (valid for ${ttlMinutes} min)`,
            );
            return;
        }

        const text = `${INTROS[purpose]}\n\n${code}\n\nIt expires in ${ttlMinutes} minutes. If you did not ask for it, ignore this email.`;
        try {
            await this.transporter.sendMail({
                from: this.from,
                to: email,
                subject: SUBJECTS[purpose],
                text,
                html: `<p>${INTROS[purpose]}</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It expires in ${ttlMinutes} minutes. If you did not ask for it, ignore this email.</p>`,
            });
        } catch (error) {
            this.logger.error(`Could not send the ${purpose} code: ${(error as Error).message}`);
            throw new ServiceUnavailableException('The email could not be sent. Please try again in a moment.');
        }
    }
}
