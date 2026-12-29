-- Additive subscription and billing tables (per business/tenant).
-- Grants lifetime FOUNDER plan to the existing HAIR STYLE business.

BEGIN;

DO $$ BEGIN
    CREATE TYPE "PlanSuscripcion" AS ENUM ('FREE', 'PRO_MENSUAL', 'PRO_ANUAL', 'FOUNDER');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE "EstadoSuscripcion" AS ENUM ('ACTIVA', 'PRUEBA', 'GRACIA', 'VENCIDA', 'CANCELADA');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE "ProveedorPago" AS ENUM ('PAYPAL', 'MANUAL_TRANSFER', 'TILOPAY', 'GOOGLE_PLAY', 'APPLE_IAP');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE "EstadoPago" AS ENUM ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'REEMBOLSADO');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "SuscripcionNegocio" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "negocioId" TEXT NOT NULL,
    "plan" "PlanSuscripcion" NOT NULL DEFAULT 'FREE',
    "estado" "EstadoSuscripcion" NOT NULL DEFAULT 'ACTIVA',
    "proveedor" "ProveedorPago" NOT NULL DEFAULT 'PAYPAL',
    "paypalSubscriptionId" TEXT,
    "inicioPeriodo" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finPeriodo" TIMESTAMP(3),
    "finGracia" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "notasInternas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SuscripcionNegocio_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SuscripcionNegocio_negocioId_key" ON "SuscripcionNegocio"("negocioId");
CREATE UNIQUE INDEX IF NOT EXISTS "SuscripcionNegocio_paypalSubscriptionId_key" ON "SuscripcionNegocio"("paypalSubscriptionId");
CREATE INDEX IF NOT EXISTS "SuscripcionNegocio_plan_estado_idx" ON "SuscripcionNegocio"("plan", "estado");
CREATE INDEX IF NOT EXISTS "SuscripcionNegocio_finPeriodo_idx" ON "SuscripcionNegocio"("finPeriodo");

CREATE TABLE IF NOT EXISTS "PagoSuscripcion" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "suscripcionId" TEXT NOT NULL,
    "negocioId" TEXT NOT NULL,
    "planSolicitado" "PlanSuscripcion" NOT NULL,
    "proveedor" "ProveedorPago" NOT NULL DEFAULT 'PAYPAL',
    "estado" "EstadoPago" NOT NULL DEFAULT 'PENDIENTE',
    "montoCentavos" INTEGER NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'USD',
    "referencia" TEXT NOT NULL,
    "externalOrderId" TEXT,
    "comprobanteNota" TEXT,
    "aprobadoPorId" TEXT,
    "aprobadoAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PagoSuscripcion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PagoSuscripcion_referencia_key" ON "PagoSuscripcion"("referencia");
CREATE UNIQUE INDEX IF NOT EXISTS "PagoSuscripcion_externalOrderId_key" ON "PagoSuscripcion"("externalOrderId");
CREATE INDEX IF NOT EXISTS "PagoSuscripcion_negocioId_createdAt_idx" ON "PagoSuscripcion"("negocioId", "createdAt");
CREATE INDEX IF NOT EXISTS "PagoSuscripcion_estado_createdAt_idx" ON "PagoSuscripcion"("estado", "createdAt");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SuscripcionNegocio_negocioId_fkey') THEN
        ALTER TABLE "SuscripcionNegocio" ADD CONSTRAINT "SuscripcionNegocio_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PagoSuscripcion_suscripcionId_fkey') THEN
        ALTER TABLE "PagoSuscripcion" ADD CONSTRAINT "PagoSuscripcion_suscripcionId_fkey" FOREIGN KEY ("suscripcionId") REFERENCES "SuscripcionNegocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PagoSuscripcion_negocioId_fkey') THEN
        ALTER TABLE "PagoSuscripcion" ADD CONSTRAINT "PagoSuscripcion_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Guarantee HAIR STYLE founder business has lifetime FOUNDER tier
INSERT INTO "SuscripcionNegocio" (
    "negocioId", "plan", "estado", "proveedor", "inicioPeriodo", "createdAt", "updatedAt"
) VALUES (
    '00000000-0000-4000-8000-000000000001',
    'FOUNDER',
    'ACTIVA',
    'MANUAL_TRANSFER',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT ("negocioId") DO NOTHING;

COMMIT;
