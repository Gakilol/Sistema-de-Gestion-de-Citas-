import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

export async function GET(req: NextRequest) {
  try {
    const ctx = requireTenantContext(req);
    if (!ctx) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const [config, negocioRecord] = await Promise.all([
      prisma.configuracion.findUnique({ where: { negocioId: ctx.negocioId } }),
      prisma.negocio.findUnique({
        where: { id: ctx.negocioId },
        select: { nombre: true, subtitulo: true, telefonoWhatsapp: true, zonaHoraria: true, tipoNegocio: true, slug: true },
      }),
    ]);

    const mergedNegocio = {
      nombre: negocioRecord?.nombre ?? 'NovaCita',
      subtitulo: negocioRecord?.subtitulo ?? 'Salón & Barber',
      whatsapp: negocioRecord?.telefonoWhatsapp ?? '',
      zona_horaria: negocioRecord?.zonaHoraria ?? 'America/Costa_Rica',
      ...((config?.negocio as Record<string, unknown> | null) ?? {}),
    };

    return NextResponse.json({
      config: {
        ...(config ?? {}),
        negocio: mergedNegocio,
      },
    });
  } catch (err: any) {
    console.error('[CONFIG_GET_ERROR]', err);
    return NextResponse.json({ error: 'Error interno al consultar la configuración' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = requireTenantContext(req);
    if (!ctx) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
      return NextResponse.json({ error: 'Solo administradores y soporte técnico pueden modificar la configuración' }, { status: 403 });
    }

    const body = await req.json();
    const { negocio, horarios, whatsapp, apariencia } = body;

    const current = await prisma.configuracion.findUnique({ where: { negocioId: ctx.negocioId } });

    const updated = await prisma.configuracion.upsert({
      where: { negocioId: ctx.negocioId },
      create: {
        ...(ctx.negocioId === FOUNDER_NEGOCIO_ID ? { id: 'default' } : { id: crypto.randomUUID() }),
        negocioId: ctx.negocioId,
        negocio: negocio ?? current?.negocio ?? {},
        horarios: horarios ?? current?.horarios ?? {},
        whatsapp: whatsapp ?? current?.whatsapp ?? {},
        apariencia: apariencia ?? current?.apariencia ?? {},
      },
      update: {
        ...(negocio ? { negocio } : {}),
        ...(horarios ? { horarios } : {}),
        ...(whatsapp ? { whatsapp } : {}),
        ...(apariencia ? { apariencia } : {}),
      },
    });

    // Sincronizar metadatos visibles del local en tabla Negocio
    if (negocio && typeof negocio === 'object') {
      const negocioUpdate: Record<string, unknown> = {};
      if (typeof negocio.nombre === 'string' && negocio.nombre.trim()) negocioUpdate.nombre = negocio.nombre.trim();
      if (typeof negocio.subtitulo === 'string') negocioUpdate.subtitulo = negocio.subtitulo.trim();
      if (typeof negocio.whatsapp === 'string') negocioUpdate.telefonoWhatsapp = negocio.whatsapp.trim() || null;
      if (typeof negocio.zona_horaria === 'string' && negocio.zona_horaria.trim()) negocioUpdate.zonaHoraria = negocio.zona_horaria.trim();

      if (Object.keys(negocioUpdate).length > 0) {
        await prisma.negocio.update({
          where: { id: ctx.negocioId },
          data: negocioUpdate,
        }).catch(() => {});
      }
    }

    let finalAction = 'SETTINGS_UPDATED';
    let finalDesc = 'Configuración general del negocio actualizada.';

    if (apariencia && !negocio && !horarios && !whatsapp) {
      finalAction = 'THEME_SETTINGS_UPDATED';
      finalDesc = 'Configuración de apariencia y tema visual actualizada.';
    } else if (horarios && !negocio && !whatsapp && !apariencia) {
      finalAction = 'BUSINESS_HOURS_UPDATED';
      finalDesc = 'Horarios comerciales del negocio actualizados.';
    }

    const { logAudit, getClientIp } = await import('@/lib/audit/audit-logger');
    await logAudit({
      negocioId: ctx.negocioId,
      action: finalAction,
      module: 'CONFIGURACION',
      status: 'SUCCESS',
      userId: ctx.userId,
      userRole: ctx.userRole,
      userEmail: ctx.userEmail,
      entityType: 'Configuracion',
      entityId: updated.id,
      entityName: 'Configuración General',
      description: finalDesc,
      beforeData: current,
      afterData: updated,
      ipAddress: getClientIp(req.headers),
      userAgent: req.headers.get('user-agent') || undefined,
      metadata: { seccionesModificadas: Object.keys(body).filter((k) => body[k] !== undefined) },
    });

    return NextResponse.json({ config: updated, mensaje: 'Configuración guardada exitosamente' });
  } catch (err: any) {
    console.error('[CONFIG_PATCH_ERROR]', err);
    return NextResponse.json({ error: 'Error interno al actualizar la configuración' }, { status: 500 });
  }
}
