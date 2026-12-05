import type { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ChatInputSchema } from '@/lib/ia/domain';
import { requireAssistantUser, readAssistantBody, AssistantError, assistantErrorResponse } from '@/lib/ia/access';
import { chat } from '@/lib/ia/service';
import { recordAssistantTurn, requireConversation } from '@/lib/ia/history';

export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  let stage = 'access';
  try {
    const user = await requireAssistantUser(request);
    stage = 'input';
    const input = ChatInputSchema.safeParse(await readAssistantBody(request));
    if (!input.success) throw new AssistantError('La consulta no es válida o supera 1500 caracteres.');
    if (input.data.conversacionId) {
      stage = 'history_access';
      await requireConversation(user, input.data.conversacionId, input.data.borradorId);
    }
    stage = 'chat';
    const reply = await chat(user, input.data);
    if (input.data.conversacionId || input.data.guardarHistorial) {
      try {
        const conversation = await recordAssistantTurn(user, input.data, reply);
        reply.conversacionId = conversation.id;
      } catch {
        console.error('NovaCita assistant history write failed');
        reply.historialGuardado = false;
      }
    }
    return Response.json(reply, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof AssistantError) return assistantErrorResponse(error);

    const requestId = randomUUID();
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : 'UNEXPECTED';
    console.error('NovaCita assistant request failed', { requestId, stage, code });
    const response = assistantErrorResponse(error);
    response.headers.set('X-NovaCita-Request-Id', requestId);
    return response;
  }
}
