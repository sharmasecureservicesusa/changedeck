import { pgTable, uuid, text, integer, timestamp, jsonb } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("operator"), // operator, reviewer, admin
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const devices = pgTable("devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  hostname: text("hostname").notNull().unique(),
  site: text("site").notNull(),
  platform: text("platform").notNull(), // frr, nftables, junos, cisco
  description: text("description"),
  currentSnapshotId: uuid("current_snapshot_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const deviceConfigSnapshots = pgTable("device_config_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  deviceId: uuid("device_id").references(() => devices.id, { onDelete: "cascade" }).notNull(),
  configText: text("config_text").notNull(),
  source: text("source").notNull(), // manual, applied_change
  recorderId: uuid("recorder_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const changes = pgTable("changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  deviceId: uuid("device_id").references(() => devices.id).notNull(),
  authorId: uuid("author_id").references(() => users.id).notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("in_review"), // in_review, changes_requested, approved, applied, failed, rolled_back, cancelled
  currentRevisionId: uuid("current_revision_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const changeRevisions = pgTable("change_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  changeId: uuid("change_id").references(() => changes.id, { onDelete: "cascade" }).notNull(),
  revisionNumber: integer("revision_number").notNull(),
  baselineSnapshotId: uuid("baseline_snapshot_id").references(() => deviceConfigSnapshots.id).notNull(),
  candidateText: text("candidate_text").notNull(),
  summary: text("summary").notNull(),
  rollbackPlan: text("rollback_plan").notNull(),
  verificationChecklist: jsonb("verification_checklist").notNull().default([]),
  authorId: uuid("author_id").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  revisionId: uuid("revision_id").references(() => changeRevisions.id, { onDelete: "cascade" }).notNull(),
  reviewerId: uuid("reviewer_id").references(() => users.id).notNull(),
  decision: text("decision").notNull(), // approved, changes_requested
  comment: text("comment").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const changeOutcomes = pgTable("change_outcomes", {
  id: uuid("id").primaryKey().defaultRandom(),
  changeId: uuid("change_id").references(() => changes.id).notNull(),
  revisionId: uuid("revision_id").references(() => changeRevisions.id).notNull(),
  recorderId: uuid("recorder_id").references(() => users.id).notNull(),
  result: text("result").notNull(), // applied, failed, rolled_back
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").references(() => users.id),
  eventType: text("event_type").notNull(),
  changeId: uuid("change_id"),
  revisionId: uuid("revision_id"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
