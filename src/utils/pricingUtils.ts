import { supabase } from "@/utils/supabase";

export type PaymentMode =
  | "pilot_free"
  | "manual_escrow_tenpo"
  | "flow_sandbox"
  | "flow_live";

export const DEFAULT_COMMISSION_RATE = 0.155;
export const DEFAULT_PAYMENT_MODE: PaymentMode = "manual_escrow_tenpo";
const CACHE_TTL_MS = 5 * 60 * 1000;

export interface AppPaymentSettings {
  activeCommissionRate: number;
  paymentMode: PaymentMode;
  tenpoAutoConfirm: boolean;
}

let cachedSettings: AppPaymentSettings | null = null;
let cachedSettingsAt = 0;

export const normalizePaymentMode = (raw?: string | null): PaymentMode => {
  const val = String(raw || "")
    .trim()
    .toLowerCase();
  if (
    val === "pilot_free" ||
    val === "manual_escrow_tenpo" ||
    val === "flow_sandbox" ||
    val === "flow_live"
  ) {
    return val;
  }
  return DEFAULT_PAYMENT_MODE;
};

export const getPaymentModeMeta = (mode?: string | null) => {
  const normalized = normalizePaymentMode(mode);
  switch (normalized) {
    case "pilot_free":
      return {
        mode: normalized,
        shortLabel: "Piloto Directo (0%)",
        title: "Piloto Directo (Sin cobro de plataforma)",
        description:
          "Comisión 0%. Al aceptar la niñera se desbloquean de inmediato foto, dirección y WhatsApp sin pago intermedio.",
      };
    case "manual_escrow_tenpo":
      return {
        mode: normalized,
        shortLabel: "Transferencia Tenpo · Pago Protegido",
        title: "Transferencia directa (Tenpo) + Pago Protegido",
        description:
          "Candado real al aceptar, monto único con micro-descuento ($1–$99 CLP) para identificar el abono a $0 costo pasarela.",
      };
    case "flow_sandbox":
      return {
        mode: normalized,
        shortLabel: "Flow.cl (Sandbox)",
        title: "Pasarela Flow.cl (Pruebas Sandbox)",
        description:
          "Pago automático con Webpay/Flow en ambiente de pruebas (requiere Fase 2B).",
      };
    case "flow_live":
      return {
        mode: normalized,
        shortLabel: "Flow.cl (Producción)",
        title: "Pasarela Flow.cl (Producción)",
        description:
          "Pago automático en vivo con Webpay Plus / Flow (requiere Fase 2B/3).",
      };
  }
};

export const formatPercentCL = (rate: number): string => {
  const safeRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  const pct = Number((safeRate * 100).toFixed(2));
  return `${String(pct).replace(".", ",")}%`;
};

export const getCommissionLabels = (commissionRate: number) => {
  const safeRate = Number.isFinite(commissionRate)
    ? Math.min(0.5, Math.max(0, commissionRate))
    : DEFAULT_COMMISSION_RATE;
  const payoutRate = Number(Math.max(0, 1 - safeRate).toFixed(4));
  const feeLabel = formatPercentCL(safeRate);
  const payoutLabel = formatPercentCL(payoutRate);

  return {
    commissionRate: safeRate,
    payoutRate,
    feeLabel,
    payoutLabel,
    splitLabel: `${payoutLabel} / ${feeLabel}`,
  };
};

export const calculateCommissionSplit = (
  totalAmount: number,
  commissionRate: number = DEFAULT_COMMISSION_RATE,
) => {
  const total = Math.max(0, Math.round(Number(totalAmount) || 0));
  const labels = getCommissionLabels(commissionRate);
  const fee = Math.round(total * labels.commissionRate);
  const payout = Math.max(0, total - fee);

  return {
    total,
    fee,
    payout,
    ...labels,
  };
};

export const resolveRequestFinancials = (
  req: any,
  fallbackRate: number = DEFAULT_COMMISSION_RATE,
  fallbackTotal?: number,
) => {
  const paymentMode = normalizePaymentMode(req?.payment_mode);
  const isPilotFree =
    paymentMode === "pilot_free" ||
    String(req?.payment_status || "").toLowerCase() === "not_required";

  const rawTotal = Number(req?.total_amount);
  const total =
    Number.isFinite(rawTotal) && rawTotal > 0
      ? Math.round(rawTotal)
      : Math.max(0, Math.round(Number(fallbackTotal) || 0));

  const transferDiscountClp = Math.max(
    0,
    Math.round(Number(req?.transfer_discount_clp) || 0),
  );
  const rawPayable = Number(req?.payable_amount_clp);
  const payableAmount = isPilotFree
    ? 0
    : Number.isFinite(rawPayable) && rawPayable > 0
      ? Math.round(rawPayable)
      : Math.max(0, total - transferDiscountClp);

  if (isPilotFree) {
    const labels = getCommissionLabels(0);
    return {
      total,
      fee: 0,
      payout: total,
      paymentMode: "pilot_free" as PaymentMode,
      isPilotFree: true,
      transferDiscountClp: 0,
      payableAmount: 0,
      ...labels,
    };
  }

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

  let commissionRate = fallbackRate;
  if (hasStoredRate) {
    commissionRate = Math.min(0.5, Math.max(0, Number(req.commission_rate)));
  } else if (total > 0 && hasStoredFee) {
    commissionRate = Math.min(
      0.5,
      Math.max(0, Number(req.platform_fee) / total),
    );
  }

  const labels = getCommissionLabels(commissionRate);
  const fee = hasStoredFee
    ? Math.max(0, Math.round(Number(req.platform_fee)))
    : Math.round(total * labels.commissionRate);
  const payout = hasStoredPayout
    ? Math.max(0, Math.round(Number(req.babysitter_payout)))
    : Math.max(0, total - fee);

  return {
    total,
    fee,
    payout,
    paymentMode,
    isPilotFree: false,
    transferDiscountClp,
    payableAmount,
    ...labels,
  };
};

export const invalidateAppSettingsCache = () => {
  cachedSettings = null;
  cachedSettingsAt = 0;
};

export const invalidateActiveCommissionRateCache = () => {
  invalidateAppSettingsCache();
};

export const fetchAppPaymentSettings = async (
  forceRefresh = false,
): Promise<AppPaymentSettings> => {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSettings !== null &&
    now - cachedSettingsAt < CACHE_TTL_MS
  ) {
    return cachedSettings;
  }

  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("active_commission_rate, payment_mode, tenpo_auto_confirm")
      .eq("id", "default")
      .maybeSingle();

    if (!error && data) {
      const rawRate = Number(data.active_commission_rate);
      const activeCommissionRate =
        Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= 0.5
          ? rawRate
          : DEFAULT_COMMISSION_RATE;
      const paymentMode = normalizePaymentMode(data.payment_mode);
      const tenpoAutoConfirm = Boolean(data.tenpo_auto_confirm);

      cachedSettings = {
        activeCommissionRate,
        paymentMode,
        tenpoAutoConfirm,
      };
      cachedSettingsAt = now;
      return cachedSettings;
    }
  } catch (err) {
    console.error("Error leyendo app_settings:", err);
  }

  return (
    cachedSettings || {
      activeCommissionRate: DEFAULT_COMMISSION_RATE,
      paymentMode: DEFAULT_PAYMENT_MODE,
      tenpoAutoConfirm: false,
    }
  );
};

export const fetchActiveCommissionRate = async (
  forceRefresh = false,
): Promise<number> => {
  const settings = await fetchAppPaymentSettings(forceRefresh);
  return settings.paymentMode === "pilot_free"
    ? 0
    : settings.activeCommissionRate;
};