import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { calculateAppointmentAvailability, findAppointmentConflicts } from '../../lib/appointments/appointment-availability';
import { createAppointmentInTransaction } from '../../lib/appointments/create-appointment';

const completedAppointment = {
  id: 'completed-1', empleado_id: 'staff-1', fecha: new Date('2026-09-25T00:00:00.000Z'),
  hora: '10:00', duracion: 60, estado: 'COMPLETADA', allowOverlap: false,
  cliente_nombre: 'Cliente', servicio: { nombre: 'Corte' }, empleado: { nombre: 'Profesional' },
};

function database() {
  const appointments = [completedAppointment];
  return {
    empleado: { findUnique: async () => ({ vacaciones: [], descansos: [], bloqueos: [], horario: null }) },
    configuracion: { findUnique: async () => null },
    cita: {
      findMany: async ({ where }: { where: { estado: { notIn: string[] } } }) =>
        appointments.filter(appointment => !where.estado.notIn.includes(appointment.estado)),
    },
  };
}

describe('disponibilidad de horarios completados', () => {
  it('mantiene reservado el horario de una cita completada', async () => {
    const db = database();
    const availability = await calculateAppointmentAvailability('staff-1', '2026-09-25', null, 60, '10:00', null, false, db);
    expect(availability.intervalosOcupados).toContainEqual(expect.objectContaining({ inicio: 600, fin: 660 }));
    const conflicts = await findAppointmentConflicts('staff-1', '2026-09-25', '10:00', 60, null, db);
    expect(conflicts).toHaveLength(1);
  });

  it('verifica bajo el bloqueo el traslape revisado y rechaza confirmaciones desactualizadas', async () => {
    const db = database();
    const create = vi.fn().mockResolvedValue({ id: 'cita-nueva' });
    const lock = vi.fn();
    const tx = {
      ...db, $queryRaw: lock, cita: { ...db.cita, create }, citaServicio: { createMany: vi.fn() },
    } as unknown as Prisma.TransactionClient;
    const input = {
      finalEmpleadoId: 'staff-1', fecha: '2026-09-25', hora: '10:30', primerServicioId: 'corte',
      duracionCalculada: 30, serviciosParaCita: [{ id: 'corte', duracion: 30 }],
      permitirHorarioExtendido: false, allowOverlap: true, userRole: 'EMPLEADO', userId: 'staff-1',
      idClienteFinal: null, finalClienteNombre: 'Cliente', finalClienteTelefono: null,
      overlapReason: 'Servicio rápido', acknowledgePast: true,
    };
    await expect(createAppointmentInTransaction(tx, {
      ...input, reviewedConflicts: ['completed-1:10:00:10:45:false'],
    })).resolves.toMatchObject({ type: 'SCHEDULE_OVERLAP_CHANGED' });
    expect(lock).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
    await expect(createAppointmentInTransaction(tx, {
      ...input, reviewedConflicts: ['completed-1:10:00:11:00:false'],
    })).resolves.toMatchObject({ status: 201 });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      allowOverlap: true, overlapReason: 'Servicio rápido', overlapConfirmedById: 'staff-1',
    }) });
  });
});
