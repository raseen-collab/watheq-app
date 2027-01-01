/* داخل إطار بلا عنوان: رابط «#req» يفتح صفحة التطبيق نفسها داخل الإطار — ننزل إلى القسم بالسكربت بدله */
const CLICK_SCRIPT = `<script>document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(!a)return;e.preventDefault();
var h=a.getAttribute('href')||'';if(h.length<2||h.charAt(0)!=='#')return;var s=document.querySelector(h);if(!s)return;var d=s.querySelector('details[data-form]');if(d)d.open=true;s.scrollIntoView({behavior:'smooth'});});</script>`;

/** معاينة صفحة المستأجر في المكتب التجريبي: الصفحة الحقيقية نفسها ببيانات التجربة، وروابطها ونماذجها معطّلة. */
import { renderTenantPage } from "./tenantPortal";
import { renderOwnerPage } from "./ownerPortal";
import { iconizeHtml } from "./emoji-icons";
import { today } from "./utils";

export function tenantPreviewHtml(tenant: any, property: any, office: any, payments: any[]): string {
  const html = renderTenantPage({ tenant, property, office: { org_name: "مكتب التجربة", ...office }, show_balance: true, active: true, today: today(), payments, claims: [], requests: [] } as any,
    { nonce: "preview", base: "#preview" });
  return frozen(html, "للمستأجر");
}

/** معاينة صفحة المالك في المكتب التجريبي: آخر 3 أشهر، فلا تفتح فارغة أول الشهر */
export function ownerPreviewHtml(property: any, office: any, payments: any[], expenses: any[], from: string): string {
  const t = today();
  return frozen(renderOwnerPage({ title: property.name, sections: [{ property, payments, expenses, fee_pct: property.mgmt_fee_pct }] as any,
    period: { label: "آخر 3 أشهر", from, to: t }, issuer: { org_name: "مكتب التجربة", ...office } },
    { nonce: "preview", base: "#preview", today: t, fromYm: from.slice(0, 7), toYm: t.slice(0, 7) }), "للمالك");
}

function frozen(html: string, who: string): string {
  return iconizeHtml(html)
    .replace(/<form method="(?:post|get)" action="[^"]*"/g, "<form")
    .replace(/ type="submit"/g, ' type="button"')
    .replace(/href="#preview[^"]*"/g, 'href="#"')
    .replace(/<main class="wrap">/, `<main class="wrap"><div class="flash f-warn" style="margin:0 0 14px">معاينة ببيانات تجريبية: كذا تظهر الصفحة ${who} في جواله.</div>`)
    .replace("</body>", CLICK_SCRIPT + "</body>");
}
