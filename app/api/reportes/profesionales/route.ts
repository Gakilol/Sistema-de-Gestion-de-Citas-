import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireReporteAccess, parseReportFilters, safeRate } from '@/lib/reportes-utils';

export async function GET(req: NextRequest) {
  const access = await requireReporteAccess(req, 'reports');
  if ('error' in access) return access.error;
  const { negocioId } = access;

  const parsed = parseReportFilters(req);
  if ('error' in parsed) return parsed.error;
  const { filters } = parsed;

  try {
    const baseWhere = { negocioId, fecha: { gte: filters.from, lte: filters.to } };

    // Performance by professional
    const empleadoGroupBy = await prisma.cita.groupBy({
      by: ['empleado_id', 'estado'],
      where: baseWhere,
      _count: { id: true },
    });

    const empIds = [...new Set(empleadoGroupBy.map((r: any) => r.empleado_id))];
    const emps   = await prisma.empleado.findMany({
      where: { id: { in: empIds } },
      select: { id: true, nombre: true, especialidad: true },
    });
    const empMap = Object.fromEntries(emps.map((e: any) => [e.id, e]));

    const empleadoStats: Record<string, any> = {};
    for (const row of empleadoGroupBy) {
      if (!empleadoStats[row.empleado_id]) {
        empleadoStats[row.empleado_id] = {
          id: row.empleado_id,
          nombre: empMap[row.empleado_id]?.nombre || '—',
          especialidad: empMap[row.empleado_id]?.especialidad || '—',
          total: 0, completadas: 0, canceladas: 0, noShow: 0, otras: 0,
        };
      }
      const count = row._count.id;
      empleadoStats[row.empleado_id].total += count;
      if (row.estado === 'COMPLETADA') {
        empleadoStats[row.empleado_id].completadas += count;
      } else if (row.estado === 'CANCELADA') {
        empleadoStats[row.empleado_id].canceladas += count;
      } else if (row.estado === 'NO_SHOW') {
        empleadoStats[row.empleado_id].noShow += count;
      } else {
        empleadoStats[row.empleado_id].otras += count;
      }
    }

    const porEmpleado = Object.values(empleadoStats).map((e: any) => {
      const citasPasadas = e.completadas + e.noShow;
      return {
        ...e,
        tasaAsistencia:  safeRate(e.completadas, citasPasadas),
        tasaCancelacion: safeRate(e.canceladas,  e.total),
      };
    }).sort((a, b) => b.total - a.total); // Ordenar por total de citas

    // Performance by service
    const citaServicios = await prisma.citaServicio.findMany({
      where: {
        cita: baseWhere
      },
      select: {
        servicio_id: true,
        cita: {
          select: {
            estado: true
          }
        }
      }
    });

    const servIds = [...new Set(citaServicios.map((r: any) => r.servicio_id))];
    const servs   = await prisma.servicio.findMany({
      where: { id: { in: servIds } },
      select: { id: true, nombre: true, categoria: true },
    });
    const servMap = Object.fromEntries(servs.map((s: any) => [s.id, s]));

    const servicioStats: Record<string, any> = {};
    for (const cs of citaServicios) {
      const sId = cs.servicio_id;
      const estado = cs.cita.estado;

      if (!servicioStats[sId]) {
        servicioStats[sId] = {
          id: sId,
          nombre: servMap[sId]?.nombre || '—',
          categoria: servMap[sId]?.categoria || '—',
          total: 0, completadas: 0, canceladas: 0, noShow: 0,
        };
      }

      servicioStats[sId].total += 1;
      if (estado === 'COMPLETADA') {
        servicioStats[sId].completadas += 1;
      } else if (estado === 'CANCELADA') {
        servicioStats[sId].canceladas += 1;
      } else if (estado === 'NO_SHOW') {
        servicioStats[sId].noShow += 1;
      }
    }

    const porServicio = Object.values(servicioStats).map((s: any) => {
      const citasPasadas = s.completadas + s.noShow;
      return {
        ...s,
        tasaAsistencia:  safeRate(s.completadas, citasPasadas),
        tasaCancelacion: safeRate(s.canceladas, s.total),
      };
    }).sort((a, b) => b.total - a.total); // Ordenar por total de citas

    return NextResponse.json({
      porEmpleado,
      porServicio,
      meta: { from: filters.rawFrom, to: filters.rawTo, timezone: 'America/Costa_Rica' },
    });
  } catch (err: any) {
    console.error('[/api/reportes/profesionales]', err);
    return NextResponse.json({ error: 'Error interno al generar el reporte de profesionales.' }, { status: 500 });
  }
}
