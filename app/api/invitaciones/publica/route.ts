import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { hashInvitationToken, isInvitationUsable } from '@/lib/tenant/invitations';

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token')?.trim();
  const code = req.nextUrl.searchParams.get('code')?.trim().toUpperCase();

  if (!token && !code) {
    return NextResponse.json({ error: 'Falta el enlace o código de invitación' }, { status: 400 });
  }

  const invite = await prisma.invitacionEmpleado.findFirst({
    where: token ? { tokenHash: hashInvitationToken(token) } : { codigoCorto: code },
    include: {
      negocio: {
        select: { id: true, nombre: true, subtitulo: true, tipoNegocio: true, activo: true },
      },
    },
  });

  if (!invite || !invite.negocio.activo) {
    return NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });
  }

  const usability = isInvitationUsable(invite);
  if (!usability.ok) {
    const messages: Record<string, string> = {
      EXPIRED: 'Esta invitación expiró. Pídele al dueño del local que te envíe una nueva.',
      ACCEPTED: 'Esta invitación ya fue utilizada. Si ya creaste tu cuenta, inicia sesión.',
      REVOKED: 'Esta invitación fue cancelada por el administrador del local.',
    };
    return NextResponse.json({ error: messages[usability.reason], reason: usability.reason }, { status: 410 });
  }

  return NextResponse.json({
    invitacion: {
      nombreSugerido: invite.nombreSugerido,
      especialidad: invite.especialidad,
      rol: invite.rol,
      codigoCorto: invite.codigoCorto,
      expiresAt: invite.expiresAt,
      negocio: {
        nombre: invite.negocio.nombre,
        subtitulo: invite.negocio.subtitulo,
      },
    },
  });
}
