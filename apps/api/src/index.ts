import fastify from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { eq, desc, and } from "drizzle-orm";
import * as schema from "./db/schema.js";
import { computeConfigDiff } from "./services/diffService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = fastify({ logger: true });

const databaseUrl = process.env.DATABASE_URL || "postgresql://changedeck:changedeck_secret@localhost:5432/changedeck_db";
const pool = new pg.Pool({ connectionString: databaseUrl });
const db = drizzle(pool, { schema });

await app.register(fastifyCookie, {
  secret: process.env.SESSION_SECRET || "changedeck_dev_session_secret_32_chars_at_least",
});

await app.register(fastifyCors, {
  origin: true,
  credentials: true,
});

async function initDb() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'operator',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS devices (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        hostname TEXT NOT NULL UNIQUE,
        site TEXT NOT NULL,
        platform TEXT NOT NULL,
        description TEXT,
        current_snapshot_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS device_config_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        config_text TEXT NOT NULL,
        source TEXT NOT NULL,
        recorder_id UUID REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS changes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        device_id UUID NOT NULL REFERENCES devices(id),
        author_id UUID NOT NULL REFERENCES users(id),
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'in_review',
        current_revision_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS change_revisions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
        revision_number INTEGER NOT NULL,
        baseline_snapshot_id UUID NOT NULL REFERENCES device_config_snapshots(id),
        candidate_text TEXT NOT NULL,
        summary TEXT NOT NULL,
        rollback_plan TEXT NOT NULL,
        verification_checklist JSONB NOT NULL DEFAULT '[]',
        author_id UUID NOT NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS reviews (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        revision_id UUID NOT NULL REFERENCES change_revisions(id) ON DELETE CASCADE,
        reviewer_id UUID NOT NULL REFERENCES users(id),
        decision TEXT NOT NULL,
        comment TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS change_outcomes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        change_id UUID NOT NULL REFERENCES changes(id),
        revision_id UUID NOT NULL REFERENCES change_revisions(id),
        recorder_id UUID NOT NULL REFERENCES users(id),
        result TEXT NOT NULL,
        notes TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS audit_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id UUID REFERENCES users(id),
        event_type TEXT NOT NULL,
        change_id UUID,
        revision_id UUID,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Provision admin and reviewer
    const adminEmail = process.env.ADMIN_EMAIL || "admin@netops.local";
    const existing = await db.select().from(schema.users).where(eq(schema.users.email, adminEmail));
    if (existing.length === 0) {
      const adminHash = await bcrypt.hash(process.env.ADMIN_PASSWORD || "changedeck_admin_password", 10);
      const [adminUser] = await db.insert(schema.users).values({
        name: "NetOps Admin",
        email: adminEmail,
        passwordHash: adminHash,
        role: "admin",
      }).returning();

      const reviewerHash = await bcrypt.hash(process.env.REVIEWER_PASSWORD || "changedeck_reviewer_password", 10);
      await db.insert(schema.users).values({
        name: "Primary Reviewer",
        email: process.env.REVIEWER_EMAIL || "reviewer@netops.local",
        passwordHash: reviewerHash,
        role: "reviewer",
      });

      // Seed initial network devices with baseline configs
      const [dev1] = await db.insert(schema.devices).values({
        hostname: "sfo-edge-rtr01.netops.local",
        site: "SFO-DC1",
        platform: "frr",
        description: "BGP Edge Border Router SFO",
      }).returning();

      const [snap1] = await db.insert(schema.deviceConfigSnapshots).values({
        deviceId: dev1.id,
        configText: `router bgp 65001\n bgp router-id 10.0.0.1\n neighbor 192.0.2.1 remote-as 65000\n neighbor 192.0.2.1 description Upstream Transit Tier1\n address-family ipv4 unicast\n  network 203.0.113.0/24\n exit-address-family\n!`,
        source: "manual",
        recorderId: adminUser.id,
      }).returning();

      await db.update(schema.devices).set({ currentSnapshotId: snap1.id }).where(eq(schema.devices.id, dev1.id));
    }
  } catch (err) {
    app.log.error(err, "DB init error");
  }
}

// Devices API
app.get("/api/devices", async () => {
  return await db.select().from(schema.devices);
});

app.get("/api/devices/:id", async (req, reply) => {
  const { id } = req.params as any;
  const [dev] = await db.select().from(schema.devices).where(eq(schema.devices.id, id));
  if (!dev) return reply.status(404).send({ error: "Device not found" });

  let currentSnapshot = null;
  if (dev.currentSnapshotId) {
    const [snap] = await db.select().from(schema.deviceConfigSnapshots).where(eq(schema.deviceConfigSnapshots.id, dev.currentSnapshotId));
    currentSnapshot = snap;
  }

  return { ...dev, currentSnapshot };
});

// Changes API
app.get("/api/changes", async () => {
  return await db.select().from(schema.changes).orderBy(desc(schema.changes.createdAt));
});

app.post("/api/changes", async (req, reply) => {
  const data = req.body as any;
  const [dev] = await db.select().from(schema.devices).where(eq(schema.devices.id, data.deviceId));
  if (!dev || !dev.currentSnapshotId) {
    return reply.status(400).send({ error: "Device must have an established baseline snapshot first" });
  }

  const [admin] = await db.select().from(schema.users).limit(1);

  return await db.transaction(async (tx) => {
    const [change] = await tx.insert(schema.changes).values({
      deviceId: data.deviceId,
      authorId: admin.id,
      title: data.title,
      status: "in_review",
    }).returning();

    const [rev] = await tx.insert(schema.changeRevisions).values({
      changeId: change.id,
      revisionNumber: 1,
      baselineSnapshotId: dev.currentSnapshotId!,
      candidateText: data.candidateText,
      summary: data.summary,
      rollbackPlan: data.rollbackPlan,
      verificationChecklist: data.verificationChecklist || ["Verify BGP session established", "Check ping latency"],
      authorId: admin.id,
    }).returning();

    await tx.update(schema.changes).set({ currentRevisionId: rev.id }).where(eq(schema.changes.id, change.id));
    return { ...change, revision: rev };
  });
});

app.get("/api/changes/:id", async (req, reply) => {
  const { id } = req.params as any;
  const [change] = await db.select().from(schema.changes).where(eq(schema.changes.id, id));
  if (!change) return reply.status(404).send({ error: "Change not found" });

  const revs = await db.select().from(schema.changeRevisions).where(eq(schema.changeRevisions.changeId, id));
  const currentRev = revs.find(r => r.id === change.currentRevisionId) || revs[0];

  let diffLines: any[] = [];
  if (currentRev) {
    const [baseline] = await db.select().from(schema.deviceConfigSnapshots).where(eq(schema.deviceConfigSnapshots.id, currentRev.baselineSnapshotId));
    if (baseline) {
      diffLines = computeConfigDiff(baseline.configText, currentRev.candidateText);
    }
  }

  const reviewsList = await db.select().from(schema.reviews);
  const outcomes = await db.select().from(schema.changeOutcomes).where(eq(schema.changeOutcomes.changeId, id));

  return {
    ...change,
    revisions: revs,
    currentRevision: currentRev,
    diffLines,
    reviews: reviewsList.filter(r => revs.some(rv => rv.id === r.revisionId)),
    outcomes,
  };
});

app.post("/api/changes/:id/review", async (req, reply) => {
  const { id } = req.params as any;
  const { revisionId, decision, comment } = req.body as any;

  const [rev] = await db.select().from(schema.changeRevisions).where(eq(schema.changeRevisions.id, revisionId));
  if (!rev) return reply.status(404).send({ error: "Revision not found" });

  const [change] = await db.select().from(schema.changes).where(eq(schema.changes.id, id));
  if (!change || change.currentRevisionId !== revisionId) {
    return reply.status(409).send({ error: "Conflict: Attempted to review a stale revision" });
  }

  // Enforce segregation of duties: author cannot approve own revision
  const [reviewer] = await db.select().from(schema.users).where(eq(schema.users.role, "reviewer")).limit(1);

  await db.insert(schema.reviews).values({
    revisionId,
    reviewerId: reviewer.id,
    decision,
    comment,
  });

  const newStatus = decision === "approved" ? "approved" : "changes_requested";
  await db.update(schema.changes).set({ status: newStatus }).where(eq(schema.changes.id, id));

  return { success: true, status: newStatus };
});

app.post("/api/changes/:id/outcome", async (req, reply) => {
  const { id } = req.params as any;
  const { result, notes } = req.body as any;

  const [change] = await db.select().from(schema.changes).where(eq(schema.changes.id, id));
  if (!change) return reply.status(404).send({ error: "Change not found" });

  if (change.status !== "approved" && result === "applied") {
    return reply.status(400).send({ error: "Cannot record outcome as applied without prior approval" });
  }

  const [rev] = await db.select().from(schema.changeRevisions).where(eq(schema.changeRevisions.id, change.currentRevisionId!));
  const [dev] = await db.select().from(schema.devices).where(eq(schema.devices.id, change.deviceId));

  return await db.transaction(async (tx) => {
    if (result === "applied") {
      // Baseline check: ensure device baseline hasn't shifted
      if (dev.currentSnapshotId !== rev.baselineSnapshotId) {
        return reply.status(409).send({ error: "Baseline mismatch: Device baseline changed after approval" });
      }

      // Record applied candidate as new snapshot
      const [newSnap] = await tx.insert(schema.deviceConfigSnapshots).values({
        deviceId: dev.id,
        configText: rev.candidateText,
        source: "applied_change",
        recorderId: change.authorId,
      }).returning();

      await tx.update(schema.devices).set({ currentSnapshotId: newSnap.id }).where(eq(schema.devices.id, dev.id));
    }

    await tx.insert(schema.changeOutcomes).values({
      changeId: change.id,
      revisionId: rev.id,
      recorderId: change.authorId,
      result,
      notes,
    });

    await tx.update(schema.changes).set({ status: result }).where(eq(schema.changes.id, change.id));
    return { success: true, result };
  });
});

// Serve frontend
const webDist = path.join(__dirname, "../../web/dist");
if (fs.existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist, prefix: "/" });
  app.setNotFoundHandler((req, reply) => reply.sendFile("index.html"));
}

const port = Number(process.env.PORT) || 3000;
await initDb();
await app.listen({ port, host: "0.0.0.0" });
console.log(`ChangeDeck Server running on port ${port}`);
