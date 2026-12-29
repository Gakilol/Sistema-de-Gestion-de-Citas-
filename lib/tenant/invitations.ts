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

export function formatShortInviteCode(rawCode: string): string {
  const clean = rawCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function parseInviteInput(
  raw: string,
): { mode: 'code' | 'token'; value: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/invitacion\/([a-zA-Z0-9_-]{10,})/);
  if (urlMatch?.[1]) {
    return { mode: 'token', value: urlMatch[1] };
  }

  const normalizedCode = trimmed.replace(/[\s-]+/g, '').toUpperCase();
  if (/^[A-Z0-9]{4,12}$/.test(normalizedCode)) {
    return { mode: 'code', value: normalizedCode };
  }

  if (/^[a-fA-F0-9]{24,}$/.test(trimmed)) {
    return { mode: 'token', value: trimmed };
  }

  return null;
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
  downloadUrl?: string | null;
  phone?: string | null;
}

export function buildStaffInvitationMessage(input: StaffInvitationMessageInput): string {
  const formattedCode = formatShortInviteCode(input.shortCode);
  const lines = [
    `Hola ${input.staffName} 👋`,
    '',
    `Te invité a unirte al equipo de *${input.businessName}* en *NovaCita* (gratis para ti, va cubierto por el local).`,
    '',
    `Opción 1 — Entra directo por este enlace:`,
    input.inviteUrl,
    '',
    `Opción 2 — Si ya descargaste la app NovaCita:`,
    `Abre la app → toca *"Unirme a una barbería"* y escribe el código: *${formattedCode}* (${input.shortCode})`,
  ];

  if (input.downloadUrl) {
    lines.push('', `Descarga la app aquí:`, input.downloadUrl);
  }

  lines.push('', `(Invitación válida por ${INVITATION_TTL_HOURS} horas)`);
  return lines.join('\n');
}

export function buildStaffInvitationWhatsAppUrl(input: StaffInvitationMessageInput): string {
  const message = buildStaffInvitationMessage(input);
  const normalizedPhone = input.phone ? normalizePhone(input.phone) : null;
  if (normalizedPhone) {
    return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
