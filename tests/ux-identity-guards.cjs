// وثيق — تجربة مستخدم لحراس التعديل على /demo بعرض 390px (23 ديسمبر 2026)
// تشغيل بعد next build و next start -p 3000:  node tests/ux-identity-guards.cjs  (الصور في /tmp/ux)
const { chromium } = require("playwright");
const SHOT = "/tmp/ux/"; require("fs").mkdirSync(SHOT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on("pageerror", e => errs.push(e.message));
  const log = (...a) => console.log(...a);
  const vis = () => p.evaluate(() => document.body.innerText);
  const clickText = async (src, scope) => {
    const ok = await p.evaluate(([src, scope]) => { const r = new RegExp(src);
      const root = scope ? document.querySelector(scope) : document;
      const el = [...(root || document).querySelectorAll("button,[role=menuitem],[role=button]")].reverse().find(b => r.test(b.innerText) && b.offsetParent !== null);
      if (el) { el.click(); return true; } return false; }, [src, scope || null]);
    if (!ok) throw new Error("no button " + src); await p.waitForTimeout(700);
  };
  const open = async () => {
    await p.goto("http://localhost:3000/demo", { waitUntil: "networkidle" });
    await p.waitForSelector("text=💰 تسجيل دفعة", { timeout: 20000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => { const el = [...document.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "إنهاء الدليل"); el && el.click(); });
    await p.waitForTimeout(2500);
  };
  const editTenant = async (name) => {
    const card = p.locator(`text=${name}`).first(); await card.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
    const cb = await card.boundingBox(); const dots = p.locator("button", { hasText: /^⋯$/ });
    let btn = null;
    for (let i = 0; i < await dots.count(); i++) { const bb = await dots.nth(i).boundingBox(); if (bb && bb.y > cb.y && bb.y < cb.y + 260) { btn = dots.nth(i); break; } }
    /* القائمة تُغلق مع أي تمرير (ملاحظة F9 في التقييم العاشر): نعيد الفتح حتى 3 مرات */
    for (let k = 0; k < 3; k++) { await btn.click(); await p.waitForTimeout(900); try { await clickText("العقد \\("); break; } catch (e) { if (k === 2) throw e; } }
    await clickText("^تعديل البيانات$");
    await p.waitForSelector("text=اسم المستأجر", { timeout: 5000 });
  };
  const fieldByLabel = (re) => p.locator("label, div").filter({ hasText: re }).locator("input").first();
  const save = async () => { await clickText("^حفظ$"); await p.waitForTimeout(900); };
  const dialogText = () => p.evaluate(() => { const d = [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].pop(); return d ? d.innerText : null; });

  /* 1) شخص آخر → «مستأجر جديد — لا تحفظ» */
  await open(); await editTenant("عبدالله العتيبي");
  const nameIn = p.locator("input").nth(0);
  await fieldByLabel(/^اسم المستأجر/).fill("لقمان محمد");
  await save(); await p.screenshot({ path: SHOT + "a1-dialog.png" });
  log("A1 dialog:", (await dialogText() || "—").replace(/\n+/g, " | "));
  await clickText("مستأجر جديد — أنهِ"); await p.waitForTimeout(800); await p.screenshot({ path: SHOT + "a2-after-new.png" });
  const t1 = await vis(); log("A2 edit form closed:", !/اسم المستأجر \*/.test(t1), "| move-out opened:", /إخلاء/.test((await dialogText()) || ""), "| name unchanged:", t1.includes("عبدالله العتيبي"));
  log("A2 dialog head:", ((await dialogText()) || "—").slice(0, 160).replace(/\n+/g, " | "));

  /* 2) نفس الحالة → «نفس الشخص» يحفظ */
  await open(); await editTenant("عبدالله العتيبي");
  await fieldByLabel(/^اسم المستأجر/).fill("لقمان محمد");
  await save(); await clickText("نفس الشخص"); await p.waitForTimeout(1200);
  const t2 = await vis(); log("B saved as لقمان:", t2.includes("لقمان محمد"), "| العتيبي gone:", !t2.includes("عبدالله العتيبي"));
  await p.screenshot({ path: SHOT + "b-saved.png" });

  /* 3) تصحيح إملاء: لا سؤال */
  await open(); await editTenant("عبدالله العتيبي");
  await fieldByLabel(/^اسم المستأجر/).fill("عبد الله العتيبى");
  await save(); const d3 = await dialogText();
  log("C spelling fix — dialog:", d3 ? d3.slice(0, 80) : "none", "| saved:", (await vis()).includes("عبد الله العتيبى"));

  /* 4) العدّاد على وحدة مؤجّرة: الأثر بالريال */
  await open(); await editTenant("عبدالله العتيبي");
  const pp = fieldByLabel(/مسدَّد حتى/);
  log("D counter before:", await pp.inputValue().catch(() => "?"));
  const sel = p.locator("select").filter({ has: p.locator("option", { hasText: "لم يدفع أي دفعة" }) }).first();
  log("D counter select found:", await sel.count());
  const v = Number(await sel.inputValue()); log("D counter value:", v); await sel.selectOption(String(Math.max(0, v - 2)));
  await save(); await p.screenshot({ path: SHOT + "d-counter.png" });
  log("D dialog:", (await dialogText() || "—").replace(/\n+/g, " | "));
  await clickText("^(إلغاء|رجوع|تراجع)$").catch(() => log("D no cancel button"));

  /* 5) رقم الوحدة */
  await open(); await editTenant("عبدالله العتيبي");
  await fieldByLabel(/^رقم (الشقة|شقة|الوحدة)/).fill("199").catch(async () => { log("E unit field by label failed"); });
  await save(); await p.screenshot({ path: SHOT + "e-unit.png" });
  log("E dialog:", (await dialogText() || "—").replace(/\n+/g, " | "));

  /* 6) «شقة 107» ← «107» لا يسأل */
  await open(); await editTenant("ناصر الحربي");
  await fieldByLabel(/^رقم (الشقة|شقة|الوحدة)/).fill("شقة 104");
  await save(); const d6 = await dialogText(); log("F same unit spelled differently — dialog:", d6 ? d6.slice(0, 60) : "none");
  /* 7) مستأجر لم يدفع وعليه متأخرات: يُسأل أيضًا (التقييم العاشر F1) */
  await open(); await editTenant("نايف العتيبي");
  await fieldByLabel(/^اسم المستأجر/).fill("خالد السبيعي");
  await save(); const d7 = await dialogText(); log("G unpaid arrears rename — dialog:", d7 ? d7.slice(0, 200).replace(/\n+/g, " | ") : "NONE ✗");
  /* 8) التقييم العاشر: نافذة الدفعة وقائمة ⋯ وزر 💬 */
  await open();
  const card8 = p.locator("text=عبدالله العتيبي").first(); await card8.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  const cb8 = await card8.boundingBox();
  const wa = await p.evaluate((y) => [...document.querySelectorAll('a[aria-label="إرسال تذكير واتساب"]')].some(a => { const r = a.getBoundingClientRect(); return r.width > 0 && r.top > y && r.top < y + 300; }), cb8.y);
  log("H 💬 visible on late mobile card:", wa);
  const dots8 = p.locator("button", { hasText: /^⋯$/ }); let b8 = null;
  for (let i = 0; i < await dots8.count(); i++) { const bb = await dots8.nth(i).boundingBox(); if (bb && bb.y > cb8.y && bb.y < cb8.y + 300) { b8 = dots8.nth(i); break; } }
  await b8.click(); await p.waitForTimeout(900);
  const first = await p.evaluate(() => { const m = document.querySelector('[role=menu]'); const b = m && m.querySelector("button"); return b ? [b.innerText.trim(), document.activeElement === b] : null; });
  log("I menu first item / focused:", JSON.stringify(first));
  await p.keyboard.press("ArrowDown"); const second = await p.evaluate(() => document.activeElement && document.activeElement.innerText.trim().slice(0, 30));
  log("I ArrowDown →", second);
  await p.mouse.wheel(0, 40); await p.waitForTimeout(400);
  log("J menu still open after small scroll:", await p.evaluate(() => !!document.querySelector('[role=menu]')));
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  { const pb = p.locator("button", { hasText: "تسجيل دفعة" }); const c2 = await card8.boundingBox();
    for (let i = 0; i < await pb.count(); i++) { const bb = await pb.nth(i).boundingBox(); if (bb && bb.y > c2.y && bb.y < c2.y + 300) { await pb.nth(i).click(); break; } } }
  await p.waitForTimeout(900);
  log("K paying:", ((await dialogText()) || "").split("\n").slice(0, 2).join(" | "));
  const amt = p.locator('[role=dialog] input[type=number], [role=dialog] input[inputmode=decimal]').first();
  await amt.fill("");
  const foot = await p.evaluate(() => { const b = document.querySelector("[data-pay-submit]"); const r = b.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, disabled: b.disabled }; });
  log("K submit button in viewport:", JSON.stringify(foot), "| empty hint:", (await dialogText()).includes("اكتب المبلغ المستلم"));
  await p.screenshot({ path: SHOT + "k-pay.png" });
  await amt.fill("500000"); await amt.press("Enter"); await p.waitForTimeout(500);
  log("L Enter + 500000 →", ((await dialogText()) || "").match(/[^\n]*زِدت صفرًا[^\n]*/)?.[0] || "NO ZERO WARNING");
  await p.screenshot({ path: SHOT + "l-zero.png" });
  await clickText("^(مراجعة المبلغ|لا، سأراجع)$"); await amt.fill("3000"); await amt.press("Enter"); await p.waitForTimeout(1500);
  log("M Enter 3000 → toast:", ((await vis()).match(/سُجّل 3,000[^\n]*/) || ["none"])[0]);
  log("page errors:", errs.length, errs.slice(0, 3));
  await b.close();
})().catch(e => { console.log("FAIL", e.message); process.exit(1); });
