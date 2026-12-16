-- CreateEnum
CREATE TYPE "GpsViolationType" AS ENUM ('unlogged_movement', 'outside_schedule', 'speeding');

-- One row per continuous breach seen in a vehicle's GPS reports.
CREATE TABLE "gps_violations" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "type" "GpsViolationType" NOT NULL,
    "trip_ticket_id" UUID,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "inside_davao" BOOLEAN NOT NULL,
    "top_speed" DOUBLE PRECISION NOT NULL,
    "speed_limit" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gps_violations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gps_violations_started_at_idx" ON "gps_violations"("started_at" DESC);

-- CreateIndex
CREATE INDEX "gps_violations_vehicle_id_type_started_at_idx" ON "gps_violations"("vehicle_id", "type", "started_at");

-- AddForeignKey
ALTER TABLE "gps_violations" ADD CONSTRAINT "gps_violations_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gps_violations" ADD CONSTRAINT "gps_violations_trip_ticket_id_fkey" FOREIGN KEY ("trip_ticket_id") REFERENCES "trip_tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
