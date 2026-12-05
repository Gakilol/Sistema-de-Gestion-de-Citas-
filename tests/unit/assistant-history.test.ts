import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  readTurns: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  restoreDraft: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: {
  iaConversacion: { findFirst: mocks.findFirst, findMany: mocks.findMany, create: mocks.create, update: mocks.update },
  iaTurno: { findMany: mocks.readTurns },
} }));
vi.mock('@/lib/ia/service', () => ({ restoreAssistantDraft: mocks.restoreDraft }));

import {
  listAssistantConversations,
  readAssistantConversation,
  recordAssistantConfirmation,
  recordAssistantTurn,
  requireConversation,
} from '@/lib/ia/history';

const user = { id: 'owner', rol: 'EMPLEADO' as const };
const other = { id: 'another-user', rol: 'ADMIN' as const };
const id = 'conversation-1';

describe('historial privado del asistente', () => {
  beforeEach(() => vi.resetAllMocks());

  it('lista solo conversaciones de la sesión y no carga mensajes al listar', async () => {
    mocks.findMany.mockResolvedValue([{ id, titulo: 'Mi agenda', updatedAt: new Date() }]);
    expect(await listAssistantConversations(user)).toMatchObject({ conversaciones: [{ id }], anterior: null });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: user.id }, take: 21 }));
    expect(mocks.readTurns).not.toHaveBeenCalled();
  });

  it('no lee un historial ajeno ni restaura su borrador aunque la otra cuenta sea administradora', async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(readAssistantConversation(other, id)).rejects.toMatchObject({ status: 404 });
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id, userId: other.id } }));
    expect(mocks.readTurns).not.toHaveBeenCalled();
    expect(mocks.restoreDraft).not.toHaveBeenCalled();
  });

  it('entrega los mensajes en orden y recupera solo el borrador asociado', async () => {
    mocks.findFirst.mockResolvedValue({ id, borradorId: 'draft-1' });
    mocks.readTurns.mockResolvedValue([{ id: 9, respuesta: 'Después' }, { id: 8, respuesta: 'Antes' }]);
    mocks.restoreDraft.mockResolvedValue({ id: 'draft-1', revision: 2 });
    expect(await readAssistantConversation(user, id)).toMatchObject({
      turnos: [{ id: 8 }, { id: 9 }], draft: { revision: 2 },
    });
    expect(mocks.restoreDraft).toHaveBeenCalledWith(user, 'draft-1');
    await expect(requireConversation(user, id, 'other-draft')).rejects.toMatchObject({ status: 409 });
  });

  it('guarda el mensaje de voz como texto y omite entradas rechazadas por privacidad', async () => {
    mocks.create.mockResolvedValue({ id });
    await recordAssistantTurn(user, { mensaje: 'Corte para el sábado', viaVoz: true }, { mode: 'local', text: '¿A qué hora?' });
    expect(mocks.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({
      userId: user.id,
      turnos: { create: { entrada: 'Corte para el sábado', respuesta: '¿A qué hora?', viaVoz: true } },
    }) }));

    const secret = 'Mi contraseña es DatoDePrueba';
    await recordAssistantTurn(user, { mensaje: secret }, { mode: 'local', text: 'Solicitud restringida', fallbackReason: 'privacy' });
    const latestWrite = mocks.create.mock.lastCall?.[0];
    expect(JSON.stringify(latestWrite)).not.toContain('DatoDePrueba');
    expect(latestWrite.data.turnos.create.entrada).toMatch(/omitido/);
  });

  it('registra una confirmación con una clave que evita repetirla en el historial', async () => {
    const event = 'cita:draft-1';
    await recordAssistantConfirmation(user, id, 'draft-1', event, 'Cita registrada.');
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id, userId: user.id, borradorId: 'draft-1' },
      data: expect.objectContaining({
        turnos: { upsert: {
          where: { conversacionId_evento: { conversacionId: id, evento: event } },
          create: { evento: event, respuesta: 'Cita registrada.' },
          update: {},
        } },
      }),
    }));
  });
});
