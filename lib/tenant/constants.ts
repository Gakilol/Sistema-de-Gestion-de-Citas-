export const FOUNDER_NEGOCIO_ID = '00000000-0000-4000-8000-000000000001';
export const FOUNDER_NEGOCIO_SLUG = 'hair-style';
export const FOUNDER_NEGOCIO_NAME = 'HAIR STYLE';
export const FOUNDER_NEGOCIO_SUBTITLE = 'Salón & Barber';

export function generateBusinessSlug(nombre: string): string {
  const normalized = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  return normalized || 'mi-negocio';
}

export function withUniqueSlugSuffix(baseSlug: string, suffix: string): string {
  const cleanSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || '1';
  return `${baseSlug.slice(0, 41)}-${cleanSuffix}`;
}
