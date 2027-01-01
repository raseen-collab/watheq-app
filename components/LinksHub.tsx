"use client";
/**
 * 🔗 روابط المالك والمستأجرين في مكان واحد (1 يناير 2027 — ملاحظة عبيد: «ميزتان مهمتان غير واضحتين»).
 *
 * كان رابط المستأجر في قائمة ⋯ لكل وحدة ورابط المالك آخر قائمة «المالك»: 7 روابط فقط من نحو
 * 590 وحدة مؤجّرة. هنا: من أُرسل له ومن لا، و«أرسل للتالي» كالتذكير الجماعي.
 * الرابط يُنشأ لحظة الضغط على الإرسال فقط — لا ننشئ روابط لم يطلبها المكتب.
 */
import { useEffect, useState } from "react";
import { friendlyError } from "@/lib/friendlyError";
import { pickMsg } from "@/lib/msg-lang";
import { portalLinkMsg, portalLinkMsgEn } from "@/lib/tenant-messages";
import { unitWordEn } from "@/lib/docEn";
import { openExternal, waLink } from "@/lib/utils";
import { unitInMsg, unitTitle } from "@/lib/domain";

type T = { id: string; name: string; unit: string | null; phone: string | null; unit_type?: string | null; msg_lang?: string | null };
type L = { token: string; seen: boolean };

/** الروابط الفعّالة لمستأجري العقار الحاليين. الرابط يتوقف إن تغيّر المستأجر، فلا يُحسب رابط باسم سابق */
export async function tenantLinksOf(db: any, propertyId: string, tenants: { id: string; name?: string | null }[]): Promise<Record<string, L>> {
  const { data, error } = await db.from("tenant_portal_links").select("tenant_id,tenant_name,token,last_seen_at")
    .eq("property_id", propertyId).is("revoked_at", null).limit(1000);
  if (error) return {};
  const names = new Map(tenants.map((t) => [t.id, String(t.name || "").trim()]));
  const out: Record<string, L> = {};
  for (const x of data || []) if (names.get(x.tenant_id) && names.get(x.tenant_id) === String(x.tenant_name || "").trim()) out[x.tenant_id] = { token: x.token, seen: !!x.last_seen_at };
  return out;
}

export default function LinksHub({ db, demo = false, property, tenants, unitWord, orgName, selfMode = false, canTenants, canSend, onOwner, onTenant, onPreview, onPreviewOwner, onLinks, onClose }: {
  db: any; demo?: boolean; property: { id: string; name: string }; tenants: T[]; unitWord: string; orgName?: string | null; selfMode?: boolean;
  canTenants: boolean; canSend: boolean;
  /** غير معرّف = لا صلاحية لرابط المالك */
  onOwner?: () => void; onTenant: (t: T) => void; onPreview: (t: T) => void; onPreviewOwner?: () => void;
  onLinks?: (m: Record<string, L>) => void; onClose: () => void;
}) {
  const [links, setLinks] = useState<Record<string, L> | null>(demo ? {} : null);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    if (demo || !canTenants) return;
    let live = true;
    void tenantLinksOf(db, property.id, tenants).then((m) => { if (live) setLinks(m); });
    return () => { live = false; }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property.id]);

  const m = links || {};
  const withPhone = tenants.filter((t) => t.phone);
  const next = withPhone.find((t) => !m[t.id] && !opened[t.id]) || null;
  const nSeen = tenants.filter((t) => m[t.id]?.seen).length, nLink = tenants.filter((t) => m[t.id]).length;
  const nn = q.trim();
  const shown = nn ? tenants.filter((t) => `${t.name} ${t.unit || ""} ${t.phone || ""}`.includes(nn)) : tenants;

  async function send(t: T) {
    if (busy) return;
    setBusy(t.id); setErr("");
    const { data, error } = await db.rpc("watheq_tenant_link_get_or_create", { p_tenant: t.id });
    setBusy(null);
    if (error || !data?.token) { setErr(friendlyError(String(error?.message || "تعذّر تجهيز الرابط"))); return; }
    const nm = { ...m, [t.id]: { token: data.token, seen: !!data.last_seen_at } };
    setLinks(nm); onLinks?.(nm); setOpened((o) => ({ ...o, [t.id]: true }));
    const pi = { tenantName: t.name, unitText: unitInMsg(unitWord, t.unit), unitTextEn: unitInMsg(unitWordEn(t.unit_type as any, null), t.unit),
      propertyName: property.name, url: `${window.location.origin}/r/t/${data.token}`, signer: orgName || undefined };
    openExternal(waLink(t.phone || "", pickMsg(t.msg_lang as any, () => portalLinkMsg(pi), () => portalLinkMsgEn(pi))));
  }

  return (
    <div data-wq-modal className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="links-h" className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-5 sm:p-6 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h2 id="links-h" className="font-display font-bold text-deep text-xl">🔗 {selfMode ? "روابط المستأجرين والعائلة" : "روابط المالك والمستأجرين"}</h2>
        <p className="text-sm text-muted mt-1">صفحات تفتح من الواتساب بلا حساب ولا كلمة مرور، وتتحدّث لحالها.</p>

        {onOwner && (
          <div className="mt-4 rounded-2xl bg-paper2 p-4">
            <div className="font-bold text-ink">{selfMode ? "رابط العائلة" : "رابط المالك"}</div>
            <p className="text-[13px] text-muted mt-0.5 leading-relaxed">صفحة على جواله: صافيه، والمتأخرون، والمصروفات، وتقرير كامل للطباعة. بدل ما يسألك كل شهر.</p>
            <button type="button" className="btn btn-gold text-sm w-full justify-center mt-3 min-h-[44px]" onClick={demo ? onPreviewOwner : onOwner}>{demo ? "شوف الصفحة كما يشوفها المالك" : selfMode ? "افتح رابط العائلة" : "افتح رابط المالك"}</button>
          </div>
        )}

        {canTenants && (
          <section className="mt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-bold text-ink">روابط المستأجرين</h3>
              {!demo && links && tenants.length > 0 && <span className="text-[12.5px] text-muted tabular-nums">{nLink} من {tenants.length} لهم رابط · فُتح {nSeen}</span>}
            </div>
            <p className="text-[13px] text-muted mt-0.5 leading-relaxed">كل مستأجر يشوف دفعته القادمة وسنداته، ويبلّغك عن حوالته أو عن عطل. والحوالة تعتمدها بضغطة.</p>
            {demo ? (
              <button type="button" className="btn btn-gold text-sm w-full justify-center mt-3 min-h-[48px]" disabled={!tenants.length} onClick={() => tenants[0] && onPreview(tenants[0])}>شوف الصفحة كما يشوفها المستأجر</button>
            ) : links === null ? <p className="text-sm text-muted mt-3">جارٍ التحميل…</p> : canSend && next ? (
              <button type="button" data-testid="links-next" className="btn btn-wa w-full justify-center min-h-[52px] text-base mt-3" disabled={!!busy} onClick={() => void send(next)}>
                💬 {busy ? "جارٍ التجهيز…" : `أرسل للتالي: ${next.name}`}</button>
            ) : null}
            {err && <div role="alert" className="mt-3 rounded-lg border border-[#F5C6C2] bg-[#FBE9E7] text-[#8f2b26] px-3 py-2 text-sm font-semibold">{err}</div>}
            {tenants.length > 8 && <input className="fld mt-3" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث: اسم، وحدة، جوال" aria-label="ابحث عن مستأجر" />}
            {links && (
              <div className="mt-2 divide-y divide-line">
                {shown.map((t) => (
                  <div key={t.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm truncate">{t.name}</div>
                      <div className="text-xs text-muted">{unitTitle(unitWord, t.unit, "plain")}{demo ? "" : " · "}
                        {!demo && (m[t.id]?.seen ? <b className="text-paid">فُتح</b> : m[t.id] ? "له رابط ولم يُفتح" : t.phone ? "بلا رابط" : "بلا جوال")}</div>
                    </div>
                    {demo ? <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => onPreview(t)}>معاينة</button> : <>
                      {canSend && t.phone && <button type="button" className={`btn text-xs min-h-[40px] ${m[t.id] ? "btn-ghost" : "btn-wa"}`} disabled={!!busy} onClick={() => void send(t)}>{busy === t.id ? "…" : m[t.id] ? "أعد الإرسال" : "إرسال"}</button>}
                      <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => onTenant(t)} aria-label={`خيارات رابط ${t.name}`}>خيارات</button></>}
                  </div>
                ))}
                {!shown.length && <p className="text-center text-muted text-sm py-5">{tenants.length ? "لا نتائج." : "لا مستأجرين في هذا العقار بعد."}</p>}
              </div>
            )}
            {!demo && <p className="text-[12px] text-muted mt-2 leading-relaxed">من له رابط يُضاف رابطه تلقائيًّا في رسالة تذكيره بالسداد.</p>}
          </section>
        )}
        <button type="button" className="btn btn-ghost w-full justify-center mt-4 min-h-[44px]" onClick={onClose}>إغلاق</button>
      </div>
    </div>
  );
}
