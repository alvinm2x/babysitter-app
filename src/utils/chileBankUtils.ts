export const TERMS_VERSION = "v1.1-2026-12";

export const CHILEAN_BANKS = [
  "BancoEstado",
  "Santander",
  "Banco de Chile / Edwards",
  "BCI",
  "Itaú",
  "Scotiabank",
  "Banco Falabella",
  "Tenpo",
  "MercadoPago",
  "Mach",
  "Banco BICE",
  "Banco Security",
  "Banco Consorcio",
  "Banco Internacional",
  "Otro",
] as const;

export const CHILEAN_ACCOUNT_TYPES = [
  "CuentaRUT",
  "Cuenta Vista",
  "Cuenta Corriente",
  "Cuenta de Ahorro",
  "Prepago",
] as const;

export type ChileanAccountType = (typeof CHILEAN_ACCOUNT_TYPES)[number];

export interface PayoutAccountData {
  babysitter_id: string;
  account_holder_name: string;
  rut: string;
  bank_name: string;
  account_type: ChileanAccountType;
  account_number: string;
  payout_email?: string | null;
  is_third_party_holder?: boolean;
  privacy_consent_at?: string | null;
  updated_at?: string | null;
}

/** Deja solo dígitos y K mayúscula (máx. 9 caracteres: 8 dígitos + DV). */
export const cleanRut = (raw: string): string => {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^0-9K]/g, "")
    .slice(0, 9);
};

/** Formatea un RUT chileno en vivo: 123456789 -> 12.345.678-9. */
export const formatRut = (raw: string): string => {
  const cleaned = cleanRut(raw);
  if (cleaned.length <= 1) return cleaned;

  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formattedBody}-${dv}`;
};

/** Valida RUT chileno mediante algoritmo Módulo 11. */
export const isValidChileanRut = (raw: string): boolean => {
  const cleaned = cleanRut(raw);
  if (cleaned.length < 7 || cleaned.length > 9) return false;

  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);

  if (!/^\d+$/.test(body)) return false;
  if (/^(\d)\1+$/.test(body)) return false; // Evita 11.111.111-1 o 00.000.000-0

  let sum = 0;
  let multiplier = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }

  const remainder = 11 - (sum % 11);
  const expectedDv =
    remainder === 11 ? "0" : remainder === 10 ? "K" : String(remainder);

  return dv === expectedDv;
};

/** Extrae el cuerpo numérico del RUT (sin puntos ni DV) para CuentaRUT. */
export const extractCuentaRutNumber = (rawRut: string): string => {
  const cleaned = cleanRut(rawRut);
  if (cleaned.length < 2) return "";
  return cleaned.slice(0, -1).replace(/\D/g, "");
};

/** Enmascara el número de cuenta dejando visibles solo los últimos 4 dígitos. */
export const maskAccountNumber = (accountNumber?: string | null): string => {
  const digits = String(accountNumber || "").replace(/\D/g, "");
  if (!digits) return "••••";
  if (digits.length <= 4) return `•••• ${digits}`;
  return `•••• ${digits.slice(-4)}`;
};

/** Genera texto limpio listo para pegar en el banco desde /admin → Payouts. */
export const buildPayoutClipboardText = (
  account: PayoutAccountData,
  options?: {
    sitterName?: string;
    amountCLP?: number;
    jobDate?: string;
  },
): string => {
  const lines = [
    `Titular: ${account.account_holder_name}`,
    `RUT: ${formatRut(account.rut)}`,
    `Banco: ${account.bank_name}`,
    `Tipo de cuenta: ${account.account_type}`,
    `N° de cuenta: ${account.account_number}`,
  ];

  if (account.payout_email) {
    lines.push(`Correo: ${account.payout_email}`);
  }
  if (options?.amountCLP && options.amountCLP > 0) {
    lines.push(
      `Monto a transferir: $${new Intl.NumberFormat("es-CL").format(
        Math.round(options.amountCLP),
      )} CLP`,
    );
  }
  if (options?.sitterName || options?.jobDate) {
    lines.push(
      `Concepto: Liquidación MiBabysitter.cl${
        options.sitterName ? ` (${options.sitterName})` : ""
      }${options.jobDate ? ` · ${options.jobDate}` : ""}`,
    );
  }

  return lines.join("\n");
};