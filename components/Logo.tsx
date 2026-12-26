/** شعار وثيق في الواجهة — الرسم من lib/logo وحده */
import { MARK_IN_WORD, MARK_PATH, MARK_VIEWBOX, WORD_PATH, WORD_VIEWBOX } from "@/lib/logo";

const stroke = { fill: "none", strokeWidth: 12.5, strokeLinejoin: "round", strokeLinecap: "round" } as const;

/** «وثيق» كاملة. tone="dark" للخلفيات الداكنة · "auto" يتبع الوضع الليلي */
export function Logo({ height = 28, tone = "auto", className = "" }: { height?: number; tone?: "dark" | "auto"; className?: string }) {
  const word = tone === "dark" ? "fill-white" : "wq-logo-word";
  const waw = tone === "dark" ? "stroke-goldSoft" : "wq-logo-waw";
  return (
    <svg role="img" aria-label="وثيق" height={height} width={Math.round((height * 2246) / 1136)} viewBox={WORD_VIEWBOX} className={className}>
      <path className={word} d={WORD_PATH} />
      <path className={waw} transform={MARK_IN_WORD} d={MARK_PATH} {...stroke} />
    </svg>
  );
}

/** الأيقونة: الواو في مربّعها الأخضر */
export function LogoTile({ size = 40, className = "" }: { size?: number; className?: string }) {
  const h = Math.round(size * 0.62);
  return (
    <span aria-hidden="true" className={`inline-grid place-items-center bg-deep shrink-0 ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}>
      <svg height={h} width={Math.round((h * 68) / 86)} viewBox={MARK_VIEWBOX}>
        <path className="stroke-goldSoft" d={MARK_PATH} {...stroke} strokeWidth={size < 36 ? 14 : 12.5} />
      </svg>
    </span>
  );
}
