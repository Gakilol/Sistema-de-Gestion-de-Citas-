import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAssistantUser, AssistantError, assistantErrorResponse } from '@/lib/ia/access';
import { listAssistantConversations, readAssistantConversation } from '@/lib/ia/history';

const historyQuery = z.union([
  z.object({ conversacionId: z.null(), antes: z.string().uuid().nullable() }),
  z.object({ conversacionId: z.string().uuid(), antes: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number)
    .pipe(z.number().int().max(2147483647)).nullable() }),
]);

export async function GET(request: NextRequest) {
  try {
    const user = await requireAssistantUser(request);
    const query = historyQuery.safeParse({
      conversacionId: request.nextUrl.searchParams.get('conversacionId'),
      antes: request.nextUrl.searchParams.get('antes'),
    });
    if (!query.success) throw new AssistantError('Consulta de historial inválida.');
    const data = query.data.conversacionId === null
      ? await listAssistantConversations(user, query.data.antes ?? undefined)
      : await readAssistantConversation(user, query.data.conversacionId, query.data.antes ?? undefined);
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return assistantErrorResponse(error);
  }
}
