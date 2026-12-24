import { COLORS } from "@/theme/tokens";

export type VerificationStatus =
  | "incomplete"
  | "pending_review"
  | "changes_requested"
  | "approved"
  | "rejected";

export interface PublicVerificationBadges {
  identity_checked?: boolean;
  inhabilidades_checked?: boolean;
  inhabilidades_checked_at?: string | null;
  interview_done?: boolean;
  profile_quality_ok?: boolean;
}

export interface ScreeningRecordData {
  babysitter_id: string;
  identity_checked: boolean;
  inhabilidades_checked: boolean;
  inhabilidades_checked_at: string | null;
  interview_done: boolean;
  profile_quality_ok: boolean;
  admin_notes: string | null;
  reviewed_by: string | null;
  updated_at?: string | null;
}

const SHORT_MONTHS_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export const normalizeVerificationStatus = (
  raw?: string | null,
): VerificationStatus => {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (
    s === "incomplete" ||
    s === "pending_review" ||
    s === "changes_requested" ||
    s === "approved" ||
    s === "rejected"
  ) {
    return s;
  }
  return "incomplete";
};

export const formatVerificationMonthYear = (
  isoDate?: string | null,
): string | null => {
  if (!isoDate) return null;
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat("es-CL", {
      timeZone: "America/Santiago",
      month: "numeric",
      year: "numeric",
    }).formatToParts(d);
    const monthNum = Number(parts.find((p) => p.type === "month")?.value || 0);
    const yearVal = parts.find((p) => p.type === "year")?.value || "";
    if (!monthNum || !yearVal) return null;
    return `${SHORT_MONTHS_ES[monthNum - 1] || ""} ${yearVal}`.trim();
  } catch {
    return null;
  }
};

export const getVerificationStatusBadge = (
  status: VerificationStatus,
  isActive = true,
) => {
  if (status === "approved" && !isActive) {
    return {
      label: "En pausa",
      bg: COLORS.bgSubtle,
      border: COLORS.borderStrong,
      text: COLORS.textSecondary,
      accent: COLORS.textMuted,
    };
  }

  switch (status) {
    case "approved":
      return {
        label: "Verificada",
        bg: COLORS.brandSageSoft,
        border: COLORS.brandSageBorder,
        text: COLORS.statusSuccess,
        accent: COLORS.brandSage,
      };
    case "pending_review":
      return {
        label: "Por aprobar",
        bg: COLORS.brandIndigoSoft,
        border: COLORS.brandIndigoBorder,
        text: COLORS.brandIndigo,
        accent: COLORS.brandIndigo,
      };
    case "changes_requested":
      return {
        label: "Ajustes pedidos",
        bg: COLORS.statusWarnSoft,
        border: COLORS.statusWarnBorder,
        text: COLORS.statusWarn,
        accent: COLORS.statusWarn,
      };
    case "rejected":
      return {
        label: "No aprobada",
        bg: COLORS.statusDangerSoft,
        border: COLORS.statusDangerBorder,
        text: COLORS.statusDanger,
        accent: COLORS.statusDanger,
      };
    default:
      return {
        label: "Incompleta",
        bg: COLORS.brandPeachSoft,
        border: COLORS.brandPeachBorder,
        text: COLORS.brandPeachDark,
        accent: COLORS.brandPeach,
      };
  }
};

/**
 * Valida que la biografía pública no incluya teléfonos, correos ni redes sociales
 * para resguardar privacidad y evitar desintermediación.
 */
export const validateBioNoContactInfo = (
  bio: string,
): { isValid: boolean; reason?: string } => {
  const clean = String(bio || "").trim();
  if (!clean) return { isValid: true };

  // Correos electrónicos
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(clean)) {
    return {
      isValid: false,
      reason:
        "Por seguridad, no incluyas tu correo electrónico en la biografía pública.",
    };
  }

  // Teléfonos (8 o más dígitos juntos o separados por espacios/guiones/puntos)
  const phonePattern = /(?:\+?\d[\s.\-()]*){8,}/;
  if (phonePattern.test(clean)) {
    return {
      isValid: false,
      reason:
        "Por seguridad, no incluyas números de teléfono ni WhatsApp en la biografía. Tu WhatsApp se comparte automáticamente al confirmarse un turno.",
    };
  }

  // Handles de redes sociales o menciones directas de contacto externo
  if (
    /(?:^|\s)@[a-z0-9._]{3,}/i.test(clean) ||
    /\b(instagram|insta|ig\s*:|whatsapp|wsp|tiktok|facebook|fb\s*:)\b/i.test(
      clean,
    )
  ) {
    return {
      isValid: false,
      reason:
        "Por seguridad, evita incluir redes sociales (Instagram, WhatsApp, @usuarios) en tu biografía pública.",
    };
  }

  return { isValid: true };
};