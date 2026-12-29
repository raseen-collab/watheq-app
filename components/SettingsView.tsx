"use client";
import { wqConfirm } from "@/lib/confirm";
import PushToggle from "./PushToggle";
import { friendlyError } from "@/lib/friendlyError";
import { useEffect, useState } from "react";
import { subState } from "@/lib/subscription";
import { cleanVatNo, isValidVatNo, PAYMENT_MEANS } from "@/lib/einvoice";
import Link from "next/link";
import { createClient } from "@/lib/supabase-client";
import TeamSection from "@/components/TeamSection";
import ExportData from "@/components/ExportData";
import DeleteAccount from "@/components/DeleteAccount";
import { useRouter } from "next/navigation";
import { ACCOUNT_TYPES, normalizeAccountType } from "@/lib/roles";
import ThemeChoice from "@/components/ThemeChoice";
import InstallApp from "@/components/InstallApp";

const BOT_USERNAME = "watheqapp_bot"; // غيّره لاسم بوتك من BotFather

export default function SettingsView({ profile }: { profile: any }) {
  const supabase = createClient();
  const router = useRouter();
  const initial = JSON.stringify({ ...profile, account_type: normalizeAccountType(profile) });
  const [p, setP] = useState<any>({ ...profile, account_type: normalizeAccountType(profile) });
  /* بعد الاشتراك يُحدِّد نوعُ الحساب أيَّ باقة تسري على أي لوحة، فلا يُغيَّر من هنا (v67) */
  const typeLocked = !!(profile?.plan || profile?.hoa_plan);
  /* الصفحة بطول خمس شاشات وزرّ الحفظ في آخرها: من يغيّر «نوع الحساب»
     في الأعلى يمرّ بالصفحة كلها ليحفظ. الشريط يظهر عند أول تغيير ويبقى
     في متناول اليد. */
  const dirty = JSON.stringify(p) !== initial;
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ t: "ok" | "err"; m: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  /* (28 نوفمبر) الإعدادات صارت تبويبات بدل صفحة بطول تسع شاشات — طلب عبيد «غير منظّمة جدًّا».
     التبويب في رابط الصفحة (#account …) فيُفتح مباشرة ويبقى عند التحديث. */
  type Tab = "account" | "office" | "contracts" | "alerts" | "billing" | "team" | "subscription" | "data";
  const TABS: { k: Tab; l: string }[] = [
    { k: "account", l: "👤 حسابي" }, { k: "office", l: "🏷️ المكتب" }, { k: "contracts", l: "📄 العقود والتحصيل" },
    { k: "alerts", l: "🔔 التنبيهات" }, { k: "billing", l: "🧾 الفوترة والضريبة" }, { k: "team", l: "👥 الفريق" },
    { k: "subscription", l: "💳 الاشتراك" }, { k: "data", l: "🗃️ بياناتي" },
  ];
  const [tab, setTabRaw] = useState<Tab>("account");
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.k === h)) setTabRaw(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTab = (t: Tab) => { setTabRaw(t); setMsg(null); try { history.replaceState(null, "", `#${t}`); } catch { /* */ } };
  const editable = tab === "office" || tab === "contracts" || tab === "alerts" || tab === "billing";
  const [email, setEmail] = useState<string>("");
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email || "")).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function copyCode() {
    navigator.clipboard?.writeText(`/link ${p.telegram_link_code || ""}`);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  async function regen() {
    // بلا وسيط — الدالة تقرأ auth.uid() بنفسها في القاعدة (منع توليد رمز لحساب غير حسابك)
    const { data, error } = await supabase.rpc("regen_link_code");
    if (error) return setMsg({ t: "err", m: friendlyError(error.message) });
    setP({ ...p, telegram_link_code: data });
    setMsg({ t: "ok", m: "أُنشئ رمز جديد — الرمز القديم لم يعد صالحًا." });
  }

  async function unlink() {
    if (!(await wqConfirm("فكّ ربط تليجرام؟ ستتوقف التنبيهات اليومية."))) return;
    const { error } = await supabase.from("profiles")
      .update({ telegram_chat_id: null, telegram_username: null, telegram_linked_at: null }).eq("id", p.id);
    if (error) return setMsg({ t: "err", m: friendlyError(error.message) });
    setP({ ...p, telegram_chat_id: null, telegram_username: null });
    setMsg({ t: "ok", m: "فُكّ الربط." });
    router.refresh();
  }

  async function save() {
    setSaving(true); setMsg(null);
    const patch: Record<string, any> = {
      account_type: p.account_type || null,
      org_name: p.org_name || null,
      billing_name: p.billing_name || null,
      billing_phone: p.billing_phone || null,
      cr_number: p.cr_number || null,
      /* (v95) الرقم الضريبي بلا مسافات وبأرقام لاتينية — يُرفض الخطأ قبل الحفظ أدناه */
      vat_number: cleanVatNo(p.vat_number) || null,
      billing_address: String(p.billing_address || "").trim().slice(0, 200) || null,
      /* (v96) وسيلة الدفع — حقل إلزامي في الفاتورة الضريبية القياسية */
      payment_means: PAYMENT_MEANS[String(p.payment_means || "")] ? p.payment_means : null,
      notify_enabled: p.notify_enabled ?? true,
      notify_days_before: Number(p.notify_days_before) || 5,
      default_calendar: p.default_calendar === "hijri" ? "hijri" : "gregorian",
      due_soon_days: Math.max(1, Math.min(60, Number(p.due_soon_days) || 10)),
      due_imminent_days: Math.max(1, Math.min(60, Number(p.due_imminent_days) || 5)),
      expiring_days: Math.max(1, Math.min(180, Number(p.expiring_days) || 60)),
      /* (v82) بنود إشعار انتهاء العقد — اختيارية */
      notice_admin_fee: Number(p.notice_admin_fee) > 0 ? Number(p.notice_admin_fee) : null,
      notice_daily_rent: Number(p.notice_daily_rent) > 0 ? Number(p.notice_daily_rent) : null,
      notice_daily_article: String(p.notice_daily_article || "").trim().slice(0, 40) || null,
      notice_no_renew_arrears: !!p.notice_no_renew_arrears,
      notice_show_rent: !!p.notice_show_rent,
      /* (v126) أتعاب الإدارة على تعويض التلفيات المخصوم من الضمان — قرار المكتب */
      fee_on_damages: !!p.fee_on_damages,
      /* (v128) «أدير أملاكي بنفسي» — يُرسل فقط إن عرفته القاعدة (قبل v128 لا يوجد المفتاح فلا يُرسل) */
      ...(p.self_managed !== undefined ? { self_managed: p.self_managed === null ? null : !!p.self_managed } : {}),
      /* (v100) هوية المكتب في ترويسة اللوحة */
      brand_logo: p.brand_logo || null,
      brand_header: !!p.brand_header,
      /* (v104) لون المكتب على المستندات — #RRGGBB أو بلا لون (لون وثيق) */
      brand_color: /^#[0-9a-fA-F]{6}$/.test(String(p.brand_color || "")) ? String(p.brand_color).toUpperCase() : null,
    };

    /**
     * عمود ناقص لا يُفشل الحفظ كله.
     *
     * كان «default_calendar» يُرسل ولا عمود له في القاعدة (ترحيله لم
     * يُشغَّل)، فيفشل الحفظ بأكمله — ويضيع تغيير نوع الحساب وبيانات
     * الفوترة معه. الآن: إن اشتكت القاعدة من عمود بعينه، نُسقطه ونعيد
     * المحاولة بالباقي، ثم نخبر المستخدم أي إعداد لم يُحفظ.
     */
    /* رقم ضريبي غير صحيح كان يُطبع في فواتير «ضريبية» (وُجد رقمان كذلك في الإنتاج) */
    if (patch.vat_number && !isValidVatNo(patch.vat_number)) {
      setSaving(false);
      setMsg({ t: "err", m: "الرقم الضريبي غير صحيح — 15 رقمًا يبدأ بـ3 وينتهي بـ3. صحّحه أو اتركه فارغًا." });
      return;
    }
    const skipped: string[] = [];
    let error: any = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      ({ error } = await supabase.from("profiles").update(patch).eq("id", p.id));
      const col = error && /Could not find the '([a-z_]+)' column/i.exec(String(error.message))?.[1];
      if (!col || !(col in patch)) break;
      delete patch[col]; skipped.push(col);
    }
    setSaving(false);
    if (error) { setMsg({ t: "err", m: friendlyError(error.message) }); return; }
    const AR: Record<string, string> = { brand_color: "لون المكتب", brand_logo: "شعار المكتب", brand_header: "إظهار هوية المكتب", default_calendar: "التقويم الافتراضي", billing_address: "عنوان المنشأة", payment_means: "وسيلة الدفع" };
    setMsg(skipped.length
      ? { t: "ok", m: `تم الحفظ — عدا ${skipped.map((c) => AR[c] || c).join("، ")}: يحتاج تحديثًا في قاعدة البيانات، أخبر الدعم.` }
      : { t: "ok", m: "تم الحفظ." });
    router.refresh();
  }

  /* (v100) الشعار يُصغَّر في المتصفح إلى 256px ويُحفظ صورة webp صغيرة (لا رفع ملفات ولا svg) */
  async function pickLogo(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setMsg({ t: "err", m: "الشعار لازم يكون صورة PNG أو JPG أو WEBP." });
    if (file.size > 5 * 1024 * 1024) return setMsg({ t: "err", m: "الصورة أكبر من 5 ميجا — اختر صورة أصغر." });
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
      const k = Math.min(1, 256 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let data = c.toDataURL("image/webp", 0.9);
      if (!data.startsWith("data:image/webp")) data = c.toDataURL("image/png");
      if (data.length > 120000) data = c.toDataURL("image/jpeg", 0.85);
      if (data.length > 120000) return setMsg({ t: "err", m: "تعذّر تصغير الشعار بما يكفي — جرّب صورة أبسط." });
      setP({ ...p, brand_logo: data, brand_header: true });
      setMsg(null);
    } catch {
      setMsg({ t: "err", m: "تعذّرت قراءة الصورة — جرّب صورة أخرى." });
    }
  }

  async function testTelegram() {
    if (!p.telegram_chat_id) return setMsg({ t: "err", m: "أدخل معرّف المحادثة أولًا." });
    setTesting(true); setMsg(null);
    try {
      // بلا جسم طلب — الخادم يقرأ معرّف المحادثة من صفّ المستخدم نفسه
      const res = await fetch("/api/telegram", { method: "POST" });
      const d = await res.json();
      setMsg(d.ok ? { t: "ok", m: "أُرسلت رسالة تجريبية — تحقّق من تليجرام." } : { t: "err", m: d.error || "فشل الإرسال" });
    } catch (e: any) {
      setMsg({ t: "err", m: String(e?.message || e) });
    }
    setTesting(false);
  }

  const sub = subState(profile);
  const planName = profile?.plan === "marketer" ? "باقة المسوّق" : profile?.plan === "basic" ? "باقة المالك" : profile?.plan ? "باقة المكتب" : "";
  const fmtD = (v?: string | null) => { if (!v) return "—"; try { return new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(v)); } catch { return String(v).slice(0, 10); } };
  const left = sub.trial ? sub.trialDaysLeft : sub.subDaysLeft;

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h1 className="font-display font-bold text-deep text-2xl">الإعدادات</h1>
        <Link href="/dashboard" className="btn btn-ghost text-sm">← العودة للّوحة</Link>
      </div>

      {/* شريط التبويبات — يتمرّر أفقيًّا على الجوال */}
      <nav aria-label="أقسام الإعدادات" className="-mx-4 px-4 mb-5 overflow-x-auto">
        <div role="tablist" className="flex gap-1.5 min-w-max sm:min-w-0 sm:flex-wrap">
          {TABS.map((t) => (
            <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)}
              className={`min-h-[44px] px-3.5 rounded-xl text-sm font-semibold border whitespace-nowrap ${tab === t.k ? "bg-deep text-goldSoft border-deep" : "bg-white text-muted border-line hover:text-deep"}`}>
              {t.l}
            </button>
          ))}
        </div>
      </nav>

      {msg && (
        <div role="status" className={`rounded-xl p-3 mb-5 text-sm ${msg.t === "ok"
          ? "bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50]"
          : "bg-[#FBE9E7] border border-[#F5C6C2] text-late"}`}>{msg.m}</div>
      )}

      {tab === "account" && (<>
        <section className="bg-white border border-line rounded-2xl p-6 mb-5">
          <h2 className="font-semibold text-deep text-lg mb-3">👤 حسابي</h2>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">الاسم</div><div className="font-semibold text-deep">{profile?.full_name || "—"}</div></div>
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">البريد (للدخول)</div><div className="font-semibold text-deep break-all" dir="ltr">{email || "—"}</div></div>
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">المكتب</div><div className="font-semibold text-deep">{p.billing_name || p.org_name || "—"}</div></div>
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">جوال التواصل</div><div className="font-semibold text-deep" dir="ltr">{p.billing_phone || "—"}</div></div>
          </div>
          <p className="text-[11px] text-muted mt-3">اسم المكتب والجوال يُعدَّلان من «🧾 الفوترة والضريبة». ولتغيير البريد راسلنا على واتساب.</p>
        </section>
        <ThemeChoice />
      <InstallApp />
        <PasswordSection onMsg={setMsg} />
      </>)}

      {tab === "office" && (<>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-1">👤 نوع الحساب</h2>
        <p className="text-sm text-muted mb-4">يحدّد اللوحة التي تُفتح لك عند الدخول. اختر «الاثنان معًا» لتحصل على لوحتين وتبدّل بينهما، أو «المسوّق العقاري» لصفحة المعروضات والطلبات وحدها.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {ACCOUNT_TYPES.map((a) => (
            <button key={a.value} disabled={typeLocked && a.value !== p.account_type}
              onClick={() => { if (!typeLocked) setP({ ...p, account_type: a.value }); }}
              className={`text-right border-2 rounded-xl p-3.5 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                p.account_type === a.value ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
              <div className="text-xl mb-1.5">{a.icon}</div>
              <div className="font-semibold text-sm text-deep leading-snug">{a.short}</div>
              <div className="text-xs text-muted mt-1 leading-relaxed">{a.desc}</div>
            </button>
          ))}
        </div>
        {typeLocked && (
          <p className="text-xs text-muted bg-paper2 border border-line rounded-lg p-3 mt-3 leading-relaxed">
            🔒 نوع الحساب مرتبط بباقتك — لتغييره (مثلًا إضافة لوحة الجمعيات) راسلنا ونغيّره لك مع الباقة المناسبة.
          </p>
        )}
        {p.account_type === "both" && (
          <p className="text-xs text-[#137a50] bg-[#E6F4EC] border border-[#B7DFC7] rounded-lg p-3 mt-3 leading-relaxed">
            🔀 الحساب المزدوج مفعّل — يظهر مبدّل اللوحتين في الشريط العلوي.
          </p>
        )}
      </section>
      {/* (v128) من يدير؟ — يغيّر لغة اللوحة لا مزاياها */}
      {(p.account_type === "landlord" || p.account_type === "both") && p.self_managed !== undefined && (
      <section className="bg-white border border-line rounded-2xl p-5 mb-5" data-testid="self-managed">
        <h2 className="font-semibold text-deep text-lg mb-1">🏠 من يدير العقارات؟</h2>
        <p className="text-xs text-muted mb-3 leading-relaxed">
          «أدير أملاكي بنفسي» يُخفي ما يخصّ المكاتب: «حسابات المكتب» و«المعروضات» من القائمة، و«على من تُحسب / من دفعها» من المصروف،
          و«أتعاب الإدارة» من العقار الجديد، ويسمّي «تقرير المالك» «تقرير الدخل». المزايا والأرقام نفسها، ويسري على من دعوتهم أيضًا.
        </p>
        <div className="inline-flex flex-wrap border border-line rounded-lg p-0.5 text-sm">
          {([[true, "🏠 أدير أملاكي بنفسي"], [false, "🏢 مكتب يدير لغيره"]] as const).map(([v, l]) => (
            <button key={String(v)} type="button" onClick={() => setP({ ...p, self_managed: v })}
              className={`px-4 py-1.5 rounded-md ${p.self_managed === v ? "bg-deep text-goldSoft" : "text-muted hover:text-deep"}`}>
              {l}
            </button>
          ))}
        </div>
      </section>
      )}
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-1">🏷️ هوية المكتب</h2>
        <p className="text-sm text-muted mb-4">شعار مكتبك ولونه على كل مستند تُصدره: سندات القبض والفواتير وكشوف الحساب وتقارير المالك. بلا شعار يظهر أول حرف من اسم مكتبك. الاسم يُؤخذ من «اسم المنشأة» في بيانات الفوترة.</p>
        <div className="flex items-center gap-4 flex-wrap">
          <div className="w-16 h-16 rounded-xl border border-line bg-paper grid place-items-center overflow-hidden shrink-0">
            {p.brand_logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.brand_logo} alt="شعار المكتب" className="w-full h-full object-contain" />
              : <span className="text-xs text-muted">بلا شعار</span>}
          </div>
          <div className="flex gap-2 flex-wrap">
            <label className="btn btn-ghost text-sm cursor-pointer">
              {p.brand_logo ? "تغيير الشعار" : "رفع الشعار"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {p.brand_logo && (
              <button type="button" className="btn btn-ghost text-sm text-late" onClick={() => setP({ ...p, brand_logo: null })}>حذف الشعار</button>
            )}
          </div>
        </div>
        {/* (v104) لون المكتب */}
        <div className="mt-5">
          <span className="block text-sm font-semibold mb-2">لون المستندات</span>
          <div className="flex items-center gap-2 flex-wrap">
            {[["", "وثيق (الافتراضي)", "#0E3A37"], ["#081B3C", "كحلي", ""], ["#1E3A8A", "أزرق", ""], ["#7A1F2B", "عنابي", ""],
              ["#14532D", "أخضر", ""], ["#3F3F46", "رمادي", ""], ["#7C2D12", "بنّي", ""]].map(([v, l, show]) => {
              const on = (p.brand_color || "").toUpperCase() === v;
              return (
                <button key={v || "def"} type="button" title={l} aria-label={`لون ${l}`} aria-pressed={on}
                  onClick={() => setP({ ...p, brand_color: v || null })}
                  className={`w-11 h-11 rounded-full border-2 ${on ? "border-gold ring-2 ring-gold/40" : "border-line"}`}
                  style={{ background: v || show }} />
              );
            })}
            <label className="flex items-center gap-1.5 text-sm text-muted ms-1 min-h-[44px]">
              لون آخر
              <input type="color" className="w-11 h-11 rounded border border-line bg-white cursor-pointer"
                value={/^#[0-9a-fA-F]{6}$/.test(String(p.brand_color || "")) ? p.brand_color : "#0E3A37"}
                onChange={(e) => setP({ ...p, brand_color: e.target.value.toUpperCase() })} />
            </label>
          </div>
          {/* معاينة الترويسة كما تظهر في المستند */}
          <div className="mt-3 rounded-xl px-4 py-3 flex items-center gap-3" aria-label="معاينة ترويسة المستند"
            style={{ background: /^#[0-9a-fA-F]{6}$/.test(String(p.brand_color || "")) ? p.brand_color : "#0E3A37",
              color: (() => { const c = String(p.brand_color || "#0E3A37"); if (!/^#[0-9a-fA-F]{6}$/.test(c)) return "#fff";
                const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? "#0B211F" : "#fff"; })() }}>
            {p.brand_logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.brand_logo} alt="" className="h-10 max-w-[110px] object-contain bg-white rounded-lg px-1.5 py-1" />
              : <span className="w-10 h-10 rounded-lg grid place-items-center font-bold bg-black/20">
                  {(String(p.billing_name || p.org_name || "و").replace(/^(مكتب|شركة|مؤسسة|وكالة)\s+/, "").trim()[0]) || "و"}
                </span>}
            <span className="font-bold truncate">{String(p.billing_name || p.org_name || "اسم مكتبك").trim()}</span>
            <span className="ms-auto text-xs opacity-80 shrink-0">سند قبض</span>
          </div>
        </div>
        <label className="flex items-center gap-2 mt-4 text-sm">
          <input type="checkbox" checked={!!p.brand_header} onChange={(e) => setP({ ...p, brand_header: e.target.checked })} />
          <span>اعرض اسم مكتبي وشعاره أعلى اللوحة</span>
        </label>
        {p.brand_header && !String(p.billing_name || p.org_name || "").trim() && (
          <span className="block text-xs text-late mt-2">اكتب «اسم المنشأة» في بيانات الفوترة تحت — هو الاسم اللي يظهر.</span>
        )}
      </section>
      </>)}

      {tab === "contracts" && (<>
      {/* (v126) قرار عبيد 10 ديسمبر: «حسب ما يقرر المكتب» */}
      <section className="bg-white border border-line rounded-2xl p-5 mb-5" data-testid="fee-on-damages">
        <h2 className="font-semibold text-deep text-lg mb-1">🛡️ التلفيات المخصومة من الضمان</h2>
        <p className="text-xs text-muted mb-3 leading-relaxed">
          عند الإخلاء يُخصم من الضمان ما يغطي التلفيات ويُسجَّل تعويضًا للمالك في تقريره. هل تُحسب عليه نسبة أتعاب الإدارة كالإيجار؟
          يسري على التسويات من الآن — المسجَّلة قبلًا تبقى على ما قُيّدت به.
        </p>
        <div className="inline-flex border border-line rounded-lg p-0.5 text-sm">
          {([[false, "بلا أتعاب على التلفيات"], [true, "تُحسب عليها الأتعاب"]] as const).map(([v, l]) => (
            <button key={String(v)} type="button" onClick={() => setP({ ...p, fee_on_damages: v })}
              className={`px-4 py-1.5 rounded-md ${!!p.fee_on_damages === v ? "bg-deep text-goldSoft" : "text-muted hover:text-deep"}`}>
              {l}
            </button>
          ))}
        </div>
      </section>
      <section className="bg-white border border-line rounded-2xl p-5 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-1">🗓️ تقويم العقود</h2>
        <p className="text-xs text-muted mb-3 leading-relaxed">
          التقويم الذي تُحسب به أقساط عقودك. المكتب الذي عقوده هجرية يضبطه مرة هنا فترثه
          كل الوحدات الجديدة — والفرق ليس شكليًّا: السنة الهجرية 354 يومًا والميلادية 365،
          فالخطأ يزحف بالاستحقاق 11 يومًا كل سنة.
        </p>
        <div className="inline-flex border border-line rounded-lg p-0.5 text-sm">
          {(["hijri", "gregorian"] as const).map((c) => (
            <button key={c} type="button" onClick={() => setP({ ...p, default_calendar: c })}
              className={`px-4 py-1.5 rounded-md ${(p.default_calendar || "gregorian") === c ? "bg-deep text-goldSoft" : "text-muted hover:text-deep"}`}>
              {c === "hijri" ? "هجري" : "ميلادي"}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted mt-2">
          يمكن تغييره لأي وحدة على حدة من بطاقتها — هذا الافتراضي فقط.
        </p>
      </section>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-3">⏱️ حالات الاستحقاق</h2>
        {/* حدود الحالات — كل مكتب يختار ما يناسب أسلوبه */}
        <div>
          <div className="text-sm font-bold text-deep mb-2">متى يُعدّ الاستحقاق «قريبًا» ومتى يُعدّ المستأجر «متأخرًا»</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-sm font-semibold mb-1"><span className="inline-block w-2.5 h-2.5 rounded-full bg-gold me-1" />«قريب» — قبل الاستحقاق بـ</span>
              <input className="fld" type="number" min={1} max={60} value={p.due_soon_days ?? 10} onChange={(e) => setP({ ...p, due_soon_days: e.target.value })} />
              <span className="block text-[11px] text-muted mt-1">للمتابعة الهادئة.</span>
            </label>
            <label className="block">
              <span className="block text-sm font-semibold mb-1"><span className="inline-block w-2.5 h-2.5 rounded-full bg-[#DC2626] me-1" />«ينتهي قريبًا» — قبل انتهاء العقد بـ</span>
              <input className="fld" type="number" min={1} max={180} value={p.expiring_days ?? 60} onChange={(e) => setP({ ...p, expiring_days: e.target.value })} />
              <span className="block text-[11px] text-muted mt-1">يظهر في فلتر «تجديد». مثلًا 49 يومًا.</span>
            </label>
            <label className="block">
              <span className="block text-sm font-semibold mb-1"><span className="inline-block w-2.5 h-2.5 rounded-full bg-[#D97706] me-1" />«مستحق» — قبل الاستحقاق بـ</span>
              <input className="fld" type="number" min={1} max={60} value={p.due_imminent_days ?? 5} onChange={(e) => setP({ ...p, due_imminent_days: e.target.value })} />
              <span className="block text-[11px] text-muted mt-1">وقت التذكير. يجب أن تكون أقل من «قريب».</span>
            </label>
          </div>
          <div className="text-sm text-muted leading-relaxed mt-3">
            <b className="text-deep">النمط:</b> منتظم ← <span className="text-gold font-semibold">قريب</span> ← <span className="text-[#9A4B00] font-semibold">مستحق</span> ← يستحق اليوم ← <span className="text-late font-semibold">متأخر</span> (من اليوم التالي).
            هذه إعدادات كل عقاراتك، ويمكن لأي عقار تجاوزها من إعداداته الخاصة. وإن أردت مهلة بعد الاستحقاق حدّد «فترة السماح» في إعدادات العقار.
          </div>
        </div>
      </section>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-1">📅 إشعار انتهاء العقد</h2>
        <p className="text-sm text-muted mb-4">بنود اختيارية تُضاف إلى رسالة «إشعار انتهاء العقد» التي تُرسل للمستأجر واتساب. ما تتركه فارغًا لا يظهر في الرسالة.</p>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="block text-sm font-semibold mb-1">رسوم إدارية عند التجديد (ريال)</span>
            <input className="fld" type="number" min={0} value={p.notice_admin_fee ?? ""} onChange={(e) => setP({ ...p, notice_admin_fee: e.target.value })} placeholder="مثال: 500" />
          </label>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">أجرة يومية بعد نهاية العقد (ريال)</span>
            <input className="fld" type="number" min={0} value={p.notice_daily_rent ?? ""} onChange={(e) => setP({ ...p, notice_daily_rent: e.target.value })} placeholder="مثال: 200" />
            <span className="block text-[11px] text-muted mt-1">تُحتسب عن كل يوم تأخير في الإخلاء حتى تسليم المفاتيح.</span>
          </label>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">رقم المادة في العقد <span className="text-muted text-xs font-normal">— اختياري</span></span>
            <input className="fld" dir="ltr" maxLength={40} value={p.notice_daily_article ?? ""} onChange={(e) => setP({ ...p, notice_daily_article: e.target.value })} placeholder="مثال: 12/3" />
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-3 mt-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="w-4 h-4" checked={!!p.notice_no_renew_arrears} onChange={(e) => setP({ ...p, notice_no_renew_arrears: e.target.checked })} />
            <span className="text-sm font-semibold">ذكر أن التجديد لا يتم مع وجود متأخرات</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="w-4 h-4" checked={!!p.notice_show_rent} onChange={(e) => setP({ ...p, notice_show_rent: e.target.checked })} />
            <span className="text-sm font-semibold">ذكر قيمة الإيجار السنوي الحالي عند التجديد</span>
          </label>
        </div>
      </section>
      </>)}

      {tab === "alerts" && (<>
      {/* (v125) إشعارات الجوال/المتصفح — لا يظهر قبل ضبط مفاتيح VAPID */}
      <div className="mb-5"><PushToggle /></div>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
          <h2 className="font-semibold text-deep text-lg">📨 بوت تليجرام</h2>
          {p.telegram_chat_id ? (
            <span className="text-xs font-bold bg-[#E6F4EC] text-[#137a50] border border-[#B7DFC7] rounded-full px-3 py-1">✓ مربوط</span>
          ) : (
            <span className="text-xs font-bold bg-[#FBF1DF] text-[#8a5a11] border border-[#EBD9AA] rounded-full px-3 py-1">غير مربوط</span>
          )}
        </div>
        <p className="text-sm text-muted mb-4">
          ملخّص إداري يومي على تليجرام: المستحقات القريبة، المتأخرات، والعقود المنتهية.
          <b> التنبيهات لك وحدك</b> — رسائل المستأجرين تبقى عبر واتساب منك مباشرة.
        </p>

        {!p.telegram_chat_id ? (
          <div className="bg-paper border border-line rounded-xl p-5 mb-4">
            <div className="font-semibold text-deep mb-3">اربط حسابك في خطوتين</div>

            <div className="flex gap-3 mb-4">
              <span className="w-7 h-7 rounded-lg bg-gold text-white grid place-items-center font-bold text-sm shrink-0">1</span>
              <div className="flex-1">
                <div className="text-sm font-semibold mb-2">افتح البوت واضغط Start</div>
                <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer"
                   className="btn text-sm" style={{ background: "#176E9E", color: "#fff" }}>
                  فتح @{BOT_USERNAME}
                </a>
              </div>
            </div>

            <div className="flex gap-3">
              <span className="w-7 h-7 rounded-lg bg-gold text-white grid place-items-center font-bold text-sm shrink-0">2</span>
              <div className="flex-1">
                <div className="text-sm font-semibold mb-2">أرسل له هذا الأمر</div>
                <div className="flex gap-2 items-center flex-wrap">
                  <code className="bg-deep text-goldSoft px-4 py-2.5 rounded-lg font-mono text-base tracking-wider select-all">
                    /link {p.telegram_link_code || "……"}
                  </code>
                  <button onClick={copyCode} className="btn btn-ghost text-sm">{copied ? "✓ نُسخ" : "نسخ"}</button>
                  <button onClick={regen} className="min-h-[36px] px-1 text-xs text-muted underline hover:text-deep">رمز جديد</button>
                </div>
                <p className="text-xs text-muted mt-2 leading-relaxed">
                  سيردّ عليك البوت بتأكيد الربط فورًا، ثم حدّث هذه الصفحة.
                  {/* البوت يقبل الرمز بأي صيغة — نقولها لأن من يفشل مرة يظن أن الرمز خاطئ */}
                  <br />وإن لم يردّ: أرسل <b className="text-deep">الرمز وحده</b> بلا كلمة /link — كلاهما يعمل.
                  وتأكد أنك في محادثة <b className="text-deep">@Watheqapp_bot</b> لا في مجموعة.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-[#E6F4EC] border border-[#B7DFC7] rounded-xl p-4 mb-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-sm text-[#137a50]">
              <b>حسابك مربوط بتليجرام</b>
              {p.telegram_username ? ` — @${p.telegram_username}` : ""}
              <div className="text-xs mt-1">جرّب في البوت: /summary أو /late</div>
            </div>
            <div className="flex gap-2">
              <button onClick={testTelegram} disabled={testing} className="btn btn-ghost text-sm">{testing ? "..." : "رسالة تجريبية"}</button>
              <button onClick={unlink} className="text-sm text-late underline">فكّ الربط</button>
            </div>
          </div>
        )}


        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-sm font-semibold mb-1">تنبيه تليجرام قبل الاستحقاق بـ</span>
            <select className="fld" value={p.notify_days_before ?? 5}
              onChange={(e) => setP({ ...p, notify_days_before: e.target.value })}>
              {/* «1 أيام» و«14 أيام» خطأ: العربية تفرّق بين المفرد والمثنى و3–10
                  و11 فأكثر. القاعدة مطبَّقة هنا كما في بقية الواجهة. */}
              {[1, 2, 3, 5, 7, 10, 14].map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "يوم واحد" : d === 2 ? "يومين" : d <= 10 ? `${d} أيام` : `${d} يومًا`}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 mt-6">
            <input type="checkbox" className="w-4 h-4" checked={p.notify_enabled ?? true}
              onChange={(e) => setP({ ...p, notify_enabled: e.target.checked })} />
            <span className="text-sm font-semibold">تفعيل الملخّص اليومي</span>
          </label>
        </div>
      </section>
      </>)}

      {tab === "billing" && (<>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-1">🧾 بيانات الفوترة</h2>
        <p className="text-sm text-muted mb-4">تظهر في كشوف الحساب والفواتير التي تُصدرها.</p>
        <div className="space-y-3">
          <label className="block">
            <span className="block text-sm font-semibold mb-1">اسم المنشأة أو المالك</span>
            <input className="fld" value={p.billing_name || ""} placeholder="مكتب اليمامة لإدارة الأملاك — أو اسمك"
              onChange={(e) => setP({ ...p, billing_name: e.target.value })} />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-sm font-semibold mb-1">السجل التجاري <span className="text-muted font-normal text-xs">اختياري</span></span>
              <input className="fld" value={p.cr_number || ""} onChange={(e) => setP({ ...p, cr_number: e.target.value })} />
            </label>
            <label className="block">
              <span className="block text-sm font-semibold mb-1">الرقم الضريبي <span className="text-muted font-normal text-xs">اختياري</span></span>
              <input className="fld" dir="ltr" inputMode="numeric" maxLength={20} value={p.vat_number || ""} placeholder="3xxxxxxxxxxxxx3"
                onChange={(e) => setP({ ...p, vat_number: e.target.value })} />
              {p.vat_number && !isValidVatNo(p.vat_number) && (
                <span className="block text-xs text-late mt-1">الرقم الضريبي 15 رقمًا يبدأ بـ3 وينتهي بـ3 — بهذا الرقم لا تُضاف الضريبة على المستندات.</span>
              )}
            </label>
          </div>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">عنوان المنشأة <span className="text-muted font-normal text-xs">يظهر في المطالبات والفواتير</span></span>
            <input className="fld" value={p.billing_address || ""} maxLength={200} placeholder="المدينة، الحي، الشارع"
              onChange={(e) => setP({ ...p, billing_address: e.target.value })} />
            {p.vat_number && isValidVatNo(p.vat_number) && !String(p.billing_address || "").trim() && (
              <span className="block text-xs text-late mt-1">أضف العنوان — يُطبع في المطالبات والفواتير.</span>
            )}
          </label>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">وسيلة الدفع في الفواتير <span className="text-muted font-normal text-xs">تظهر في المطالبات والفواتير</span></span>
            <select className="fld" value={p.payment_means || ""} onChange={(e) => setP({ ...p, payment_means: e.target.value || null })}>
              <option value="">— لا تُطبع —</option>
              {Object.entries(PAYMENT_MEANS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">جوال التواصل</span>
            <input className="fld" value={p.billing_phone || ""} placeholder="05xxxxxxxx"
              onChange={(e) => setP({ ...p, billing_phone: e.target.value })} />
          </label>
        </div>
      </section>
      </>)}

      {tab === "team" && <div className="mb-6"><TeamSection /></div>}

      {tab === "subscription" && (
        <section className="bg-white border border-line rounded-2xl p-6 mb-5">
          <h2 className="font-semibold text-deep text-lg mb-3">💳 الاشتراك</h2>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">الحالة</div>
              <div className={`font-semibold ${sub.expired ? "text-late" : sub.grace || sub.kind === "paid_soon" ? "text-[#9A4B00]" : "text-[#137a50]"}`}>
                {sub.paid && !sub.grace ? `مشترك — ${planName}` : sub.grace ? `انتهى — مهلة ${sub.graceDaysLeft} أيام` : sub.trial ? "فترة تجربة" : "منتهٍ"}
              </div></div>
            <div className="bg-paper border border-line rounded-xl p-3"><div className="text-xs text-muted mb-1">{sub.trial ? "تنتهي التجربة" : "ينتهي الاشتراك"}</div>
              <div className="font-semibold text-deep">{fmtD(sub.trial ? profile?.trial_ends_at : profile?.subscribed_until)}</div>
              {left !== null && left >= 0 && <div className="text-[11px] text-muted mt-0.5">بقي {left} يومًا</div>}
            </div>
          </div>
          <div className="flex gap-2 flex-wrap mt-4">
            <Link href="/subscribe" className="btn btn-gold text-sm">{sub.paid && !sub.grace ? "التجديد والباقات" : "اشترك الآن"}</Link>
            <a href="https://wa.me/966550165210" target="_blank" rel="noreferrer" className="btn btn-wa text-sm">💬 تواصل معنا</a>
          </div>
          <p className="text-[11px] text-muted mt-3">فاتورة اشتراكك تصلك على واتساب بعد كل تجديد.</p>
        </section>
      )}

      {tab === "data" && (<>
        <div className="mb-6"><ExportData /></div>
        <div className="mb-6 border-2 border-[#F5C6C2] rounded-2xl p-1"><div className="text-xs font-bold text-late px-4 pt-3">⚠️ منطقة خطر</div><DeleteAccount /></div>
      </>)}

      {editable && (
        <button onClick={save} disabled={saving} className="btn btn-gold w-full justify-center">
          {saving ? "..." : "حفظ الإعدادات"}
        </button>
      )}

      {dirty && !saving && (
        <div className="fixed inset-x-0 bottom-0 z-40 bg-deep text-[#EAF1EE] border-t border-goldSoft/30 shadow-2xl"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-xs">لديك تغييرات لم تُحفظ</span>
            <button onClick={save} className="btn btn-gold text-sm px-5">حفظ الإعدادات</button>
          </div>
        </div>
      )}

      <p className="text-center text-xs text-muted mt-5 leading-relaxed">
        للدعم: <a href="mailto:watheqdocs@gmail.com" className="text-gold font-semibold">watheqdocs@gmail.com</a>
        {" · "}تليجرام: <a href="https://t.me/+966550165210" target="_blank" rel="noreferrer" className="text-gold font-semibold"><bdi dir="ltr">+966550165210</bdi></a>
      </p>
    </div>
  );
}

/* (28 نوفمبر) تغيير كلمة المرور من داخل الحساب — كان متاحًا فقط عبر «نسيت كلمة المرور» ورابط البريد */
export function PasswordSection({ onMsg }: { onMsg: (m: { t: "ok" | "err"; m: string } | null) => void }) {
  const supabase = createClient();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const err = a && a.length < 8 ? "8 أحرف على الأقل." : b && a !== b ? "التأكيد لا يطابق كلمة المرور." : "";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!a || err) return;
    setBusy(true); onMsg(null);
    const { error } = await supabase.auth.updateUser({ password: a });
    setBusy(false);
    if (error) {
      const m = String(error.message || "");
      onMsg({ t: "err", m: /different from the old|same.*password/i.test(m) ? "كلمة المرور الجديدة لازم تختلف عن الحالية."
        : /reauthenticat|recent login|session/i.test(m) ? "لأمان حسابك: سجّل خروج وادخل من جديد، ثم غيّر كلمة المرور خلال دقائق."
        : /weak|should be at least|characters/i.test(m) ? "كلمة المرور ضعيفة — استعمل 8 أحرف على الأقل فيها أرقام وحروف."
        : friendlyError(m) });
      return;
    }
    setA(""); setB("");
    onMsg({ t: "ok", m: "تم تغيير كلمة المرور ✓ — استعملها في دخولك القادم." });
  }
  return (
    <section className="bg-white border border-line rounded-2xl p-6 mb-5">
      <h2 className="font-semibold text-deep text-lg mb-1">🔒 تغيير كلمة المرور</h2>
      <p className="text-sm text-muted mb-4">إن كنت تدخل بحساب قوقل فقط، تقدر تضيف كلمة مرور هنا وتدخل بالطريقتين.</p>
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="block text-sm font-semibold mb-1">كلمة المرور الجديدة</span>
          <div className="relative">
            <input className="fld !pr-16" type={show ? "text" : "password"} autoComplete="new-password" dir="ltr" value={a} onChange={(e) => setA(e.target.value)} />
            <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 px-3 text-xs text-muted hover:text-deep min-w-[44px]" aria-label={show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}>{show ? "إخفاء" : "إظهار"}</button>
          </div>
        </label>
        <label className="block">
          <span className="block text-sm font-semibold mb-1">تأكيدها</span>
          <input className="fld" type={show ? "text" : "password"} autoComplete="new-password" dir="ltr" value={b} onChange={(e) => setB(e.target.value)} />
        </label>
        {err && <p className="text-xs text-late">{err}</p>}
        <button type="submit" disabled={busy || !a || !b || !!err} className="btn btn-gold text-sm disabled:opacity-50">{busy ? "..." : "تغيير كلمة المرور"}</button>
      </form>
    </section>
  );
}


/* (28 نوفمبر) حساب الموظف: لا يرى إعدادات المكتب، لكن يغيّر كلمة مروره بنفسه */
export function StaffAccount() {
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ t: "ok" | "err"; m: string } | null>(null);
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email || "")).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <section className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h2 className="font-semibold text-deep text-lg mb-2">👤 حسابي</h2>
        <div className="text-xs text-muted mb-1">البريد (للدخول)</div>
        <div className="font-semibold text-deep break-all" dir="ltr">{email || "—"}</div>
      </section>
      {msg && <div role="status" className={`rounded-xl p-3 mb-5 text-sm ${msg.t === "ok" ? "bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50]" : "bg-[#FBE9E7] border border-[#F5C6C2] text-late"}`}>{msg.m}</div>}
      <PasswordSection onMsg={setMsg} />
    </>
  );
}
