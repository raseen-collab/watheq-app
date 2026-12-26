// ============================================================
// وثيق — أيقونات الواجهة
//
// كانت الواجهة تستعمل 252 إيموجي كأيقونات. والإيموجي يُرسم بخط النظام:
// يختلف شكله بين آيفون وأندرويد وويندوز، ولا يرث لون النص، ولا يتحاذى
// مع سطره — فتبدو الشاشة مرقّطة بأحجام وألوان لا تخضع لتصميم.
//
// هذه مجموعة واحدة بسماكة واحدة (1.75) ترث currentColor وتتحاذى مع
// النص. تُستعمل في شريط الأدوات والقوائم — حيث يراها المكتب كل يوم.
// ============================================================

import { ICON_D } from "@/lib/icon-shapes";

/* (27 ديسمبر 2026) الشكل من lib/icon-shapes حيثما وُجد: كانت مجموعتان، فيرى المكتب «المصروفات»
   سلة حذف في مكان وورقة نقدية في آخر. ما بقي هنا أشكال لا مقابل لها هناك. */
type Props = { name: IconName; className?: string; size?: number };

export type IconName =
  | "building" | "owner" | "data" | "doc" | "report" | "link" | "money"
  | "expense" | "debt" | "upload" | "download" | "history" | "print"
  | "whatsapp" | "phone" | "plus" | "search" | "settings" | "check"
  | "close" | "alert" | "clock" | "shield" | "key" | "note" | "chart"
  /* سجل المعروضات (29 أكتوبر 2026) */
  | "land" | "apartment" | "villa" | "shop" | "box" | "bed" | "bath" | "area"
  | "layers" | "sofa" | "camera" | "megaphone" | "edit" | "trash" | "pin"
  | "sparkle" | "grid" | "list" | "sort" | "filter" | "tag" | "save"
  /* المسوّق العقاري (2 نوفمبر 2026) */
  | "eye" | "users" | "percent" | "undo" | "calendar"
  /* قسم الصيانة (5 نوفمبر 2026) */
  | "moon" | "sun"
  | "wrench" | "drop" | "bolt" | "snow" | "elevator" | "broom" | "lock" | "image";

const PATHS: Record<IconName, string> = {
  moon: "M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7z",
  sun: ICON_D["sun"],
  building: ICON_D["building-2"],
  owner: ICON_D["user"],
  data: ICON_D["folder"],
  doc: ICON_D["file-text"],
  report: ICON_D["chart-column"],
  link: ICON_D["link"],
  money: ICON_D["wallet"],
  expense: ICON_D["banknote-arrow-down"],
  debt: ICON_D["hourglass"],
  upload: ICON_D["upload"],
  download: ICON_D["download"],
  history: ICON_D["history"],
  print: ICON_D["printer"],
  whatsapp: ICON_D["message-circle"],
  phone: ICON_D["phone"],
  plus: ICON_D["plus"],
  search: ICON_D["search"],
  settings: ICON_D["settings"],
  check: ICON_D["check"],
  close: ICON_D["x"],
  alert: ICON_D["triangle-alert"],
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  shield: ICON_D["shield-check"],
  key: ICON_D["key-round"],
  note: ICON_D["notebook-pen"],
  chart: "M3 3v18h18M7 15l3.5-4 3 2.5L19 7",
  land: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  apartment: "M4 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M16 10h3a1 1 0 0 1 1 1v10M2 21h20M8 7h1M11 7h1M8 11h1M11 11h1M8 15h1M11 15h1M9 21v-3h2v3",
  villa: ICON_D["house"],
  shop: ICON_D["store"],
  box: ICON_D["package"],
  bed: "M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2M7 9V6.5A1.5 1.5 0 0 1 8.5 5h7A1.5 1.5 0 0 1 17 6.5V9",
  bath: "M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5.5A2.5 2.5 0 0 1 8.5 3 2.5 2.5 0 0 1 11 5.5M7 20l-1 2M17 20l1 2",
  area: "M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6",
  layers: "M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 18l10 5 10-5",
  sofa: "M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3zM5 18v2M19 18v2",
  camera: ICON_D["camera"],
  megaphone: ICON_D["megaphone"],
  edit: ICON_D["pencil"],
  trash: ICON_D["trash-2"],
  pin: ICON_D["map-pin"],
  sparkle: ICON_D["sparkles"],
  grid: ICON_D["layout-grid"],
  list: ICON_D["list"],
  sort: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4",
  filter: "M3 5h18l-7 8.5V19l-4 2v-7.5z",
  tag: ICON_D["tag"],
  eye: ICON_D["eye"],
  users: ICON_D["users"],
  percent: "M19 5 5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  undo: "M3 7v6h6M3.5 13a9 9 0 1 0 2.6-6.4L3 10",
  calendar: ICON_D["calendar-days"],
  wrench: ICON_D["wrench"],
  drop: "M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z",
  bolt: ICON_D["zap"],
  snow: ICON_D["snowflake"],
  elevator: "M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM12 3v18M7.5 10 9 8l1.5 2M13.5 14l1.5 2 1.5-2",
  broom: "M19 3 11 11M8.5 10.5l5 5M9 11l-5 5c-1 1-1 3 1 4s3 1 4 0l5-5",
  lock: ICON_D["lock"],
  image: ICON_D["image"],
  save: "M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 3v5h7V3M8 21v-7h8v7",
};

/** أيقونة خطّية ترث لون النص وتتحاذى مع سطره */
export default function Icon({ name, className = "", size = 16 }: Props) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
      className={`inline-block shrink-0 align-[-0.18em] ${className}`}
      fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
