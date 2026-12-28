import { supabase } from "@/utils/supabase";

export const DEFAULT_COMMISSION_RATE = 0.155;

const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedActiveCommissionRate: number | null = null;
let cachedAtMs = 0;

export interface CommissionSplit {
  total: number;
  fee: number;
  payout: number;
  commissionRate: number;
  payoutRate: number;
  feeLabel: string;
  payoutLabel: string;
  splitLabel: string;
}

const clampCommissionRate = (value: unknown, fallback = DEFAULT_COMMISSION_RATE): number => {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 0.5) {
    return fallback;
  }
  return Number(num.toFixed(4));
};

/**
 * Formatea una tasa decimal (ej. 0.155 -> "15,5%", 0.3 -> "30%", 0 -> "0%")
 * en formato chileno consistente entre Web y móvil.
 */
export const formatPercentCL = (rate: number): string => {
  const safeRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  const pct = Number((safeRate * 100).toFixed(2));
  return `${String(pct).replace(".", ",")}%`;
};

export const getCommissionLabels = (rate = DEFAULT_COMMISSION_RATE) => {
  const commissionRate = clampCommissionRate(rate);
  const payoutRate = Number(Math.max(0, 1 - commissionRate).toFixed(4));
  const feeLabel = formatPercentCL(commissionRate);
  const payoutLabel = formatPercentCL(payoutRate);

  return {
    commissionRate,
    payoutRate,
    feeLabel,
    payoutLabel,
    splitLabel: `${payoutLabel} / ${feeLabel}`,
  };
};

/**
 * Regla determinista única al peso chileno:
 * platform_fee = Math.round(total * rate)
 * babysitter_payout = total - platform_fee
 */
export const calculateCommissionSplit = (
  totalAmount: number,
  rate = DEFAULT_COMMISSION_RATE,
): CommissionSplit => {
  const total = Math.max(0, Math.round(Number(totalAmount) || 0));
  const labels = getCommissionLabels(rate);
  const fee = Math.round(total * labels.commissionRate);
  const payout = Math.max(0, total - fee);

  return {
    total,
    fee,
    payout,
    ...labels,
  };
};

/**
 * Resuelve los montos y porcentajes de una reserva respetando siempre
 * su snapshot histórico (ej. 30%), nuevas reservas (15,5%) o futuras en 0%.
 */
export const resolveRequestFinancials = (
  req: any,
  fallbackRate = DEFAULT_COMMISSION_RATE,
  fallbackTotal = 0,
): CommissionSplit => {
  const rawTotal = Number(req?.total_amount);
  const total =
    Number.isFinite(rawTotal) && rawTotal > 0
      ? Math.round(rawTotal)
      : Math.max(0, Math.round(Number(fallbackTotal) || 0));

  const hasStoredRate =
    req?.commission_rate !== null &&
    req?.commission_rate !== undefined &&
    Number.isFinite(Number(req.commission_rate));

  const hasStoredFee =
    req?.platform_fee !== null &&
    req?.platform_fee !== undefined &&
    Number.isFinite(Number(req.platform_fee));

  const hasStoredPayout =
    req?.babysitter_payout !== null &&
    req?.babysitter_payout !== undefined &&
    Number.isFinite(Number(req.babysitter_payout));

  let commissionRate = clampCommissionRate(fallbackRate);
  if (hasStoredRate) {
    commissionRate = clampCommissionRate(req.commission_rate, fallbackRate);
  } else if (total > 0 && hasStoredFee) {
    commissionRate = clampCommissionRate(Number(req.platform_fee) / total, fallbackRate);
  }

  const fee = hasStoredFee
    ? Math.max(0, Math.round(Number(req.platform_fee)))
    : Math.round(total * commissionRate);

  const payout = hasStoredPayout
    ? Math.max(0, Math.round(Number(req.babysitter_payout)))
    : Math.max(0, total - fee);

  const labels = getCommissionLabels(commissionRate);

  return {
    total,
    fee,
    payout,
    ...labels,
  };
};

export const invalidateActiveCommissionRateCache = () => {
  cachedActiveCommissionRate = null;
  cachedAtMs = 0;
};

/**
 * Lee la tasa activa vigente desde app_settings (con caché en memoria de 5 min).
 */
export const fetchActiveCommissionRate = async (
  forceRefresh = false,
): Promise<number> => {
  if (
    !forceRefresh &&
    cachedActiveCommissionRate !== null &&
    Date.now() - cachedAtMs < SETTINGS_CACHE_TTL_MS
  ) {
    return cachedActiveCommissionRate;
  }

  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("active_commission_rate")
      .eq("id", "default")
      .maybeSingle();

    if (!error && data && data.active_commission_rate !== null && data.active_commission_rate !== undefined) {
      const rate = clampCommissionRate(data.active_commission_rate);
      cachedActiveCommissionRate = rate;
      cachedAtMs = Date.now();
      return rate;
    }
  } catch (err) {
    console.error("Error leyendo active_commission_rate:", err);
  }

  return cachedActiveCommissionRate ?? DEFAULT_COMMISSION_RATE;
};