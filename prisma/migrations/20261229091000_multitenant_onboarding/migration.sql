-- Additive and backwards-compatible multi-tenant migration.
-- Preserves live HAIR STYLE data and allows older production deployments
-- on main to keep inserting rows (assigned to HAIR STYLE by default).

BEGIN;

CREATE TABLE IF NOT EXISTS "Negocio" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "slug" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "subtitulo" TEXT DEFAULT 'Salón & Barber',
    "tipoNegocio" TEXT NOT NULL DEFAULT 'BARBERIA',
    "telefonoWhatsapp" TEXT,
    "zonaHoraria" TEXT NOT NULL DEFAULT 'America/Costa_Rica',
    "logoUrl" TEXT,
    "esFundador" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Negocio_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Negocio_slug_key" ON "Negocio"("slug");

-- Founder business row representing the existing HAIR STYLE live salon
INSERT INTO "Negocio" (
    "id", "slug", "nombre", "subtitulo", "tipoNegocio", "zonaHoraria", "esFundador", "activo", "createdAt", "updatedAt"
) VALUES (
    '00000000-0000-4000-8000-000000000001',
    'hair-style',
    'HAIR STYLE',
    'Salón & Barber',
    'BARBERIA_SALON',
    'America/Costa_Rica',
    true,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "InvitacionEmpleado" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "negocioId" TEXT NOT NULL,
    "creadoPorId" TEXT NOT NULL,
    "nombreSugerido" TEXT NOT NULL,
    "especialidad" TEXT,
    "rol" "RolUsuario" NOT NULL DEFAULT 'EMPLEADO',
    "esAgendable" BOOLEAN NOT NULL DEFAULT true,
    "tokenHash" TEXT NOT NULL,
    "codigoCorto" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvitacionEmpleado_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InvitacionEmpleado_tokenHash_key" ON "InvitacionEmpleado"("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "InvitacionEmpleado_codigoCorto_key" ON "InvitacionEmpleado"("codigoCorto");
CREATE INDEX IF NOT EXISTS "InvitacionEmpleado_negocioId_createdAt_idx" ON "InvitacionEmpleado"("negocioId", "createdAt");
CREATE INDEX IF NOT EXISTS "InvitacionEmpleado_expiresAt_idx" ON "InvitacionEmpleado"("expiresAt");

-- Additive tenant columns with safe founder default (instant metadata DDL in PostgreSQL 17)
ALTER TABLE "Empleado" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Empleado" ADD COLUMN IF NOT EXISTS "ordenAgenda" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "Servicio" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Categoria" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Cita" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "ClientePreferencia" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "ListaEspera" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Configuracion" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "IaBorrador" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "IaConversacion" ADD COLUMN IF NOT EXISTS "negocioId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "negocioId" TEXT;

-- Preserve HAIR STYLE historical audit rows and staff visual agenda ordering
UPDATE "AuditLog" SET "negocioId" = '00000000-0000-4000-8000-000000000001' WHERE "negocioId" IS NULL;

UPDATE "Empleado"
SET "ordenAgenda" = CASE
    WHEN LOWER(TRIM("nombre")) LIKE 'alvaro%' THEN 1
    WHEN LOWER(TRIM("nombre")) LIKE 'vanessa%' OR LOWER(TRIM("nombre")) LIKE 'vannesa%' THEN 2
    WHEN LOWER(TRIM("nombre")) LIKE 'daniel%' THEN 3
    WHEN LOWER(TRIM("nombre")) LIKE 'charlie%' THEN 4
    ELSE "ordenAgenda"
END
WHERE "negocioId" = '00000000-0000-4000-8000-000000000001' AND "ordenAgenda" = 100;

-- Replace global Categoria.nombre unique index with per-tenant uniqueness
DROP INDEX IF EXISTS "Categoria_nombre_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Categoria_negocioId_nombre_key" ON "Categoria"("negocioId", "nombre");
CREATE INDEX IF NOT EXISTS "Categoria_negocioId_idx" ON "Categoria"("negocioId");
CREATE INDEX IF NOT EXISTS "Categoria_nombre_idx" ON "Categoria"("nombre");

-- Unique Configuracion per business (keeps id='default' for HAIR STYLE)
CREATE UNIQUE INDEX IF NOT EXISTS "Configuracion_negocioId_key" ON "Configuracion"("negocioId");

-- Tenant query indexes
CREATE INDEX IF NOT EXISTS "Empleado_negocioId_activo_idx" ON "Empleado"("negocioId", "activo");
CREATE INDEX IF NOT EXISTS "Servicio_negocioId_activo_idx" ON "Servicio"("negocioId", "activo");
CREATE INDEX IF NOT EXISTS "Cita_negocioId_fecha_idx" ON "Cita"("negocioId", "fecha");
CREATE INDEX IF NOT EXISTS "Cita_negocioId_created_at_idx" ON "Cita"("negocioId", "created_at");
CREATE INDEX IF NOT EXISTS "Cliente_negocioId_createdAt_idx" ON "Cliente"("negocioId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClientePreferencia_negocioId_clienteId_idx" ON "ClientePreferencia"("negocioId", "clienteId");
CREATE INDEX IF NOT EXISTS "ListaEspera_negocioId_estado_prioridad_createdAt_idx" ON "ListaEspera"("negocioId", "estado", "prioridad", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_negocioId_createdAt_idx" ON "AuditLog"("negocioId", "createdAt");
CREATE INDEX IF NOT EXISTS "IaBorrador_negocioId_userId_estado_expiresAt_idx" ON "IaBorrador"("negocioId", "userId", "estado", "expiresAt");
CREATE INDEX IF NOT EXISTS "IaConversacion_negocioId_userId_updatedAt_idx" ON "IaConversacion"("negocioId", "userId", "updatedAt");

-- Foreign keys (idempotent)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InvitacionEmpleado_negocioId_fkey') THEN
        ALTER TABLE "InvitacionEmpleado" ADD CONSTRAINT "InvitacionEmpleado_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InvitacionEmpleado_creadoPorId_fkey') THEN
        ALTER TABLE "InvitacionEmpleado" ADD CONSTRAINT "InvitacionEmpleado_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "Empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Empleado_negocioId_fkey') THEN
        ALTER TABLE "Empleado" ADD CONSTRAINT "Empleado_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Servicio_negocioId_fkey') THEN
        ALTER TABLE "Servicio" ADD CONSTRAINT "Servicio_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Categoria_negocioId_fkey') THEN
        ALTER TABLE "Categoria" ADD CONSTRAINT "Categoria_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Cita_negocioId_fkey') THEN
        ALTER TABLE "Cita" ADD CONSTRAINT "Cita_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Cliente_negocioId_fkey') THEN
        ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClientePreferencia_negocioId_fkey') THEN
        ALTER TABLE "ClientePreferencia" ADD CONSTRAINT "ClientePreferencia_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ListaEspera_negocioId_fkey') THEN
        ALTER TABLE "ListaEspera" ADD CONSTRAINT "ListaEspera_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Configuracion_negocioId_fkey') THEN
        ALTER TABLE "Configuracion" ADD CONSTRAINT "Configuracion_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AuditLog_negocioId_fkey') THEN
        ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'IaBorrador_negocioId_fkey') THEN
        ALTER TABLE "IaBorrador" ADD CONSTRAINT "IaBorrador_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'IaConversacion_negocioId_fkey') THEN
        ALTER TABLE "IaConversacion" ADD CONSTRAINT "IaConversacion_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

COMMIT;
