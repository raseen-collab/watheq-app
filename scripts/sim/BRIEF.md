# Watheq simulation study: shared briefing for section reviewers

## Product
Watheq (وثيق) is a Saudi property-management SaaS used by real-estate offices. Arabic RTL. Stack: Next.js 14 + Supabase (Postgres with RLS) + Vercel.
- **App repo (read-only for you):** `/home/claude/wt-main`, on the latest main.
- **Key files:**
  - `components/PropertyView.tsx` (main dashboard, ~7k lines)
  - `components/AssociationView.tsx` (HOA)
  - `components/PortfolioView.tsx`, `components/ActivityLog.tsx`, `components/OwnerStatementModal.tsx`
  - `lib/contracts.ts` (contract math: `contractState`, `buildSchedule`, `renewContract`)
  - `lib/documents.ts` (all printed documents)
  - `lib/expenses.ts` (`ownerNet`, fees)
  - `lib/owner-account.ts`, `lib/sandbox-db.ts` (in-memory demo DB)
  - `lib/help-kb.ts`
  - The SQL migrations live in the `*.sql` files at the repo root.

## The simulated database
- **Connection:** local Postgres 16 on port 55433, user `postgres`. Run `su postgres -c "psql -p 55433 -d <db> ..."` or use node `pg` from `/home/claude/sim/node_modules`.
- **The big database `sim` (3.7 GB, 50 offices) is shared and READ-ONLY:** run SELECTs only, and never write to it. Disk is tight, so do NOT copy `sim`.
- **For write tests, build your own small database.** Pick an office index N (0–49, age = 5 + N%11 years) and run:

  ```
  SIMDB=<yourname> /home/claude/sim/reset.sh && cd /home/claude/sim && SIMDB=<yourname> node sim.cjs N N+1
  ```

  This takes about 1–3 minutes per office and gives a fresh schema copy plus that office. Drop your database when done: `su postgres -c "psql -p 55433 -c 'drop database <yourname>'"`.
- **Production fidelity:** the schema is an exact snapshot of production, with all 257 functions, triggers, RLS and grants.
- **Auth:** `auth.uid()` reads the JWT claim. To act as a user, run the following inside a transaction, and RLS and permissions then apply exactly as in production:

  ```
  select set_config('request.jwt.claims', '{"sub":"<uuid>","role":"authenticated"}', true), set_config('role','authenticated', true)
  ```

- **Data:**
  - 50 offices (`profiles.org_name` like 'مكتب المحاكاة N'), each with 1–2 employees in `team_members`. Some collectors are limited to some properties via `property_ids`.
  - Each office has 20–25 properties and 200–260 units, and is 5–15 years old (`profiles.created_at` = start).
  - The history was generated with the real RPCs:
    - payments: on time, late, partial and prepaid
    - undo, edit and received-by-owner
    - renewals through `lib/contracts.renewContract` (arrears carried)
    - move-outs and `watheq_relet_unit` with debt
    - carried payments and write-offs
    - expenses and quarterly owner transfers
  - Hijri contracts are about 15%, and VAT commercial properties are about 25%.
- **Generator:** `/home/claude/sim/sim.cjs` (read it to know what was and was NOT simulated).
- **Bundled lib:** `/home/claude/sim/contracts.js` is `lib/contracts.ts` bundled for node. Bundle others the same way:

  ```
  cd /home/claude/wt-main && npx --yes esbuild@0.23.1 lib/X.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/home/claude/sim/X.js --log-level=error
  ```

- **Fake clock:** to evaluate lib code "as of" a date, override `global.Date` the way `sim.cjs` does.
- **Invariant checks:** `select watheq_invariants(), watheq_invariants_money()` (empty = clean).

## Rules for you
- **Never touch production.** Use no Supabase MCP and no network calls to watheqapp.com.
- **Do NOT modify `/home/claude/wt-main`.** Write scratch scripts under `/home/claude/sim/<yourname>/`.
- If you want to try a code fix, copy the repo: `cp -r /home/claude/wt-main /home/claude/sim/<yourname>/repo`, excluding `node_modules` (symlink it instead).
- **Running the UI is optional:**
  - Build: `cd /home/claude/wt-main && NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy npx next build`.
  - The demo at `/demo` uses the in-memory sandbox (`lib/sandbox-db.ts`, `lib/demo-data.ts`).
  - The orchestrator may already run a server on port 3000. Use port 31xx for your own.
  - Playwright is available from inside the repo (`require("playwright")`).
- Exercise both normal and exceptional cases. Think like a Saudi office with 200+ units over 5–15 years:
  - year boundaries, Hijri vs Gregorian, leap years, 29/30/31 days
  - renew many times, relet repeatedly, partial payments, overpayment, VAT on/off, fee pct vs fixed
  - employees with limited scope, deletions, large lists, long histories, performance
- **Report findings only. Do not fix the main repo.** For each finding give:
  - severity: P0 money/data wrong or loss · P1 broken feature/security · P2 wrong/confusing UX · P3 polish
  - section
  - exact file:line or function
  - a reproduction: SQL or script, plus the observed vs. expected values
  - a concrete fix suggestion
- **Verify each finding before reporting it.** No speculation without evidence. Mark anything unverified as "unverified".
- Keep the final report under 1,500 words, in English, with findings sorted by severity. At the end, list what you tested and found correct, briefly.
