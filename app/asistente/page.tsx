'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Download,
  Loader2,
  Mic,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AdminSidebar } from '@/components/shared/admin-sidebar';
import { useAuth } from '@/components/providers/auth-provider';
import { authFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { formatDBDateLong } from '@/lib/timezone';
import { formatTime12Hour } from '@/lib/time-utils';
import { appointmentOverlapReasons } from '@/lib/appointments/overlap-reasons';
import { useDictation } from '@/lib/ia/use-dictation';
import { useSpeechSynthesis } from '@/lib/ia/use-speech-synthesis';
import { AssistantHistoryDrawer } from './assistant-history-drawer';
import type {
  AssistantReply,
  AppointmentWhatsAppLinks,
  ClientOption,
  ConversationDetails,
  ConversationTurn,
  DraftOperation,
  DraftView,
} from '@/lib/ia/domain';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  spokenText?: string;
  viaVoice?: boolean;
  result?: AssistantReply;
}

function historyMessages(turns: ConversationTurn[]): Message[] {
  return turns.flatMap(turn => [
    ...(turn.entrada !== null ? [{ role: 'user' as const, text: turn.entrada, viaVoice: turn.viaVoz }] : []),
    { role: 'assistant' as const, text: turn.respuesta },
  ]);
}

async function fetchConversation(id: string, before?: number): Promise<ConversationDetails> {
  const query = new URLSearchParams({ conversacionId: id });
  if (before) query.set('antes', String(before));
  const response = await authFetch(`/api/ia/historial?${query}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo abrir la conversación.');
  return data;
}

const ORDINAL_COMMANDS = ['la primera', 'la segunda', 'la tercera', 'la cuarta', 'la quinta', 'la sexta'];
const ORDINAL_MASC_COMMANDS = ['el primero', 'el segundo', 'el tercero', 'el cuarto', 'el quinto', 'el sexto'];

const welcome: Message = {
  role: 'assistant',
  text: 'Escribe o dicta en una frase. Por ejemplo: «Agenda una cita de Mario Soto a las 8 am para el sábado con servicio de corte».',
  spokenText:
    'Hola. Puedes hablarme o escribirme para gestionar citas y consultar horarios. Dime qué necesitas.',
};

function shortDateLabel(fechaYYYYMMDD: string): string {
  return formatDBDateLong(`${fechaYYYYMMDD}T00:00:00Z`)
    .replace(/,?\s+de\s+\d{4}$/, '')
    .replace(/,\s*/, ' ');
}

function confirmButtonLabel(operacion: DraftOperation): string {
  if (operacion === 'reprogramar') return 'Confirmar reprogramación';
  if (operacion === 'cancelar') return 'Confirmar cancelación';
  return 'Confirmar cita';
}

function summaryHeading(operacion: DraftOperation): string {
  if (operacion === 'reprogramar') return 'Revisa la reprogramación';
  if (operacion === 'cancelar') return 'Revisa la cancelación';
  return 'Revisa tu cita';
}

function confirmedHeading(operacion: DraftOperation): string {
  if (operacion === 'reprogramar') return 'Cita reprogramada';
  if (operacion === 'cancelar') return 'Cita cancelada';
  return 'Cita registrada';
}

export default function AssistantPage() {
  const { user, isLoading } = useAuth();
  const [input, setInput] = useState('');
  const [transcriptFromVoice, setTranscriptFromVoice] = useState(false);
  const [voiceSessionActive, setVoiceSessionActive] = useState(false);
  const [messages, setMessages] = useState<Message[]>([welcome]);
  const [draft, setDraft] = useState<DraftView | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [olderTurns, setOlderTurns] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightSummary, setHighlightSummary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [completedAction, setCompletedAction] = useState<{ operacion: DraftOperation; whatsapp: AppointmentWhatsAppLinks | null } | null>(null);
  const [overlapReason, setOverlapReason] = useState('');
  const [customOverlapReason, setCustomOverlapReason] = useState('');
  const [copiedLink, setCopiedLink] = useState<keyof AppointmentWhatsAppLinks | null>(null);
  const [manualCopy, setManualCopy] = useState<{ label: string; url: string } | null>(null);
  const [now, setNow] = useState(Date.now());

  const bottom = useRef<HTMLDivElement>(null);
  const preserveHistoryScroll = useRef(false);
  const summarySectionRef = useRef<HTMLElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const voicePrefix = useRef('');
  const request = useRef<AbortController | null>(null);

  const tts = useSpeechSynthesis();

  const voice = useDictation(
    text => {
      setInput(`${voicePrefix.current}${text}`.slice(0, 1500));
      setTranscriptFromVoice(true);
      setVoiceSessionActive(true);
    },
    () => {
      tts.stop();
    },
  );

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    authFetch('/api/ia/contexto', { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo cargar el asistente.');
      })
      .catch(err => {
        if (err.name !== 'AbortError') setUnavailable(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCatalog(false);
      });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    if (preserveHistoryScroll.current) {
      preserveHistoryScroll.current = false;
      return;
    }
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, busy]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => {
      clearInterval(timer);
      request.current?.abort();
    };
  }, []);

  function maybeSpeak(spokenText: string | undefined, shouldSpeak: boolean) {
    if (!shouldSpeak || !spokenText) return;
    if (tts.enabled && tts.canSpeak) {
      tts.speak(spokenText);
    }
  }

  async function send(
    text = input,
    options?: {
      client?: ClientOption | null;
      viaVoice?: boolean;
      overrideClient?: boolean;
    },
  ) {
    const trimmed = text.trim();
    if (!trimmed || busy || unavailable || voice.listening) return;

    const turnUsedVoice = Boolean(options?.viaVoice ?? transcriptFromVoice);
    const shouldSpeakReply = turnUsedVoice || voiceSessionActive;

    voice.cancel();
    tts.stop();
    setBusy(true);
    setError('');
    setInput('');
    setTranscriptFromVoice(false);
    setCompletedAction(null);
    setCopiedLink(null);
    setManualCopy(null);
    setOverlapReason('');
    setCustomOverlapReason('');
    setHighlightSummary(false);

    // Pending interpretation invalidates the visible confirmation until server responds.
    setDraft(current => (current ? { ...current, listo: false } : null));
    setMessages(current => [...current, { role: 'user', text: trimmed, viaVoice: turnUsedVoice }]);

    const controller = new AbortController();
    request.current = controller;

    const payloadBody: Record<string, unknown> = {
      mensaje: trimmed,
      guardarHistorial: true,
      viaVoz: turnUsedVoice,
      ...(conversationId ? { conversacionId: conversationId } : {}),
      ...(draft ? { borradorId: draft.id, revision: draft.revision } : {}),
    };
    if (options?.overrideClient) {
      payloadBody.clienteId = options.client?.id ?? null;
    }


    try {
      const response = await authFetch('/api/ia/chat', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo procesar la consulta.');
      const result = data as AssistantReply;
      const replySpoken = result.spokenText || result.text;
      if (result.conversacionId) setConversationId(result.conversacionId);
      if (result.historialGuardado === false) setError('No se pudo guardar este mensaje en el historial.');

      setMessages(current => [
        ...current,
        { role: 'assistant', text: result.text, spokenText: replySpoken, result },
      ]);

      if (result.draftCleared) {
        setDraft(null);
        setHighlightSummary(false);
      } else if (result.draft) {
        setDraft(result.draft);
      } else if (draft) {
        setDraft({ ...draft, listo: options?.overrideClient ? false : draft.listo });
      }

      if (result.highlightConfirmation) {
        setHighlightSummary(true);
        setTimeout(() => {
          summarySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          confirmButtonRef.current?.focus();
        }, 60);
      }

      maybeSpeak(replySpoken, shouldSpeakReply);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'No se pudo conectar.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function confirm() {
    if (!draft?.listo || busy || (hasOverlap && !selectedOverlapReason)) return;
    const currentOperation = draft.operacion ?? 'crear';
    tts.stop();
    setBusy(true);
    setError('');

    try {
      const response = await authFetch('/api/ia/citas/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          borradorId: draft.id,
          revision: draft.revision,
          ...(conversationId ? { conversacionId: conversationId } : {}),
          ...(draft.horaPasada ? { aceptarHoraPasada: true } : {}),
          ...(hasOverlap ? { motivoTraslape: selectedOverlapReason } : {}),
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        const nextDraft = (data.draft as DraftView | undefined) ?? (response.status >= 500 ? draft : { ...draft, listo: false });
        setDraft(nextDraft);
        if (data.draft) {
          setOverlapReason('');
          setCustomOverlapReason('');
        }
        setHighlightSummary(false);

        if (data.code === 'SLOT_OCCUPIED' || data.horariosOfrecidos?.length) {
          const conflictText = data.error || 'Ese horario acaba de ocuparse. Elige una nueva opción.';
          const conflictSpoken = data.spokenText || conflictText;
          const conflictReply: AssistantReply = {
            text: conflictText,
            spokenText: conflictSpoken,
            mode: 'local',
            draft: nextDraft,
            horarios: data.horarios,
            horariosOfrecidos: data.horariosOfrecidos,
          };
          setMessages(current => [
            ...current,
            { role: 'assistant', text: conflictText, spokenText: conflictSpoken, result: conflictReply },
          ]);
          maybeSpeak(conflictSpoken, voiceSessionActive);
          return;
        }

        throw new Error(data.error || 'No se pudo completar la operación.');
      }

      const confirmedOp: DraftOperation = data.operacion ?? currentOperation;
      if (data.historialGuardado === false) setError('La cita se actualizó, pero el resultado no quedó guardado en el historial.');
      setCompletedAction({ operacion: confirmedOp, whatsapp: data.whatsapp ?? null });
      setDraft(null);
      setHighlightSummary(false);

      const okMessage =
        confirmedOp === 'reprogramar'
          ? 'Cita reprogramada correctamente. Ya se actualizó en tu agenda.'
          : confirmedOp === 'cancelar'
            ? 'Cita cancelada correctamente. El espacio quedó liberado en la agenda.'
            : 'Cita registrada correctamente. Ya está disponible en tu agenda.';

      setMessages(current => [
        ...current,
        { role: 'assistant', text: okMessage, spokenText: data.spokenText || okMessage },
      ]);
      maybeSpeak(data.spokenText || okMessage, voiceSessionActive);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa tu conexión e intenta confirmar de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function copyWhatsAppLink(key: keyof AppointmentWhatsAppLinks, label: string, url: string) {
    setCopiedLink(null);
    setManualCopy(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(key);
    } catch {
      setManualCopy({ label, url });
    }
  }

  function newChat() {
    voice.cancel();
    tts.stop();
    setMessages([welcome]);
    setDraft(null);
    setConversationId(null);
    setOlderTurns(null);
    setCompletedAction(null);
    setCopiedLink(null);
    setManualCopy(null);
    setOverlapReason('');
    setCustomOverlapReason('');
    setHighlightSummary(false);
    setInput('');
    setTranscriptFromVoice(false);
    setVoiceSessionActive(false);
    setError('');
  }

  async function openConversation(id: string) {
    setBusy(true);
    try {
      const detail = await fetchConversation(id);
      newChat();
      setConversationId(id);
      setMessages(historyMessages(detail.turnos));
      setDraft(detail.draft);
      setOlderTurns(detail.anterior);
    } finally {
      setBusy(false);
    }
  }

  async function loadOlderTurns() {
    if (!conversationId || !olderTurns || loadingOlder || busy) return;
    setLoadingOlder(true);
    setError('');
    try {
      const detail = await fetchConversation(conversationId, olderTurns);
      preserveHistoryScroll.current = true;
      setMessages(current => [...historyMessages(detail.turnos), ...current]);
      setOlderTurns(detail.anterior);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los mensajes anteriores.');
    } finally {
      setLoadingOlder(false);
    }
  }

  const disabled = busy || loadingOlder || isLoading || loadingCatalog || Boolean(unavailable);
  const expired = draft ? new Date(draft.expiresAt).getTime() <= now : false;
  const activeOp: DraftOperation = draft?.operacion ?? 'crear';
  const hasOverlap = activeOp === 'crear' && Boolean(draft?.traslapes?.length);
  const selectedOverlapReason = (overlapReason === 'otro' ? customOverlapReason : overlapReason).trim();
  const confirmLabel = hasOverlap
    ? 'Guardar como cita intercalada'
    : draft?.horaPasada ? 'Registrar cita pasada' : confirmButtonLabel(activeOp);

  return (
    <div className="flex min-h-dvh bg-background text-foreground lg:h-dvh lg:overflow-hidden">
      <AdminSidebar />
      <main className="h-dvh min-w-0 flex-1 overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))] pt-16 md:pb-0 lg:pt-0">
        <div className="mx-auto flex h-full max-w-7xl flex-col gap-3 px-3 py-3 sm:px-7 lg:gap-5 lg:px-9 lg:py-8">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="mb-1 hidden text-xs font-semibold uppercase tracking-[0.18em] text-primary lg:block">
                Tu agenda, por voz o mensaje
              </p>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Asistente NovaCita</h1>
              <p className="mt-1.5 hidden text-sm text-muted-foreground lg:block">
                Di o escribe lo que necesitas; NovaCita consulta los datos reales y tú confirmas en pantalla.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tts.canSpeak ? (
                <button
                  type="button"
                  onClick={() => {
                    if (tts.speaking) tts.stop();
                    else tts.setEnabled(!tts.enabled);
                  }}
                  aria-pressed={tts.enabled}
                  className={cn(
                    'flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors',
                    tts.enabled
                      ? 'border-primary/40 bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {tts.enabled ? <Volume2 className="size-4 text-primary" /> : <VolumeX className="size-4" />}
                  <span>{tts.speaking ? 'Detener voz' : tts.enabled ? 'Voz local activa' : 'Voz silenciada'}</span>
                </button>
              ) : null}
              <AssistantHistoryDrawer disabled={disabled} onSelect={openConversation} />
              <button
                type="button"
                onClick={newChat}
                disabled={disabled}
                aria-label="Nueva conversación"
                className="flex h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium disabled:opacity-50"
              >
                <Plus className="size-4" /> <span className="sm:hidden">Nueva</span><span className="hidden sm:inline">Nueva conversación</span>
              </button>
            </div>
          </header>

          {unavailable ? (
            <div role="alert" className="rounded-2xl border border-border bg-card p-6">
              <h2 className="font-semibold">Asistente no disponible</h2>
              <p className="mt-2 text-sm text-muted-foreground">{unavailable}</p>
              <Link className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary" href="/citas">
                Continuar en Agenda <ChevronRight className="size-4" />
              </Link>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <section
                aria-label="Conversación con el asistente"
                className="flex min-h-[335px] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card"
              >
                <div className={cn(
                  'flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 lg:flex lg:px-5 lg:py-3.5',
                  voice.privacyMode === 'local' ? 'flex' : 'hidden',
                )}>
                  <div className="hidden items-center gap-3 lg:flex">
                    <span className="rounded-xl bg-primary/10 p-2 text-primary">
                      <Sparkles className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold">¿Qué necesitas organizar?</h2>
                      <p className="text-xs text-muted-foreground">
                        Puedes responder «la segunda», «mejor a las cuatro» o «¿y el sábado?».
                      </p>
                    </div>
                  </div>
                  {voice.privacyMode === 'local' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="size-3.5" /> Voz local en el dispositivo
                    </span>
                  ) : null}
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5" aria-live="polite" aria-relevant="additions">
                  {olderTurns ? (
                    <button type="button" disabled={disabled} onClick={() => void loadOlderTurns()}
                      className="min-h-11 text-sm font-semibold text-primary disabled:opacity-60">
                      {loadingOlder ? 'Cargando…' : 'Ver mensajes anteriores'}
                    </button>
                  ) : null}
                  {messages.map((message, index) => (
                    <div
                      key={index}
                      className={cn(
                        'max-w-full rounded-2xl px-4 py-3 text-sm',
                        message.role === 'user'
                          ? 'ml-6 border border-primary/20 bg-primary/10 sm:ml-12'
                          : 'mr-2 bg-muted/50 sm:mr-6',
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {message.role === 'user' ? (message.viaVoice ? 'Tú · voz' : 'Tú') : 'NovaCita'}
                        </p>
                        {message.role === 'assistant' && tts.canSpeak && (message.spokenText || message.text) ? (
                          <button
                            type="button"
                            onClick={() => tts.speak(message.spokenText || message.text, true)}
                            aria-label="Escuchar respuesta"
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <Volume2 className="size-3.5" /> Escuchar
                          </button>
                        ) : null}
                      </div>

                      <p className="whitespace-pre-wrap leading-relaxed">{message.text}</p>

                      {message.result?.mode === 'local'
                      && message.result.fallbackReason
                      && message.result.fallbackReason !== 'privacy' ? (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Asistencia local · operando dentro de NovaCita.
                        </p>
                      ) : null}

                      {/* Homonymous / Ambiguous client candidates */}
                      {message.result?.clientesCandidatos?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Opciones de cliente">
                          {message.result.clientesCandidatos.map((candidate, idx) => (
                            <button
                              key={candidate.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                if (draft) {
                                  void send(ORDINAL_COMMANDS[idx] ?? `opción ${idx + 1}`);
                                } else {
                                  void send('Ver citas del cliente', {
                                    client: { id: candidate.id, nombre: candidate.nombre, telefono: null },
                                    overrideClient: true,
                                  });
                                }
                              }}
                              className="rounded-xl border border-border bg-background px-3 py-2 text-left text-xs font-medium hover:border-primary disabled:opacity-50"
                            >
                              <span className="font-bold text-primary">{idx + 1})</span> {candidate.nombre}
                              {candidate.pista ? (
                                <span className="ml-1.5 text-muted-foreground">· {candidate.pista}</span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Ambiguous service candidates */}
                      {message.result?.serviciosCandidatos?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Opciones de servicio">
                          {message.result.serviciosCandidatos.map((service, idx) => (
                            <button
                              key={service.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => void send(ORDINAL_MASC_COMMANDS[idx] ?? service.nombre)}
                              className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium hover:border-primary disabled:opacity-50"
                            >
                              <span className="font-bold text-primary">{idx + 1})</span> {service.nombre} · {service.duracion} min
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Ambiguous employee candidates */}
                      {message.result?.profesionalesCandidatos?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Opciones de profesional">
                          {message.result.profesionalesCandidatos.map((emp, idx) => (
                            <button
                              key={emp.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => void send(ORDINAL_MASC_COMMANDS[idx] ?? `con ${emp.nombre}`)}
                              className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium hover:border-primary disabled:opacity-50"
                            >
                              <span className="font-bold text-primary">{idx + 1})</span> {emp.nombre}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Multiple active appointments for reschedule/cancel */}
                      {message.result?.citasCandidatas?.length ? (
                        <div className="mt-3 space-y-2" role="group" aria-label="Citas activas para elegir">
                          {message.result.citasCandidatas.map((cita, idx) => (
                            <button
                              key={cita.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => void send(ORDINAL_COMMANDS[idx] ?? `opción ${idx + 1}`)}
                              className="block w-full rounded-xl border border-border bg-background px-3 py-2.5 text-left text-xs hover:border-primary disabled:opacity-50"
                            >
                              <span className="font-bold text-primary">{idx + 1})</span>{' '}
                              <span className="font-semibold">
                                {shortDateLabel(cita.fecha)} · {formatTime12Hour(cita.hora)}
                              </span>
                              <span className="mt-0.5 block text-muted-foreground">
                                {cita.servicios.map(s => s.nombre).join(' + ')} · {cita.profesionalNombre}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Real offered time slots */}
                      {message.result?.horariosOfrecidos?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Horarios sugeridos">
                          {message.result.horariosOfrecidos.map((slot, idx) => {
                            const multipleDates =
                              new Set(message.result?.horariosOfrecidos?.map(s => s.fecha)).size > 1;
                            return (
                              <button
                                key={`${slot.fecha}-${slot.hora}-${slot.empleadoId}`}
                                type="button"
                                disabled={disabled}
                                onClick={() => void send(ORDINAL_COMMANDS[idx] ?? `a las ${slot.hora}`)}
                                className="rounded-xl border border-border bg-background px-3 py-2 text-left text-xs font-medium hover:border-primary disabled:opacity-50"
                              >
                                <span className="font-bold text-primary">{idx + 1})</span>{' '}
                                {multipleDates ? `${shortDateLabel(slot.fecha)} · ` : ''}
                                <span className="tabular-nums font-semibold">{formatTime12Hour(slot.hora)}</span>
                                <span className="ml-1.5 text-muted-foreground">· {slot.empleadoNombre}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : message.result?.horarios?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {message.result.horarios.slice(0, 20).map(hora => (
                            <button
                              key={hora}
                              type="button"
                              disabled={disabled}
                              onClick={() => void send(`A las ${hora}`)}
                              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:border-primary disabled:opacity-50"
                            >
                              {formatTime12Hour(hora)}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Agenda list */}
                      {message.result?.agenda?.length ? (
                        <ul className="mt-3 space-y-2">
                          {message.result.agenda.map(row => (
                            <li key={row.id} className="rounded-xl border border-border bg-background/70 p-3">
                              <p className="font-semibold">{row.cliente}</p>
                              <p className="mt-1 text-xs tabular-nums">
                                {shortDateLabel(row.fecha)} · {formatTime12Hour(row.hora)} · {row.profesional}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {row.servicios} · {row.estado.replaceAll('_', ' ')}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {/* Summary metrics */}
                      {message.result?.resumen ? (
                        <dl className="mt-3 grid grid-cols-2 gap-2">
                          {Object.entries(message.result.resumen).map(([estado, count]) => (
                            <div key={estado} className="rounded-lg border border-border bg-background p-2">
                              <dt className="text-[10px] text-muted-foreground">{estado.replaceAll('_', ' ')}</dt>
                              <dd className="text-xl font-bold tabular-nums">{count}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </div>
                  ))}

                  {draft ? (
                    <section
                      ref={summarySectionRef}
                      aria-label="Resumen de la cita"
                      className={cn(
                        'rounded-2xl border bg-card p-5 transition-shadow',
                        highlightSummary
                          ? 'border-primary ring-2 ring-primary/60 shadow-lg'
                          : 'border-primary/25',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="flex items-center gap-2 font-semibold">
                            {activeOp === 'reprogramar' ? (
                              <CalendarClock className="size-5 text-primary" />
                            ) : (
                              <CalendarCheck2 className="size-5 text-primary" />
                            )}
                            {summaryHeading(activeOp)}
                          </h2>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {activeOp === 'cancelar'
                              ? 'Pendiente · todavía no se ha cancelado'
                              : activeOp === 'reprogramar'
                                ? 'Pendiente · el cambio se aplica al confirmar'
                                : 'Borrador · todavía no está registrada'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void send('Descarta el borrador')}
                          disabled={disabled}
                          aria-label="Descartar borrador"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <X className="size-4" />
                        </button>
                      </div>

                      {highlightSummary && draft.listo ? (
                        <div
                          role="status"
                          className="mt-3 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-medium text-foreground"
                        >
                          Confirmación en pantalla requerida: pulsa el botón de abajo para completar la operación.
                        </div>
                      ) : null}

                      {draft.citaObjetivoResumen && activeOp !== 'crear' ? (
                        <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                          <p className="font-semibold text-muted-foreground">Cita actual</p>
                          <p className="mt-1 font-medium text-foreground">
                            {draft.citaObjetivoResumen.clienteNombre} · {draft.citaObjetivoResumen.servicios}
                          </p>
                          <p className="mt-0.5 text-muted-foreground">
                            {shortDateLabel(draft.citaObjetivoResumen.fecha)} ·{' '}
                            {formatTime12Hour(draft.citaObjetivoResumen.hora)} ·{' '}
                            {draft.citaObjetivoResumen.profesionalNombre}
                          </p>
                        </div>
                      ) : null}

                      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-3">
                        {(activeOp === 'cancelar'
                          ? [
                              ['Cliente', draft.clienteNombre || 'Pendiente'],
                              ['Profesional', draft.profesionalNombre || 'Pendiente'],
                              ['Servicios', draft.citaObjetivoResumen?.servicios || draft.servicios.map(s => s.nombre).join(' + ') || 'Pendiente'],
                              ['Fecha', draft.citaObjetivoResumen?.fecha ? formatDBDateLong(`${draft.citaObjetivoResumen.fecha}T00:00:00Z`) : 'Pendiente'],
                              ['Hora', draft.citaObjetivoResumen?.hora ? formatTime12Hour(draft.citaObjetivoResumen.hora) : 'Pendiente'],
                            ]
                          : [
                              ['Cliente', draft.clienteNombre || 'Pendiente'],
                              ['Servicios', draft.servicios.map(service => service.nombre).join(' + ') || 'Pendiente'],
                              ['Duración', draft.servicios.length ? `${draft.servicios.reduce((sum, service) => sum + service.duracion, 0)} minutos` : 'Pendiente'],
                              [activeOp === 'reprogramar' ? 'Nueva fecha' : 'Fecha', draft.fecha ? formatDBDateLong(`${draft.fecha}T00:00:00Z`) : 'Pendiente'],
                              [activeOp === 'reprogramar' ? 'Nueva hora' : 'Hora', draft.hora ? formatTime12Hour(draft.hora) : 'Pendiente'],
                              ['Profesional', draft.profesionalNombre || 'Pendiente'],
                            ]
                        ).map(([label, value]) => (
                          <div key={label}>
                            <dt className="text-xs text-muted-foreground">{label}</dt>
                            <dd className="mt-0.5 font-medium">{value}</dd>
                          </div>
                        ))}
                      </dl>

                      {draft.horaPasada && (
                        <p className="mt-3 rounded-lg bg-amber-500/10 p-3 text-sm font-medium">Esta cita ya pasó. Se registrará con la fecha y hora indicadas.</p>
                      )}

                      {hasOverlap && (
                        <div className="mt-3 space-y-2 rounded-lg bg-amber-500/10 p-3 text-sm">
                          <p className="font-semibold">Este horario se cruza con otra cita de {draft.profesionalNombre}.</p>
                          <ul className="flex flex-wrap gap-x-3">
                            {draft.traslapes?.map(({ clave, inicio, fin }) => (
                              <li key={clave}>{formatTime12Hour(inicio)} – {formatTime12Hour(fin)}</li>
                            ))}
                          </ul>
                          <label htmlFor="assistant-overlap-reason" className="block font-medium">Motivo del traslape</label>
                          <select id="assistant-overlap-reason" value={overlapReason} onChange={event => setOverlapReason(event.target.value)}
                            className="min-h-11 w-full rounded-lg border border-border bg-background px-2">
                            <option value="">Selecciona un motivo</option>
                            {appointmentOverlapReasons.map(reason => <option key={reason}>{reason}</option>)}
                            <option value="otro">Otro</option>
                          </select>
                          {overlapReason === 'otro' && (
                            <input aria-label="Especifica el motivo" value={customOverlapReason} maxLength={500}
                              onChange={event => setCustomOverlapReason(event.target.value)}
                              className="min-h-11 w-full rounded-lg border border-border bg-background px-2" />
                          )}
                          <button type="button" disabled={disabled} className="min-h-11 font-semibold text-primary underline"
                            onClick={() => {
                              setInput('Mejor a las ');
                              inputRef.current?.focus();
                            }}>
                            Cambiar horario
                          </button>
                        </div>
                      )}

                      {draft.faltantes.length ? (
                        <ul className="mt-4 space-y-1 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                          {draft.faltantes.map(item => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      ) : null}

                      {expired ? (
                        <p role="status" className="mt-3 text-xs text-destructive">
                          El borrador venció. Inicia una nueva solicitud.
                        </p>
                      ) : (
                        <p className="mt-4 flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock3 className="size-3" /> Válido por 15 minutos desde el último cambio.
                        </p>
                      )}

                      <button
                        ref={confirmButtonRef}
                        type="button"
                        onClick={() => void confirm()}
                        disabled={disabled || !draft.listo || expired || (hasOverlap && !selectedOverlapReason)}
                        className={cn(
                          'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-40',
                          activeOp === 'cancelar'
                            ? 'bg-destructive text-white'
                            : 'bg-primary text-primary-foreground',
                        )}
                      >
                        <Check className="size-4" /> {confirmLabel}
                      </button>
                    </section>
                  ) : null}

                  {completedAction ? (
                    <section role="status" className="rounded-2xl border border-primary/30 bg-primary/5 p-5">
                      <CalendarCheck2 className="mb-3 size-7 text-primary" />
                      <h2 className="font-semibold">{confirmedHeading(completedAction.operacion)}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        El cambio ya está reflejado en la agenda de NovaCita.
                      </p>
                      {completedAction.whatsapp ? (
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {([
                            ['citaCreada', 'Copiar enlace de cita creada'],
                            ['recordatorio', 'Copiar enlace de recordatorio'],
                          ] as const).map(([key, label]) => (
                            <button key={key} type="button" aria-label={label}
                              className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-left text-sm font-medium"
                              onClick={() => {
                                const url = completedAction.whatsapp?.[key];
                                if (url) void copyWhatsAppLink(key, label, url);
                              }}>
                              {copiedLink === key ? <Check className="size-4 shrink-0" /> : <Copy className="size-4 shrink-0" />}
                              {copiedLink === key ? 'Enlace copiado' : label}
                            </button>
                          ))}
                        </div>
                      ) : completedAction.operacion === 'crear' ? (
                        <p className="mt-2 text-sm text-muted-foreground">No hay un número de WhatsApp válido para esta cita.</p>
                      ) : null}
                      {manualCopy && (
                        <label className="mt-2 block text-sm">
                          No se pudo copiar automáticamente. Selecciona y copia el enlace.
                          <input aria-label={manualCopy.label.replace('Copiar', 'Seleccionar')} readOnly value={manualCopy.url}
                            onFocus={event => event.currentTarget.select()} className="mt-1 w-full rounded border border-border bg-card p-2" />
                        </label>
                      )}
                      <Link href="/citas" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                        Ver agenda <ChevronRight className="size-4" />
                      </Link>
                    </section>
                  ) : null}

                  {busy ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                      <Loader2 className="size-4 animate-spin" /> Consultando NovaCita…
                    </p>
                  ) : null}
                  <div ref={bottom} />
                </div>

                {/* Composer */}
                <div className="shrink-0 border-t border-border p-3 sm:p-4">
                  <div className="mb-3 hidden flex-wrap gap-2 sm:flex">
                    {[
                      'Mi agenda de hoy',
                      'Horarios disponibles mañana por la tarde',
                      'Resumen de esta semana',
                    ].map(example => (
                      <button
                        key={example}
                        type="button"
                        disabled={disabled || voice.listening}
                        onClick={() => void send(example)}
                        className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground disabled:opacity-50"
                      >
                        {example}
                      </button>
                    ))}
                  </div>

                  {/* External browser speech recognition consent notice */}
                  {voice.needsExternalConsent ? (
                    <div
                      role="region"
                      aria-label="Aviso de privacidad del reconocimiento de voz"
                      className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-foreground">
                            Este navegador no confirma reconocimiento de voz sin conexión
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            El dictado del navegador puede enviar audio al servicio de voz del navegador (nunca a Gemini).
                            Dicta solo el servicio y el horario. Escribe el nombre del cliente en el chat.
                          </p>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {voice.privacyMode === 'downloadable' ? (
                              <button
                                type="button"
                                disabled={voice.installingPack}
                                onClick={() => void voice.installLocalPack()}
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                              >
                                <Download className="size-3.5" />
                                {voice.installingPack ? 'Instalando voz local…' : 'Instalar paquete de voz local'}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => voice.enableExternalAndStart()}
                              className="inline-flex h-9 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:border-primary"
                            >
                              Activar dictado del navegador
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                voice.dismissConsent();
                                inputRef.current?.focus();
                              }}
                              className="inline-flex h-9 items-center rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Seguir por texto
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* Editable transcript status pill */}
                  {voice.listening || transcriptFromVoice ? (
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs">
                      <span className="font-medium text-foreground">
                        {voice.listening
                          ? 'Escuchando… detén el micrófono para revisar o corregir la transcripción.'
                          : 'Transcripción lista: puedes corregir cualquier palabra antes de enviar.'}
                      </span>
                      {voice.listening ? (
                        <button
                          type="button"
                          onClick={() => {
                            voice.cancel();
                            setInput(voicePrefix.current.trim());
                            setTranscriptFromVoice(false);
                          }}
                          className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
                        >
                          Cancelar dictado
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  <form
                    onSubmit={event => {
                      event.preventDefault();
                      void send();
                    }}
                    className="flex items-end gap-2"
                  >
                    <label className="sr-only" htmlFor="assistant-message">
                      Tu mensaje
                    </label>
                    <textarea
                      ref={inputRef}
                      id="assistant-message"
                      value={input}
                      onChange={event => setInput(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey && !voice.listening) {
                          event.preventDefault();
                          void send();
                        }
                      }}
                      maxLength={1500}
                      rows={2}
                      disabled={disabled || voice.listening}
                      placeholder="Ej.: Agenda a Mario Soto para corte el sábado a las 8 am"
                      className="min-h-16 min-w-0 flex-1 resize-none rounded-xl border border-border bg-background px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-primary/40"
                    />
                    <button
                      type="button"
                      aria-label={voice.listening ? 'Detener dictado' : 'Iniciar dictado'}
                      aria-pressed={voice.listening}
                      disabled={disabled || voice.supported !== true}
                      onClick={() => {
                        if (voice.listening) {
                          voice.stop();
                        } else {
                          voicePrefix.current = input.trim() ? `${input.trim()} ` : '';
                          voice.start();
                        }
                      }}
                      className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-xl border border-border transition-colors disabled:opacity-40',
                        voice.listening ? 'bg-destructive text-white' : 'bg-muted text-foreground hover:border-primary',
                      )}
                    >
                      {voice.listening ? <Square className="size-4" /> : <Mic className="size-5" />}
                    </button>
                    <button
                      type="submit"
                      aria-label="Enviar mensaje"
                      disabled={disabled || voice.listening || !input.trim()}
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground disabled:opacity-40"
                    >
                      <Send className="size-4" />
                    </button>
                  </form>

                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    {voice.supported === false
                      ? 'Este navegador no admite reconocimiento de voz. Puedes usar toda la conversación escribiendo.'
                      : voice.privacyMode === 'local'
                        ? 'Reconocimiento de voz local activo. Revisa o corrige la transcripción antes de enviar.'
                        : voice.allowExternalDictation
                          ? 'Dicta el servicio y el horario. Escribe el nombre del cliente y revisa el texto antes de enviarlo.'
                          : 'Pulsa el micrófono para dictar o escribe directamente. Las respuestas habladas solo usan voces locales del dispositivo.'}
                    {tts.blockedRemoteOnly
                      ? ' · Sin voz local en español disponible en este navegador; respuestas mostradas solo en texto.'
                      : ''}
                  </p>

                  {voice.error ? (
                    <p role="alert" className="mt-2 text-xs text-destructive">
                      {voice.error}
                    </p>
                  ) : null}
                  {error ? (
                    <div role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
                      {error}
                    </div>
                  ) : null}
                </div>
              </section>

            </div>
          )}
        </div>
      </main>
    </div>
  );
}
