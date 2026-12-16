/** ============================================================
 *  وثيق — أدوات وكيل الدعم (قراءة فقط، ومقيّدة بحساب المرسل)
 *
 *  الأمان: الحساب يُحدَّد في الخادم من رقم الواتساب المسجَّل (billing_phone) —
 *  لا يختاره النموذج. كل استعلام مقيّد بعقارات هذا الحساب، فحتى لو طلب العميل
 *  بيانات مكتب آخر أو حاول خداع الوكيل، الأداة لا تملك وصولًا لغير حسابه.
 *  لا أداة تكتب في بيانات المشترك. الكتابة الوحيدة: سجل الدعم والتصعيد والبلاغ.
 *  ============================================================ */
import type { SupabaseClient } from "@supabase/supabase-js";
import { contractState } from "@/lib/contracts";
import { whyAmount } from "@/lib/why-amount";
import { normalizePhone, scrubPublic } from "./core";

export type Ctx = { db: SupabaseClient; threadId: string; userId: string | null; contact: string; channel?: string };

export async function findAccountByPhone(db: SupabaseClient, contact: string): Promise<string | null> {
  const want = normalizePhone(contact);
  if (!want) return null;
  const { data } = await db.from("profiles").select("id, billing_phone").not("billing_phone", "is", null).limit(5000);
  const hit = (data || []).find((p: any) => normalizePhone(p.billing_phone) === want);
  return hit ? String(hit.id) : null;
}

export const TOOLS = [
  { name: "account_overview", description: "ملخص حساب المرسل: اسم المكتب، الباقة وتاريخ انتهاء الاشتراك، عدد العقارات والوحدات، ربط تليجرام، آخر بلاغات المشكلة. استعملها أول المحادثة إذا كان السؤال عن حسابه.", input_schema: { type: "object", properties: {} } },
  { name: "list_properties", description: "عقارات المرسل: الاسم، عدد الوحدات، مهلة السماح، نسبة أتعاب الإدارة.", input_schema: { type: "object", properties: {} } },
  { name: "find_tenants", description: "ابحث في وحدات ومستأجري حساب المرسل فقط بالاسم أو رقم الوحدة أو الجوال. يعيد حالة كل عقد كما يحسبها البرنامج (متأخر/مسدد/المبلغ المستحق).", input_schema: { type: "object", properties: { query: { type: "string", description: "اسم أو رقم وحدة أو جوال" } }, required: ["query"] } },
  { name: "late_tenants", description: "كل المتأخرين في حساب المرسل دفعة واحدة (أو في عقار واحد إن ذُكر اسمه): الوحدة، المستأجر، المبلغ المتأخر، عدد الدفعات المتأخرة — الأكبر أولًا، مع الإجمالي. استعملها لأسئلة «مين المتأخرين؟» و«كم المتأخرات؟» بدل البحث مستأجرًا مستأجرًا.", input_schema: { type: "object", properties: { property: { type: "string", description: "اسم العقار أو جزء منه — اختياري" } } } },
  { name: "tenant_payments", description: "آخر 15 دفعة لعقد معيّن (tenant_id من find_tenants): التاريخ، المبلغ، الطريقة، رقم السند، هل هي عكس لدفعة.", input_schema: { type: "object", properties: { tenant_id: { type: "string" } }, required: ["tenant_id"] } },
  { name: "escalate_to_owner", description: "حوّل لعبيد (صاحب وثيق) ما يحتاج قراره: الأسعار والخصومات والفواتير والاسترجاع، طلب ميزة جديدة، أي تعديل على بيانات مالية أو حسابات، شكوى، أو ما لا تعرف جوابه يقينًا. بعدها أخبر العميل باختصار أنك رفعت طلبه وسيُرد عليه.", input_schema: { type: "object", properties: { category: { type: "string", enum: ["pricing", "billing_refund", "feature_request", "money_or_data_change", "complaint", "unknown", "other"] }, summary: { type: "string", description: "الموضوع في سطرين" }, question_for_owner: { type: "string", description: "السؤال الذي يحتاج عبيد يجاوبه بالضبط" } }, required: ["category", "summary", "question_for_owner"] } },
  { name: "report_bug", description: "بلاغ خلل برمجي يحتاج إصلاح كود (ليس سؤال استخدام). يُفتح في GitHub (مستودع عام: لا أسماء ولا جوالات ولا مبالغ العميل — وصف تقني فقط). risk=high إذا مسّ الخلل الدفعات أو الأرقام المالية أو الحسابات أو الصلاحيات أو قاعدة البيانات.", input_schema: { type: "object", properties: { title: { type: "string" }, what_happened: { type: "string" }, expected: { type: "string" }, steps: { type: "string" }, page: { type: "string", description: "الصفحة أو القائمة" }, risk: { type: "string", enum: ["low", "high"] } }, required: ["title", "what_happened", "expected", "risk"] } },
];

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

async function myPropertyIds(ctx: Ctx): Promise<{ id: string; name: string; grace_days: number | null; soon_days: number | null; imminent_days: number | null; expiring_days: number | null; mgmt_fee_pct: number | null; is_demo: boolean | null }[]> {
  if (!ctx.userId) return [];
  const { data } = await ctx.db.from("properties").select("id, name, grace_days, soon_days, imminent_days, expiring_days, mgmt_fee_pct, is_demo").eq("user_id", ctx.userId).limit(500);
  return (data || []) as any;
}

/** ينفّذ أداة ويعيد نتيجة نصية (JSON) للنموذج — الأخطاء تعود نصًّا لا استثناءً */
export async function runTool(ctx: Ctx, name: string, input: any, hooks: { escalate: (i: any) => Promise<string>; reportBug: (i: any) => Promise<string>; silent?: (i: any) => Promise<string> }): Promise<string> {
  try {
    if (name === "not_watheq") return hooks.silent ? await hooks.silent(input) : JSON.stringify({ ok: false });
    if (name === "escalate_to_owner") return await hooks.escalate(input);
    if (name === "report_bug") return await hooks.reportBug({ ...input, title: scrubPublic(input?.title), what_happened: scrubPublic(input?.what_happened), expected: scrubPublic(input?.expected), steps: scrubPublic(input?.steps || ""), page: scrubPublic(input?.page || "") });
    if (!ctx.userId && ctx.channel === "telegram_biz") return JSON.stringify({ found: false, note: "المرسل على تليجرام غير مربوط بحساب صاحب مكتب في وثيق — لا تصلك بيانات حساب. أجب من الدليل بالخطوات، أو اطلب منه ربط بوت وثيق من «الإعدادات ← 🔔 التنبيهات ← 📨 بوت تليجرام» لنرى أرقامه، أو صعّد لعبيد." });
    if (!ctx.userId && ctx.channel === "telegram") return JSON.stringify({ found: false, note: "محادثة التليجرام هذه غير مربوطة بحساب صاحب مكتب في وثيق (أو السائل موظف) — لا تصلك بيانات حساب. أجب من الدليل بالخطوات. إن احتاج الجواب أرقامه: اطلب منه ربط البوت من «الإعدادات ← 🔔 التنبيهات ← 📨 بوت تليجرام» في وثيق، أو أن يفتح «ليش هذا المبلغ؟» تحت مبلغ الوحدة، أو صعّد لعبيد." });
    if (!ctx.userId && ctx.channel === "web") return JSON.stringify({ found: false, note: "السائل من داخل الموقع موظفٌ صلاحيته على عقارات محددة — لا تصلك بيانات حسابه من هنا. أجب من الدليل بالخطوات، وإن احتاج الجواب أرقامه فاطلب منه أن يفتح «ليش هذا المبلغ؟» تحت مبلغ الوحدة، أو صعّد لعبيد." });
    if (!ctx.userId) return JSON.stringify({ found: false, note: "الرقم غير مرتبط بأي حساب في وثيق (رقم الجوال في الحساب مختلف أو ليس مشتركًا). لا تعطِ أي بيانات حساب. أجب الأسئلة العامة، واطلب منه يراسلنا من الرقم المسجّل في حسابه، أو صعّد لعبيد." });

    if (name === "account_overview") {
      const [{ data: p }, props, { data: rep }, { count: team }] = await Promise.all([
        ctx.db.from("profiles").select("org_name, full_name, plan, hoa_plan, subscribed_until, trial_ends_at, telegram_linked_at, created_at").eq("id", ctx.userId).maybeSingle(),
        myPropertyIds(ctx),
        ctx.db.from("problem_reports").select("message, path, status, created_at").eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(5),
        ctx.db.from("team_members").select("member_id", { count: "exact", head: true }).eq("owner_id", ctx.userId),
      ]);
      const ids = props.map((x) => x.id);
      const { count: units } = ids.length ? await ctx.db.from("tenants").select("id", { count: "exact", head: true }).in("property_id", ids) : { count: 0 } as any;
      const now = Date.now();
      const subUntil = (p as any)?.subscribed_until ? new Date((p as any).subscribed_until).getTime() : 0;
      return JSON.stringify({
        office: (p as any)?.org_name || null, name: (p as any)?.full_name || null,
        plan: (p as any)?.plan || null, hoa_plan: (p as any)?.hoa_plan || null,
        subscription: subUntil > now ? `فعّال حتى ${(p as any).subscribed_until.slice(0, 10)}` : (p as any)?.trial_ends_at && new Date((p as any).trial_ends_at).getTime() > now ? `تجربة حتى ${(p as any).trial_ends_at.slice(0, 10)}` : "منتهٍ أو بلا اشتراك",
        properties: props.length, demo_properties: props.filter((x) => x.is_demo).length, units: units || 0, team_members: team || 0,
        telegram_linked: !!(p as any)?.telegram_linked_at,
        recent_problem_reports: (rep || []).map((r: any) => ({ date: String(r.created_at).slice(0, 10), page: r.path, status: r.status, message: String(r.message || "").slice(0, 300) })),
      });
    }

    if (name === "list_properties") {
      const props = await myPropertyIds(ctx);
      const out = [];
      for (const p of props.slice(0, 50)) {
        const { count } = await ctx.db.from("tenants").select("id", { count: "exact", head: true }).eq("property_id", p.id);
        out.push({ name: p.name, units: count || 0, grace_days: p.grace_days, mgmt_fee_pct: p.mgmt_fee_pct, demo: !!p.is_demo });
      }
      return JSON.stringify(out);
    }

    if (name === "find_tenants") {
      const q = String(input?.query || "").trim().slice(0, 60);
      if (q.length < 1) return JSON.stringify({ error: "اكتب اسمًا أو رقم وحدة" });
      const props = await myPropertyIds(ctx);
      if (!props.length) return JSON.stringify([]);
      const byId = new Map(props.map((p) => [p.id, p]));
      const safe = q.replace(/[%_,()]/g, " ");
      const { data } = await ctx.db.from("tenants").select("*").in("property_id", props.map((p) => p.id))
        .or(`name.ilike.%${safe}%,unit.ilike.%${safe}%,phone.ilike.%${safe}%`).limit(8);
      return JSON.stringify((data || []).map((t: any) => {
        const p: any = byId.get(t.property_id);
        let st: any = null;
        try { st = contractState(t, { graceDays: p?.grace_days, soonDays: p?.soon_days, imminentDays: p?.imminent_days, expiringDays: p?.expiring_days }); } catch { /* بيانات ناقصة */ }
        return {
          tenant_id: t.id, property: p?.name, unit: t.unit, name: t.name, status: t.status,
          rent: r2(t.rent_amount), frequency: t.payment_frequency, calendar: t.calendar,
          contract_start: t.contract_start, contract_end: t.contract_end || null,
          periods: `${t.paid_periods ?? 0} مسددة من ${t.contract_periods ?? "?"}`, partial: r2(t.partial_amount),
          state: st ? { label: st.statusLabel, amount_due: r2(st.amountDue), total_owed: r2(st.totalOwed), next_due: st.nextDueDate || null } : "تعذّر الحساب (بيانات العقد ناقصة)",
          /* (v130) نفس شرح زر «ليش هذا المبلغ؟» في الموقع — فيطابق ردُّ الدعم ما يراه العميل */
          why_amount: st && st.amountDue > 0 ? (() => { try { const w = whyAmount(t, st, { fmtDate: (d) => d, graceDays: Number(p?.grace_days) || 0 }); return [...w.lines, w.math]; } catch { return null; } })() : null,
        };
      }));
    }

    if (name === "late_tenants") {
      const want = String(input?.property || "").trim();
      let props = await myPropertyIds(ctx);
      if (want) props = props.filter((p) => String(p.name || "").includes(want));
      if (!props.length) return JSON.stringify({ found: false, note: want ? `لا عقار باسم «${want}» في حساب المرسل` : "لا عقارات في الحساب" });
      const byId = new Map(props.map((p) => [p.id, p]));
      const { data, error } = await ctx.db.from("tenants").select("*").in("property_id", props.map((p) => p.id)).limit(3000);
      if (error) return JSON.stringify({ error: error.message });
      const rows: any[] = [];
      for (const t of data || []) {
        const p: any = byId.get((t as any).property_id);
        let st: any = null;
        try { st = contractState(t as any, { graceDays: p?.grace_days, soonDays: p?.soon_days, imminentDays: p?.imminent_days, expiringDays: p?.expiring_days }); } catch { continue; }
        const due = r2(st?.amountDue);
        /* نفس حكم اللوحة وتقرير العقار: الحالة «late» لعقد قائم (الشاغرة بمتأخرات سابقة تُعرض منفصلة) */
        if (st?.status === "late" && due > 0) rows.push({ property: p?.name, unit: (t as any).unit, name: (t as any).name, amount_due: due, late_periods: Number(st?.unpaid) || null, label: st.statusLabel, vacant_previous_tenant: !!st.vacant });
      }
      rows.sort((a, b) => b.amount_due - a.amount_due);
      return JSON.stringify({ count: rows.length, total_due: r2(rows.reduce((s, r) => s + r.amount_due, 0)), properties_checked: props.length, late: rows.slice(0, 30), more: Math.max(0, rows.length - 30) });
    }

    if (name === "tenant_payments") {
      const tid = String(input?.tenant_id || "");
      const props = await myPropertyIds(ctx);
      const { data: t } = await ctx.db.from("tenants").select("id, property_id").eq("id", tid).maybeSingle();
      if (!t || !props.some((p) => p.id === (t as any).property_id)) return JSON.stringify({ error: "العقد ليس في حساب المرسل" });
      const { data } = await ctx.db.from("payments").select("paid_on, amount, method, receipt_no, reverses, created_at").eq("tenant_id", tid).order("paid_on", { ascending: false }).limit(15);
      return JSON.stringify((data || []).map((x: any) => ({ paid_on: x.paid_on, amount: r2(x.amount), method: x.method, receipt_no: x.receipt_no, is_reversal: !!x.reverses, recorded_at: String(x.created_at).slice(0, 16) })));
    }

    return JSON.stringify({ error: `أداة غير معروفة: ${name}` });
  } catch (e: any) {
    return JSON.stringify({ error: String(e?.message || e).slice(0, 200) });
  }
}
