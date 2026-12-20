/**
 * One-off migration for databases that already contain tickets from before Phase 4.
 * Gives each ticket without SLA deadlines the deadlines its priority calls for, measured from when it was
 * created, and records first-response time from its earliest public reply.
 *
 *   npm run backfill:sla
 *
 * Safe to run more than once: it only touches tickets whose deadlines are still empty.
 * Note that old open tickets will usually come out overdue, which is the honest answer.
 */
const env = require('../src/config/env');
require('../src/models');
const Ticket = require('../src/models/Ticket');
const Message = require('../src/models/Message');
const { connectDB, disconnectDB } = require('../src/config/db');
const { SLA_POLICY, computeDeadlines } = require('../src/services/slaService');

async function backfill() {
  let updated = 0;
  for (const priority of Object.keys(SLA_POLICY)) {
    const tickets = await Ticket.find({ priority, resolutionDueAt: null }).select('_id createdAt');
    for (const ticket of tickets) {
      const firstReply = await Message.findOne({ ticket: ticket._id, isInternal: false }).sort({ createdAt: 1 }).select('createdAt');
      await Ticket.updateOne(
        { _id: ticket._id, resolutionDueAt: null },
        { $set: { ...computeDeadlines(priority, ticket.createdAt), firstRespondedAt: firstReply ? firstReply.createdAt : null } }
      );
      updated += 1;
    }
  }
  return updated;
}

async function main() {
  await connectDB();
  const count = await backfill();
  console.log(`[backfill] Updated SLA deadlines on ${count} ticket(s) (environment: ${env.NODE_ENV})`);
  await disconnectDB();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('[backfill] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
}

module.exports = { backfill };
