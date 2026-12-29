import crypto from 'crypto';
import { getRememberDeviceSecret } from '@/lib/security-secrets';
import { normalizePhone } from '@/lib/phone';

export const INVITATION_TTL_HOURS = 72;

const SHORT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateInvitationToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function generateShortInviteCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
  }
  return code;
}

export function hashInvitationToken(token: string): string {
  const secret = getRememberDeviceSecret();
  if (!secret) throw new Error('INVITATION_SECRET_NOT_CONFIGURED');
  return crypto
    .createHmac('sha256', secret)
    .update(`staff-invite:${token}`)
    .digest('hex');
}

export type InvitationUsabilityResult =
  | { ok: true }
  | { ok: false; reason: 'EXPIRED' | 'ACCEPTED' | 'REVOKED' };

export function isInvitationUsable(
  invite: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null },
  now: Date = new Date(),
): InvitationUsabilityResult {
  if (invite.revokedAt) return { ok: false, reason: 'REVOKED' };
  if (invite.acceptedAt) return { ok: false, reason: 'ACCEPTED' };
  if (invite.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'EXPIRED' };
  return { ok: true };
}

export interface StaffInvitationMessageInput {
  businessName: string;
  staffName: string;
  inviteUrl: string;
  shortCode: string;
  phone?: string | null;
}

export function buildStaffInvitationMessage(input: StaffInvitationMessageInput): string {
  return [
    `Hola ${input.staffName} 👋`,
    '',
    `Te invité a unirte al equipo de *${input.businessName}* en NovaCita para manejar tus citas directo desde el celular.`,
    '',
    `Toca este enlace para activar tu cuenta:`,
    input.inviteUrl,
    '',
    `Código de acceso: ${input.shortCode}`,
    `(Válido por ${INVITATION_TTL_HOURS} horas)`,
  ].join('\n');
}

export function buildStaffInvitationWhatsAppUrl(input: StaffInvitationMessageInput): string {
  const message = buildStaffInvitationMessage(input);
  const normalizedPhone = input.phone ? normalizePhone(input.phone) : null;
  if (normalizedPhone) {
    return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
