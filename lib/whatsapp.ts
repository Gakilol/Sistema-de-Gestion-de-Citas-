// lib/whatsapp.ts
// Generador de mensajes WhatsApp para HAIR STYLE Salón & Barber
// Usa enlaces wa.me gratuitos, sin necesidad de API externa

export interface CitaWA {
  cliente_nombre: string;
  cliente_telefono?: string | null;
  servicio: string;
  empleado: string;
  empleado_id?: string | null;
  empleado_email?: string | null;
  empleado_titulo?: string | null;
  fecha: string | Date;
  hora: string;
  duracion?: number;
  estado?: string;
  notas?: string | null;
  businessName?: string | null;
}

const SALON_NAME = 'HAIR STYLE Salon & Barber';

import { formatDBDateLong } from './timezone';
import { formatTime12Hour } from './time-utils';
import { normalizePhone } from './phone';

function fmtFecha(d: string | Date): string {
  return formatDBDateLong(d);
}

function resolveSalonName(businessName?: string | null): string {
  const clean = businessName?.trim();
  return clean || SALON_NAME;
}

//// ─── Confirmación de cita ───────────────────────────────────────────────────
export function mensajeConfirmacion(cita: CitaWA): string {
  const lines = [
    resolveSalonName(cita.businessName),
    ``,
    `Hola ${cita.cliente_nombre},`,
    `Su cita ha sido confirmada con éxito. Aquí están los detalles:`,
    ``,
    `Fecha: ${fmtFecha(cita.fecha)}`,
    `Hora: ${formatTime12Hour(cita.hora)}`,
    cita.duracion ? `Duracion: ${cita.duracion} minutos` : null,
    cita.notas ? `Notas: ${cita.notas}` : null,
    ``,
    `Le agradecemos presentarse 5 minutos antes de su cita para una mejor atención.`,
  ];
  return lines.filter((l) => l !== null).join('\n');
}

// ─── Recordatorio ───────────────────────────────────────────────────────────
export function mensajeRecordatorio(cita: AppointmentNotification): string {
  const lines = [
    resolveSalonName(cita.businessName),
    ``,
    `Hola ${cita.cliente_nombre}, le recordamos su cita:`,
    ``,
    `Fecha: ${fmtFecha(cita.fecha)}`,
    `Hora: ${formatTime12Hour(cita.hora)}`,
    ``,
    `Le agradecemos presentarse 5 minutos antes de su cita para una mejor atención.`,
  ];

  return lines.filter(line => line !== null).join('\n');
}

// ─── Recordatorio 1 Hora Antes ───────────────────────────────────────────────
export function mensajeRecordatorioUnaHora(cita: CitaWA): string {
  const lines = [
    resolveSalonName(cita.businessName),
    ``,
    `Hola ${cita.cliente_nombre},`,
    `Le recordamos que su cita está programada para hoy:`,
    ``,
    `Hora: ${formatTime12Hour(cita.hora)}`,
    ``,
    `Le agradecemos presentarse 5 minutos antes de su cita para una mejor atención.`,
  ];
  return lines.filter(Boolean).join('\n');
}

// ─── Cancelación ────────────────────────────────────────────────────────────
export function mensajeCancelacion(cita: CitaWA): string {
  return [
    resolveSalonName(cita.businessName),
    ``,
    `Hola ${cita.cliente_nombre},`,
    `Su cita del ${fmtFecha(cita.fecha)} a las ${formatTime12Hour(cita.hora)} ha sido cancelada.`,
    ``,
    `Si desea reagendar, no dude en contactarnos.`,
    `Hasta pronto.`,
  ].join('\n');
}

// ─── Reprogramación ─────────────────────────────────────────────────────────
export function mensajeReprogramacion(cita: CitaWA): string {
  return [
    resolveSalonName(cita.businessName),
    ``,
    `Hola ${cita.cliente_nombre},`,
    `Su cita ha sido reprogramada:`,
    ``,
    `Nueva fecha: ${fmtFecha(cita.fecha)}`,
    `Nueva hora: ${formatTime12Hour(cita.hora)}`,
    ``,
    `Le agradecemos presentarse 5 minutos antes de su cita para una mejor atención.`,
  ].join('\n');
}

// ─── Generar enlace wa.me ───────────────────────────────────────────────────
export function generarEnlaceWA(telefono: string, mensaje: string): string | null {
  const numero = normalizePhone(telefono);
  if (!numero) return null;

  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}

// ─── Botón listo (devuelve URL directa) ─────────────────────────────────────
export function urlWhatsAppConfirmacion(cita: CitaWA): string | null {
  if (!cita.cliente_telefono) return null;
  return generarEnlaceWA(cita.cliente_telefono, mensajeConfirmacion(cita));
}

type AppointmentNotification = Pick<CitaWA, 'cliente_nombre' | 'cliente_telefono' | 'fecha' | 'hora' | 'businessName'>;

export function urlWhatsAppCitaAgendada(cita: AppointmentNotification): string | null {
  if (!cita.cliente_telefono) return null;
  return generarEnlaceWA(cita.cliente_telefono, [
    resolveSalonName(cita.businessName),
    '',
    `Hola ${cita.cliente_nombre}, su cita quedó registrada.`,
    '',
    `Fecha: ${fmtFecha(cita.fecha)}`,
    `Hora: ${formatTime12Hour(cita.hora)}`,
  ].join('\n'));
}

export function urlWhatsAppRecordatorio<T extends AppointmentNotification>(cita: T): string | null {
  if (!cita.cliente_telefono) return null;
  return generarEnlaceWA(cita.cliente_telefono, mensajeRecordatorio(cita));
}

export function urlWhatsAppCancelacion(cita: CitaWA): string | null {
  if (!cita.cliente_telefono) return null;
  return generarEnlaceWA(cita.cliente_telefono, mensajeCancelacion(cita));
}

export function mensajeEspacioDisponible(params: { cliente_nombre: string; servicio?: string | null; fecha?: string | Date | null; hora?: string | null; businessName?: string | null }): string {
  return [
    `Hola ${params.cliente_nombre}, somos de ${resolveSalonName(params.businessName)}.`,
    '',
    `Se liberó un espacio${params.servicio ? ` para ${params.servicio}` : ''}${params.fecha ? ` el ${fmtFecha(params.fecha)}` : ''}${params.hora ? ` a las ${formatTime12Hour(params.hora)}` : ''}.`,
    'Como estás en nuestra lista de espera, queríamos consultarte primero.',
    '',
    '¿Te gustaría reservarlo? El espacio se confirma cuando respondas este mensaje.',
  ].join('\n');
}

export function urlWhatsAppEspacioDisponible(params: { cliente_nombre: string; cliente_telefono?: string | null; servicio?: string | null; fecha?: string | Date | null; hora?: string | null; businessName?: string | null }): string | null {
  if (!params.cliente_telefono) return null;
  return generarEnlaceWA(params.cliente_telefono, mensajeEspacioDisponible(params));
}

// ─── Reactivación de clientes inactivos ──────────────────────────────────────
export interface InactiveClientWA {
  cliente_nombre: string;
  cliente_telefono?: string | null;
  dias_inactividad: number;
  ultimo_servicio: string;
  empleado_nombre?: string | null;
  businessName?: string | null;
}

export function mensajeReactivacion(params: InactiveClientWA): string {
  const lines = [
    `Hola ${params.cliente_nombre}, esperamos que estés muy bien.`,
    ``,
    `Te recordamos que ya han pasado ${params.dias_inactividad} días desde tu último servicio de ${params.ultimo_servicio} en ${resolveSalonName(params.businessName)}.`,
    ``,
    `Si deseas, podemos ayudarte a agendar nuevamente el mismo servicio o cualquier otro que necesites.`,
    ``,
    `¿Te gustaría programar una nueva cita?`
  ];
  return lines.join('\n');
}

export function urlWhatsAppReactivacion(params: InactiveClientWA): string | null {
  if (!params.cliente_telefono) return null;
  return generarEnlaceWA(params.cliente_telefono, mensajeReactivacion(params));
}

