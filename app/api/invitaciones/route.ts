import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import {
  INVITATION_TTL_HOURS,
  buildStaffInvitationWhatsAppUrl,
  generateInvitationToken,
  generateShortInviteCode,
  hashInvitationToken,
} from '@/lib/tenant/invitations';
import { checkQuotaGate } from '@/lib/subscriptions/entitlements';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const CreateInvitationSchema = z.object({
  nombreSugerido: z.string().min(2, 'Escribe el nombre del colaborador').max(100).trim(),
  especialidad: z.string().max(100).trim().optional().nullable(),
  telefono: z.string().max(30).trim().optional().nullable(),
  rol: z.enum(['EMPLEADO', 'ADMIN']).default('EMPLEADO'),
  esAgendable: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'Solo administradores pueden ver las invitaciones.' }, { status: 403 });
  }

  const invitaciones = await prisma.invitacionEmpleado.findMany({
    where: {
      negocioId: ctx.negocioId,
      revokedAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: {
      id: true,
      nombreSugerido: true,
      especialidad: true,
      rol: true,
      esAgendable: true,
      codigoCorto: true,
      expiresAt: true,
      acceptedAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ invitaciones });
}

export async function POST(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'Solo administradores pueden invitar colaboradores.' }, { status: 403 });
  }

  const quota = await checkQuotaGate(ctx.negocioId, 'staff');
  if (!quota.allowed) return quota.response;

  const parsed = CreateInvitationSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Datos de invitación inválidos' },
      { status: 400 },
    );
  }

  const negocio = await prisma.negocio.findUnique({
    where: { id: ctx.negocioId },
    select: { nombre: true },
  });

  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationToken(rawToken);
  const shortCode = generateShortInviteCode();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 3600 * 1000);

  const invitacion = await prisma.invitacionEmpleado.create({
    data: {
      negocioId: ctx.negocioId,
      creadoPorId: ctx.userId,
      nombreSugerido: parsed.data.nombreSugerido,
      especialidad: parsed.data.especialidad || null,
      rol: parsed.data.rol,
      esAgendable: parsed.data.esAgendable,
      tokenHash,
      codigoCorto: shortCode,
      expiresAt,
    },
    select: {
      id: true,
      nombreSugerido: true,
      especialidad: true,
      rol: true,
      codigoCorto: true,
      expiresAt: true,
    },
  });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin;
  const inviteUrl = `${baseUrl}/invitacion/${rawToken}`;
  const downloadUrl = `${baseUrl}/descargar`;
  const whatsappUrl = buildStaffInvitationWhatsAppUrl({
    phone: parsed.data.telefono,
    businessName: negocio?.nombre || 'NovaCita',
    staffName: parsed.data.nombreSugerido,
    inviteUrl,
    downloadUrl,
    shortCode,
  });

  await logAudit({
    negocioId: ctx.negocioId,
    action: 'STAFF_INVITATION_CREATED',
    module: 'USUARIOS',
    status: 'SUCCESS',
    userId: ctx.userId,
    userRole: ctx.userRole,
    userEmail: ctx.userEmail,
    entityType: 'InvitacionEmpleado',
    entityId: invitacion.id,
    entityName: invitacion.nombreSugerido,
    description: `Invitación creada para ${invitacion.nombreSugerido} (${invitacion.rol}).`,
    ipAddress: getClientIp(req.headers),
    userAgent: req.headers.get('user-agent') || undefined,
  });

  return NextResponse.json(
    {
      invitacion,
      inviteUrl,
      whatsappUrl,
      mensaje: 'Invitación lista para compartir por WhatsApp',
    },
    { status: 201 },
  );
}
