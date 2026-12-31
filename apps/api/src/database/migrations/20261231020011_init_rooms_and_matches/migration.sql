-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('OPEN', 'READY', 'IN_GAME', 'FINISHED', 'CANCELED', 'CLOSED');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('CREATED', 'ACTIVE', 'FINISHED', 'ABANDONED', 'CANCELED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "username" VARCHAR(24) NOT NULL,
    "display_name" VARCHAR(32) NOT NULL,
    "email" VARCHAR(254),
    "password_hash" TEXT NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "csrf_token" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL,
    "host_user_id" UUID NOT NULL,
    "join_code_hash" VARCHAR(64) NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'OPEN',
    "active_match_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_participants" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seat" INTEGER NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),

    CONSTRAINT "room_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_start_idempotency" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "match_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_start_idempotency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "rule_set_version" VARCHAR(48) NOT NULL,
    "status" "MatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "winner_user_id" UUID,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_participants" (
    "id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seat" INTEGER NOT NULL,
    "final_score" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "match_participants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_join_code_hash_key" ON "rooms"("join_code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_active_match_id_key" ON "rooms"("active_match_id");

-- CreateIndex
CREATE INDEX "rooms_host_user_id_status_idx" ON "rooms"("host_user_id", "status");

-- CreateIndex
CREATE INDEX "rooms_status_expires_at_idx" ON "rooms"("status", "expires_at");

-- CreateIndex
CREATE INDEX "room_participants_user_id_left_at_idx" ON "room_participants"("user_id", "left_at");

-- CreateIndex
CREATE INDEX "room_participants_room_id_left_at_idx" ON "room_participants"("room_id", "left_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_start_idempotency_room_id_idempotency_key_key" ON "room_start_idempotency"("room_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "matches_room_id_status_idx" ON "matches"("room_id", "status");

-- CreateIndex
CREATE INDEX "matches_status_ended_at_idx" ON "matches"("status", "ended_at");

-- CreateIndex
CREATE INDEX "match_participants_user_id_idx" ON "match_participants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_participants_match_id_user_id_key" ON "match_participants"("match_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_participants_match_id_seat_key" ON "match_participants"("match_id", "seat");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_host_user_id_fkey" FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_active_match_id_fkey" FOREIGN KEY ("active_match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_participants" ADD CONSTRAINT "room_participants_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_participants" ADD CONSTRAINT "room_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_start_idempotency" ADD CONSTRAINT "room_start_idempotency_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_start_idempotency" ADD CONSTRAINT "room_start_idempotency_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_user_id_fkey" FOREIGN KEY ("winner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_participants" ADD CONSTRAINT "match_participants_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_participants" ADD CONSTRAINT "match_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique indexes & domain CHECK constraints (SPEC-002 §7)
CREATE UNIQUE INDEX "room_participants_active_user_uidx"
  ON "room_participants"("room_id", "user_id")
  WHERE "left_at" IS NULL;

CREATE UNIQUE INDEX "room_participants_active_seat_uidx"
  ON "room_participants"("room_id", "seat")
  WHERE "left_at" IS NULL;

CREATE UNIQUE INDEX "matches_active_room_uidx"
  ON "matches"("room_id")
  WHERE "status" IN ('CREATED', 'ACTIVE');

ALTER TABLE "room_participants"
  ADD CONSTRAINT "room_participants_seat_check" CHECK ("seat" IN (0, 1));

ALTER TABLE "match_participants"
  ADD CONSTRAINT "match_participants_seat_check" CHECK ("seat" IN (0, 1));

ALTER TABLE "match_participants"
  ADD CONSTRAINT "match_participants_score_check" CHECK ("final_score" >= 0);

ALTER TABLE "matches"
  ADD CONSTRAINT "matches_version_check" CHECK ("version" >= 1);
