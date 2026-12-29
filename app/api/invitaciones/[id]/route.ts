import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const { id } = await params;
  const inv = await prisma.invitacionEmpleado.findFirst({
    where: { id, negocioId: ctx.negocioId },
    select: { id: true, acceptedAt: true },
  });

  if (!inv) {
    return NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });
  }
  if (inv.acceptedAt) {
    return NextResponse.json({ error: 'Esta invitación ya fue aceptada' }, { status: 400 });
  }

  await prisma.invitacionEmpleado.update({
    where: { id: inv.id },
    data: { revokedAt: new Date() },
  });

  return NextResponse.json({ mensaje: 'Invitación revocada' });
}
