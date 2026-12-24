#!/usr/bin/env npx tsx
/**
 * merge-duplicate-family-groups.ts
 * ────────────────────────────────
 * Deduplicates existing FamilyGroup documents (per agent, case-insensitive and
 * whitespace-normalized), reassigns linked Customer policies to the canonical
 * group, backfills `normalizedName` on all FamilyGroup docs, and syncs the
 * unique index.
 *
 * ⚠️  TAKE A DATABASE BACKUP BEFORE RUNNING WITH --apply  ⚠️
 *
 * Usage:
 *   npx tsx scripts/merge-duplicate-family-groups.ts              # dry-run (default)
 *   npx tsx scripts/merge-duplicate-family-groups.ts --dry-run    # explicit dry-run
 *   npx tsx scripts/merge-duplicate-family-groups.ts --apply      # write to database
 *
 * Environment:
 *   Reads MONGODB_URI from .env.local (via dotenv) or from environment.
 */

import * as dotenv from "dotenv";
import * as path from "path";
import mongoose from "mongoose";

dotenv.config({ path: path.resolve(__dirname, "..", ".env.local") });

import FamilyGroupModel, { normalizeFamilyName } from "../src/models/FamilyGroup";
import "../src/models/Customer";

const args = process.argv.slice(2);
const applyMode = args.includes("--apply");
const dryRun = !applyMode;

interface GroupDoc {
  _id: mongoose.Types.ObjectId;
  agentId: mongoose.Types.ObjectId;
  familyName: string;
  normalizedName?: string;
  primaryPolicyholderName: string;
  createdAt?: Date;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    console.error("MONGODB_URI not found. Set it in .env.local or environment.");
    process.exit(1);
  }

  console.log("═══════════════════════════════════════════════════════════════");
  console.log(
    `  Family Group Deduplication — ${dryRun ? "DRY RUN" : "APPLY MODE"}`,
  );
  console.log("═══════════════════════════════════════════════════════════════");

  if (!dryRun) {
    console.log("This will MODIFY the database. Ctrl+C within 5 seconds to abort.");
    await sleep(5000);
  }

  await mongoose.connect(MONGODB_URI, { bufferCommands: false });
  const FamilyGroup = mongoose.models.FamilyGroup || FamilyGroupModel;
  const Customer = mongoose.models.Customer;

  const allGroups = (await FamilyGroup.find({}).lean()) as GroupDoc[];
  console.log(`\nFound ${allGroups.length} family group document(s).`);

  // Bucket by (agentId, normalizedName)
  const buckets = new Map<string, GroupDoc[]>();
  for (const group of allGroups) {
    const normalized = normalizeFamilyName(group.familyName);
    const key = `${String(group.agentId)}::${normalized}`;
    const list = buckets.get(key) ?? [];
    list.push(group);
    buckets.set(key, list);
  }

  let duplicateClusters = 0;
  let groupsToDelete = 0;
  let policiesToReassign = 0;
  let groupsToBackfill = 0;

  for (const [, docs] of buckets) {
    const normalized = normalizeFamilyName(docs[0].familyName);

    if (docs.length === 1) {
      const only = docs[0];
      if (only.normalizedName !== normalized) {
        groupsToBackfill += 1;
        if (!dryRun) {
          await FamilyGroup.updateOne(
            { _id: only._id },
            { $set: { normalizedName: normalized, updatedAt: new Date() } },
          );
        }
      }
      continue;
    }

    duplicateClusters += 1;

    // Count policies per group to pick canonical (most policies, then oldest)
    const withCounts = await Promise.all(
      docs.map(async (doc) => {
        const count = await Customer.countDocuments({
          agentId: doc.agentId,
          familyGroupId: doc._id,
        });
        return { doc, count };
      }),
    );

    withCounts.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const timeA = a.doc.createdAt ? new Date(a.doc.createdAt).getTime() : 0;
      const timeB = b.doc.createdAt ? new Date(b.doc.createdAt).getTime() : 0;
      if (timeA !== timeB) return timeA - timeB;
      return String(a.doc._id).localeCompare(String(b.doc._id));
    });

    const canonical = withCounts[0];
    const duplicates = withCounts.slice(1);

    console.log(`\nDuplicate group: "${canonical.doc.familyName}" (agent ${canonical.doc.agentId})`);
    console.log(
      `  KEEP:   ${canonical.doc._id} ("${canonical.doc.familyName}", ${canonical.count} policies)`,
    );

    for (const dup of duplicates) {
      groupsToDelete += 1;
      policiesToReassign += dup.count;
      console.log(
        `  MERGE:  ${dup.doc._id} ("${dup.doc.familyName}", ${dup.count} policies) -> ${canonical.doc._id}`,
      );

      if (!dryRun) {
        if (dup.count > 0) {
          await Customer.updateMany(
            { agentId: dup.doc.agentId, familyGroupId: dup.doc._id },
            { $set: { familyGroupId: canonical.doc._id, updatedAt: new Date() } },
          );
        }
        const remaining = await Customer.countDocuments({
          agentId: dup.doc.agentId,
          familyGroupId: dup.doc._id,
        });
        if (remaining > 0) {
          throw new Error(
            `Safety abort: ${remaining} policies still reference duplicate group ${dup.doc._id}`,
          );
        }
        await FamilyGroup.deleteOne({ _id: dup.doc._id, agentId: dup.doc.agentId });
      }
    }

    if (canonical.doc.normalizedName !== normalized) {
      groupsToBackfill += 1;
      if (!dryRun) {
        await FamilyGroup.updateOne(
          { _id: canonical.doc._id },
          { $set: { normalizedName: normalized, updatedAt: new Date() } },
        );
      }
    }
  }

  if (!dryRun) {
    console.log("\nSyncing FamilyGroup indexes...");
    await FamilyGroup.syncIndexes();
    console.log("Indexes synced.");
  }

  console.log("\n───────────────────────────────────────────────────────────────");
  console.log(`  Total groups:          ${allGroups.length}`);
  console.log(`  Duplicate clusters:    ${duplicateClusters}`);
  console.log(`  Groups to merge/drop:  ${groupsToDelete}`);
  console.log(`  Policies to reassign:  ${policiesToReassign}`);
  console.log(`  Groups to backfill:    ${groupsToBackfill}`);
  console.log("───────────────────────────────────────────────────────────────");
  if (dryRun) {
    console.log("\nDRY RUN — no changes written. Run with --apply to execute.");
  } else {
    console.log("\nDone. Unique constraint is active.");
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
