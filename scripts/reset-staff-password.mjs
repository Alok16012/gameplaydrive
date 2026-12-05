// Set a new password for a staff login (Super Admin, admin or agent) when the old one is lost.
// Usage: node --env-file=.env.local scripts/reset-staff-password.mjs <username>
// It asks for the new password (typed twice, shown as ****). Needs SUPABASE_SERVICE_ROLE_KEY in .env.local.
import { createInterface } from "node:readline";

const username = (process.argv[2] ?? "").trim().toLowerCase();
if (!username) {
  console.error("Usage: node --env-file=.env.local scripts/reset-staff-password.mjs <username>");
  process.exit(1);
}
const U = process.env.NEXT_PUBLIC_SUPABASE_URL, K = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!U || !K) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing — run with --env-file=.env.local"); process.exit(1); }
const h = { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json" };
const j = async (r) => { const t = await r.text(); const b = t ? JSON.parse(t) : null; if (!r.ok) throw new Error(b?.message ?? b?.msg ?? t); return b; };

/** Ask for a line, showing a * for every character typed (so it is clear the keys are arriving). */
function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) process.stdout.write("\r\x1b[K" + question + "*".repeat(rl.line.length)); // prompt, or the line redrawn
      else if (s === "\r\n" || s === "\n") return;
      else process.stdout.write("*".repeat([...s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")].length));
    };
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
  });
}

const rows = await j(await fetch(`${U}/rest/v1/profiles?username=eq.${encodeURIComponent(username)}&select=id,code,role,name,status`, { headers: h }));
const p = rows[0];
if (!p) { console.error(`No account with the username "${username}".`); process.exit(1); }
if (p.role === "player") { console.error("That is a player account — players reset theirs from the admin console."); process.exit(1); }
console.log(`Account: ${p.name} (${p.role}, ${p.code}, ${p.status})`);

const pw = await ask("New password (8+ characters): ");
if (pw.length < 8) { console.error("Too short — nothing changed."); process.exit(1); }
if ((await ask("Type it again: ")) !== pw) { console.error("The two don't match — nothing changed."); process.exit(1); }

await j(await fetch(`${U}/auth/v1/admin/users/${p.id}`, { method: "PUT", headers: h, body: JSON.stringify({ password: pw }) }));
console.log(`Password changed. Sign in at /admin with the username "${username}".`);
