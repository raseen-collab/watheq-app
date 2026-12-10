#!/usr/bin/env node
// وثيق — بوابة خطورة إصلاحات الدعم (GitHub Actions). قرار عبيد 6 ديسمبر 2026:
// الإصلاح يُدمج تلقائيًّا فقط إن لم يلمس ملفات المال/الحسابات/الصلاحيات/القاعدة وكان صغيرًا.
// الاستعمال: node scripts/support-risk.mjs <base-sha> <head-sha>  → يطبع JSON ويكتب في GITHUB_OUTPUT
import { execSync } from "node:child_process";
import { readFileSync, appendFileSync } from "node:fs";

const [base, head] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(new URL("../lib/support/owner-only.json", import.meta.url), "utf8"));
const res = cfg.patterns.map((p) => new RegExp(p));
const numstat = execSync(`git diff --numstat ${base}...${head}`, { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const files = numstat.map((l) => l.split("\t")[2]);
const lines = numstat.reduce((s, l) => { const [a, d] = l.split("\t"); return s + (Number(a) || 0) + (Number(d) || 0); }, 0);
const ownerOnly = files.filter((f) => res.some((re) => re.test(f)));
const reasons = [];
if (ownerOnly.length) reasons.push(`يمس ملفات تحتاج إذن عبيد: ${ownerOnly.join(", ")}`);
if (lines > cfg.max_changed_lines) reasons.push(`تعديل كبير (${lines} سطرًا > ${cfg.max_changed_lines})`);
if (files.length > cfg.max_files) reasons.push(`ملفات كثيرة (${files.length} > ${cfg.max_files})`);
if (!files.length) reasons.push("لا تغييرات");
const out = { auto_ok: reasons.length === 0, files, lines, owner_only: ownerOnly, reasons };
console.log(JSON.stringify(out, null, 2));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `auto_ok=${out.auto_ok}\nreasons=${reasons.join(" · ").replace(/\n/g, " ")}\n`);
