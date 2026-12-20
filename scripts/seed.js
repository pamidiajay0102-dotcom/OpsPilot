const env = require('../src/config/env');
require('../src/models'); // registers global schema plugins before the User model compiles
const User = require('../src/models/User');
const { connectDB, disconnectDB } = require('../src/config/db');

// Demo credentials, intended for local development only.
const DEMO_USERS = [
  { name: 'Demo Admin', email: 'admin@example.com', password: 'Admin@12345', role: 'admin' },
  { name: 'Demo Agent One', email: 'agent1@example.com', password: 'Agent@12345', role: 'agent' },
  { name: 'Demo Agent Two', email: 'agent2@example.com', password: 'Agent@12345', role: 'agent' },
];

// Optional overrides from the environment (SEED_ADMIN_*, SEED_AGENT_*). The admin and the first agent take the
// given email/password; the second demo agent is kept as is. Email and password must be given together.
function buildSeedUsers(vars = process.env) {
  const users = DEMO_USERS.map((u) => ({ ...u }));
  const apply = (prefix, index) => {
    const email = vars[`SEED_${prefix}_EMAIL`];
    const password = vars[`SEED_${prefix}_PASSWORD`];
    if (!email && !password) return;
    if (!email || !password) throw new Error(`SEED_${prefix}_EMAIL and SEED_${prefix}_PASSWORD must be set together`);
    users[index] = { ...users[index], email: email.trim().toLowerCase(), password, custom: true };
  };
  apply('ADMIN', 0);
  apply('AGENT', 1);
  return users;
}

// Idempotent: running it twice never creates duplicates. Existing demo users are reset to the
// demo password/role so a forgotten or changed password is easy to recover locally.
async function seedUsers(users = DEMO_USERS) {
  const results = [];
  for (const data of users) {
    let user = await User.findOne({ email: data.email });
    const created = !user;
    if (!user) user = new User({ email: data.email });
    user.name = data.name;
    user.role = data.role;
    user.isActive = true;
    user.password = data.password; // hashed by the model's pre-save hook
    await user.save();
    results.push({ email: data.email, role: data.role, created });
  }
  return results;
}

async function main() {
  if (env.isProduction) {
    // Well-known passwords in a production database would be an open door.
    throw new Error('Refusing to seed demo users when NODE_ENV=production');
  }

  await connectDB();
  const users = buildSeedUsers();
  const results = await seedUsers(users);
  console.log('\nSeeded users ready:');
  for (const r of results) {
    const u = users.find((x) => x.email === r.email);
    // Passwords you chose yourself are never echoed.
    const pw = u.custom ? '(from .env)' : u.password;
    console.log(`  ${r.created ? 'created' : 'updated'}  ${r.role.padEnd(5)}  ${r.email}  /  ${pw}`);
  }
  await disconnectDB();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('[seed] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
}

module.exports = { seedUsers, buildSeedUsers, DEMO_USERS };
