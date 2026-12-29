import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireTenantContext } from '@/lib/auth-helpers';
import { checkQuotaGate } from '@/lib/subscriptions/entitlements';

const CreateEmpleadoSchema = z.object({
  nombre: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  correo: z.string().email('Correo electrónico no válido').max(254),
  telefono: z.string().max(30).optional().nullable(),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').max(128),
  especialidad: z.string().max(100).optional().nullable(),
  tituloCliente: z.string().max(100).optional().nullable(),
  horario: z.record(z.any()).optional(),
  rol: z.enum(['ADMIN', 'EMPLEADO', 'TECH_SUPPORT']).optional(),
  esAgendable: z.boolean().optional(),
  ordenAgenda: z.number().int().min(0).max(1000).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = requireTenantContext(req);
    if (!ctx) {
      return NextResponse.json({ error: 'Usuario no autorizado' }, { status: 401 });
    }

    const busqueda = req.nextUrl.searchParams.get('q') || '';
    const schedulable = req.nextUrl.searchParams.get('schedulable') === 'true';

    const whereClause: any = { negocioId: ctx.negocioId };
    if (busqueda) {
      whereClause.OR = [
        { nombre: { contains: busqueda, mode: 'insensitive' } },
        { correo: { contains: busqueda, mode: 'insensitive' } },
      ];
    }

    if (schedulable) {
      whereClause.activo = true;
      whereClause.esAgendable = true;
      whereClause.rol = { not: 'TECH_SUPPORT' };
    }

    const empleados = await prisma.empleado.findMany({
      where: whereClause,
      select: {
        id: true,
        nombre: true,
        correo: true,
        telefono: true,
        especialidad: true,
        tituloCliente: true,
        horario: true,
        rol: true,
        activo: true,
        esAgendable: true,
        ordenAgenda: true,
        createdAt: true,
      },
      orderBy: schedulable
        ? [{ ordenAgenda: 'asc' }, { createdAt: 'asc' }]
        : [{ createdAt: 'desc' }],
    });

    return NextResponse.json({ empleados }, { status: 200 });
  } catch (error: any) {
    console.error('[EMPLEADOS_GET_ERROR]', error);
    return NextResponse.json({ error: 'Error al consultar empleados' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = requireTenantContext(req);
    if (!ctx) {
      return NextResponse.json({ error: 'Usuario no autorizado' }, { status: 401 });
    }
    if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
      return NextResponse.json({ error: 'Solo los administradores y soporte técnico pueden agregar empleados' }, { status: 403 });
    }

    const rawBody = await req.json();
    const parseResult = CreateEmpleadoSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Datos inválidos', detalles: parseResult.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { nombre, correo, telefono, password, especialidad, tituloCliente, horario, rol, esAgendable, ordenAgenda } = parseResult.data;

    // Solo TECH_SUPPORT puede crear otros TECH_SUPPORT
    const safeRol = rol === 'TECH_SUPPORT' && ctx.userRole !== 'TECH_SUPPORT' ? 'ADMIN' : (rol || 'EMPLEADO');

    if (safeRol !== 'TECH_SUPPORT') {
      const quota = await checkQuotaGate(ctx.negocioId, 'staff');
      if (!quota.allowed) return quota.response;
    }

    const correoNormalized = correo.trim().toLowerCase();
    const existe = await prisma.empleado.findUnique({ where: { correo: correoNormalized } });
    if (existe) {
      return NextResponse.json({ error: 'El correo ya está en uso' }, { status: 400 });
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

    const empleado = await prisma.empleado.create({
      data: {
        negocioId: ctx.negocioId,
        nombre: nombre.trim(),
        correo: correoNormalized,
        telefono,
        passwordHash,
        especialidad,
        tituloCliente,
        horario: horario || defaultHorario,
        rol: safeRol,
        esAgendable: esAgendable ?? safeRol !== 'TECH_SUPPORT',
        ordenAgenda: ordenAgenda ?? 100,
      },
      select: { id: true, nombre: true, correo: true, rol: true, tituloCliente: true, esAgendable: true },
    });

    const { logAudit, getClientIp } = await import('@/lib/audit/audit-logger');
    await logAudit({
      negocioId: ctx.negocioId,
      action: 'USER_CREATED',
      module: 'USUARIOS',
      status: 'SUCCESS',
      userId: ctx.userId,
      userRole: ctx.userRole,
      userEmail: ctx.userEmail,
      entityType: 'Empleado',
      entityId: empleado.id,
      entityName: empleado.nombre,
      description: `Empleado ${empleado.nombre} creado con rol ${empleado.rol}.`,
      afterData: empleado,
      ipAddress: getClientIp(req.headers),
      userAgent: req.headers.get('user-agent') || undefined,
    });

    return NextResponse.json({ empleado, mensaje: 'Empleado creado exitosamente' }, { status: 201 });
  } catch (error: any) {
    console.error('[EMPLEADOS_POST_ERROR]', error);
    return NextResponse.json({ error: 'No se pudo crear el empleado' }, { status: 500 });
  }
}
