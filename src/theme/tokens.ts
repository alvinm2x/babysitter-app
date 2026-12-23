import { Platform, TextStyle, ViewStyle } from "react-native";

export const COLORS = {
  // Superficies cálidas (60%)
  bgCanvas: "#FAF7F5",
  bgSurface: "#FFFFFF",
  bgSubtle: "#F2EDE8",
  borderSubtle: "#E6DFD7",
  borderStrong: "#D6CCC2",

  // Textos (contraste >13:1 sobre claro)
  textPrimary: "#231F28",
  textSecondary: "#5E5A66",
  textMuted: "#87828F",
  textInverse: "#FFFFFF",

  // Primario / Ancla (30% — contraste 9.8:1 AAA con blanco)
  brandIndigo: "#333C6B",
  brandIndigoDark: "#252C52",
  brandIndigoSoft: "#ECEEF6",
  brandIndigoBorder: "#CFD5EB",

  // Acento Verificación (5%)
  brandSage: "#4E8C7D",
  brandSageDark: "#396B5F",
  brandSageSoft: "#EAF4F1",
  brandSageBorder: "#C5E0D8",

  // Acento Calidez / Custodia / Soporte (5%)
  brandPeach: "#E29578",
  brandPeachDark: "#B56649",
  brandPeachSoft: "#FDF2ED",
  brandPeachBorder: "#F3D3C6",

  // Semánticos desaturados
  statusSuccess: "#2E7D64",
  statusSuccessSoft: "#EAF4F1",
  statusSuccessBorder: "#C5E0D8",

  statusWarn: "#C47B2B",
  statusWarnSoft: "#FDF5E8",
  statusWarnBorder: "#F2D7AF",

  statusDanger: "#C54141",
  statusDangerSoft: "#FDF0F0",
  statusDangerBorder: "#F3C6C6",

  // Overlay de modales
  overlay: "rgba(35, 31, 40, 0.48)",
} as const;

export const FONTS = {
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semiBold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
} as const;

export const RADII = {
  sm: 8,
  md: 12, // botones e inputs
  lg: 16, // cards y modales
  xl: 20,
  pill: 999, // chips y badges
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const SHADOWS: Record<"card" | "modal" | "subtle", ViewStyle> = {
  subtle: Platform.select<ViewStyle>({
    web: {
      boxShadow: "0px 2px 6px rgba(35, 31, 40, 0.04)",
    } as ViewStyle,
    default: {
      shadowColor: "#231F28",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 4,
      elevation: 1,
    },
  })!,
  card: Platform.select<ViewStyle>({
    web: {
      boxShadow: "0px 4px 16px rgba(35, 31, 40, 0.06)",
    } as ViewStyle,
    default: {
      shadowColor: "#231F28",
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.06,
      shadowRadius: 10,
      elevation: 2,
    },
  })!,
  modal: Platform.select<ViewStyle>({
    web: {
      boxShadow: "0px 12px 32px rgba(35, 31, 40, 0.14)",
    } as ViewStyle,
    default: {
      shadowColor: "#231F28",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.14,
      shadowRadius: 20,
      elevation: 8,
    },
  })!,
};

export const TYPOGRAPHY: Record<
  "h1" | "h2" | "h3" | "body" | "bodyMedium" | "caption" | "label" | "money",
  TextStyle
> = {
  h1: {
    fontFamily: FONTS.bold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
    color: COLORS.textPrimary,
  },
  h2: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
    color: COLORS.textPrimary,
  },
  h3: {
    fontFamily: FONTS.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: COLORS.textPrimary,
  },
  body: {
    fontFamily: FONTS.regular,
    fontSize: 14.5,
    lineHeight: 21,
    color: COLORS.textSecondary,
  },
  bodyMedium: {
    fontFamily: FONTS.medium,
    fontSize: 14.5,
    lineHeight: 21,
    color: COLORS.textPrimary,
  },
  caption: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  label: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    lineHeight: 18,
    color: COLORS.textPrimary,
  },
  money: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    color: COLORS.textPrimary,
  },
};

/**
 * Disciplina de botones Ruta C:
 * - primary: 1 solo CTA sólido por tarjeta (#333C6B)
 * - secondary: acciones complementarias (Chat, Calendario, Maps, Waze, WhatsApp)
 * - ghostDanger: cancelación discreta sin competir con el CTA principal
 * - solidDanger: reservado únicamente a confirmaciones destructivas en modales
 */
export const BUTTON_STYLES = {
  primary: {
    backgroundColor: COLORS.brandIndigo,
    borderRadius: RADII.md,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  } as ViewStyle,
  primaryText: {
    fontFamily: FONTS.semiBold,
    fontSize: 15,
    color: COLORS.textInverse,
  } as TextStyle,

  secondary: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  } as ViewStyle,
  secondaryText: {
    fontFamily: FONTS.semiBold,
    fontSize: 14,
    color: COLORS.textPrimary,
  } as TextStyle,

  ghostDanger: {
    backgroundColor: "transparent",
    borderRadius: RADII.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  } as ViewStyle,
  ghostDangerText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.statusDanger,
  } as TextStyle,

  solidDanger: {
    backgroundColor: COLORS.statusDanger,
    borderRadius: RADII.md,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  } as ViewStyle,
};

export const BADGE_TONES = {
  verified: {
    bg: COLORS.brandSageSoft,
    border: COLORS.brandSageBorder,
    text: COLORS.statusSuccess,
  },
  escrow: {
    bg: COLORS.brandPeachSoft,
    border: COLORS.brandPeachBorder,
    text: COLORS.brandPeachDark,
  },
  overnight: {
    bg: COLORS.brandIndigoSoft,
    border: COLORS.brandIndigoBorder,
    text: COLORS.brandIndigo,
  },
  warning: {
    bg: COLORS.statusWarnSoft,
    border: COLORS.statusWarnBorder,
    text: COLORS.statusWarn,
  },
  danger: {
    bg: COLORS.statusDangerSoft,
    border: COLORS.statusDangerBorder,
    text: COLORS.statusDanger,
  },
  neutral: {
    bg: COLORS.bgSubtle,
    border: COLORS.borderSubtle,
    text: COLORS.textSecondary,
  },
} as const;