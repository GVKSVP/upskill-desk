// Creates the empty test account the reviewers log in with. No sample data.
import { one } from './db.js';
import { createManager, DEMO } from './auth.js';

export async function seedDemo() {
  if (process.env.SEED_DEMO === 'off') return;
  if (await one('select id from managers where email=$1', [DEMO.email])) return;
  await createManager({ email: DEMO.email, password: DEMO.password, name: 'Test Manager', company: 'Test account' });
  console.log(`Test account ready: ${DEMO.email} / ${DEMO.password}`);
}
