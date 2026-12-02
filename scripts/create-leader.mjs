// Create a leader account (public sign-up is disabled).
// Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-leader.mjs email password "Display name"
import { createClient } from '@supabase/supabase-js';

const [email, password, displayName = ''] = process.argv.slice(2);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !password || !url || !key) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-leader.mjs <email> <password> [display name]');
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { display_name: displayName },
});
if (error) {
  console.error(error.message);
  process.exit(1);
}
console.log('Created leader', data.user.id);
