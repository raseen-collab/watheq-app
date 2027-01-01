/**
 * 🔗 صفحة المالك على الجوال — /r/{token} (1 يناير 2027).
 *
 * كان الرابط يفتح مستند الطباعة نفسه (A4) فيقرأه المالك مصغّرًا ويبحث عن صافيه بين الجداول.
 * هنا الجواب أولًا: كم لك، ومن متأخر، وما صُرف. والمستند الكامل بزرّ (?v=full).
 *
 * لا حساب مالي هنا: كل رقم من ownerReportFinance و ownerTransferOf و dueIncl — دوال
 * المستند المطبوع نفسها. tests/owner-portal.js يقارن الصفحة بالمستندين رقمًا برقم.
 */
import { dueIncl, directToOwnerOf, ownerReportFinance, ownerTransferOf, vatOf, visiblePayments, winOf, type Issuer, type OwnerAccountBlock, type OwnerStatementSection } from "./documents";
import { contractState } from "./contracts";
import { arrearsOf } from "./contract-state";
import { arDate, sar } from "./documents";
import { catLabel, isBillable } from "./expenses";
import { esc, frame, topBar } from "./hoaPortal";
import { PAGE_CSS } from "./tenantPortal";
import { countAr, daysAr, waNumber } from "./utils";
import { unitLabel, unitTitle } from "./domain";

const r2 = (n: number) => Math.round(n * 100) / 100;
const CSS = `<style>
.chips{display:flex;gap:8px;overflow-x:auto;padding:2px 0 4px;margin-top:14px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
.chips a{flex:none;min-height:44px;display:inline-flex;align-items:center;padding:0 16px;border-radius:99px;background:#fff;color:#0E3A37;text-decoration:none;font-weight:600;font-size:14px}
.chips a[aria-current]{background:#0E3A37;color:#F6F1E4}
.kv{display:flex;justify-content:space-between;gap:12px;padding:8px 0;font-size:14.5px}.kv b{white-space:nowrap;font-variant-numeric:tabular-nums}
.kv.t{border-top:1px solid #E6E8E3;margin-top:4px;padding-top:12px;font-size:15.5px}
.st2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px}.st2 .card{margin-top:0}
.st2 b.n{display:block;font-size:24px;line-height:1.3;font-variant-numeric:tabular-nums}.red{color:#A5322C}.grn{color:#137A50}
.row>span:first-child{min-width:0}.row>:last-child:not(:first-child){white-space:nowrap}
</style>`;

export type OwnerPageData = {
  /** اسم المالك للرابط المجمّع، أو اسم العقار لرابط عقار واحد */
  title: string; subtitle?: string;
  sections: OwnerStatementSection[];
  period: { label: string; from: string; to: string };
  issuer: Issuer; account?: OwnerAccountBlock | null;
};

/** أرقام الصفحة — منفصلة عن الرسم ليقارنها الاختبار بالمستند المطبوع */
export function ownerPageFigures(d: Pick<OwnerPageData, "sections" | "period" | "issuer">) {
  const rows = d.sections.map((s) => {
    const p: any = s.property;
    const F = ownerReportFinance(p, d.period, s.payments as any[], d.issuer, { expenses: s.expenses, fee_pct: s.fee_pct, pastVat: s.pastVat });
    /* مصروفات المكتب نفسه لا تظهر للمالك */
    const exp = (F.exp as any[]).filter((e) => isBillable(e));
    const ten = (p.tenants || []).map((t: any) => ({ t, p, st: contractState(t, winOf(p, d.issuer)) })) as { t: any; p: any; st: any }[];
    const live = ten.filter((x) => !x.st.vacant);
    const late = live.map((x) => ({ ...x, due: r2(dueIncl(x.st, vatOf(p, x.t))) })).filter((x) => x.due > 0);
    const old = ten.reduce((a, x) => a + (Number(x.st.carriedDebt) || 0) + (x.st.vacant ? dueIncl({ amountDue: x.st.legacyArrears }, vatOf(p, x.t)) : 0), 0);
    return {
      s, p, F, exp, ten, late, units: ten.length, vacant: ten.length - live.length, old,
      due: late.reduce((a, x) => a + x.due, 0),
      ownerPaid: exp.filter((e: any) => e.paid_by === "owner").reduce((a: number, e: any) => a + (Number(e.amount) || 0), 0),
      direct: directToOwnerOf(s.payments as any[]),
      ending: live.filter((x) => x.st.daysToEnd !== null && x.st.daysToEnd >= 0 && x.st.daysToEnd <= 60),
    };
  });
  const sum = (f: (r: (typeof rows)[number]) => number) => r2(rows.reduce((a, r) => a + (f(r) || 0), 0));
  const T = {
    units: rows.reduce((a, r) => a + r.units, 0), vacant: rows.reduce((a, r) => a + r.vacant, 0),
    gross: sum((r) => (r.F.fin as any).grossCollected ?? r.F.fin.collected), vat: sum((r) => r.F.fin.vatCollected || 0), collected: sum((r) => r.F.fin.collected),
    expenses: sum((r) => r.F.fin.expenses), fee: sum((r) => r.F.fin.fee || 0), net: sum((r) => r.F.fin.net),
    ownerPaid: sum((r) => r.ownerPaid), direct: sum((r) => r.direct), due: sum((r) => r.due), old: sum((r) => r.old),
  };
  return { rows, T, transfer: ownerTransferOf(T.net, T.ownerPaid, T.direct) };
}

const ymAdd = (ym: string, n: number) => { const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

export function renderOwnerPage(d: OwnerPageData, opts: { nonce: string; base: string; today: string; fromYm: string; toYm: string; auto?: boolean }): string {
  const { rows, T, transfer } = ownerPageFigures(d);
  const many = rows.length > 1;
  const o: any = d.issuer || {};
  const office = o.billing_name || o.org_name || "";
  const now = opts.today.slice(0, 7), base = esc(opts.base);
  const q = (a: string, b: string, full = false) => `${base}?from=${a}&amp;to=${b}${full ? "&amp;v=full" : ""}`;
  const R = (n: number) => `${sar(n)} ريال`;
  const more = (items: string[], n: number, label: string) => items.slice(0, n).join("")
    + (items.length > n ? `<details class="more"><summary>${label} (${items.length - n})</summary>${items.slice(n).join("")}</details>` : "");

  const presets: [string, string, string][] = [["هذا الشهر", now, now], ["الشهر الماضي", ymAdd(now, -1), ymAdd(now, -1)], ["آخر 3 أشهر", ymAdd(now, -2), now], ["هذه السنة", `${now.slice(0, 4)}-01`, now], ["السنة الماضية", `${Number(now.slice(0, 4)) - 1}-01`, `${Number(now.slice(0, 4)) - 1}-12`]];
  const hit = presets.find(([, a, b]) => a === opts.fromYm && b === opts.toYm);
  /* يناير: «هذه السنة» = «هذا الشهر» — لا نكرّر */
  const chips = `<nav class="chips noprint" aria-label="الفترة">${presets.filter(([, a, b], i) => presets.findIndex((x) => x[1] === a && x[2] === b) === i)
    .map(([l, a, b]) => `<a href="${q(a, b)}"${hit && hit[1] === a && hit[2] === b ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;

  const pct = [...new Set(rows.map((r) => r.F.fin.feePct).filter((x) => x !== null && x !== undefined))];
  const kv = (l: string, v: number, minus = false) => `<div class="kv"><span>${l}</span><b>${minus && v ? "− " : ""}${R(v)}</b></div>`;
  const hero = `
<section class="card ${T.net < 0 ? "st-late" : "st-clear"}"><h2>صافيك · ${esc(d.period.label)}</h2>
  <div><span class="big${T.net < 0 ? "" : " grn"}" id="net">${sar(T.net)}</span><span class="cur">ريال</span></div>
  <div style="margin-top:10px">
  ${T.vat > 0 ? kv("المقبوض من المستأجرين", T.gross) + kv("ضريبة القيمة المضافة (للهيئة)", T.vat, true) : ""}
  ${kv(T.vat > 0 ? "الإيجار بعد الضريبة" : "المحصّل", T.collected)}
  ${kv("المصروفات", T.expenses, true)}
  ${T.fee > 0 || pct.length ? kv(`أتعاب الإدارة${pct.length === 1 && rows.every((r) => r.F.fin.feePct === pct[0]) ? ` (${pct[0]}%)` : ""}${rows.some((r) => (r.F.fin.feeVat || 0) > 0) ? " مع ضريبتها" : ""}`, T.fee, true) : ""}
  ${T.ownerPaid > 0.005 || T.direct > 0.005 ? `<div class="kv t"><b>الصافي</b><b>${R(T.net)}</b></div>` : ""}
  ${T.ownerPaid > 0.005 ? kv("مصروفات دفعتها أنت", T.ownerPaid) : ""}
  ${T.direct > 0.005 ? kv("دفعات استلمتها أنت مباشرة", T.direct, true) : ""}
  ${transfer.show ? `<div class="kv t"><b>${transfer.value >= 0 ? "المستحق تحويله لك" : "المستحق عليك للمكتب"}</b><b>${R(transfer.abs)}</b></div>` : ""}
  </div>
  <div class="muted" style="margin-top:6px">من سجل المكتب حتى ${arDate(opts.today)}</div>
</section>`;

  const a = d.account;
  const account = !a ? "" : `
<section class="card"><h2>رصيدك عند المكتب</h2>
  <div><span class="big" style="font-size:28px">${sar(Math.abs(a.closing))}</span><span class="cur">ريال ${a.closing >= 0 ? "لك" : "عليك"}</span></div>
  <div class="muted">نهاية ${esc(d.period.label)}</div>
  ${a.transfers.length ? `<div style="margin-top:8px">${more(a.transfers.slice().sort((x, y) => String(y.transferred_on).localeCompare(String(x.transferred_on))).map((x) => `<div class="row"><span>${Number(x.amount) < 0 ? "عكس: " : ""}${x.direction === "to_owner" ? "حُوّل لك" : "استلمه المكتب منك"}<br><span class="muted">${arDate(x.transferred_on)}${x.voucher_no ? ` · سند ${esc(x.voucher_no)}` : ""}${x.reference ? ` · مرجع ${esc(x.reference)}` : ""}</span></span><b>${R(Math.abs(Number(x.amount) || 0))}</b></div>`), 3, "تحويلات أقدم")}</div>` : `<div class="muted">لا تحويلات في هذه الفترة.</div>`}
</section>`;

  const lateAll = rows.flatMap((r) => r.late).sort((x, y) => y.due - x.due);
  const occ = T.units ? Math.round(((T.units - T.vacant) / T.units) * 100) : 0;
  const stats = `<div class="st2">
  <section class="card"><span class="muted">المؤجّر</span><b class="n">${T.units - T.vacant} من ${T.units}</b><span class="muted">إشغال ${occ}%</span></section>
  <section class="card"><span class="muted">متأخر على المستأجرين</span><b class="n${T.due > 0 ? " red" : " grn"}" id="due">${sar(T.due)}</b><span class="muted">${lateAll.length ? `ريال على ${countAr(lateAll.length, "مستأجر واحد", "مستأجرين اثنين", "مستأجرين", "مستأجرًا")}` : "لا متأخرات"}</span></section></div>`;

  const place = (x: { t: any; p: any }) => `${unitTitle(unitLabel(x.p.property_type), x.t.unit, "plain")}${many ? ` · ${x.p.name}` : ""}`;
  const arr = arrearsOf(rows.flatMap((r) => r.ten) as any);
  const late = !lateAll.length && !(T.old > 0) ? "" : `
<section class="card"><h2>المتأخرون</h2>
  ${more(lateAll.map((x) => `<div class="row"><span><b>${esc(x.t.name || "—")}</b><br><span class="muted">${esc(place(x))}${x.st.daysToNextDue !== null && x.st.daysToNextDue < 0 ? ` · متأخر ${daysAr(x.st.daysToNextDue)}` : ""}${x.t.litigation ? " · تحت التنفيذ" : ""}</span></span><b class="red">${R(x.due)}</b></div>`), 5, "بقية المتأخرين")}
  ${arr.litigation > 0 ? `<div class="muted" style="margin-top:8px">منها ${R(arr.litigation)} تحت التنفيذ القضائي.</div>` : ""}
  ${T.old > 0 ? `<div class="kv"><span>متأخرات سابقة (خارج الرقم أعلاه)</span><b>${R(T.old)}</b></div>` : ""}
</section>`;

  const endAll = rows.flatMap((r) => r.ending).sort((x, y) => x.st.daysToEnd - y.st.daysToEnd);
  const ending = !endAll.length ? "" : `
<section class="card"><h2>عقود تنتهي خلال 60 يومًا</h2>
  ${more(endAll.map((x) => `<div class="row"><span><b>${esc(x.t.name || "—")}</b><br><span class="muted">${esc(place(x))}</span></span><span style="text-align:end">${arDate(x.st.endDate)}<br><span class="muted">${x.st.daysToEnd === 0 ? "اليوم" : `بعد ${daysAr(x.st.daysToEnd)}`}</span></span></div>`), 3, "بقية العقود")}
</section>`;

  const byProp = !many ? "" : `
<section class="card"><h2>كل عقار على حدة</h2>
  ${more(rows.map((r) => `<div class="row"><span><b>${esc(r.p.name)}</b><br><span class="muted">${r.units - r.vacant} من ${r.units} مؤجّرة · محصّل ${sar(r.F.fin.collected)}${r.due > 0 ? ` · متأخر ${sar(r2(r.due))}` : ""}</span></span><b class="${r.F.fin.net < 0 ? "red" : "grn"}">${R(r.F.fin.net)}</b></div>`), 6, "بقية العقارات")}
  <div class="muted" style="margin-top:8px">الرقم أمام كل عقار هو صافيه.</div>
</section>`;

  const pays = rows.flatMap((r) => visiblePayments(r.s.payments as any[]).map((x: any) => ({ x, p: r.p }))).sort((m, n) => String(n.x.paid_on).localeCompare(String(m.x.paid_on)));
  const payCard = `
<section class="card"><h2>الدفعات المستلمة${pays.length ? ` (${pays.length})` : ""}</h2>
  ${pays.length ? more(pays.map(({ x, p }) => `<div class="row"><span><b>${esc(x.tenant_name || "—")}</b><br><span class="muted">${x.unit ? `${esc(unitTitle(unitLabel(p.property_type), x.unit, "plain"))} · ` : ""}${many ? `${esc(p.name)} · ` : ""}${arDate(x.paid_on)}${x.received_by === "owner" ? " · استلمتها أنت" : ""}</span></span><b>${R(Number(x.amount) || 0)}</b></div>`), 5, "بقية الدفعات") : `<div class="muted">لا دفعات في هذه الفترة.</div>`}
</section>`;

  const exps = rows.flatMap((r) => r.exp.map((e: any) => ({ e, p: r.p }))).sort((m, n) => String(n.e.spent_on).localeCompare(String(m.e.spent_on)));
  const expCard = !exps.length ? "" : `
<section class="card"><h2>المصروفات (${exps.length})</h2>
  ${more(exps.map(({ e, p }) => `<div class="row"><span><b>${esc(catLabel(e.category))}</b><br><span class="muted">${arDate(e.spent_on)}${e.unit ? ` · وحدة ${esc(e.unit)}` : ""}${many ? ` · ${esc(p.name)}` : ""}${e.note ? ` · ${esc(e.note)}` : ""}${e.status === "due" ? " · لم تُدفع للمورّد بعد" : ""}${e.paid_by === "owner" ? " · دفعتها أنت" : ""}</span></span><b>${R(Number(e.amount) || 0)}</b></div>`), 4, "بقية المصروفات")}
</section>`;

  const wa = waNumber(o.billing_phone);
  const ask = `السلام عليكم، بخصوص تقرير ${d.title} عن ${d.period.label}:`;
  const acts = `<nav class="qk noprint" aria-label="إجراءات"><a href="${q(opts.fromYm, opts.toYm, true)}"><span>📄</span><span>التقرير الكامل (طباعة)</span></a>
  ${wa ? `<a href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(ask)}" target="_blank" rel="noopener noreferrer"><span>💬</span><span>واتساب المكتب</span></a>` : ""}</nav>`;
  const custom = `
<section class="card noprint"><details class="more"><summary>اختر فترة أخرى</summary>
  <form method="get" action="${base}"><div class="two"><label class="f">من شهر<input class="fld" type="month" name="from" value="${esc(opts.fromYm)}" max="${now}"></label>
  <label class="f">إلى شهر<input class="fld" type="month" name="to" value="${esc(opts.toYm)}" max="${now}"></label></div>
  <button class="btn b-deep" type="submit" style="width:100%;margin-top:12px">عرض الفترة</button></form></details></section>`;

  const auto = opts.auto ? `<div class="flash f-warn">لا حركة في هذا الشهر بعد، فهذا الشهر الماضي.</div>` : "";
  const foot = `<div class="foot">الصفحة خاصة بك وتتحدّث كل ما فتحتها. لا تشارك رابطها.${o.billing_phone ? `<br>${esc(office)} · <span dir="ltr">${esc(o.billing_phone)}</span>` : ""}</div>`;
  return frame(`تقرير ${d.title}`, topBar(office, d.title, esc(d.subtitle || d.period.label), "صفحة المالك"),
    PAGE_CSS + CSS + auto + hero + chips + account + stats + acts + late + ending + byProp + payCard + expCard + custom + foot, opts.nonce);
}
