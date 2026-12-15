"use client";
import { friendlyError } from "@/lib/friendlyError";
import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/track";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-client";
import { ACCOUNT_TYPES, homePath, type AccountType } from "@/lib/roles";

/**
 * تحويل «تسجيل مكتمل» لبكسل إعلانات X — الحدث tw-rearl-rfa0m (نوعه Lead).
 *
 * موضعه مقصود: لا يُطلق عند فتح /onboarding بل بعد نجاح حفظ نوع الحساب
 * فعلًا، وإلا احتُسب كل زائر تحويلًا وفسد الرقم كله. ولا يُطلق في مسار
 * رمز الدعوة: الموظف المنضم لمكتب قائم ليس عميلًا جديدًا.
 *
 * ومهلة الـ250ms قبل التنقّل الصلب ليست زينة: window.location.assign
 * يُلغي الطلبات الجارية، وطلب البكسل يُرسل بعد نداء twq بلحظة، فبدونها
 * تضيع أغلب التحويلات صامتة.
 *
 * وكل خطأ هنا يُبتلع: القياس لا يجوز أن يمنع مستخدمًا من دخول لوحته.
 */
function trackSignUp(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    try {
      const twq = (window as unknown as { twq?: (...args: unknown[]) => void }).twq;
      if (typeof twq !== "function") { finish(); return; }
      twq("event", "tw-rearl-rfa0m", {});
    } catch { /* تجاهل */ }
    setTimeout(finish, 250);
  });
}

export default function OnboardingPage() {
  const router = useRouter();
  const [type, setType] = useState<AccountType | null>(null);
  const [orgName, setOrgName] = useState("");
  const [phone, setPhone] = useState("");
  const [inviteMode, setInviteMode] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);

  /**
   * مسار الموظف: رمز الدعوة بدل اختيار نوع حساب — الدالة المعرَّفة
   * أمنيًّا في القاعدة تتحقق وتُنشئ العضوية وتحرق الرمز ذرّيًّا،
   * ثم تنقّل صلب للوحة (نفس درس router.push أعلاه).
   */
  async function joinByCode() {
    const supabase = createClient();
    const code = inviteCode.trim().toUpperCase();
    if (code.length < 6) { setInviteMsg("أدخل الرمز كما وصلك — 8 أحرف وأرقام."); return; }
    setSaving(true); setInviteMsg(null);
    const { data, error } = await supabase.rpc("watheq_redeem_invite", { invite_code: code });
    setSaving(false);
    if (error) { setInviteMsg("تعذّر الاتصال — حاول مرة أخرى."); return; }
    if (data === "self") { setInviteMsg("هذا رمز حسابك أنت — الرمز يُرسل لمن تدعوه لا لصاحب الحساب."); return; }
    if (data !== "ok") { setInviteMsg("رمز غير صالح: إمّا خاطئ أو استُخدم أو انتهت مدته. اطلب رمزًا جديدًا ممن دعاك."); return; }
    window.location.assign("/dashboard");
  }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** (v128) من يدير؟ — يغيّر لغة اللوحة لا مزاياها، ويُعدَّل من الإعدادات */
  const [selfManaged, setSelfManaged] = useState<boolean | null>(null);
  const asksWho = type === "landlord" || type === "both";

  /* (14 ديسمبر 2026) وصل شاشة نوع الحساب — الفرق بينها وبين «أكملها» في نبض المنصة
     هو من سجّل ثم وقف هنا. ثلاثة من آخر سبعة مسجّلين وقفوا في هذه الشاشة. */
  useEffect(() => { track("onboard_view"); }, []);

  /* على الجوال البطاقات الأربع أطول من الشاشة، فكان النموذج يظهر تحتها خارج النظر
     بعد الاختيار ولا يتغيّر شيء أمام العين — ننزل إليه. */
  const formRef = useRef<HTMLDivElement>(null);
  function pick(v: AccountType) {
    setType(v);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }

  /**
   * تطبيع رقم الجوال قبل التحقق: كثيرون يكتبونه بالأرقام العربية (05…)
   * أو بمسافات وشرطات أو بصيغة +966. كلها تُقبل وتُخزَّن بصيغة واحدة
   * 05xxxxxxxx حتى تعمل روابط واتساب (waNumber) وتظهر موحّدة في الفواتير.
   */
  function normalizeSaPhone(raw: string): string {
    const latin = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
                     .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
    let d = latin.replace(/\D/g, "");
    if (d.startsWith("966")) d = "0" + d.slice(3);
    else if (d.length === 9 && d.startsWith("5")) d = "0" + d;
    return d;
  }
  const phoneClean = normalizeSaPhone(phone);
  const phoneOk = /^05\d{8}$/.test(phoneClean);
  const missing = !type ? "اختر نوع حسابك أولًا" : !phoneOk ? "بقي رقم جوالك (يبدأ بـ 05)" : "";

  async function save() {
    if (!type || !phoneOk) return;
    setSaving(true); setError(null);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    /**
     * select() بعد upsert مقصود: يجبر القاعدة على إرجاع الصف المكتوب فعلًا.
     * بدونه قد ينجح الطلب شكليًّا دون أن يُحفظ شيء (سياسة RLS مثلًا)،
     * فيعود المستخدم إلى هذه الصفحة نفسها في حلقة لا تنتهي بلا رسالة خطأ.
     */
    /**
     * update لا upsert — وهذا سبب عطل «permission denied» الذي أوقف كل تسجيل
     * جديد لأسابيع: upsert يولّد `ON CONFLICT DO UPDATE SET id = excluded.id`،
     * فيطلب صلاحية تعديل عمود المعرّف — وهي صلاحية لا يملكها المستخدم ولا
     * يجوز أن يملكها. وصف المستخدم مُنشأ أصلًا لحظة التسجيل، فالتحديث يكفي.
     */
    const patch: Record<string, any> = {
      account_type: type,
      org_name: orgName || null,
      billing_phone: phoneClean,
      // اسم الفوترة يُملأ من اسم المنشأة إن كان فارغًا — يظهر في الفواتير وكشوف الحساب
      ...(orgName ? { billing_name: orgName } : {}),
      ...(asksWho && selfManaged !== null ? { self_managed: selfManaged } : {}),
    };

    let { data: saved, error } = await supabase
      .from("profiles").update(patch).eq("id", user.id)
      .select("account_type").maybeSingle();
    /* شبكة أمان: قاعدة قبل v128 لا تعرف العمود — لا يتوقف التسجيل بسبب تفضيل عرض */
    if (error && /self_managed/.test(String(error.message))) {
      delete patch.self_managed;
      ({ data: saved, error } = await supabase.from("profiles").update(patch).eq("id", user.id).select("account_type").maybeSingle());
    }

    // شبكة أمان: لو لم يوجد الصف أصلًا (حساب قديم قبل مُشغِّل الإنشاء) نُنشئه
    if (!error && !saved?.account_type) {
      const ins = await supabase.from("profiles")
        .insert({ id: user.id, ...patch }).select("account_type").maybeSingle();
      saved = ins.data; error = ins.error;
    }

    if (error) { console.error("Watheq onboarding error:", error); setError(friendlyError(error)); setSaving(false); return; }
    if (!saved?.account_type) {
      setError("لم يُحفظ نوع الحساب. حدّث الصفحة وحاول مرة أخرى، وإن تكرر راسلنا على watheqdocs@gmail.com");
      setSaving(false);
      return;
    }

    /**
     * تنقّل صلب بدل router.push + router.refresh — الاثنان يتسابقان،
     * وذاكرة موجّه App Router قد تُعيد نسخة اللوحة المخزّنة من قبل الحفظ
     * (وهي حينها إعادة توجيه إلى /onboarding) فتبدو الصفحة عالقة.
     */
    // تحويل مؤكَّد: الحساب صار له نوع محفوظ في القاعدة، فالتسجيل اكتمل
    track("onboard_done");
    await trackSignUp();

    window.location.assign(homePath(type));   // المسوّق يفتح على المعروضات مباشرة
  }

  const placeholder =
    type === "hoa_manager" ? "جمعية ملاك عمارة النرجس"
    : type === "landlord" ? (selfManaged ? "اسمك أو اسم العائلة — مثال: أملاك آل سعد" : "مكتب اليمامة — أو اسمك إن كنت تدير بنفسك")
    : type === "marketer" ? "أبو خالد للتسويق العقاري"
    : "اسم منشأتك أو اسمك";

  return (
    <div className="min-h-screen bg-paper p-4 py-10">
      <div className="w-full max-w-4xl mx-auto">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-deep grid place-items-center text-goldSoft font-bold font-display text-xl mx-auto mb-4">و</div>
          <h1 className="font-display text-2xl font-bold text-deep">أهلًا بك في وثيق 🌿</h1>
          <p className="text-muted mt-2">اختر نوع حسابك — ستُهيَّأ لوحة التحكم لتناسبك تمامًا.</p>
          <div className="inline-block mt-3 text-sm bg-[#E6F4EC] text-[#137a50] border border-[#B7DFC7] rounded-full px-4 py-1.5 font-semibold">
            🎁 تجربة مجانية 30 يومًا — كل المزايا، بلا بطاقة
          </div>
        </div>

        {/* موظف مدعو؟ مساره أقصر من مسار المالك كله */}
        <div className="text-center mb-6">
          <button className="text-sm text-gold font-semibold underline underline-offset-4"
            onClick={() => setInviteMode(!inviteMode)}>
            {inviteMode ? "← رجوع لاختيار نوع الحساب" : "مدعو من حساب آخر (موظف أو فرد من العائلة)؟ عندي رمز دعوة"}
          </button>
        </div>

        {inviteMode ? (
          <div className="max-w-md mx-auto bg-white border border-line rounded-2xl p-6">
            <h2 className="font-display font-bold text-deep mb-1">الانضمام لحساب مشترك</h2>
            <p className="text-sm text-muted mb-4">أدخل الرمز الذي وصلك من صاحب الحساب — تدخل لوحته مباشرة بالدور الذي حدّده لك.</p>
            <input className="fld font-mono tracking-widest text-center" dir="ltr" maxLength={8}
              value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="XXXXXXXX" />
            {inviteMsg && <p className="text-sm text-late mt-2">{inviteMsg}</p>}
            <button className="btn btn-gold w-full justify-center mt-4" onClick={joinByCode} disabled={saving}>
              {saving ? "..." : "انضمام"}
            </button>
          </div>
        ) : (<>

        {/* أربعة أنواع (المسوّق العقاري أُضيف 2 نوفمبر 2026): عمودان على الأجهزة
            المتوسطة وأربعة على الكبيرة — ثلاثة كانت تترك بطاقة وحيدة في سطر */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {ACCOUNT_TYPES.map((a) => (
            <button key={a.value} onClick={() => pick(a.value)} aria-pressed={type === a.value}
              className={`text-right bg-white border-2 rounded-2xl p-5 transition-all flex flex-col ${
                type === a.value ? "border-gold shadow-lg scale-[1.02]" : "border-line hover:border-goldSoft"}`}>
              <div className="text-3xl mb-3">{a.icon}</div>
              <div className="font-display font-bold text-deep">{a.label}</div>
              <div className="text-sm text-muted mb-3">{a.desc}</div>
              {/* على الجوال تكفي السطر الوصفي — النقاط كانت تجعل البطاقات الأربع شاشتين */}
              <ul className="space-y-1.5 mt-auto max-sm:hidden">
                {a.points.map((p) => (
                  <li key={p} className="flex gap-2 text-xs text-[#33413d] leading-relaxed">
                    <span className="text-paid font-bold shrink-0">✓</span> {p}
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>

        {type && (
          <div ref={formRef} className="mt-6 bg-white border border-line rounded-2xl p-5 max-w-xl mx-auto scroll-mt-4">
            {asksWho && (
              <fieldset className="mb-4">
                <legend className="block text-sm font-semibold mb-2">من يدير العقارات؟</legend>
                <div className="grid sm:grid-cols-2 gap-2">
                  {([[true, "🏠 أدير أملاكي بنفسي", "أملاكي أو أملاك عائلتي — بلا مكتب وسيط"], [false, "🏢 مكتب يدير أملاك غيره", "ملاك وأتعاب إدارة وتقارير لهم"]] as const).map(([v, t, h]) => (
                    <label key={String(v)} className={`cursor-pointer rounded-xl border-2 p-3 text-sm ${selfManaged === v ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                      <input type="radio" name="who" className="sr-only" checked={selfManaged === v} onChange={() => setSelfManaged(v)} />
                      <span className="block font-semibold text-deep">{t}</span>
                      <span className="block text-xs text-muted mt-0.5">{h}</span>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-muted mt-1.5">يغيّر كلمات اللوحة فقط — المزايا نفسها، وتغيّره متى شئت من الإعدادات.</p>
              </fieldset>
            )}
            <label className="block text-sm font-semibold mb-2">
              {type === "landlord" ? (selfManaged ? "اسمك" : "اسم المكتب أو اسمك") : "اسم المنشأة أو الجهة"} <span className="text-muted font-normal">— اختياري، يظهر في الخطابات</span>
            </label>
            <input className="fld" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder={placeholder} />

            {/* جوال التواصل — مطلوب.
                السبب: كان لدينا حسابات لا نملك أي وسيلة للوصول إليها حين تتعثّر،
                فتنتهي تجربتها بصمت. حقل واحد هنا يحلّ ذلك، ومكانه هذه الشاشة
                لا نموذج التسجيل لأن الداخلين بحساب قوقل لا يمرّون بذلك النموذج. */}
            <label className="block text-sm font-semibold mb-2 mt-4">جوال التواصل</label>
            <input
              className="fld"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="05xxxxxxxx"
              aria-invalid={phone.length > 0 && !phoneOk}
              required
            />
            <p className="text-xs text-muted mt-1.5">
              {phone.length > 0 && !phoneOk
                ? <span className="text-late font-semibold">أدخل رقمًا سعوديًا يبدأ بـ 05 (عشرة أرقام).</span>
                : "نستخدمه للتواصل معك بخصوص حسابك فقط — ولن يظهر لأي مستخدم آخر."}
            </p>
            {type === "both" && (
              <p className="text-xs text-muted mt-3 bg-paper border border-line rounded-lg p-3 leading-relaxed">
                🔀 بالحساب المزدوج ستحصل على <b>لوحتين منفصلتين</b>، وتبدّل بينهما من الشريط العلوي في أي وقت.
              </p>
            )}
          </div>
        )}

        {error && <div className="mt-4 max-w-xl mx-auto text-sm text-late bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-3">{error}</div>}

        <div className="max-w-xl mx-auto">
          <button onClick={save} disabled={!type || !phoneOk || saving}
            className="btn btn-gold w-full justify-center mt-6 disabled:opacity-40">
            {saving ? "جارٍ التجهيز…" : "ابدأ الآن ←"}
          </button>
          {/* الزر المعطّل وحده لا يقول لماذا — يقف المستخدم أمامه */}
          {missing && !saving && <p className="text-center text-sm text-goldInk font-semibold mt-2" role="status">{missing}</p>}
          <p className="text-center text-xs text-muted mt-4">يمكنك تغيير نوع حسابك ورقم جوالك لاحقًا من الإعدادات.</p>
        </div>
        </>)}
      </div>
    </div>
  );
}
