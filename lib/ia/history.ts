import { prisma } from '@/lib/db';
import { AssistantError, type AssistantUser } from './access';
import type { AssistantReply } from './domain';
import { restoreAssistantDraft } from './service';

const CONVERSATIONS_PER_PAGE = 20;
const TURNS_PER_PAGE = 40;
const OMITTED_MESSAGE = 'Mensaje omitido del historial por privacidad.';

export async function requireConversation(user: AssistantUser, id: string, borradorId?: string) {
  const conversation = await prisma.iaConversacion.findFirst({
    where: { id, userId: user.id },
    select: { id: true, borradorId: true, updatedAt: true },
  });
  if (!conversation) throw new AssistantError('Conversación no encontrada.', 404);
  if (borradorId && conversation.borradorId && conversation.borradorId !== borradorId) {
    throw new AssistantError('El borrador pertenece a otra conversación.', 409);
  }
  return conversation;
}

export async function listAssistantConversations(user: AssistantUser, before?: string) {
  const cursor = before ? await requireConversation(user, before) : null;
  const rows = await prisma.iaConversacion.findMany({
    where: {
      userId: user.id,
      ...(cursor ? { OR: [
        { updatedAt: { lt: cursor.updatedAt } },
        { updatedAt: cursor.updatedAt, id: { lt: cursor.id } },
      ] } : {}),
    },
    select: { id: true, titulo: true, updatedAt: true },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: CONVERSATIONS_PER_PAGE + 1,
  });
  const conversaciones = rows.slice(0, CONVERSATIONS_PER_PAGE);
  return {
    conversaciones,
    anterior: rows.length > CONVERSATIONS_PER_PAGE ? conversaciones.at(-1)!.id : null,
  };
}

export async function readAssistantConversation(user: AssistantUser, id: string, before?: number) {
  const conversation = await requireConversation(user, id);
  const [rows, draft] = await Promise.all([
    prisma.iaTurno.findMany({
      where: { conversacionId: conversation.id, ...(before ? { id: { lt: before } } : {}) },
      select: { id: true, entrada: true, respuesta: true, viaVoz: true },
      orderBy: { id: 'desc' },
      take: TURNS_PER_PAGE + 1,
    }),
    !before && conversation.borradorId ? restoreAssistantDraft(user, conversation.borradorId) : null,
  ]);
  const turnos = rows.slice(0, TURNS_PER_PAGE).reverse();
  return { turnos, anterior: rows.length > TURNS_PER_PAGE ? turnos[0].id : null, draft };
}

export async function recordAssistantTurn(
  user: AssistantUser,
  input: { conversacionId?: string; mensaje: string; viaVoz?: boolean },
  reply: AssistantReply,
) {
  const hideInput = reply.fallbackReason === 'privacy'
    || /-----BEGIN |\b\w+:\/\/[^\s:@/]+:[^\s@/]+@/i.test(input.mensaje);
  const entrada = hideInput ? OMITTED_MESSAGE : input.mensaje;
  const turn = { entrada, respuesta: reply.text, viaVoz: Boolean(input.viaVoz) };
  const nextDraftId = reply.draftCleared || reply.draft === null ? null : reply.draft?.id;

  if (input.conversacionId) {
    return prisma.iaConversacion.update({
      where: { id: input.conversacionId, userId: user.id },
      data: { borradorId: nextDraftId, updatedAt: new Date(), turnos: { create: turn } },
      select: { id: true },
    });
  }
  return prisma.iaConversacion.create({
    data: {
      ...(user.negocioId ? { negocioId: user.negocioId } : {}),
      userId: user.id,
      titulo: hideInput ? 'Conversación con NovaCita' : entrada.slice(0, 80),
      borradorId: nextDraftId,
      turnos: { create: turn },
    },
    select: { id: true },
  });
}

export async function recordAssistantConfirmation(
  user: AssistantUser, conversacionId: string, borradorId: string, evento: string, respuesta: string,
) {
  await prisma.iaConversacion.update({
    where: { id: conversacionId, userId: user.id, borradorId },
    data: {
      updatedAt: new Date(),
      turnos: { upsert: {
        where: { conversacionId_evento: { conversacionId, evento } },
        create: { evento, respuesta },
        update: {},
      } },
    },
    select: { id: true },
  });
}
