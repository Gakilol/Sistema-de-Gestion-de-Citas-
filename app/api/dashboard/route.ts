import { NextResponse, NextRequest } from 'next/server';
import { DashboardService } from '@/lib/services/dashboard-service';
import { requireTenantContext } from '@/lib/auth-helpers';

export async function GET(req: NextRequest) {
  try {
    const ctx = requireTenantContext(req);
    if (!ctx) {
      return NextResponse.json({ error: 'Usuario no autorizado' }, { status: 401 });
    }

    const periodo = (req.nextUrl.searchParams.get('periodo') as any) || 'mes';
    const empleadoId = ctx.userRole === 'EMPLEADO' ? ctx.userId : undefined;

    const data = await DashboardService.getDashboardStats(periodo, empleadoId, ctx.negocioId);
    return NextResponse.json(data, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error: any) {
    console.error('[Dashboard API Error]:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
