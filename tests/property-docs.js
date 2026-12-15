/* مستندات العقار (v134، 14 ديسمبر 2026) — الأنواع، فحص الملف، المسار، العنوان، تاريخ الانتهاء
   تشغيل: npx esbuild lib/property-docs.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/propertyDocs.js
           node tests/property-docs.js */
const D = require("/tmp/b/propertyDocs.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* ١) الأنواع وأسماؤها — تطابق قيد القاعدة (schema-v134 doc_type check) */
const sqlKeys = ["deed", "mgmt_contract", "plans", "building_permit", "civil_defense", "insurance", "other"];
t("سبعة أنواع بترتيب القيد", JSON.stringify(D.DOC_TYPES.map((x) => x.key)) === JSON.stringify(sqlKeys));
{
  const fs = require("fs"), path = require("path");
  const sql = fs.readFileSync(path.join(__dirname, "../schema-v134-property-docs.sql"), "utf8");
  const m = /doc_type in \(([^)]*)\)/.exec(sql);
  const inSql = m ? m[1].split(",").map((x) => x.trim().replace(/'/g, "")) : [];
  t("الأنواع = قيد الترحيل", JSON.stringify(inSql) === JSON.stringify(sqlKeys));
  t("أنواع الدلو = DOC_MIMES", Object.keys(D.DOC_MIMES).every((k) => sql.includes(`'${k}'`)));
  t("حدّ الحجم = 10MB في الترحيل", sql.includes("10485760") && D.MAX_DOC_BYTES === 10485760);
}
t("صك الملكية", D.docTypeLabel("deed") === "صك الملكية");
t("عقد الإدارة", D.docTypeLabel("mgmt_contract") === "عقد الإدارة مع المالك");
t("الدفاع المدني", D.docTypeLabel("civil_defense") === "شهادة الدفاع المدني");
t("نوع مجهول ← أخرى", D.docTypeLabel("x") === "أخرى" && D.docTypeLabel(null) === "أخرى");
t("أيقونة افتراضية", D.docTypeIcon("zzz") === "📄");
t("isDocType", D.isDocType("plans") && !D.isDocType("PLANS") && !D.isDocType(3));
/* «أدير أملاكي بنفسي»: لا عقد إدارة في الاختيار — ويبقى لمستند قائم */
t("المكتب يرى السبعة", D.docTypeOptions(false).length === 7);
t("المالك الفرد بلا عقد إدارة", !D.docTypeOptions(true).some((x) => x.key === "mgmt_contract") && D.docTypeOptions(true).length === 6);
t("المالك الفرد: مستند قائم بعقد إدارة يبقى نوعه", D.docTypeOptions(true, "mgmt_contract").some((x) => x.key === "mgmt_contract"));

/* ٢) فحص الملف */
const MB = 1024 * 1024;
let c = D.checkDocFile({ name: "صك.pdf", type: "application/pdf", size: 2 * MB });
t("PDF مقبول", c.ok && c.kind === "pdf" && c.mime === "application/pdf" && c.ext === "pdf");
c = D.checkDocFile({ name: "deed.PDF", type: "", size: 100 });
t("PDF بلا نوع (جوال) بالامتداد", c.ok && c.kind === "pdf");
c = D.checkDocFile({ name: "deed.pdf", type: "application/octet-stream", size: 100 });
t("PDF octet-stream بالامتداد", c.ok && c.kind === "pdf");
c = D.checkDocFile({ name: "big.pdf", type: "application/pdf", size: 10 * MB + 1 });
t("PDF أكبر من 10MB مرفوض", !c.ok && /10/.test(c.reason));
c = D.checkDocFile({ name: "edge.pdf", type: "application/pdf", size: 10 * MB });
t("PDF عند الحد تمامًا مقبول", c.ok);
c = D.checkDocFile({ name: "empty.pdf", type: "application/pdf", size: 0 });
t("PDF فارغ مرفوض", !c.ok);
c = D.checkDocFile({ name: "IMG_2034.HEIC", type: "image/heic", size: 30 * MB });
t("صورة تُقبل (تُضغط ثم يُفحص حجمها)", c.ok && c.kind === "image" && c.mime === "image/jpeg" && c.ext === "jpg");
c = D.checkDocFile({ name: "plan.png", type: "", size: 100 });
t("صورة بلا نوع بالامتداد", c.ok && c.kind === "image");
c = D.checkDocFile({ name: "عقد.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 100 });
t("Word مرفوض (PDF أو صورة فقط)", !c.ok && /PDF/.test(c.reason));
c = D.checkDocFile({ name: "plan.dwg", type: "", size: 100 });
t("DWG مرفوض", !c.ok);
c = D.checkDocFile({ name: "x.pdf.exe", type: "application/x-msdownload", size: 100 });
t("تنفيذي مرفوض", !c.ok);
c = D.checkDocFile({});
t("ملف بلا بيانات مرفوض بلا خطأ", !c.ok);
t("checkSize بعد الضغط", D.checkSize(9 * MB) === null && !!D.checkSize(11 * MB) && !!D.checkSize(NaN));

/* ٣) المسار: ASCII، المجلدان الأولان المكتب والعقار (سياسات التخزين) */
const O = "aaaaaaaa-0000-4000-8000-000000000001", P = "11111111-0000-4000-8000-000000000001";
const p1 = D.buildDocPath(O, P, "pdf", 1765700000000, "ab12cd");
t("شكل المسار", p1 === `${O}/${P}/1765700000000-ab12cd.pdf`);
t("ثلاثة أجزاء بالضبط", p1.split("/").length === 3);
t("ASCII فقط", /^[\x20-\x7e]+$/.test(D.buildDocPath(O, P, "JPG")));
t("الامتداد يُنظَّف", D.buildDocPath(O, P, "P/D.F", 1, "r").endsWith(".pdf"));
t("عشوائي مختلف كل مرة", D.buildDocPath(O, P, "pdf", 5) !== D.buildDocPath(O, P, "pdf", 5));
let threw = false; try { D.buildDocPath("../x", P, "pdf"); } catch { threw = true; }
t("معرّف مكتب بشرطة مائلة يُرفض", threw);
threw = false; try { D.buildDocPath(O, "a/b", "pdf"); } catch { threw = true; }
t("معرّف عقار بشرطة مائلة يُرفض", threw);
threw = false; try { D.buildDocPath(O, "", "pdf"); } catch { threw = true; }
t("معرّف فارغ يُرفض", threw);
t("معرّف التجربة يُقبل", D.buildDocPath("demo-user", "demo_p0", "pdf", 1, "r") === "demo-user/demo_p0/1-r.pdf");

/* ٤) العنوان */
t("cleanTitle يطوي المسافات", D.cleanTitle("  صك \n  الملكية\t ") === "صك الملكية");
t("cleanTitle 120 حرفًا", D.cleanTitle("س".repeat(300)).length === 120);
t("cleanTitle فارغ", D.cleanTitle(null) === "" && D.cleanTitle("   ") === "");
t("العنوان من اسم الملف بلا امتداد", D.titleFromFile("صك_عمارة_النعيم.pdf", "deed") === "صك عمارة النعيم");
t("اسم كاميرا ← اسم النوع", D.titleFromFile("IMG_2034.jpg", "civil_defense") === "شهادة الدفاع المدني");
t("اسم رقمي ← اسم النوع", D.titleFromFile("20261214.pdf", "insurance") === "وثيقة التأمين");
t("اسم فارغ ← اسم النوع", D.titleFromFile(".pdf", "plans") === "المخططات");

/* ٥) تاريخ الانتهاء — معلومة فقط */
t("cleanDate صالح", D.cleanDate("2027-03-01") === "2027-03-01");
t("cleanDate يوم غير موجود", D.cleanDate("2027-02-30") === null);
t("cleanDate نص", D.cleanDate("غدًا") === null && D.cleanDate("") === null && D.cleanDate(null) === null);
t("ينتهي (مستقبل)", D.expiryText("2027-03-01", "2026-12-14") === "ينتهي في 1 مارس 2027");
t("ينتهي اليوم = ينتهي", D.expiryText("2026-12-14", "2026-12-14") === "ينتهي في 14 ديسمبر 2026");
t("انتهى (ماضٍ)", D.expiryText("2026-01-05", "2026-12-14") === "انتهى في 5 يناير 2026");
t("بلا تاريخ ← null", D.expiryText(null, "2026-12-14") === null && D.expiryText("x", "2026-12-14") === null);
t("لا كلمات تنبيه نظامي", !/تنبيه|غرامة|مخالفة|جدّد|عاجل|⚠/.test(D.expiryText("2020-01-01", "2026-12-14")));

/* ٦) الحجم والترتيب والأرشيف */
t("الحجم ك.ب", D.fmtDocSize(2048) === "2 ك.ب" && D.fmtDocSize(1.5 * MB) === "1.5 م.ب" && D.fmtDocSize(null) === "");
const rows = [
  { id: "1", doc_type: "other", title: "أ", created_at: "2026-12-01T00:00:00Z", archived_at: null },
  { id: "2", doc_type: "deed", title: "ب", created_at: "2026-11-01T00:00:00Z", archived_at: null },
  { id: "3", doc_type: "deed", title: "ج", created_at: "2026-12-10T00:00:00Z", archived_at: null },
  { id: "4", doc_type: "plans", title: "د", created_at: "2026-12-11T00:00:00Z", archived_at: "2026-12-12T00:00:00Z" },
  { id: "5", doc_type: "weird", title: "هـ", created_at: "2026-12-11T00:00:00Z", archived_at: null },
];
const sp = D.splitDocs(rows);
t("الظاهر بترتيب النوع ثم الأحدث", sp.active.map((r) => r.id).join(",") === "3,2,1,5");
t("المؤرشف منفصل", sp.archived.length === 1 && sp.archived[0].id === "4");
t("لا يُعدّل المدخل", rows[0].id === "1" && rows.length === 5);

console.log(`property-docs: ${ok} ✓  ${bad} ✗`);
process.exit(bad ? 1 : 0);
