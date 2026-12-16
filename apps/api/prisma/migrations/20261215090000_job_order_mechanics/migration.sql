-- A repair can have several mechanics. job_orders.assigned_mechanic stays as the
-- first one picked (the list sorts by it); this table holds everyone.
CREATE TABLE "job_order_mechanics" (
    "job_order_id" UUID NOT NULL,
    "driver_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "job_order_mechanics_pkey" PRIMARY KEY ("job_order_id","driver_id")
);

-- CreateIndex
CREATE INDEX "job_order_mechanics_driver_id_idx" ON "job_order_mechanics"("driver_id");

-- AddForeignKey
ALTER TABLE "job_order_mechanics" ADD CONSTRAINT "job_order_mechanics_job_order_id_fkey" FOREIGN KEY ("job_order_id") REFERENCES "job_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_order_mechanics" ADD CONSTRAINT "job_order_mechanics_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: without this, every repair already assigned would show no mechanic,
-- and that mechanic would lose sight of the job order.
INSERT INTO "job_order_mechanics" ("job_order_id", "driver_id", "position")
SELECT "id", "assigned_mechanic", 0
FROM "job_orders"
WHERE "assigned_mechanic" IS NOT NULL;
