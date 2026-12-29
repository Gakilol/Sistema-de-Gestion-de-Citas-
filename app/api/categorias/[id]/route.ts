import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = requireTenantContext(req);
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
      return NextResponse.json({ error: 'Solo los administradores y soporte técnico pueden editar categorías' }, { status: 403 });
    }

    const existingCat = await prisma.categoria.findFirst({
      where: { id, negocioId: ctx.negocioId },
    });
    if (!existingCat) {
      return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
    }

    const body = await req.json();
    const { nombre, color, orden, activo } = body;

    const dataToUpdate: any = {};
    if (nombre !== undefined) {
      if (!nombre || nombre.trim() === '') {
        return NextResponse.json({ error: 'El nombre no puede estar vacío' }, { status: 400 });
      }
      const existente = await prisma.categoria.findFirst({
        where: {
          negocioId: ctx.negocioId,
          nombre: nombre.trim(),
          NOT: { id },
        },
      });
      if (existente) {
        return NextResponse.json({ error: 'Ya existe otra categoría con este nombre' }, { status: 400 });
      }
      dataToUpdate.nombre = nombre.trim();
    }

    if (color !== undefined) dataToUpdate.color = color;
    if (orden !== undefined) dataToUpdate.orden = Number(orden);
    if (activo !== undefined) dataToUpdate.activo = Boolean(activo);

    const categoria = await prisma.categoria.update({
      where: { id },
      data: dataToUpdate,
    });

    if (nombre !== undefined) {
      await prisma.servicio.updateMany({
        where: { categoria_id: id, negocioId: ctx.negocioId },
        data: { categoria: nombre.trim() },
      });
    }

    return NextResponse.json({ categoria, mensaje: 'Categoría actualizada exitosamente' }, { status: 200 });
  } catch (error: any) {
    console.error('[CATEGORIA_PATCH_ERROR]', error);
    return NextResponse.json({ error: 'Error al actualizar la categoría' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = requireTenantContext(req);
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
      return NextResponse.json({ error: 'Solo los administradores y soporte técnico pueden eliminar categorías' }, { status: 403 });
    }

    const existingCat = await prisma.categoria.findFirst({
      where: { id, negocioId: ctx.negocioId },
    });
    if (!existingCat) {
      return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
    }

    const serviciosAsociados = await prisma.servicio.count({
      where: { categoria_id: id, negocioId: ctx.negocioId },
    });

    if (serviciosAsociados > 0) {
      return NextResponse.json(
        {
          error: `No se puede eliminar la categoría porque tiene ${serviciosAsociados} servicio(s) asociado(s). Reasigna o elimina los servicios antes de eliminar la categoría.`,
        },
        { status: 400 },
      );
    }

    await prisma.categoria.delete({ where: { id } });
    return NextResponse.json({ mensaje: 'Categoría eliminada exitosamente' }, { status: 200 });
  } catch (error: any) {
    console.error('[CATEGORIA_DELETE_ERROR]', error);
    return NextResponse.json({ error: 'Error al eliminar la categoría' }, { status: 500 });
  }
}
