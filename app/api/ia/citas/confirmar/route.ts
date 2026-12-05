import type { NextRequest } from 'next/server';
import { ConfirmInputSchema } from '@/lib/ia/domain';
import { requireAssistantUser, readAssistantBody, AssistantError, assistantErrorResponse } from '@/lib/ia/access';
import { confirmDraft } from '@/lib/ia/service';
import { recordAssistantConfirmation, requireConversation } from '@/lib/ia/history';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  try {
    const user = await requireAssistantUser(request);
    const input = ConfirmInputSchema.safeParse(await readAssistantBody(request));
    if (!input.success) throw new AssistantError('Confirmación inválida.');
    const { borradorId, revision, conversacionId, ...acknowledgements } = input.data;
    if (conversacionId) {
      const conversation = await requireConversation(user, conversacionId, borradorId);
      if (conversation.borradorId !== borradorId) throw new AssistantError('El borrador no está en esta conversación.', 409);
    }
    const result = await confirmDraft(user, borradorId, revision, acknowledgements);
    const body = result.body;
    let historialGuardado;
    const message = 'mensaje' in body ? body.mensaje : body.error;
    if (conversacionId && message) {
      const event = result.status < 300 ? `cita:${borradorId}` : `revision:${borradorId}:${revision}`;
      try {
        await recordAssistantConfirmation(user, conversacionId, borradorId, event, message);
      } catch {
        console.error('NovaCita assistant confirmation history write failed');
        historialGuardado = false;
      }
    }
    return Response.json({ ...body, historialGuardado }, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return assistantErrorResponse(error); }
}
