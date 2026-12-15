/**
 * «خطوات البداية» — الحالة الصافية (بلا React) لتُختبر في CI.
 */
import { isVacant } from "./contracts";

type T = { id: string; name?: string | null; status?: string | null; covered_by?: string | null; move_out_date?: string | null };
export type FSProp = { id: string; is_demo?: boolean | null; tenants: T[] };

export function firstStepsState(props: FSProp[], payments: number | null) {
  const real = props.filter((p) => !p.is_demo);
  const occupied = real.flatMap((p) => p.tenants || []).filter((t) => String(t.name || "").trim() && !isVacant(t as any));
  return {
    show: real.length > 0 && payments === 0,
    hasProp: real.length > 0,
    hasTenant: occupied.length > 0,
    hasPayment: (payments || 0) > 0,
    realIds: real.map((p) => p.id),
  };
}

