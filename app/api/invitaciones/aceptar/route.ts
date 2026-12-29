import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  signRefreshToken,
  signToken,
} from '@/lib/jwt';
import { hashInvitationToken, isInvitationUsable } from '@/lib/tenant/invitations';
import { checkQuotaGate } from '@/lib/subscriptions/entitlements';
import { generateRememberToken, hashRememberToken, parseUserAgent } from '@/lib/remember-device';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const AcceptInviteSchema = z.object({
  token: z.string().min(10).optional(),
  code: z.string().min(4).max(12).optional(),
  nombre: z.string().min(2, 'Escribe tu nombre completo').max(100).trim(),
  correo: z.string().email('Correo electrónico no válido').max(254).trim().toLowerCase(),
  telefono: z.string().max(30).trim().optional().nullable(),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').max(128),
  clientType: z.enum(['web', 'mobile']).optional(),
});

export async function POST(req: NextRequest) {
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || 'desconocido';
  const platformHeader = req.headers.get('x-client-platform') || '';

  try {
    const parsed = AcceptInviteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Datos inválidos' },
        { status: 400 },
      );
    }

    const { token, code, nombre, correo, telefono, password, clientType } = parsed.data;
    if (!token && !code) {
      return NextResponse.json({ error: 'Enlace o código de invitación requerido' }, { status: 400 });
    }

    const isMobileClient =
      clientType === 'mobile' || platformHeader.toLowerCase().startsWith('capacitor-');

    const invite = await prisma.invitacionEmpleado.findFirst({
      where: token
        ? { tokenHash: hashInvitationToken(token) }
        : { codigoCorto: code!.trim().toUpperCase() },
      include: { negocio: true },
    });

    if (!invite || !invite.negocio.activo) {
      return NextResponse.json({ error: 'Invitación no válida' }, { status: 404 });
    }

    const usability = isInvitationUsable(invite);
    if (!usability.ok) {
      return NextResponse.json(
        { error: 'Esta invitación ya no está vigente. Pide una nueva al administrador del local.' },
        { status: 410 },
      );
    }

    const quota = await checkQuotaGate(invite.negocioId, 'staff');
    if (!quota.allowed) return quota.response;

    const existingEmail = await prisma.empleado.findUnique({
      where: { correo },
      select: { id: true },
    });
    if (existingEmail) {
      return NextResponse.json(
        { error: 'Ese correo ya está registrado en NovaCita. Usa otro correo.' },
        { status: 409 },
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const defaultHorario = {
      lunes: [{ inicio: '09:00', fin: '19:00' }],
      martes: [{ inicio: '09:00', fin: '19:00' }],
      miercoles: [{ inicio: '09:00', fin: '19:00' }],
      jueves: [{ inicio: '09:00', fin: '19:00' }],
      viernes: [{ inicio: '09:00', fin: '19:00' }],
      sabado: [{ inicio: '09:00', fin: '17:00' }],
      domingo: [],
    };

    const empleado = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.invitacionEmpleado.updateMany({
        where: { id: invite.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new Error('INVITE_ALREADY_USED');
      }

      return tx.empleado.create({
        data: {
          negocioId: invite.negocioId,
          nombre,
          correo,
          telefono: telefono || null,
          passwordHash,
          especialidad: invite.especialidad,
          horario: defaultHorario,
          rol: invite.rol,
          activo: true,
          esAgendable: invite.esAgendable,
        },
        select: { id: true, nombre: true, correo: true, rol: true, negocioId: true },
      });
    });

    const accessToken = await signToken({
      id: empleado.id,
      email: empleado.correo,
      rol: empleado.rol,
      negocioId: empleado.negocioId,
    });
    const refreshToken = await signRefreshToken({ id: empleado.id });
    const rememberToken = generateRememberToken();

    await prisma.dispositivoRecordado.create({
      data: {
        userId: empleado.id,
        tokenHash: hashRememberToken(rememberToken),
        userAgent,
        ipAddress,
        deviceName: isMobileClient ? `NovaCita App (${platformHeader || 'Móvil'})` : parseUserAgent(userAgent),
        expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        lastUsedAt: new Date(),
      },
    });

    await logAudit({
      negocioId: invite.negocioId,
      action: 'STAFF_INVITATION_ACCEPTED',
      module: 'USUARIOS',
      status: 'SUCCESS',
      userId: empleado.id,
      userName: empleado.nombre,
      userEmail: empleado.correo,
      userRole: empleado.rol,
      entityType: 'Empleado',
      entityId: empleado.id,
      entityName: empleado.nombre,
      description: `${empleado.nombre} se unió al local "${invite.negocio.nombre}" por invitación.`,
      ipAddress,
      userAgent,
    });

    const payload: Record<string, unknown> = {
      mensaje: `¡Bienvenido a ${invite.negocio.nombre}!`,
      usuario: {
        id: empleado.id,
        nombre: empleado.nombre,
        email: empleado.correo,
        rol: empleado.rol,
        negocioId: empleado.negocioId,
      },
      negocio: {
        id: invite.negocio.id,
        nombre: invite.negocio.nombre,
        subtitulo: invite.negocio.subtitulo,
      },
    };
    if (isMobileClient) {
      payload.accessToken = accessToken;
      payload.refreshToken = refreshToken;
      payload.rememberToken = rememberToken;
    }

    const res = NextResponse.json(payload, { status: 201 });
    res.cookies.set('access_token', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
      path: '/',
    });
    res.cookies.set('refresh_token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
      path: '/api/auth/refresh',
    });
    res.cookies.set('remember_token', rememberToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 24 * 60 * 60,
      path: '/',
    });
    return res;
  } catch (error: any) {
    if (error?.message === 'INVITE_ALREADY_USED') {
      return NextResponse.json({ error: 'Esta invitación ya fue aceptada.' }, { status: 409 });
    }
    console.error('[ACCEPT_INVITE_ERROR]', error);
    return NextResponse.json({ error: 'No se pudo activar tu cuenta. Intenta de nuevo.' }, { status: 500 });
  }
}
