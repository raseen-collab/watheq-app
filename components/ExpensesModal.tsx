"use client";
import { unitTitle } from "@/lib/domain";
import MonthField from "@/components/MonthField";
import { wqConfirm } from "@/lib/confirm";
import { TransferNote } from "@/components/TransferNote";
/**
 * 💸 مصروفات العقار — ما دفعه المكتب نيابة عن المالك (سباك، فواتير،
 * رسوم…). هذه الأرقام هي النصف الثاني من تقرير المالك: بدونها يعرف
 * المالك كم دخل ولا يعرف كم صافي له.
 * مكوّن مستقل: يدير CRUD على جدول expenses ويبلّغ الأب ليُحدث تقاريره.
 */
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";
import { sar, today } from "@/lib/utils";
import { arDate, openDoc, expenseVoucherHTML, type ExpenseVoucher } from "@/lib/documents";
import { EXPENSE_CATS, catIcon, catLabel, sumExpenses, PAID_BY, type ExpenseRow, type ExpenseCategory, type ExpenseTemplate } from "@/lib/expenses";
import DateField from "@/components/DateField";
import { systemGap } from "@/lib/friendlyError";
import { expenseInputError } from "@/lib/input-limits";
import { expensePatch, revertOf, touchesVoucher } from "@/lib/expense-edit";

const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const ymLabel = (ym: string) => /^\d{4}-\d{2}$/.test(ym) ? `${AR_MONTHS[Number(ym.slice(5, 7)) - 1] || ym} ${ym.slice(0, 4)}` : ym;

type Row = ExpenseVoucher & { id: string };

export default function ExpensesModal({ propertyId, propertyName, unitWord, onClose, db, issuer, propertyType, ownerName, payeeHints }: {
  propertyId: string; propertyName: string; unitWord: string; onClose: () => void; db?: any;
  /** لسند الصرف (v74): هوية المكتب في الترويسة، ونوع العقار واسم المالك في المتن */
  issuer?: any; propertyType?: string | null; ownerName?: string | null;
  /** أسماء مقترحة للمستلم: مستأجرو العقار والمالك — والكتابة اليدوية مفتوحة */
  payeeHints?: string[];
}) {
  const supabase: any = db || createClient();
  const thisMonth = today().slice(0, 7);
  const [ym, setYm] = useState(thisMonth);
  const [rows, setRows] = useState<Row[] | null>(null); // null = لم يُحمَّل بعد
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<null | { k: "ok" | "err"; m: string }>(null);
  /* (schema-v81) المصروفات الشهرية المتكررة: راتب الحارس، عقد المصاعد… */
  const [tpls, setTpls] = useState<ExpenseTemplate[] | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplAdding, setTplAdding] = useState(false);

  function flash(k: "ok" | "err", m: string) {
    setMsg({ k, m });
    /* رسالة التعديل تبقى أطول ومعها «تراجع» */
    setTimeout(() => { setMsg((cur) => (cur && cur.m === m ? null : cur)); setUndoEdit(null); }, 8000);
  }

  async function loadTemplates() {
    const { data, error } = await supabase.from("expense_templates").select("*").eq("property_id", propertyId).order("created_at", { ascending: true });
    /* قبل تشغيل v81: لا قسم متكرر، بلا خطأ */
    if (error) { setTpls(/relation|schema cache|does not exist/i.test(String(error.message)) ? null : []); return; }
    setTpls((data || []) as ExpenseTemplate[]);
  }
  /** ترحيل ما حلّ موعده من القوالب (يومه في الشهر مضى) ثم إعادة تحميل الشهر */
  async function postRecurring(silent = true) {
    const { data, error } = await supabase.rpc("watheq_post_recurring_expenses", { p_property: propertyId });
    if (error) { if (!silent) flash("err", friendly(error)); return 0; }
    const n = Number(data) || 0;
    if (n > 0) { await load(ym); flash("ok", `رُحِّل ${n === 1 ? "مصروف شهري واحد" : `${n} مصروفات شهرية`} إلى سجل المصروفات`); }
    else if (!silent) flash("ok", "لا مصروفات متكررة حلّ موعدها بعد.");
    await loadTemplates();
    return n;
  }
  async function saveTemplate(d: Partial<ExpenseTemplate>) {
    setBusy(true);
    try {
      const uid = await officeId(supabase);
      if (!uid) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const { data, error } = await supabase.from("expense_templates").insert({ ...d, property_id: propertyId, user_id: uid }).select("*").single();
      if (error) throw error;
      setTpls([...(tpls || []), data as ExpenseTemplate]);
      setTplAdding(false);
      flash("ok", "حُفظ المصروف المتكرر — يُرحَّل تلقائيًّا في يومه كل شهر");
      await postRecurring(true);
    } catch (e) { flash("err", friendly(e)); } finally { setBusy(false); }
  }
  async function toggleTemplate(t: ExpenseTemplate, active: boolean) {
    /* (محاكاة 24 ديسمبر) إعادة التشغيل لا تُرحّل أشهر الإيقاف: كان الترحيل يبدأ من آخر شهر رُحِّل فتنزل
       كل الأشهر الموقوفة دفعة واحدة على المالك (7 مصروفات لإيقاف 7 أشهر). يبدأ الآن من الشهر الحالي. */
    const patch: Record<string, any> = { active };
    const lp = String((t as any).last_posted || "").slice(0, 10);
    if (active && lp) {
      const n = new Date(); const prev = new Date(n.getFullYear(), n.getMonth() - 1, 1);
      const prevIso = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-01`;
      if (lp < prevIso) patch.last_posted = prevIso;
    }
    const { data, error } = await supabase.from("expense_templates").update(patch).eq("id", t.id).select("*");
    if (error) return flash("err", friendly(error));
    if (!data || !data.length) return flash("err", "هذا الإجراء يحتاج صلاحية تسجيل المصروفات — اطلبه من صاحب المكتب.");
    setTpls((tpls || []).map((x) => (x.id === t.id ? (data[0] as ExpenseTemplate) : x)));
    flash("ok", active ? "أُعيد تشغيل المصروف المتكرر — يُرحَّل من هذا الشهر، وأشهر الإيقاف لا تُرحَّل" : "أُوقف — ما رُحِّل سابقًا يبقى في السجل");
  }
  async function removeTemplate(t: ExpenseTemplate) {
    if (!(await wqConfirm(`حذف المصروف المتكرر «${catLabel(t.category)} — ${sar(Number(t.amount))} ريال شهريًّا»؟\n\nما رُحِّل من مصروفات سابقة يبقى في السجل كما هو.`))) return;
    const { data, error } = await supabase.from("expense_templates").delete().eq("id", t.id).select("id");
    if (error) return flash("err", friendly(error));
    if (!data || !data.length) return flash("err", "هذا الإجراء يحتاج صلاحية تسجيل المصروفات — اطلبه من صاحب المكتب.");
    setTpls((tpls || []).filter((x) => x.id !== t.id));
  }

  function friendly(e: any) {
    const t = String(e?.message || e);
    if (/payee_name|payee_ref|voucher_no/.test(t) && /(column|schema cache)/i.test(t))
      return systemGap("ExpensesModal:89");
    /* (15 نوفمبر 2026) رفض قيد CHECK كان يُعرض «شغّل schema-v8» لأن نصه فيه «relation "expenses"» */
    if (e?.code === "23514" || /check constraint/i.test(t))
      return /category/i.test(t)
        ? systemGap("ExpensesModal:93")
        : "قيمة غير مقبولة في أحد الحقول — راجع المدخلات.";
    return /expenses/.test(t) && /(does not exist|schema cache)/i.test(t)
      ? systemGap("ExpensesModal:96") : t;
  }

  async function load(month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
    const from = `${month}-01`;
    const to = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    const { data, error } = await supabase.from("expenses")
      .select("*").eq("property_id", propertyId)
      .gte("spent_on", from).lte("spent_on", to)
      .order("spent_on", { ascending: false }).limit(500);
    if (error) { flash("err", friendly(error)); setRows([]); }
    else { setRows((data || []) as Row[]); void loadVoids(((data || []) as Row[]).map((r) => r.id)); }
  }

  /* (v137) تعديل المصروف + السندات الملغاة بالتعديل */
  const [editRow, setEditRow] = useState<Row | null>(null);
  /* (v138) السجل نفسه: replaced_by = نفس الرقم ⇒ تعديل بنفس الرقم؛ غيره ⇒ إلغاء قديم (v137) */
  type Void = { expense_id: string; voucher_no: string; replaced_by: string | null; rev?: number | null; reason: string; voided_at: string; prev_values?: Record<string, any> | null };
  const [voids, setVoids] = useState<Record<string, Void[]>>({});
  async function loadVoids(ids: string[]) {
    if (!ids.length) { setVoids({}); return; }
    const { data, error } = await supabase.from("expense_voucher_voids")
      .select("*").in("expense_id", ids).order("voided_at", { ascending: true });
    if (error) return;   // قبل v137: لا سجل — بلا خطأ
    const m: Record<string, Void[]> = {};
    ((data || []) as Void[]).forEach((v) => { (m[v.expense_id] ||= []).push(v); });
    setVoids(m);
  }
  function editFriendly(e: any) {
    const t = String(e?.message || e);
    if (/watheq_expense_edit_voucher|expense_voucher_voids/.test(t) && /(does not exist|schema cache|could not find)/i.test(t)) return systemGap("ExpensesModal:edit");
    if (e?.code === "42501" || /permission|not authorized/i.test(t)) return "تعديل مصروف صدر له سند لصاحب المكتب أو المدير.";
    return friendly(e);
  }
  /** يكتب التعديل: مباشرة، أو عبر إعادة إصدار السند إن مسّ المبلغ/التاريخ/المستلم */
  async function writeEdit(x: Row, patch: Partial<Row>, reason?: string): Promise<Row> {
    if (reason) {
      const { data, error } = await supabase.rpc("watheq_expense_edit_voucher", { p_id: x.id, p_patch: patch, p_reason: reason });
      if (error) throw error;
      return data as Row;
    }
    const { data, error } = await supabase.from("expenses").update(patch).eq("id", x.id).select("*");
    if (error) throw error;
    const row = (data || [])[0] as Row | undefined;
    if (!row) throw new Error("هذا الإجراء يحتاج صلاحية تسجيل المصروفات — اطلبه من صاحب المكتب.");
    return row;
  }
  async function saveEdit(x: Row, d: Partial<Row>, reason?: string) {
    const patch = expensePatch(x as any, d as any);
    if (!Object.keys(patch).length) { setEditRow(null); return; }
    /* سند صادر + تغيّر مبلغه أو تاريخه أو مستلمه = إعادة إصدار بسبب (النموذج يطلبه) */
    if (touchesVoucher(x as any, patch) && !reason) { flash("err", "اكتب سبب تعديل السند"); return; }
    if (!touchesVoucher(x as any, patch)) reason = undefined;
    const before = revertOf(x as any, patch);
    setBusy(true);
    try {
      const row = await writeEdit(x, patch as Partial<Row>, reason);
      const stay = String(row.spent_on || "").startsWith(ym);
      setRows((rows || []).flatMap((r) => (r.id === row.id ? (stay ? [row] : []) : [r])));
      setEditRow(null);
      if (reason) void loadVoids((rows || []).map((r) => r.id));
      const undo = async () => {
        try {
          /* (v138) التراجع عن تعديل السند تعديلٌ ثانٍ بنفس الرقم — يبقى أثره في سجل السند */
          const back = await writeEdit(row, before as Partial<Row>, reason ? `تراجع عن تعديل: ${reason}`.slice(0, 300) : undefined);
          setRows((cur) => (cur || []).map((r) => (r.id === back.id ? back : r)));
          if (reason) void loadVoids((rows || []).map((r) => r.id));
          flash("ok", "رجع المصروف كما كان");
        } catch (e) { flash("err", editFriendly(e)); }
      };
      setUndoEdit(() => undo);
      flash("ok", reason
        ? (row.voucher_no === x.voucher_no ? `عُدّل السند ${x.voucher_no} بنفس رقمه · معدّل` : `عُدّل المصروف · أُلغي السند ${x.voucher_no}${row.voucher_no ? ` وصدر ${row.voucher_no}` : ""}`)
        : row.voucher_no && !x.voucher_no ? `حُفظ التعديل · صدر سند الصرف ${row.voucher_no}` : (stay ? "حُفظ التعديل" : "حُفظ التعديل — انتقل المصروف لشهر آخر"));
      if (row.voucher_no && (row.voucher_no !== x.voucher_no || reason)) printVoucher(row);
    } catch (e) { flash("err", editFriendly(e)); } finally { setBusy(false); }
  }
  const [undoEdit, setUndoEdit] = useState<null | (() => Promise<void>)>(null);
  useEffect(() => { void load(ym); /* إعادة التحميل عند تغيير الشهر */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ym]);
  /* عند الفتح: ترحيل ما حلّ موعده ثم قوالب العقار — مرة واحدة */
  useEffect(() => { void (async () => { await loadTemplates(); await postRecurring(true); })(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  const total = useMemo(() => sumExpenses(rows || []), [rows]);

  async function save(d: Partial<ExpenseRow>) {
    /* حارس الازدواج: أشيع خطأ في المصروفات أن يُسجَّل المصروف مرتين —
       مرة من المكتب ومرة من الموظف، أو نقرتان. نفس العقار والتاريخ
       والمبلغ والتصنيف = تنبيه قبل الحفظ، لا منع (قد يتكرر فعلًا). */
    const dup = (rows || []).find((r) =>
      String(r.spent_on) === String(d.spent_on) &&
      Math.abs(Number(r.amount) - Number(d.amount)) < 0.01 &&
      String(r.category) === String(d.category));
    if (dup && !(await wqConfirm(
      `يوجد مصروف مطابق مسجّل مسبقًا:\n${catLabel(dup.category)} — ${sar(Number(dup.amount))} ريال — ${dup.spent_on}` +
      `${dup.vendor ? ` — ${dup.vendor}` : ""}\n\nتسجيله مرة أخرى؟`
    ))) return;
    setBusy(true);
    try {
      const uid = await officeId(supabase);
      if (!uid) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const { data, error } = await supabase.from("expenses")
        .insert({ ...d, property_id: propertyId, user_id: uid }).select("*").single();
      if (error) throw error;
      // إن كان تاريخ المصروف داخل الشهر المعروض أظهره فورًا
      if (String((data as Row).spent_on || "").startsWith(ym)) setRows([data as Row, ...(rows || [])]);
      const vno = (data as Row).voucher_no;
      flash("ok", vno ? `سُجّل المصروف · سند صرف ${vno}` : "سُجّل المصروف");
      setAdding(false);
      if (vno) printVoucher(data as Row);
    } catch (e) { flash("err", friendly(e)); } finally { setBusy(false); }
  }

  async function remove(x: Row) {
    if (!(await wqConfirm(`حذف مصروف «${catLabel(x.category)} — ${sar(Number(x.amount))} ريال»؟${x.voucher_no ? `\n\nله سند صرف ${x.voucher_no} — يُلغى معه، ولا يُعاد استعمال رقمه.` : ""}`))) return;
    const { data: _del, error } = await supabase.from("expenses").delete().eq("id", x.id).select("id");
    /* حذف رفضته السياسات يرجع بلا خطأ وبصفر صفوف — لا نوهم الموظف أنه نجح */
    if (!error && (!_del || _del.length === 0)) { flash("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."); return; }
    if (error) return flash("err", friendly(error));
    setRows((rows || []).filter((r) => r.id !== x.id));
  }

  function printVoucher(x: Row) {
    openDoc(expenseVoucherHTML(x, { name: propertyName, property_type: propertyType, owner_name: ownerName }, issuer || {}));
  }

  /* إصدار سند لمصروف سُجّل قبل ذلك بلا مستلم: القاعدة تعطي الرقم عند إضافة الاسم */
  const [issuing, setIssuing] = useState<{ id: string; name: string; ref: string } | null>(null);
  async function issueVoucher() {
    if (!issuing || !issuing.name.trim()) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from("expenses")
        .update({ payee_name: issuing.name.trim(), payee_ref: issuing.ref.trim() || null })
        .eq("id", issuing.id).select("*");
      if (error) throw error;
      const row = (data || [])[0] as Row | undefined;
      if (!row) { flash("err", "هذا الإجراء يحتاج صلاحية تسجيل المصروفات — اطلبه من صاحب المكتب."); return; }
      setRows((rows || []).map((r) => (r.id === row.id ? row : r)));
      setIssuing(null);
      flash("ok", row.voucher_no ? `صدر سند الصرف ${row.voucher_no}` : "حُفظ المستلم");
      if (row.voucher_no) printVoucher(row);
    } catch (e) { flash("err", friendly(e)); } finally { setBusy(false); }
  }

  return (
    <div data-wq-modal className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl p-6 max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-deep text-xl">💸 المصروفات — {propertyName}</h2>
            <p className="text-sm text-muted mt-1">ما دفعته نيابة عن المالك — يُخصم تلقائيًّا في تقرير المالك ليظهر الصافي.</p>
          </div>
          <button className="btn btn-ghost text-xs shrink-0 min-h-[40px]" onClick={onClose}>إغلاق</button>
        </div>

        {msg && (
          <div className={`mt-3 rounded-lg border px-3 py-2 text-sm font-semibold ${
            msg.k === "ok" ? "bg-[#E6F4EC] border-[#B7DFC7] text-[#137a50]" : "bg-[#FBE9E7] border-[#F5C6C2] text-[#8f2b26]"}`}>
            {msg.m}
            {msg.k === "ok" && undoEdit && (
              <button type="button" className="underline underline-offset-4 ms-2 min-h-[44px] sm:min-h-0" disabled={busy}
                onClick={async () => { const u = undoEdit; setUndoEdit(null); if (u) await u(); }}>تراجع</button>
            )}
          </div>
        )}

        <div className="flex items-end justify-between gap-3 mt-4 flex-wrap">
          <label className="block">
            <span className="block text-sm font-semibold mb-1">الشهر</span>
            <MonthField className="w-full" value={ym} max={thisMonth} onChange={(v) => setYm(v)} />
          </label>
          <div className="text-left">
            <div className="text-[.7rem] text-muted">إجمالي {ymLabel(ym)}</div>
            <div className="font-display font-bold text-xl text-deep">{sar(total)} <span className="text-xs font-normal">ريال</span></div>
          </div>
          <button className="btn btn-gold text-sm" onClick={() => setAdding(true)}>+ مصروف</button>
        </div>

        {adding && <ExpenseForm selfMode={!!issuer?.self_managed} unitWord={unitWord} busy={busy} payeeHints={payeeHints || []} onCancel={() => setAdding(false)} onSave={save} />}

        {/* (v81) المتكرر شهريًّا: راتب الحارس، عقد المصاعد، النظافة بعقد… يُرحَّل في يومه كل شهر */}
        {tpls !== null && (
          <div className="mt-4 rounded-xl border border-line bg-white">
            <button type="button" className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm" onClick={() => setTplOpen(!tplOpen)} aria-expanded={tplOpen}>
              <span className="font-semibold">🔁 مصروفات شهرية متكررة{tpls.length ? ` (${tpls.filter((t) => t.active).length} نشطة)` : ""}</span>
              <span className="text-muted text-xs">{tplOpen ? "إخفاء ▴" : "عرض ▾"}</span>
            </button>
            {tplOpen && (
              <div className="px-3 pb-3 border-t border-line">
                <p className="text-[11px] text-muted mt-2">كل قالب يُسجَّل مصروفًا عاديًّا في يومه من كل شهر، ويدخل تقرير المالك بحسب «على من تُحسب». أوقفه أو احذفه متى شئت؛ ما رُحِّل يبقى.</p>
                {tpls.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {tpls.map((t) => (
                      <div key={t.id} className={`flex items-center gap-2 flex-wrap rounded-lg border px-2.5 py-1.5 text-sm ${t.active ? "border-line bg-paper" : "border-dashed border-line opacity-60"}`}>
                        <span aria-hidden>{catIcon(t.category)}</span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold">{catLabel(t.category)}{t.unit ? ` — ${unitTitle(unitWord, t.unit, "plain")}` : ""}{t.note ? ` · ${t.note}` : ""}</div>
                          <div className="text-[11px] text-muted">يوم {t.day_of_month} من كل شهر · {t.billable === false ? "على المكتب" : "تُخصم من المالك"} · {PAID_BY[t.paid_by] || ""}{t.vendor ? ` · ${t.vendor}` : ""}{t.last_posted ? ` · آخر ترحيل ${ymLabel(String(t.last_posted).slice(0, 7))}` : " · لم يُرحَّل بعد"}{!t.active ? " · متوقف" : ""}</div>
                        </div>
                        <b className="shrink-0">{sar(Number(t.amount))}<span className="text-[10px] font-normal text-muted"> /شهر</span></b>
                        <button className="btn btn-ghost text-[11px] px-2 py-0.5" onClick={() => toggleTemplate(t, !t.active)}>{t.active ? "إيقاف" : "تشغيل"}</button>
                        <button className="btn btn-ghost text-[11px] px-2 py-0.5 text-late" onClick={() => removeTemplate(t)}>حذف</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 mt-2">
                  <button className="btn btn-gold text-xs" onClick={() => setTplAdding(true)}>+ مصروف متكرر</button>
                  {tpls.some((t) => t.active) && <button className="btn btn-ghost text-xs" onClick={() => postRecurring(false)}>ترحيل ما حلّ موعده الآن</button>}
                </div>
                {tplAdding && <RecurringForm selfMode={!!issuer?.self_managed} unitWord={unitWord} busy={busy} onCancel={() => setTplAdding(false)} onSave={saveTemplate} />}
              </div>
            )}
          </div>
        )}
        {(payeeHints || []).length > 0 && (
          <datalist id="wq-payee-hints">{Array.from(new Set(payeeHints)).map((n) => <option key={n} value={n} />)}</datalist>
        )}

        {rows === null ? (
          <p className="text-sm text-muted mt-4">جارٍ التحميل…</p>
        ) : !rows.length ? (
          <p className="text-sm text-muted mt-4 bg-paper border border-line rounded-lg p-3">
            لا مصروفات مسجّلة في {ymLabel(ym)}. سجّل أول مصروف — حتى فاتورة السباك الصغيرة — وسيظهر خصمها في تقرير المالك تلقائيًّا.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-2">
            {rows.map((x) => (
              <div key={x.id} className="rounded-xl border border-line bg-paper p-3">
                <div className="flex items-center gap-x-3 gap-y-2 flex-wrap">
                  <span className="text-lg" aria-hidden>{catIcon(x.category)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{catLabel(x.category)}{x.unit ? ` — ${unitTitle(unitWord, x.unit, "plain")}` : ""}</div>
                    <div className="text-xs text-muted">{arDate(x.spent_on)}{(x as any).recurring_id ? " · 🔁 شهري" : ""}{x.status === "due" ? " · مستحقة لم تُدفع" : ""}</div>
                    {/* (25 ديسمبر — مكتب الأولى) الملاحظة بأسطرها كما لُصقت — كانت تُدمج في سطر واحد بعد التاريخ */}
                    {x.note && <div className="text-xs text-muted mt-0.5 whitespace-pre-line break-words">{x.note}</div>}
                    {x.voucher_no && (
                      <div className="text-xs text-deep mt-0.5">🧾 سند <span dir="ltr" className="font-mono">{x.voucher_no}</span>{Number((x as any).voucher_rev) > 0 ? <span className="text-late"> (معدّل)</span> : null} · المستلم: <b>{x.payee_name}</b></div>
                    )}
                  </div>
                  <div className="font-bold text-sm shrink-0">{sar(Number(x.amount))}</div>
                  {/* الجوال: الأزرار سطر تحت — كانت تعصر الوصف في عمود كلمة واحدة */}
                  <div className="basis-full sm:basis-auto flex justify-end gap-1.5 sm:gap-3">
                  {x.voucher_no
                    ? <button className="btn btn-ghost text-xs shrink-0" onClick={() => printVoucher(x)}>🧾 سند الصرف</button>
                    : <button className="btn btn-ghost text-xs shrink-0" onClick={() => setIssuing({ id: x.id, name: "", ref: "" })}>🧾 إصدار سند</button>}
                  <button className="btn btn-ghost text-xs shrink-0" onClick={() => { setEditRow(x); setAdding(false); }}>✎ تعديل</button>
                  <button className="btn btn-ghost text-xs text-late shrink-0" onClick={() => remove(x)}>حذف</button>
                  </div>
                </div>
                {(voids[x.id] || []).map((v, i) => (
                  <div key={`${v.voucher_no}-${i}`} className="text-[11px] text-muted mt-1">
                    {v.replaced_by && v.replaced_by === v.voucher_no
                      ? <>✎ عُدّل السند <span dir="ltr" className="font-mono">{v.voucher_no}</span>{v.prev_values ? <> · كان: {sar(Number(v.prev_values.amount))}{v.prev_values.payee_name ? `، المستلم ${v.prev_values.payee_name}` : ""}{v.prev_values.spent_on ? `، بتاريخ ${arDate(String(v.prev_values.spent_on))}` : ""}{v.prev_values.temp_no ? <> · الرقم المؤقت <span dir="ltr" className="font-mono">{v.prev_values.temp_no}</span> أُلغي</> : null}</> : null}</>
                      : <>🚫 سند ملغى <span dir="ltr" className="font-mono">{v.voucher_no}</span>{v.replaced_by ? <> ← حلّ محله <span dir="ltr" className="font-mono">{v.replaced_by}</span></> : null}</>}
                    {" "}· {v.reason} · {arDate(new Date(v.voided_at).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }))}
                  </div>
                ))}
                {editRow?.id === x.id && (
                  <ExpenseForm key={x.id} initial={x} selfMode={!!issuer?.self_managed} unitWord={unitWord} busy={busy} payeeHints={payeeHints || []}
                    onCancel={() => setEditRow(null)} onSave={(d, reason) => saveEdit(x, d as Partial<Row>, reason)} />
                )}
                {issuing?.id === x.id && (
                  <div className="mt-2 grid sm:grid-cols-[1fr_180px_auto] gap-2 items-end border-t border-line pt-2">
                    <label className="block"><span className="block text-xs font-semibold mb-1">اسم المستلم</span>
                      <input className="fld" list="wq-payee-hints" autoFocus value={issuing.name} onChange={(e) => setIssuing({ ...issuing, name: e.target.value })} placeholder="المستأجر أو أحد الورثة أو الفني" maxLength={120} /></label>
                    <label className="block"><span className="block text-xs font-semibold mb-1">هوية / جوال <span className="font-normal text-muted">— اختياري</span></span>
                      <input className="fld" dir="ltr" value={issuing.ref} onChange={(e) => setIssuing({ ...issuing, ref: e.target.value })} maxLength={60} /></label>
                    <div className="flex gap-1">
                      <button className="btn btn-gold text-xs" disabled={busy || !issuing.name.trim()} onClick={issueVoucher}>إصدار</button>
                      <button className="btn btn-ghost text-xs" onClick={() => setIssuing(null)}>إلغاء</button>
                    </div>
                    <p className="sm:col-span-3 text-[11px] text-muted">بعد الإصدار يمكن تعديل المبلغ أو التاريخ أو المستلم من «✎ تعديل» بسبب مكتوب — يبقى نفس رقم السند ويُعلَّم «معدّل».</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ExpenseForm({ unitWord, busy, onSave, onCancel, payeeHints, selfMode = false, initial }: {
  unitWord: string; busy: boolean; onSave: (d: Partial<ExpenseVoucher>, reason?: string) => void; onCancel: () => void; payeeHints: string[];
  /** (v128) «أدير أملاكي بنفسي»: لا مكتب يتحمّل أو يسترد — الحقلان بقيمتهما الافتراضية */
  selfMode?: boolean;
  /** (v137) تعديل مصروف قائم: النموذج نفسه بقيمه */
  initial?: Row | null;
}) {
  const editing = !!initial;
  const hadVoucher = !!initial?.voucher_no;
  const [d, setD] = useState<any>(initial ? {
    category: initial.category || "maintenance", amount: String(initial.amount ?? ""), spent_on: initial.spent_on || today(),
    unit: initial.unit || "", note: initial.note || "", billable: initial.billable !== false, paid_by: initial.paid_by || "collections",
    status: initial.status === "due" ? "due" : "paid", vendor: initial.vendor || "", invoice_no: initial.invoice_no || "",
    voucher: hadVoucher || !!initial.payee_name, payee_name: initial.payee_name || "", payee_ref: initial.payee_ref || "",
  } : { category: "maintenance", amount: "", spent_on: today(), unit: "", note: "",
    billable: true, paid_by: "collections", status: "paid", vendor: "", invoice_no: "",
    voucher: false, payee_name: "", payee_ref: "" });
  const [reason, setReason] = useState("");
  /* (v137) مصروف له سند: تغيير المبلغ أو التاريخ أو المستلم يلغي السند ويصدر جديدًا — بسبب مكتوب */
  const coreChanged = hadVoucher && (
    Math.abs(Number(d.amount) - Number(initial!.amount)) >= 0.005 || d.spent_on !== initial!.spent_on
    || String(d.payee_name || "").trim() !== String(initial!.payee_name || "").trim()
    || String(d.payee_ref || "").trim() !== String(initial!.payee_ref || "").trim());
  /* (v150) تاريخ لم يأتِ لمصروف «مدفوع»، أو سنة خاطئة، أو أصفار زائدة: يُقال تحت الخانة قبل الحفظ — والقاعدة ترفضه كذلك */
  const wrong = expenseInputError({ amount: d.amount, spent_on: d.spent_on, status: d.voucher ? "paid" : d.status }, today());
  const ready = Number(d.amount) > 0 && !!d.spent_on && !wrong && (!d.voucher || !!String(d.payee_name || "").trim())
    && (!coreChanged || reason.trim().length >= 3);
  return (
    <div className="mt-4 border border-line rounded-xl p-4 bg-paper space-y-3">
      <div>
        <span className="block text-sm font-semibold mb-1">التصنيف</span>
        <div className="grid grid-cols-4 gap-2">
          {(Object.keys(EXPENSE_CATS) as ExpenseCategory[]).map((k) => (
            <button key={k} type="button" onClick={() => setD({ ...d, category: k })}
              className={`border-2 rounded-lg py-2 text-[.68rem] font-semibold transition ${
                d.category === k ? "border-gold bg-[#FBF1DF]" : "border-line bg-white hover:border-goldSoft"}`}>
              {EXPENSE_CATS[k].icon}<br />{EXPENSE_CATS[k].label}
            </button>
          ))}
        </div>
      </div>
      {/* (اختبار 20 ديسمبر) ثلاثة أعمدة على الجوال كانت تُركّب حقل الوحدة فوق مفتاح ميلادي/هجري — التاريخ سطر كامل على الجوال */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <label className="block min-w-0"><span className="block text-sm font-semibold mb-1">المبلغ (ريال)</span>
          <input className="fld" type="number" inputMode="decimal" min={1} value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} placeholder="350" /></label>
        <label className="block min-w-0 col-span-2 sm:col-span-1 order-last sm:order-none"><span className="block text-sm font-semibold mb-1">التاريخ</span>
          <DateField value={d.spent_on} onChange={(v) => setD({ ...d, spent_on: v })} /></label>
        <label className="block min-w-0"><span className="block text-sm font-semibold mb-1">{unitWord} <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} /></label>
      </div>
      {wrong && <p role="alert" className="text-xs font-semibold text-late">{wrong}</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">المورّد <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" value={d.vendor || ""} onChange={(e) => setD({ ...d, vendor: e.target.value })} placeholder="مؤسسة الصيانة السريعة" /></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">رقم الفاتورة <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" dir="ltr" value={d.invoice_no || ""} onChange={(e) => setD({ ...d, invoice_no: e.target.value })} placeholder="INV-2291" /></label>
      </div>

      {/* من يتحمّلها ومن دفعها: بدونهما يُخصم من المالك ما ليس عليه — وفي وضع الفرد لا مكتب بينه وبين نفسه */}
      {!selfMode && <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">على من تُحسب</span>
          <select className="fld" value={d.billable === false ? "office" : "owner"}
            onChange={(e) => setD({ ...d, billable: e.target.value === "owner" })}>
            <option value="owner">تُخصم من المالك</option>
            <option value="office">على المكتب (لا تُخصم)</option>
          </select>
          <span className="block text-[11px] text-muted mt-1">
            {d.billable === false ? "لن تدخل في صافي المالك — وتظهر في «📒 حسابات المكتب» مصروفًا على المكتب." : "تدخل في حساب صافي المالك بتقريره."}
          </span>
        </label>
        <label className="block"><span className="block text-sm font-semibold mb-1">من دفعها</span>
          <select className="fld" value={d.paid_by || "collections"} onChange={(e) => setD({ ...d, paid_by: e.target.value })}>
            <option value="collections">من تحصيل العقار</option>
            <option value="office">من المكتب (يُستردّ)</option>
            <option value="owner">دفعها المالك مباشرة</option>
          </select>
        </label>
      </div>}

      {!d.voucher && <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" className="w-4 h-4" checked={d.status === "due"}
          onChange={(e) => setD({ ...d, status: e.target.checked ? "due" : "paid" })} />
        <span>مستحقة ولم تُدفع بعد <span className="text-[11px] text-muted">— تظهر تنبيهًا، وتُخصم من صافي المالك محجوزةً لسداد المورّد</span></span>
      </label>}

      <label className="block"><span className="block text-sm font-semibold mb-1">{d.voucher ? "البيان" : "ملاحظة"} <span className="text-muted text-xs font-normal">— {d.voucher ? "يُطبع في السند" : "اختياري"}</span></span>
        <TransferNote value={d.note || ""} max={1000} minRows={3} onChange={(v) => setD((x: any) => ({ ...x, note: v }))} placeholder="إصلاح تسريب دورة مياه شقة 12 — أو الصق رسالة التحويل للفني كاملة" /></label>

      {/* أمر صرف مع سند (v74): المبلغ يُسلَّم لشخص يُكتب اسمه يدويًا، ويصدر سند مرقّم للتوقيع */}
      <div className={`rounded-lg border p-3 ${d.voucher ? "border-gold bg-[#FBF1DF]" : "border-line bg-white"}`}>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" className="w-4 h-4" checked={!!d.voucher} disabled={hadVoucher} onChange={(e) => setD({ ...d, voucher: e.target.checked, status: e.target.checked ? "paid" : d.status })} />
          🧾 إصدار سند صرف <span className="text-[11px] text-muted font-normal">— المبلغ سُلِّم لشخص ويوقّع على استلامه</span>
        </label>
        {d.voucher && (
          <div className="grid sm:grid-cols-[1fr_200px] gap-3 mt-3">
            <label className="block"><span className="block text-sm font-semibold mb-1">اسم المستلم</span>
              <input className="fld" list="wq-payee-hints" value={d.payee_name} maxLength={120}
                onChange={(e) => setD({ ...d, payee_name: e.target.value })} placeholder={payeeHints.length ? "اختر أو اكتب الاسم" : "المستأجر أو أحد الورثة أو الفني"} /></label>
            <label className="block"><span className="block text-sm font-semibold mb-1">هوية / جوال <span className="text-muted text-xs font-normal">— اختياري</span></span>
              <input className="fld" dir="ltr" value={d.payee_ref} maxLength={60} onChange={(e) => setD({ ...d, payee_ref: e.target.value })} /></label>
            <p className="sm:col-span-2 text-[11px] text-muted">يصدر رقم سند متسلسل ويُفتح السند للطباعة. المصروف يدخل المصروفات وصافي المالك كالمعتاد.</p>
          </div>
        )}
      </div>
      {hadVoucher && (
        <div className={`rounded-lg border p-3 text-sm ${coreChanged ? "border-[#F5C6C2] bg-[#FBE9E7]" : "border-line bg-white"}`}>
          <p className="leading-relaxed">
            🧾 لهذا المصروف سند <b dir="ltr" className="font-mono">{initial!.voucher_no}</b>.{" "}
            {coreChanged
              ? <>تغيير المبلغ أو التاريخ أو المستلم <b>يُعدّل هذا السند بنفس رقمه</b>، ويُطبع عليه «معدّل» مع التاريخ، وتبقى القيم السابقة والسبب في سجل السند. (لصاحب المكتب أو المدير)</>
              : <>الملاحظة والتصنيف والمورّد تُعدَّل بلا مساس بالسند.</>}
          </p>
          {coreChanged && (
            <label className="block mt-2"><span className="block text-xs font-semibold mb-1">سبب التعديل <span className="font-normal text-muted">— يُحفظ في سجل السند</span></span>
              <input className="fld" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: كُتب اسم المستلم خطأ" /></label>
          )}
        </div>
      )}
      <div className="flex gap-2 justify-end">
        <button className="btn btn-ghost text-sm" onClick={onCancel} disabled={busy}>إلغاء</button>
        <button className="btn btn-gold text-sm" disabled={!ready || busy}
          onClick={() => onSave({
            category: d.category, amount: Number(d.amount), spent_on: d.spent_on,
            unit: String(d.unit || "").trim() || null, note: String(d.note || "").trim() || null,
            vendor: (d.vendor || "").trim() || null,
            invoice_no: (d.invoice_no || "").trim() || null,
            billable: d.billable !== false,
            paid_by: d.paid_by || "collections",
            status: d.voucher ? "paid" : d.status === "due" ? "due" : "paid",
            ...(d.voucher ? { payee_name: String(d.payee_name || "").trim(), payee_ref: String(d.payee_ref || "").trim() || null } : {}),
          }, coreChanged ? reason.trim() : undefined)}>
          {busy ? "…" : editing ? (coreChanged ? "حفظ وتعديل السند" : (!hadVoucher && d.voucher ? "حفظ وإصدار السند" : "حفظ التعديل")) : d.voucher ? "تسجيل وإصدار السند" : "تسجيل"}
        </button>
      </div>
    </div>
  );
}

/** (v81) نموذج المصروف المتكرر — نفس خيارات المصروف العادي، بيوم الشهر بدل التاريخ */
function RecurringForm({ unitWord, busy, onSave, onCancel, selfMode = false }: {
  unitWord: string; busy: boolean; onSave: (d: Partial<ExpenseTemplate>) => void; onCancel: () => void; selfMode?: boolean;
}) {
  const [d, setD] = useState<any>({ category: "salaries", amount: "", day_of_month: 1, unit: "", note: "", vendor: "",
    billable: true, paid_by: "collections", post_status: "paid", start_month: today().slice(0, 7) });
  const ready = Number(d.amount) > 0 && Number(d.day_of_month) >= 1 && Number(d.day_of_month) <= 28 && /^\d{4}-\d{2}$/.test(d.start_month);
  return (
    <div className="mt-3 border border-gold rounded-xl p-3 bg-[#FBF1DF] space-y-3">
      <div>
        <span className="block text-sm font-semibold mb-1">التصنيف</span>
        <div className="grid grid-cols-4 gap-2">
          {(Object.keys(EXPENSE_CATS) as ExpenseCategory[]).map((k) => (
            <button key={k} type="button" onClick={() => setD({ ...d, category: k })}
              className={`border-2 rounded-lg py-2 text-[.68rem] font-semibold transition ${d.category === k ? "border-gold bg-white" : "border-line bg-white/60 hover:border-goldSoft"}`}>
              {EXPENSE_CATS[k].icon}<br />{EXPENSE_CATS[k].label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">المبلغ شهريًّا (ريال)</span>
          <input className="fld" type="number" min={1} value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} placeholder="2500" /></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">يوم الاستحقاق في الشهر</span>
          <input className="fld" type="number" min={1} max={28} value={d.day_of_month} onChange={(e) => setD({ ...d, day_of_month: e.target.value })} />
          <span className="block text-[11px] text-muted mt-1">1 إلى 28 — يُرحَّل المصروف في هذا اليوم من كل شهر</span></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">من شهر</span>
          <MonthField className="w-full" label="شهر البداية" value={d.start_month} onChange={(v) => setD({ ...d, start_month: v })} />
          <span className="block text-[11px] text-muted mt-1">شهر سابق = تُرحَّل أشهره الماضية أيضًا</span></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">البيان</span>
          <input className="fld" value={d.note} maxLength={300} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="راتب حارس العمارة" /></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">المورّد / المستفيد <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" value={d.vendor} maxLength={120} onChange={(e) => setD({ ...d, vendor: e.target.value })} placeholder="شركة المصاعد" /></label>
      </div>
      <div className={`grid ${selfMode ? "grid-cols-1" : "grid-cols-3"} gap-3`}>
        {!selfMode && <>
        <label className="block"><span className="block text-sm font-semibold mb-1">على من تُحسب</span>
          <select className="fld" value={d.billable === false ? "office" : "owner"} onChange={(e) => setD({ ...d, billable: e.target.value === "owner" })}>
            <option value="owner">تُخصم من المالك</option>
            <option value="office">على المكتب (لا تُخصم)</option>
          </select></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">من يدفعها</span>
          <select className="fld" value={d.paid_by} onChange={(e) => setD({ ...d, paid_by: e.target.value })}>
            <option value="collections">من تحصيل العقار</option>
            <option value="office">من المكتب (يُستردّ)</option>
            <option value="owner">يدفعها المالك مباشرة</option>
          </select></label>
        </>}
        <label className="block"><span className="block text-sm font-semibold mb-1">تُسجَّل كـ</span>
          <select className="fld" value={d.post_status} onChange={(e) => setD({ ...d, post_status: e.target.value })}>
            <option value="paid">مدفوعة في يومها</option>
            <option value="due">مستحقة حتى تُدفع</option>
          </select></label>
        <label className="block col-span-3 sm:col-span-1"><span className="block text-sm font-semibold mb-1">{unitWord} <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} /></label>
      </div>
      <div className="flex gap-2 justify-end">
        <button className="btn btn-ghost text-sm" onClick={onCancel} disabled={busy}>إلغاء</button>
        <button className="btn btn-gold text-sm" disabled={!ready || busy}
          onClick={() => onSave({
            category: d.category, amount: Number(d.amount), day_of_month: Math.min(28, Math.max(1, Number(d.day_of_month) || 1)),
            unit: String(d.unit || "").trim() || null, note: String(d.note || "").trim() || null, vendor: String(d.vendor || "").trim() || null,
            billable: d.billable !== false, paid_by: d.paid_by || "collections", post_status: d.post_status === "due" ? "due" : "paid",
            start_month: `${d.start_month}-01`, active: true,
          })}>{busy ? "…" : "حفظ المصروف المتكرر"}</button>
      </div>
    </div>
  );
}
