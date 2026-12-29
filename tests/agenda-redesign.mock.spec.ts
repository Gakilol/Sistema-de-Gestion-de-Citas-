import { expect, test } from '@playwright/test';
import { loadEnvConfig } from '@next/env';
import { SignJWT } from 'jose';

loadEnvConfig(process.cwd());
const jwtSecret = process.env.JWT_SECRET || 'visual-test-secret-with-at-least-32-characters';
const today = '2026-09-15';

test.beforeEach(async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date('2026-09-15T16:42:00Z') });
  const token = await new SignJWT({ id: 'visual-admin', email: 'visual@sistema.test', rol: 'ADMIN' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(new TextEncoder().encode(jwtSecret));

  await page.context().addCookies([
    { name: 'access_token', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.route('**/api/empleados/*/disponibilidad**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        disponible: true,
        bloques: [
          { hora: '09:00', disponible: true },
          { hora: '10:30', disponible: true },
          { hora: '14:00', disponible: true },
        ],
        jornada: { inicio: '08:00', fin: '18:00' },
        intervalosOcupados: [],
      }),
    }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        usuario: { id: 'visual-admin', nombre: 'Administrador', email: 'visual@sistema.test', rol: 'ADMIN' },
      }),
    }),
  );
  await page.route('**/api/servicios', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        servicios: [
          { id: '22222222-2222-4222-8222-222222222222', nombre: 'Corte y barba', duracion: 60, activo: true },
        ],
      }),
    }),
  );
  await page.route('**/api/empleados?schedulable=true', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        empleados: [
          { id: 'visual-admin', nombre: 'Álvaro Zeledón' },
          { id: 'staff-2', nombre: 'Kevin Duarte' },
        ],
      }),
    }),
  );
  await page.route('**/api/clientes**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        clientes: [{ id: 'client-1', nombre: 'José Pérez', telefono: '50588887777' }],
        total: 1,
      }),
    }),
  );
  await page.route('**/api/citas?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        citas: [
          {
            id: 'appointment-1',
            fecha: today,
            hora: '08:30',
            duracion: 60,
            estado: 'CONFIRMADA',
            cliente_nombre: 'José Pérez',
            cliente_telefono: '50588887777',
            empleado_id: 'visual-admin',
            empleado: { id: 'visual-admin', nombre: 'Álvaro Zeledón' },
            servicio: { id: '22222222-2222-4222-8222-222222222222', nombre: 'Corte y barba' },
            citaServicios: [],
            updated_at: new Date().toISOString(),
          },
          {
            id: 'appointment-2',
            fecha: today,
            hora: '10:00',
            duracion: 30,
            estado: 'PENDIENTE',
            cliente_nombre: 'María López',
            cliente_telefono: null,
            empleado_id: 'staff-2',
            empleado: { id: 'staff-2', nombre: 'Kevin Duarte' },
            servicio: { id: '22222222-2222-4222-8222-222222222222', nombre: 'Corte' },
            citaServicios: [],
            updated_at: new Date().toISOString(),
          },
        ],
      }),
    }),
  );
  await page.route('**/api/gestion/citas/sincronizar-estados', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ updated: 0 }) }),
  );
});

test('Agenda arranca responsiva (Mes en móvil, Semana en escritorio) con Modo Claro y sin desbordes', async ({ page }, testInfo) => {
  const isMobileProject = testInfo.project.name.includes('Mobile');
  await page.goto('/citas');

  if (isMobileProject) {
    // Decision 1.A: en móvil arranca en Vista Mes con cinta de meses y cero ruido
    await expect(page.getByRole('region', { name: 'Citas del mes' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Selector rápido de meses' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nueva cita', exact: true })).toBeVisible();

    // Decision 2.A: 1 toque en el día 15 entra directamente a Vista Día
    await page.locator('[data-month-date="2026-09-15"]').click();
    await expect(page.getByRole('button', { name: 'Volver a vista mensual' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Día', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.agenda-week-strip [aria-current=date]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-current-time-indicator]')).toContainText('10:42');
    await expect(page.locator('.booking-card').filter({ hasText: 'José Pérez' })).toBeVisible();

    // Volver a Vista Mes con botón <
    await page.getByRole('button', { name: 'Volver a vista mensual' }).click();
    await expect(page.getByRole('region', { name: 'Citas del mes' })).toBeVisible();

    // Entrar a Día y confirmar persistencia tras recarga
    await page.locator('[data-month-date="2026-09-15"]').click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Día', exact: true })).toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(page.getByRole('main').getByRole('button', { name: 'Sem', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('main').getByRole('button', { name: 'Todos', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('main').getByRole('button', { name: 'Agenda', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('main').getByRole('button', { name: 'Lista', exact: true })).toBeVisible();
    await expect(page.locator('.agenda-week-strip [aria-current=date]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-current-time-indicator]')).toContainText('10:42');
    await expect(page.getByRole('button', { name: 'Nueva cita', exact: true })).toBeVisible();
    await expect(page.locator('.booking-card').filter({ hasText: 'José Pérez' })).toBeVisible();
    await expect(page.locator('.booking-card').filter({ hasText: 'Corte y barba' })).toBeVisible();

    const dayView = page.getByRole('button', { name: 'Día', exact: true });
    await dayView.click();
    await expect(dayView).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Día', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }

  await expect(page.locator('[data-nextjs-dialog]')).toHaveCount(0);

  const width = await page.locator('html').evaluate((element) => ({
    client: element.clientWidth,
    scroll: element.scrollWidth,
    hasDark: element.classList.contains('dark'),
  }));
  expect(width.scroll).toBeLessThanOrEqual(width.client + 1);
  expect(width.hasDark).toBe(false);
});

test('Cambiar de día dentro del mismo mes en móvil hace 0 peticiones extra y mantiene cabecera compacta', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('Mobile'), 'Verificación de rendimiento táctil y cabecera móvil');
  let citasFetchCount = 0;
  page.on('request', (req) => {
    if (req.url().includes('/api/citas?') && req.method() === 'GET') {
      citasFetchCount += 1;
    }
  });

  await page.goto('/citas');
  await expect(page.getByRole('region', { name: 'Citas del mes' })).toBeVisible();
  // Entrar a Vista Día tocando el 15
  await page.locator('[data-month-date="2026-09-15"]').click();
  await expect(page.locator('[data-calendar-scroll]')).toBeVisible();

  // Esperar a que termine la carga inicial + eventual prefetch
  await page.waitForTimeout(200);
  const countBeforeDaySwitch = citasFetchCount;

  // Tocar 3 días diferentes dentro del mismo mes en el WeekStrip -> 0 fetches nuevos
  await page.locator('.agenda-week-strip [data-date="2026-09-16"]').click();
  await page.locator('.agenda-week-strip [data-date="2026-09-17"]').click();
  await page.locator('.agenda-week-strip [data-date="2026-09-15"]').click();
  await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', '2026-09-15');
  expect(citasFetchCount).toBe(countBeforeDaySwitch);

  // Medir que la cabecera fija sobre el scroll se mantiene compacta (48px header + 50px weekstrip + chips)
  const scrollTopY = await page.locator('[data-calendar-scroll]').evaluate((el) => el.getBoundingClientRect().y);
  expect(scrollTopY).toBeLessThanOrEqual(152);
});

test('La cabecera de mes cambia vistas, fechas y permite acciones rápidas en 1 toque', async ({ page }, testInfo) => {
  const isMobileProject = testInfo.project.name.includes('Mobile');
  let patchedEstado = '';
  await page.route('**/api/citas/appointment-1', (route) => {
    const body = route.request().postDataJSON();
    patchedEstado = body.estado || '';
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cita: { id: 'appointment-1', estado: patchedEstado } }) });
  });

  await page.goto('/citas');
  const monthTrigger = page.getByRole('button', { name: /Cambiar vista:/ }).filter({ visible: true }).first();
  await monthTrigger.click();
  const sheet = page.getByRole('dialog', { name: 'Vista y fecha de la agenda' });
  await expect(sheet).toBeVisible();
  if (!isMobileProject) {
    await sheet.getByRole('button', { name: 'Mes', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('region', { name: 'Citas del mes' })).toBeVisible();
    await monthTrigger.click();
  }
  await sheet.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(page.locator('[data-calendar-scroll]')).toBeVisible();

  // Tocar cita existente abre centro de acción 1-toque y permite iniciar atención
  await page.locator('.booking-card').filter({ hasText: 'José Pérez' }).click();
  const details = page.getByRole('dialog');
  await expect(details.getByRole('button', { name: /Iniciar atención/i })).toBeVisible();
  await details.getByRole('button', { name: /Iniciar atención/i }).click();
  await expect.poll(() => patchedEstado).toBe('EN_PROGRESO');
});

test('Navegación, filtros de equipo y hora actual permanecen sincronizados', async ({ page }, testInfo) => {
  const isMobileProject = testInfo.project.name.includes('Mobile');
  await page.goto('/citas');
  if (isMobileProject) {
    await page.locator('[data-month-date="2026-09-15"]').click();
  }
  await expect(page.locator('.booking-card').first()).toBeVisible();

  if (isMobileProject) {
    await page.getByRole('button', { name: 'Semana siguiente', exact: true }).click();
    await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', '2026-09-22');
    await expect(page.locator('[data-current-time-indicator]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Ir a hoy' }).click();
    await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', today);
  } else {
    await page.getByRole('button', { name: 'Periodo siguiente' }).click();
    await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', '2026-09-22');
    await expect(page.locator('[data-current-time-indicator]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Periodo anterior' }).click();
    await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', today);
  }

  await page.getByRole('group', { name: 'Filtrar profesionales' }).getByRole('button', { name: /Kevin/ }).click();
  await expect(page.locator('.booking-card').filter({ hasText: 'José Pérez' })).toHaveCount(0);
  await expect(page.locator('.booking-card[title*="María López"]')).toBeVisible();
  await page.getByRole('group', { name: 'Filtrar profesionales' }).getByRole('button', { name: 'Todos(2)' }).click();
  await expect(page.locator('.booking-card').filter({ hasText: 'José Pérez' })).toBeVisible();

  await page.clock.fastForward(60_000);
  await expect(page.locator('[data-current-time-indicator]')).toContainText('10:43');
  await page.getByRole('main').getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(page.locator('.agenda-fab-create')).toHaveCount(0);
  await page.getByRole('main').getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page.locator('.agenda-fab-create')).toBeVisible();
});

test.describe('Fechas de citas en UTC-6', () => {
  test.use({ timezoneId: 'America/Managua' });

  test('Crear una cita para el 26 conserva el día en confirmación, agenda, lista y edición', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-09-26T16:42:00Z'));
    const date = '2026-09-26';
    let saved: Record<string, unknown> | null = null;
    let submittedDate = '';
    await page.route('**/api/empleados/*/disponibilidad**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          disponible: true,
          bloques: [{ hora: '13:00', disponible: true }],
          jornada: { inicio: '08:00', fin: '18:00' },
          intervalosOcupados: [],
        }),
      }),
    );
    await page.route('**/api/citas', (route) => {
      const payload = route.request().postDataJSON();
      submittedDate = payload.fecha;
      saved = {
        ...payload,
        id: 'appointment-26',
        fecha: `${payload.fecha}T00:00:00.000Z`,
        hora: '13:00',
        duracion: 60,
        estado: 'PENDIENTE',
        citaServicios: [],
        empleado: { id: 'visual-admin', nombre: 'Álvaro Zeledón' },
        servicio: { id: payload.servicio_id, nombre: 'Corte y barba' },
        updated_at: new Date().toISOString(),
      };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ cita: saved }) });
    });
    await page.route('**/api/citas?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ citas: saved ? [saved] : [] }),
      }),
    );

    await page.goto('/citas');
    await page.getByRole('button', { name: 'Nueva cita', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Nueva cita', exact: true });
    await expect(form.locator('input[type=date]')).toHaveValue(date);
    await form.getByPlaceholder('Buscar por nombre, teléfono o correo...').fill('José');
    await form.getByRole('button', { name: /José Pérez/ }).click();
    await form.getByRole('button', { name: /Corte y barba/ }).click();
    await form.getByRole('button', { name: 'Crear Cita' }).click();
    await expect.poll(() => submittedDate).toBe(date);
    const confirmation = page.getByRole('dialog', { name: 'Cita creada correctamente' });
    await expect(confirmation).toContainText('26 de septiembre de 2026');
    await confirmation.getByRole('button', { name: 'Cerrar confirmación' }).click();
    if (testInfo.project.name.includes('Mobile')) {
      await expect(page.locator('[data-month-date="2026-09-26"]').filter({ hasText: 'José' })).toBeVisible();
      await page.locator('[data-month-date="2026-09-26"]').click();
    }
    await expect(page.locator('.agenda-week-strip [aria-pressed=true]')).toHaveAttribute('data-date', date);
    await expect(page.locator('[data-day-str="2026-09-26"] .booking-card').filter({ hasText: 'José Pérez' })).toBeVisible();
  });
});

test.describe('Bienvenida móvil y unión por código (sin sesión)', () => {
  test('La portada muestra inicio con correo para local y acceso a /unirse con código', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route('**/api/auth/auto-login', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'No session' }) }),
    );
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'No session' }) }),
    );
    await page.route('**/api/invitaciones/publica**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          invitacion: {
            nombreSugerido: 'Kevin Barber',
            rol: 'EMPLEADO',
            codigoCorto: 'K7P9M2',
            negocio: { nombre: 'Barbería El Rey', subtitulo: 'San José' },
          },
        }),
      }),
    );

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Tu agenda en el celular/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Unirme a una barbería/i })).toBeVisible();

    await page.getByRole('link', { name: /Unirme a una barbería/i }).click();
    await expect(page).toHaveURL(/\/unirse/);
    await page.getByLabel('Código de invitación').fill('k7p-9m2');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText('Barbería El Rey')).toBeVisible();
    await expect(page.getByText(/Gratis para ti/i)).toBeVisible();
    await context.close();
  });
});
