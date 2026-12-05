BEGIN;

CREATE TABLE "IaConversacion" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "userId" TEXT NOT NULL,
    "borradorId" TEXT,
    "titulo" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IaConversacion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "IaConversacion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "IaConversacion_borradorId_fkey" FOREIGN KEY ("borradorId") REFERENCES "IaBorrador"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "IaTurno" (
    "id" SERIAL NOT NULL,
    "conversacionId" TEXT NOT NULL,
    "entrada" TEXT,
    "respuesta" TEXT NOT NULL,
    "viaVoz" BOOLEAN NOT NULL DEFAULT false,
    "evento" TEXT,
    CONSTRAINT "IaTurno_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "IaTurno_conversacionId_fkey" FOREIGN KEY ("conversacionId") REFERENCES "IaConversacion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "IaConversacion_userId_updatedAt_id_idx" ON "IaConversacion"("userId", "updatedAt", "id");
CREATE INDEX "IaConversacion_borradorId_idx" ON "IaConversacion"("borradorId");
CREATE UNIQUE INDEX "IaTurno_conversacionId_evento_key" ON "IaTurno"("conversacionId", "evento");
CREATE INDEX "IaTurno_conversacionId_id_idx" ON "IaTurno"("conversacionId", "id");

COMMIT;
