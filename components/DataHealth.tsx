"use client";
import { unitTitle } from "@/lib/domain";
import { wqConfirm } from "@/lib/confirm";
// ============================================================
// وثيق — صفحة فحص سلامة البيانات
//
// زر واحد يفحص حساب المكتب كله ويعرض ما يحتاج إصلاحًا، بسبب كل ملاحظة
// وأثرها وما يُفعل. الهدف أن يجد المكتب الخلل قبل أن يكتشفه في تقرير مالك.
// ============================================================

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { fetchAllRows } from "@/lib/fetch-all";
import { getOffice } from "@/lib/office";
import { createClient } from "@/lib/supabase-client";
import { today, countAr } from "@/lib/utils";
import { auditOffice, groupFindings, groupTitle, SEV_META, pastDebtGaps, futureStartUnits, type PastDebtGap, type Finding, type Group, type Severity } from "@/lib/integrity";
import { friendlyError, systemGap } from "@/lib/friendlyError";

export default function DataHealth({ initial }: { initial: any[] }) {
  const supabase = useMemo(() => createClient(), []);
  const [props, setProps] = useState<any[]>(initial || []);
  const [pays, setPays] = useState<any[]>([]);
  const [exps, setExps] = useState<any[]>([]);
  /* ديون مستأجرين سابقين أُرشفت ناقصة (قبل إصلاحات 22 سبتمبر) */
  const [gaps, setGaps] = useState<PastDebtGap[]>([]);
  /** أرشيف المستأجرين السابقين — يميّز «إعادة التأجير» عن «التجديد المبكر» */
  const [past, setPast] = useState<any[]>([]);
  const [gapMsg, setGapMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ranAt, setRanAt] = useState<string | null>(null);
  const [sev, setSev] = useState<Severity | "all">("all");

  /* (30 سبتمبر 2026) كان فشل أي استعلام يُبتلع: تبقى البيانات القديمة (أو الفارغة)
     ويُحدَّث «آخر فحص» وقد تظهر «بياناتك سليمة» — طمأنة كاذبة من فحص لم يجرِ.
     الآن الفشل يُقال بالعربية، ولا يُحدَّث وقت الفحص، ولا تُعلن السلامة. */
  const [runErr, setRunErr] = useState<string | null>(null);
  const [okOnce, setOkOnce] = useState(false);
  async function run() {
    setBusy(true); setRunErr(null);
    try {
      /* (محاكاة 15 سنة — 24 ديسمبر 2026) مصفّى بالمكتب: بلا تصفية تمرّ القاعدة على كل المكاتب فيتعذّر التحميل */
      const oid = (await getOffice(supabase as any))?.officeId || null;
      const mine = (q: any) => (oid ? q.eq("user_id", oid) : q);
      const [pr, pa, ex] = await Promise.all([
        mine(supabase.from("properties").select("*, tenants(*)")).eq("is_demo", false).is("archived_at", null).limit(2000, { referencedTable: "tenants" }),
        /* كل الدفعات والمصروفات على دفعات — فحصٌ على جزء منها يطمئن كذبًا */
        fetchAllRows(supabase as any, "payments", "id,tenant_id,property_id,amount,paid_on,applies_to,created_at", mine)
          .then((data) => ({ data, error: null as any })).catch((e) => ({ data: null as any, error: e })),
        fetchAllRows(supabase as any, "expenses", "id,property_id,amount,spent_on", mine)
          .then((data) => ({ data, error: null as any })).catch((e) => ({ data: null as any, error: e })),
      ]);
      /* الأرشيف (v45): قبل الترحيل لا جدول — فلا فحص ولا خطأ؛ أي خطأ آخر فشلٌ حقيقي */
      const pt = await fetchAllRows(supabase as any, "past_tenancies", "*", mine)
        .then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e }));
      const ptMissing = !!pt.error && /does not exist|relation|schema cache/i.test(String(pt.error.message || ""));
      const failed: string[] = [];
      if (pr.error) failed.push("العقارات والوحدات");
      if (pa.error) failed.push("الدفعات");
      if (ex.error) failed.push("المصروفات");
      if (pt.error && !ptMissing) failed.push("أرشيف المستأجرين السابقين");
      if (failed.length) {
        const why = String((pr.error || pa.error || ex.error || pt.error)?.message || "");
        setRunErr(`تعذّر قراءة ${failed.join(" و")} — لم يكتمل الفحص، والنتائج المعروضة ليست حكمًا على بياناتك. `
          + `تحقّق من الاتصال ثم اضغط «إعادة الفحص».${why ? ` (${why})` : ""}`);
        return;
      }
      setProps(pr.data || []);
      setPays(pa.data || []);
      setExps(ex.data || []);
      setGaps(ptMissing ? [] : pastDebtGaps(pt.data || []));
      setPast(ptMissing ? [] : (pt.data || []));
      setRanAt(new Date().toLocaleString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" }));
      setOkOnce(true);
    } catch (e: any) {
      setRunErr(`تعذّر إكمال الفحص — ${friendlyError(e?.message || "خطأ غير معروف")}. لم تُحدَّث النتائج؛ اضغط «إعادة الفحص».`);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const findings = useMemo(() => auditOffice(props, pays, exps, past), [props, pays, exps, past]);
  const counts = useMemo(() => ({
    critical: findings.filter((f) => f.severity === "critical").length,
    warn: findings.filter((f) => f.severity === "warn").length,
    info: findings.filter((f) => f.severity === "info").length,
  }), [findings]);
  const shown = sev === "all" ? findings : findings.filter((f) => f.severity === sev);
  /* مكتب كبير ينتج مئات الملاحظات من نوع واحد — نجمعها في سطر يُفتح. */
  const groups = useMemo(() => groupFindings(shown), [shown]);

  const units = props.reduce((a, p) => a + (p.tenants?.length || 0), 0);

  return (
    <main className="max-w-4xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-deep text-xl">🩺 فحص سلامة البيانات</h1>
          <p className="text-xs text-muted">
            يفحص {props.length} عقارًا و{units} وحدة بحثًا عمّا يفسد الحسابات بصمت.
            {ranAt && <> · آخر فحص {ranAt}</>}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-gold text-sm" onClick={run} disabled={busy}>{busy ? "جارٍ الفحص…" : "↻ إعادة الفحص"}</button>
          <Link href="/dashboard/property" className="btn btn-ghost text-sm">← اللوحة</Link>
        </div>
      </div>

      {(() => {
        const fs = futureStartUnits(props, today());
        if (!fs.length) return null;
        return (
          <div className="bg-white border border-[#F2D49B] rounded-xl p-3.5 mb-4">
            <div className="font-semibold text-deep">عقود بدايتها بعد اليوم ولا دفعات مسدَّدة ({fs.length})</div>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              غالبًا أُدخل <b>موعد الدفعة القادمة</b> في «بداية العقد» لعقد ساري من قبل. الأقساط القادمة تبقى صحيحة، لكن
              <b> نهاية العقد تُحسب خطأً</b> (يطالب بأقساط بعد انتهائه الحقيقي)، والكشف يقول «المسدَّد 0» لمستأجر منتظم.
              للتصحيح: افتح الوحدة ← «تعديل البيانات» ← اكتب بداية العقد الفعلية من العقد ← اختر من «مسدَّد حتى» آخر دفعة سُدّدت.
              <b> وإن كان العقد جديدًا فعلًا فلا شيء عليك</b> — يختفي من هنا يوم بدايته.
            </p>
            <div className="mt-2 grid gap-1 text-sm">
              {fs.map((x) => (
                <div key={x.tenantId} className="flex items-center justify-between gap-2 border-t border-line pt-1.5 flex-wrap">
                  <span>{x.propertyName} <span className="text-muted">· {unitTitle("وحدة", x.unit, "plain")}</span>{x.name ? <span className="text-muted"> · {x.name}</span> : null}</span>
                  <span className="text-xs text-muted tabular-nums">البداية المسجَّلة {x.start}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {gaps.length > 0 && (
        <div className="bg-white border border-[#F5C6C2] rounded-xl p-3.5 mb-4">
          <div className="font-semibold text-deep">ديون مستأجرين سابقين سُجّلت أقل من المستحق ({gaps.length})</div>
          <p className="text-xs text-muted mt-1 leading-relaxed">
            إعادات تأجير تمّت قبل تحديث 22 سبتمبر: خيار «سُوّي» كان يُسقط الدين بلا أثر، ومهلة السماح كانت تُسقط قسطًا حلّ قبل الخروج.
            المستحق محسوب من بيانات عقد المستأجر المحفوظة لحظة خروجه. بعد التصحيح سوِّه من «المتأخرات السابقة»:
            <b> «سجّل سدادًا»</b> إن استلمتَه، أو <b>«شطب»</b> إن تنازلتَ عنه.
          </p>
          {gapMsg && <div className="text-xs mt-2 text-[#137a50]">{gapMsg}</div>}
          <div className="mt-2 space-y-1.5">
            {gaps.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-2 flex-wrap text-sm border-t border-line pt-1.5">
                <span>{g.name}{g.unit ? <span className="text-muted"> · {unitTitle("وحدة", g.unit, "plain")}</span> : null}
                  <span className="text-muted text-xs"> — مسجَّل {g.recorded.toLocaleString("en-US")} · المستحق <b className="text-late">{g.expected.toLocaleString("en-US")}</b> ريال</span></span>
                <button className="btn btn-primary text-xs" disabled={busy} onClick={async () => {
                  if (!(await wqConfirm(`تصحيح دين ${g.name} من ${g.recorded.toLocaleString("en-US")} إلى ${g.expected.toLocaleString("en-US")} ريال؟\n\nيُحفظ التصحيح في سجل الحركات.`))) return;
                  const { error } = await supabase.rpc("watheq_correct_past_debt", { p_past: g.id, p_amount: g.expected, p_note: "فحص سلامة البيانات: إعادة حساب من عقد المستأجر" });
                  if (error) { setGapMsg(/does not exist|function/i.test(error.message) ? systemGap("DataHealth:144") : friendlyError(error.message)); return; }
                  setGaps((cur) => cur.filter((x) => x.id !== g.id));
                  setGapMsg(`صُحّح دين ${g.name} — سوِّه الآن من «المتأخرات السابقة».`);
                }}>صحّح إلى {g.expected.toLocaleString("en-US")}</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {runErr && (
        <div role="alert" className="bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] rounded-2xl p-4 mb-4 text-sm leading-relaxed">
          <b>⚠️ لم يكتمل الفحص.</b> {runErr}
        </div>
      )}

      {/* الحصيلة — «سليمة» لا تُعلن إلا بعد فحص ناجح */}
      {busy && !okOnce ? (
        <div className="bg-white border border-line rounded-2xl p-10 text-center text-sm text-muted">جارٍ الفحص…</div>
      ) : !okOnce ? (
        <div className="bg-white border border-line rounded-2xl p-10 text-center text-sm text-muted">لا نتيجة بعد — الفحص لم يكتمل.</div>
      ) : !busy && !runErr && findings.length === 0 ? (
        <div className="bg-white border border-line rounded-2xl p-10 text-center">
          <div className="text-4xl mb-2">✅</div>
          <h2 className="font-display font-bold text-deep text-lg mb-1">بياناتك سليمة</h2>
          <p className="text-sm text-muted">لا وحدة ناقصة ولا تاريخ مشبوه ولا رقم يفسد حسابًا.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {([["critical", counts.critical], ["warn", counts.warn], ["info", counts.info]] as const).map(([k, n]) => (
              <button key={k} onClick={() => setSev(sev === k ? "all" : k)}
                className={`text-right bg-white border rounded-2xl p-4 transition ${sev === k ? "border-deep ring-1 ring-deep" : "border-line"}`}>
                <div className="text-2xl font-bold tabular-nums text-deep">{n}</div>
                <div className="text-xs text-muted">{SEV_META[k].icon} {SEV_META[k].label}</div>
              </button>
            ))}
          </div>

          {counts.critical > 0 && (
            <div className="bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] rounded-xl p-3 text-sm mb-4">
              <b>{counts.critical} ملاحظة تحتاج إصلاحًا الآن.</b> هذه تُفسد الحسابات فعليًّا — وحدات خارج المتابعة أو أرقام خاطئة في تقارير الملّاك.
            </div>
          )}

          <div className="space-y-2">
            {groups.map((g) => <GroupCard key={g.key} g={g} />)}
          </div>
        </>
      )}
    </main>
  );
}

/** ملاحظة متكررة: سطر واحد بعددها، وتفاصيلها عند الطلب */
function GroupCard({ g }: { g: Group }) {
  const m = SEV_META[g.severity];
  const [open, setOpen] = useState(false);
  if (g.items.length === 1) return <Card f={g.items[0]} />;
  return (
    <div className={`bg-white border rounded-xl p-3.5 ${g.severity === "critical" ? "border-[#F5C6C2]" : "border-line"}`}>
      <button type="button" className="w-full text-right" onClick={() => setOpen((v) => !v)}>
        <div className="flex items-center justify-between gap-3">
          <div className="font-semibold text-deep text-sm">
            {m.icon} {groupTitle(g.title)}
            <span className="ms-2 text-xs font-normal text-muted">{countAr(g.items.length, "وحدة", "وحدتان", "وحدات", "وحدة")}</span>
          </div>
          <span className="text-xs text-muted shrink-0">{open ? "إخفاء ▲" : "عرض ▼"}</span>
        </div>
      </button>
      <p className="text-sm text-ink leading-relaxed mt-1">{g.why}</p>
      <p className="text-xs text-muted"><b className="text-deep">ما تفعله:</b> {g.fix}</p>
      {open && (
        <div className="mt-2 border-t border-line pt-2 space-y-1 max-h-64 overflow-auto">
          {g.items.slice(0, 200).map((f, i) => (
            <div key={f.id + i} className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-muted min-w-0">
                <span className="block truncate">{f.propertyName}{f.unit ? ` · ${unitTitle("وحدة", f.unit, "plain")}` : ""}{f.tenantName ? ` · ${f.tenantName}` : ""}</span>
                {f.detail && <span className="block text-ink">{f.detail}</span>}
              </span>
              {f.propertyId && (
                <Link href={`/dashboard/property?p=${f.propertyId}${f.unit ? `&q=${encodeURIComponent(f.unit)}` : ""}`}
                  className="btn btn-ghost text-[10px] px-2 py-0.5 shrink-0">افتح</Link>
              )}
            </div>
          ))}
          {g.items.length > 200 && <div className="text-[11px] text-muted">…و{g.items.length - 200} أخرى</div>}
        </div>
      )}
    </div>
  );
}

function Card({ f }: { f: Finding }) {
  const m = SEV_META[f.severity];
  return (
    <div className={`bg-white border rounded-xl p-3.5 ${f.severity === "critical" ? "border-[#F5C6C2]" : "border-line"}`}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <div className="font-semibold text-deep text-sm">{m.icon} {f.title}</div>
        {f.propertyName && (
          <Link href={`/dashboard/property?p=${f.propertyId}${f.unit ? `&q=${encodeURIComponent(f.unit)}` : ""}`}
            className="btn btn-ghost text-xs shrink-0">افتح</Link>
        )}
      </div>
      {(f.propertyName || f.tenantName) && (
        <div className="text-[11px] text-muted mb-1.5">
          {f.propertyName}{f.unit ? ` · ${unitTitle("وحدة", f.unit, "plain")}` : ""}{f.tenantName ? ` · ${f.tenantName}` : ""}
        </div>
      )}
      <p className="text-sm text-ink leading-relaxed mb-1">{f.why}</p>
      {f.detail && <p className="text-sm text-deep font-semibold leading-relaxed mb-1">{f.detail}</p>}
      <p className="text-xs text-muted"><b className="text-deep">ما تفعله:</b> {f.fix}</p>
    </div>
  );
}
