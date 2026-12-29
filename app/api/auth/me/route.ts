import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { prisma } from '@/lib/db';
import { getJwtSecret } from '@/lib/security-secrets';
import { extractRequestToken } from '@/lib/auth-helpers';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';
import { getBusinessSubscriptionOverview } from '@/lib/subscriptions/entitlements';

export async function GET(req: NextRequest) {
  try {
    const jwtSecret = getJwtSecret();
    if (!jwtSecret) {
      return NextResponse.json({ error: 'Configuración de seguridad incorrecta' }, { status: 503 });
    }

    const token = extractRequestToken(req);

    if (!token) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { payload } = await jwtVerify(token, new TextEncoder().encode(jwtSecret));

    const empleado = await prisma.empleado.findUnique({
      where: { id: payload.id as string },
      select: {
        id: true,
        negocioId: true,
        nombre: true,
        correo: true,
        telefono: true,
        rol: true,
        activo: true,
        especialidad: true,
        negocio: {
          select: {
            id: true,
            slug: true,
            nombre: true,
            subtitulo: true,
            tipoNegocio: true,
            telefonoWhatsapp: true,
            zonaHoraria: true,
            esFundador: true,
          },
        },
      },
    });

    if (!empleado || !empleado.activo) {
      return NextResponse.json({ error: 'Usuario no encontrado o inactivo' }, { status: 404 });
    }

    const negocioId = empleado.negocioId || FOUNDER_NEGOCIO_ID;
    const suscripcion = await getBusinessSubscriptionOverview(negocioId).catch(() => null);

    return NextResponse.json(
      {
        usuario: {
          id: empleado.id,
          negocioId,
          nombre: empleado.nombre,
          email: empleado.correo,
          telefono: empleado.telefono,
          rol: empleado.rol,
          especialidad: empleado.especialidad,
        },
        negocio: empleado.negocio ?? {
          id: negocioId,
          slug: 'hair-style',
          nombre: 'HAIR STYLE',
          subtitulo: 'Salón & Barber',
          tipoNegocio: 'BARBERIA_SALON',
          telefonoWhatsapp: null,
          zonaHoraria: 'America/Costa_Rica',
          esFundador: negocioId === FOUNDER_NEGOCIO_ID,
        },
        suscripcion,
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
  }
}
