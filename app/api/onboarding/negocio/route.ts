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
import { generateBusinessSlug, withUniqueSlugSuffix } from '@/lib/tenant/constants';
import {
  BUSINESS_TEMPLATES,
  businessScheduleToEmployeeTurns,
  getDefaultBusinessSchedule,
  getStarterServicesForType,
  type BusinessTypeKey,
} from '@/lib/tenant/business-templates';
import { generateRememberToken, hashRememberToken, parseUserAgent } from '@/lib/remember-device';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const OnboardingServiceSchema = z.object({
  nombre: z.string().min(2).max(120).trim(),
  duracion: z.number().int().min(5).max(480),
  categoria: z.string().max(80).trim().optional(),
  color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
});

const OnboardingSchema = z.object({
  nombreLocal: z.string().min(2, 'Escribe el nombre de tu local').max(120).trim(),
  tipoNegocio: z.enum(['BARBERIA', 'SALON_BELLEZA', 'BARBERIA_SALON', 'ESTETICA_UNAS', 'SPA_BIENESTAR', 'OTRO']).default('BARBERIA'),
  subtitulo: z.string().max(80).trim().optional(),
  whatsappLocal: z.string().max(30).trim().optional().nullable(),
  zonaHoraria: z.string().max(60).default('America/Costa_Rica'),
  horaApertura: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
  horaCierre: z.string().regex(/^\d{2}:\d{2}$/).default('19:00'),
  sabadoCierre: z.string().regex(/^\d{2}:\d{2}$/).default('17:00'),
  trabajaDomingo: z.boolean().default(false),
  nombreDueno: z.string().min(2, 'Escribe tu nombre').max(100).trim(),
  correo: z.string().email('Correo electrónico no válido').max(254).trim().toLowerCase(),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').max(128),
  telefonoDueno: z.string().max(30).trim().optional().nullable(),
  duenoAtiendeCitas: z.boolean().default(true),
  servicios: z.array(OnboardingServiceSchema).max(20).optional(),
  clientType: z.enum(['web', 'mobile']).optional(),
});

export async function POST(req: NextRequest) {
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || 'desconocido';
  const platformHeader = req.headers.get('x-client-platform') || '';

  try {
    const rawBody = await req.json().catch(() => null);
    const parsed = OnboardingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Datos de registro inválidos',
          detalles: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const isMobileClient =
      data.clientType === 'mobile' || platformHeader.toLowerCase().startsWith('capacitor-');

    const existingUser = await prisma.empleado.findUnique({
      where: { correo: data.correo },
      select: { id: true },
    });
    if (existingUser) {
      return NextResponse.json(
        { error: 'Ese correo ya está registrado. Inicia sesión o usa otro correo.' },
        { status: 409 },
      );
    }

    const baseSlug = generateBusinessSlug(data.nombreLocal);
    const slugCollision = await prisma.negocio.findUnique({
      where: { slug: baseSlug },
      select: { id: true },
    });
    const finalSlug = slugCollision
      ? withUniqueSlugSuffix(baseSlug, Math.random().toString(36).slice(2, 7))
      : baseSlug;

    const template = BUSINESS_TEMPLATES[data.tipoNegocio as BusinessTypeKey] ?? BUSINESS_TEMPLATES.BARBERIA;
    const schedule = getDefaultBusinessSchedule(data.horaApertura, data.horaCierre, data.sabadoCierre);
    if (data.trabajaDomingo) {
      schedule.domingo = { abierto: true, activo: true, inicio: data.horaApertura, fin: data.sabadoCierre };
    }
    const employeeTurns = businessScheduleToEmployeeTurns(schedule);
    const starterServices =
      data.servicios && data.servicios.length > 0
        ? data.servicios
        : getStarterServicesForType(data.tipoNegocio);

    const passwordHash = await bcrypt.hash(data.password, 10);

    const created = await prisma.$transaction(async (tx: any) => {
      const negocio = await tx.negocio.create({
        data: {
          slug: finalSlug,
          nombre: data.nombreLocal,
          subtitulo: data.subtitulo || template.subtitulo,
          tipoNegocio: data.tipoNegocio,
          telefonoWhatsapp: data.whatsappLocal || null,
          zonaHoraria: data.zonaHoraria || 'America/Costa_Rica',
          esFundador: false,
          activo: true,
        },
      });

      await tx.configuracion.create({
        data: {
          id: crypto.randomUUID(),
          negocioId: negocio.id,
          negocio: {
            nombre: negocio.nombre,
            subtitulo: negocio.subtitulo,
            telefono: data.whatsappLocal || data.telefonoDueno || '',
            whatsapp: data.whatsappLocal || '',
            direccion: '',
            web: '',
            zona_horaria: negocio.zonaHoraria,
          },
          horarios: schedule as any,
          whatsapp: {
            numero: data.whatsappLocal || '',
            confirmar: true,
            recordatorio: true,
            cancelacion: true,
            msgExtra: '',
          },
          apariencia: {
            tema: 'dark',
            branding: true,
          },
        },
      });

      await tx.suscripcionNegocio.create({
        data: {
          negocioId: negocio.id,
          plan: 'FREE',
          estado: 'ACTIVA',
          proveedor: 'PAYPAL',
        },
      });

      const dueno = await tx.empleado.create({
        data: {
          negocioId: negocio.id,
          nombre: data.nombreDueno,
          correo: data.correo,
          telefono: data.telefonoDueno || data.whatsappLocal || null,
          passwordHash,
          especialidad: template.label,
          horario: employeeTurns as any,
          rol: 'ADMIN',
          activo: true,
          esAgendable: data.duenoAtiendeCitas,
          ordenAgenda: 1,
        },
        select: { id: true, nombre: true, correo: true, rol: true, negocioId: true },
      });

      // Crear categorías y servicios iniciales editables
      const categoryIdByName = new Map<string, string>();
      let catOrder = 0;
      for (const srv of starterServices) {
        const catName = (srv.categoria || 'General').trim();
        let catId = categoryIdByName.get(catName);
        if (!catId) {
          const cat = await tx.categoria.create({
            data: {
              negocioId: negocio.id,
              nombre: catName,
              color: srv.color || '#c9a84c',
              orden: catOrder++,
              activo: true,
            },
          });
          catId = cat.id;
          categoryIdByName.set(catName, cat.id);
        }

        await tx.servicio.create({
          data: {
            negocioId: negocio.id,
            nombre: srv.nombre,
            duracion: srv.duracion,
            categoria: catName,
            categoria_id: catId,
            activo: true,
          },
        });
      }

      return { negocio, dueno };
    });

    const accessToken = await signToken({
      id: created.dueno.id,
      email: created.dueno.correo,
      rol: created.dueno.rol,
      negocioId: created.negocio.id,
    });
    const refreshToken = await signRefreshToken({ id: created.dueno.id });

    const rememberToken = generateRememberToken();
    await prisma.dispositivoRecordado.create({
      data: {
        userId: created.dueno.id,
        tokenHash: hashRememberToken(rememberToken),
        userAgent,
        ipAddress,
        deviceName: isMobileClient ? `NovaCita App (${platformHeader || 'Móvil'})` : parseUserAgent(userAgent),
        expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        lastUsedAt: new Date(),
      },
    });

    await logAudit({
      negocioId: created.negocio.id,
      action: 'BUSINESS_REGISTERED',
      module: 'ONBOARDING',
      status: 'SUCCESS',
      userId: created.dueno.id,
      userName: created.dueno.nombre,
      userEmail: created.dueno.correo,
      userRole: created.dueno.rol,
      entityType: 'Negocio',
      entityId: created.negocio.id,
      entityName: created.negocio.nombre,
      description: `Local "${created.negocio.nombre}" registrado en Plan Gratis.`,
      ipAddress,
      userAgent,
    });

    const bodyOut: Record<string, unknown> = {
      mensaje: '¡Tu local quedó listo en NovaCita!',
      negocio: created.negocio,
      usuario: {
        id: created.dueno.id,
        nombre: created.dueno.nombre,
        email: created.dueno.correo,
        rol: created.dueno.rol,
        negocioId: created.negocio.id,
      },
    };

    if (isMobileClient) {
      bodyOut.accessToken = accessToken;
      bodyOut.refreshToken = refreshToken;
      bodyOut.rememberToken = rememberToken;
    }

    const res = NextResponse.json(bodyOut, { status: 201 });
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
    console.error('[ONBOARDING_ERROR]', error);
    return NextResponse.json(
      { error: 'No se pudo completar el registro del local. Intenta de nuevo.' },
      { status: 500 },
    );
  }
}
