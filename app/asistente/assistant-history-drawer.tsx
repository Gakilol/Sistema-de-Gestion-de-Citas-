'use client';

import { useEffect, useState } from 'react';
import { ChevronRight, History, X } from 'lucide-react';
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer';
import { authFetch } from '@/lib/api-client';
import type { ConversationSummary } from '@/lib/ia/domain';
import { BUSINESS_TIMEZONE } from '@/lib/timezone';

const historyDate = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short', timeZone: BUSINESS_TIMEZONE });

async function fetchList(before?: string, signal?: AbortSignal) {
  const response = await authFetch(before ? `/api/ia/historial?antes=${before}` : '/api/ia/historial', { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo cargar el historial.');
  return data as { conversaciones: ConversationSummary[]; anterior: string | null };
}

export function AssistantHistoryDrawer({ disabled, onSelect }: { disabled: boolean; onSelect: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ConversationSummary[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchList(undefined, controller.signal).then(data => {
      setRows(data.conversaciones);
      setBefore(data.anterior);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [open]);

  async function loadMore() {
    if (!before || loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await fetchList(before);
      setRows(current => [...current, ...data.conversaciones.filter(item => !current.some(row => row.id === item.id))]);
      setBefore(data.anterior);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar más conversaciones.');
    } finally {
      setLoading(false);
    }
  }

  async function select(id: string) {
    setLoading(true);
    setError('');
    try {
      await onSelect(id);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la conversación.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={next => {
      if (next) {
        setRows([]);
        setBefore(null);
        setError('');
        setLoading(true);
      }
      setOpen(next);
    }}>
      <DrawerTrigger asChild>
        <button type="button" disabled={disabled}
          className="flex h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium disabled:opacity-50">
          <History className="size-4" /> Historial
        </button>
      </DrawerTrigger>
      <DrawerContent className="mx-auto w-full max-w-2xl">
        <DrawerHeader className="relative pr-14 text-left">
          <DrawerTitle>Historial de conversaciones</DrawerTitle>
          <DrawerDescription>Abre una conversación guardada en tu cuenta.</DrawerDescription>
          <DrawerClose className="absolute right-3 top-2 grid size-11 place-items-center rounded-lg" aria-label="Cerrar historial">
            <X className="size-5" />
          </DrawerClose>
        </DrawerHeader>
        <div className="min-h-0 space-y-2 overflow-auto px-4 pb-6">
          {rows.map(row => (
            <button key={row.id} type="button" onClick={() => void select(row.id)} disabled={loading}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted disabled:opacity-60">
              <span className="min-w-0">
                <span className="block break-words font-medium">{row.titulo}</span>
                <time dateTime={row.updatedAt} className="text-xs text-muted-foreground">{historyDate.format(new Date(row.updatedAt))}</time>
              </span>
              <ChevronRight className="size-4 shrink-0" />
            </button>
          ))}
          {loading && <p role="status" className="py-3 text-sm text-muted-foreground">Cargando historial…</p>}
          {error && <p role="alert" className="py-3 text-sm text-destructive">{error}</p>}
          {!loading && !error && !rows.length && <p className="py-3 text-sm text-muted-foreground">Todavía no hay conversaciones guardadas.</p>}
          {before && <button type="button" disabled={loading} onClick={() => void loadMore()}
            className="min-h-11 text-sm font-semibold text-primary disabled:opacity-60">
            Ver más conversaciones
          </button>}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
