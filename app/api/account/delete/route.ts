import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { createClient as createSession } from "@/lib/supabase-server";
import { noStoreFetch } from "@/lib/no-store-fetch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * حذف الحساب نهائيًّا — بطلب صاحبه وحده.
 *
 * يشترطه نظام حماية البيانات الشخصية (حق المحو)، وتشترطه متاجر التطبيقات
 * لأي تطبيق فيه تسجيل. ولأن الحذف لا رجعة فيه، فيه ثلاث حواجز:
 *   1) جلسة صاحب الحساب نفسه (لا مفتاح إداري ولا رابط).
 *   2) كتابة كلمة «حذف» حرفيًّا في الواجهة.
 *   3) رفض الحذف ما دام في المكتب موظفون مرتبطون — تُزال العضويات أولًا،
 *      لئلا يفقد موظف وصوله فجأة بلا علم أحد.
 *
 * الحذف يشمل بيانات المكتب كلها (العقارات، الوحدات، الدفعات، المستندات،
 * الصور) لأن المستأجرين والملّاك أشخاص طبيعيون، وإبقاء بياناتهم بعد رحيل
 * المكتب لا سند له. والدفعات لا تُستثنى: وثيق لا يستلم مالًا فلا التزام
 * محاسبيًّا عليه بحفظها — والنسخة الورقية عند المكتب نفسه (زر التصدير).
 */
export async function POST(req: Request) {
  const session = createSession();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مسجّل دخول" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (body?.confirm !== "حذف") {
    return NextResponse.json({ error: "التأكيد غير صحيح" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "الخدمة غير مهيّأة" }, { status: 500 });
  const db = createAdmin(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });

  const uid = user.id;

  // (1) موظفون مرتبطون؟ لا نحذف حسابًا يعمل عليه آخرون بلا إزالتهم أولًا
  const { count: members } = await db.from("team_members")
    .select("member_id", { count: "exact", head: true }).eq("owner_id", uid);
  if ((members || 0) > 0) {
    return NextResponse.json({
      error: `لديك ${members} موظف مرتبط بحسابك. أزِلهم أولًا من قسم «الموظفون» في الإعدادات، ثم أعد المحاولة.`,
    }, { status: 409 });
  }

  try {
    // (2) صور المعروضات في التخزين — مجلدها باسم معرّف المستخدم
    /* 30 سبتمبر 2026: الصور محفوظة في uid/<معرّف المعروض>/… — list(uid) يُرجع
       المجلدات الفرعية لا الملفات، فكان remove يُمرَّر أسماء مجلدات فلا يُحذف شيء
       وتبقى صور المستأجرين والعقارات بعد «حذف الحساب». نمشي الشجرة كلها. */
    /* v79: صور الصيانة قبل/بعد في دلو مستقل بنفس الشجرة uid/<طلب>/… — نمشي الدلوين */
    /* v106: مستندات وصور ملف المستأجر — نفس الشجرة uid/<مستأجر>/… */
    /* v134: مستندات العقار — نفس الشجرة uid/<عقار>/… */
    for (const bucketName of ["listing-photos", "maintenance-photos", "tenant-files", "property-docs"]) try {
      const bucket = db.storage.from(bucketName);
      const paths: string[] = [];
      const walk = async (dir: string, depth: number): Promise<void> => {
        if (depth > 5) return;                                   // حارس ضد شجرة غير متوقعة
        for (let offset = 0; ; offset += 1000) {
          const { data: entries, error } = await bucket.list(dir, { limit: 1000, offset });
          if (error) throw error;
          for (const f of entries || []) {
            const full = `${dir}/${f.name}`;
            // المجلد في Supabase Storage بلا id ولا metadata
            if (!f.id && !f.metadata) await walk(full, depth + 1);
            else paths.push(full);
          }
          if (!entries || entries.length < 1000) break;
        }
      };
      await walk(uid, 0);
      for (let i = 0; i < paths.length; i += 1000) {
        const { error } = await bucket.remove(paths.slice(i, i + 1000));
        if (error) console.error("account deletion: photo remove failed", bucketName, uid, error.message);
      }
    } catch { /* لا صور، أو الحاوية غير موجودة */ }

    /* (3أ) الجمعيات (v64): دالة واحدة بالترتيب الصحيح — القرارات ← المستندات ← الروابط
       ← المصروفات ← دفعات الجمعيات ← الملاك والملاحظات والموازنات ← الجمعيات ← التدقيق.
       الجداول الإلحاقية تمنع الحذف المباشر، فالدالة (لمفتاح الخدمة وحده) هي الطريق. */
    {
      const { error: pe } = await db.rpc("watheq_purge_office_hoa", { p_office: uid });
      if (pe && !/Could not find|does not exist|schema cache/i.test(pe.message)) throw new Error(`تعذّر حذف بيانات الجمعيات: ${pe.message}`);
    }

    // (3) الجداول التابعة للعقار/الجمعية أولًا (مفاتيحها إلى الأب)، ثم الأب
    const { data: props } = await db.from("properties").select("id").eq("user_id", uid);
    const { data: assocs } = await db.from("associations").select("id").eq("user_id", uid);
    const propIds = (props || []).map((p) => p.id);
    const assocIds = (assocs || []).map((a) => a.id);

    /* v70: بلاغات روابط المستأجرين وروابطهم وسجلها — صريحًا قبل الوحدات (تُحذف بالتسلسل أيضًا) */
    for (const t of ["tenant_files", "property_docs", "tenant_payment_claims", "tenant_requests", "tenant_portal_links", "tenant_portal_audit"]) {
      try { await db.from(t).delete().eq("user_id", uid); } catch { /* جدول غير منشأ */ }
    }
    if (propIds.length) {
      await db.from("tenants").delete().in("property_id", propIds);
      await db.from("property_notes").delete().in("property_id", propIds);
    }
    if (assocIds.length) {
      await db.from("owners").delete().in("association_id", assocIds);
      await db.from("association_notes").delete().in("association_id", assocIds);
    }

    // (4) الجداول المرتبطة بالمستخدم مباشرة
    for (const t of ["payments", "expenses", "invoices", "owner_links", "listings",
                     "seeker_requests", "compliance_items", "association_budgets",
                     "advisor_log", "team_invites", "team_members",
                     /* جداول أُضيفت بعد كتابة الحذف: محادثات الفريق، وسجلّ التصحيحات
                        (فيه أسماء مستأجرين)، وأرشيف المستأجرين السابقين (صريحًا، لا
                        اعتمادًا على الحذف المتسلسل وحده). فواتير الاشتراك تبقى: حفظها واجب. */
                     "office_messages", "ledger_adjustments", "past_tenancies"]) {
      try { await db.from(t).delete().eq("user_id", uid); } catch { /* جدول غير منشأ */ }
    }
    // عضويات هذا المستخدم كموظف عند غيره
    try { await db.from("team_members").delete().eq("member_id", uid); } catch { /* */ }

    /* الجداول الأساسية: فشلها يوقف الحذف قبل حذف حساب الدخول — كانت تُتجاهل
       فيُقال «حُذف» وبيانات العقارات باقية، ولا يبقى حساب يُعاد منه الحذف */
    for (const [t, col, val] of [["properties", "user_id", uid], ["associations", "user_id", uid], ["profiles", "id", uid]] as const) {
      const { error: de } = await db.from(t).delete().eq(col, val);
      if (de && !/does not exist|relation/i.test(de.message)) throw new Error(`تعذّر حذف ${t}: ${de.message}`);
    }

    // (5) حساب الدخول أخيرًا — بعده لا يمكن الرجوع
    const { error: authErr } = await db.auth.admin.deleteUser(uid);
    if (authErr) throw new Error(authErr.message);

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error("account deletion failed", uid, e);
    return NextResponse.json({ error: e?.message || "تعذّر الحذف" }, { status: 500 });
  }
}
