// Provision an admin account from a trusted shell. Admin registration is never
// exposed through the API; this script is the only supported path.
//
// Usage:
//   node scripts/create-admin.js --email=admin@example.com --password='strong-pass' --name='Ops Lead'
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_NAME=... node scripts/create-admin.js
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import store, { generateId } from '../src/utils/mongoStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuditRepository } from '../src/modules/audit/audit.repository.js';

function readArgs(argv) {
  const args = {};
  for (const entry of argv.slice(2)) {
    if (!entry.startsWith('--')) continue;
    const [key, ...rest] = entry.replace(/^--/, '').split('=');
    args[key] = rest.join('=');
  }
  return args;
}

const args = readArgs(process.argv);

if (args.help) {
  console.log(`Create a Zaykaa admin account.

Options:
  --email     Admin email (or ADMIN_EMAIL)
  --password  Password, minimum 8 characters (or ADMIN_PASSWORD)
  --name      Display name (or ADMIN_NAME)

Admin registration is intentionally unavailable through the public API.`);
  process.exit(0);
}

const email = (args.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = args.password || process.env.ADMIN_PASSWORD || '';
const name = (args.name || process.env.ADMIN_NAME || 'Zaykaa Admin').trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('A valid --email (or ADMIN_EMAIL) is required.');
  process.exit(1);
}

if (typeof password !== 'string' || password.length < 8) {
  console.error('A --password (or ADMIN_PASSWORD) of at least 8 characters is required.');
  process.exit(1);
}

try {
  await store.connect();
  const authRepository = new AuthRepository(store);
  const existing = await authRepository.findByEmail(email);
  if (existing) {
    console.error(`An account with ${email} already exists (role: ${existing.role}).`);
    process.exitCode = 1;
  } else {
    const passwordHash = await bcrypt.hash(password, 10);
    const now = new Date().toISOString();
    const user = await authRepository.createUserWithUniqueEmail({
      id: generateId('usr'),
      name,
      email,
      phone: '',
      role: 'admin',
      passwordHash,
      createdAt: now,
      updatedAt: now,
    });

    await new AuditRepository(store).append({
      actorId: 'system',
      actorName: 'Provisioning CLI',
      actorRole: 'system',
      action: 'admin.provisioned',
      targetType: 'user',
      targetId: user.id,
      reason: 'Admin account provisioned from the trusted CLI',
      metadata: { email: user.email, name: user.name },
    });

    console.log(`Admin account provisioned for ${user.email} (${user.id}).`);
    console.log('Admin registration remains disabled on the public API.');
  }
} catch (err) {
  console.error('Failed to provision admin:', err.message);
  process.exitCode = 1;
} finally {
  await store.close();
}
