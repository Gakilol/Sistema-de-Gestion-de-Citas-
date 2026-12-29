-- Additive push notification subscriptions and appointment push reminder tracking.

BEGIN;

DO $$ BEGIN
    CREATE TYPE "PlataformaPush" AS ENUM ('WEB_PUSH', 'ANDROID_FCM', 'IOS_APNS');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "SuscripcionPush" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "negocioId" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "plataforma" "PlataformaPush" NOT NULL DEFAULT 'WEB_PUSH',
    "endpointOrToken" TEXT NOT NULL,
    "p256dh" TEXT,
    "auth" TEXT,
    "deviceLabel" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SuscripcionPush_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SuscripcionPush_endpointOrToken_key" ON "SuscripcionPush"("endpointOrToken");
CREATE INDEX IF NOT EXISTS "SuscripcionPush_negocioId_empleadoId_activo_idx" ON "SuscripcionPush"("negocioId", "empleadoId", "activo");

ALTER TABLE "Cita" ADD COLUMN IF NOT EXISTS "push_reminder_sent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Cita" ADD COLUMN IF NOT EXISTS "push_reminder_sent_at" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Cita_push_reminder_sent_fecha_estado_idx" ON "Cita"("push_reminder_sent", "fecha", "estado");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SuscripcionPush_negocioId_fkey') THEN
        ALTER TABLE "SuscripcionPush" ADD CONSTRAINT "SuscripcionPush_negocioId_fkey" FOREIGN KEY ("negocioId") REFERENCES "Negocio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SuscripcionPush_empleadoId_fkey') THEN
        ALTER TABLE "SuscripcionPush" ADD CONSTRAINT "SuscripcionPush_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

COMMIT;
