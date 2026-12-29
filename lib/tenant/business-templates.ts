export type BusinessTypeKey =
  | 'BARBERIA'
  | 'SALON_BELLEZA'
  | 'BARBERIA_SALON'
  | 'ESTETICA_UNAS'
  | 'SPA_BIENESTAR'
  | 'OTRO';

export interface StarterServiceTemplate {
  nombre: string;
  duracion: number;
  categoria: string;
  color: string;
  descripcion?: string;
}

export interface BusinessTemplate {
  key: BusinessTypeKey;
  label: string;
  subtitulo: string;
  servicios: StarterServiceTemplate[];
}

export const BUSINESS_TEMPLATES: Record<BusinessTypeKey, BusinessTemplate> = {
  BARBERIA: {
    key: 'BARBERIA',
    label: 'Barbería',
    subtitulo: 'Barber Shop',
    servicios: [
      { nombre: 'Corte clásico / Fade', duracion: 30, categoria: 'Cabello', color: '#c9a84c', descripcion: 'Corte personalizado y acabado limpio.' },
      { nombre: 'Perfilado y arreglo de barba', duracion: 20, categoria: 'Barba', color: '#2563eb', descripcion: 'Diseño, rebaje y toalla caliente.' },
      { nombre: 'Combo Corte + Barba', duracion: 45, categoria: 'Combos', color: '#16a34a', descripcion: 'Servicio completo de cabello y barba.' },
      { nombre: 'Diseño de cejas', duracion: 15, categoria: 'Detalles', color: '#9333ea', descripcion: 'Perfilado con navaja.' },
    ],
  },
  SALON_BELLEZA: {
    key: 'SALON_BELLEZA',
    label: 'Salón de belleza',
    subtitulo: 'Estilismo & Belleza',
    servicios: [
      { nombre: 'Corte y secado', duracion: 45, categoria: 'Cabello', color: '#c9a84c' },
      { nombre: 'Blower / Peinado', duracion: 40, categoria: 'Peinado', color: '#ec4899' },
      { nombre: 'Tinte completo', duracion: 90, categoria: 'Color', color: '#9333ea' },
      { nombre: 'Hidratación capilar', duracion: 35, categoria: 'Tratamientos', color: '#16a34a' },
    ],
  },
  BARBERIA_SALON: {
    key: 'BARBERIA_SALON',
    label: 'Barbería y Salón',
    subtitulo: 'Salón & Barber',
    servicios: [
      { nombre: 'Corte de cabello', duracion: 30, categoria: 'Cabello', color: '#c9a84c' },
      { nombre: 'Barba completa', duracion: 20, categoria: 'Barba', color: '#2563eb' },
      { nombre: 'Corte + Barba', duracion: 45, categoria: 'Combos', color: '#16a34a' },
      { nombre: 'Secado / Peinado', duracion: 40, categoria: 'Estilismo', color: '#ec4899' },
    ],
  },
  ESTETICA_UNAS: {
    key: 'ESTETICA_UNAS',
    label: 'Uñas y Estética',
    subtitulo: 'Nails & Estética',
    servicios: [
      { nombre: 'Manicure semipermanente', duracion: 45, categoria: 'Uñas', color: '#ec4899' },
      { nombre: 'Pedicure spa', duracion: 50, categoria: 'Pies', color: '#16a34a' },
      { nombre: 'Uñas acrílicas / Gel', duracion: 90, categoria: 'Uñas', color: '#9333ea' },
      { nombre: 'Lifting de pestañas', duracion: 60, categoria: 'Mirada', color: '#c9a84c' },
    ],
  },
  SPA_BIENESTAR: {
    key: 'SPA_BIENESTAR',
    label: 'Spa / Consultorio',
    subtitulo: 'Salud & Bienestar',
    servicios: [
      { nombre: 'Sesión estándar', duracion: 45, categoria: 'Sesiones', color: '#16a34a' },
      { nombre: 'Masaje relajante', duracion: 60, categoria: 'Terapias', color: '#2563eb' },
      { nombre: 'Limpieza facial', duracion: 50, categoria: 'Facial', color: '#c9a84c' },
    ],
  },
  OTRO: {
    key: 'OTRO',
    label: 'Otro negocio con citas',
    subtitulo: 'Agenda de Citas',
    servicios: [
      { nombre: 'Cita estándar', duracion: 30, categoria: 'General', color: '#c9a84c' },
      { nombre: 'Cita extendida', duracion: 60, categoria: 'General', color: '#2563eb' },
    ],
  },
};

export function getStarterServicesForType(tipoNegocio?: string | null): StarterServiceTemplate[] {
  if (tipoNegocio && tipoNegocio in BUSINESS_TEMPLATES) {
    return BUSINESS_TEMPLATES[tipoNegocio as BusinessTypeKey].servicios;
  }
  return BUSINESS_TEMPLATES.OTRO.servicios;
}

export interface DayScheduleConfig {
  abierto: boolean;
  activo: boolean;
  inicio: string;
  fin: string;
}

export type WeeklyBusinessSchedule = Record<
  'lunes' | 'martes' | 'miercoles' | 'jueves' | 'viernes' | 'sabado' | 'domingo',
  DayScheduleConfig
>;

export function getDefaultBusinessSchedule(
  inicio = '09:00',
  fin = '19:00',
  sabadoFin = '17:00',
): WeeklyBusinessSchedule {
  return {
    lunes: { abierto: true, activo: true, inicio, fin },
    martes: { abierto: true, activo: true, inicio, fin },
    miercoles: { abierto: true, activo: true, inicio, fin },
    jueves: { abierto: true, activo: true, inicio, fin },
    viernes: { abierto: true, activo: true, inicio, fin },
    sabado: { abierto: true, activo: true, inicio, fin: sabadoFin },
    domingo: { abierto: false, activo: false, inicio: '09:00', fin: '14:00' },
  };
}

export function businessScheduleToEmployeeTurns(schedule: WeeklyBusinessSchedule) {
  const result: Record<string, Array<{ inicio: string; fin: string }>> = {};
  for (const [day, cfg] of Object.entries(schedule)) {
    result[day] = cfg.abierto || cfg.activo ? [{ inicio: cfg.inicio, fin: cfg.fin }] : [];
  }
  return result;
}
