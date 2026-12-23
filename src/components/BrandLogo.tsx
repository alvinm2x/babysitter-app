import { COLORS, FONTS } from "@/theme/tokens";
import { StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

export type BrandLogoVariant = "horizontal" | "stacked" | "icon";
export type BrandLogoTone = "brand" | "onDark" | "monoDark" | "monoLight";

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  tone?: BrandLogoTone;
  /** Tamaño base del isotipo en px (default: 32 en horizontal, 56 en stacked, 40 en icon). */
  size?: number;
  subtitle?: string;
  style?: StyleProp<ViewStyle>;
}

const getPalette = (tone: BrandLogoTone) => {
  switch (tone) {
    case "onDark":
      return {
        primary: "#FFFFFF",
        accent: "#7AC1AE",
        wordmark: "#FFFFFF",
        subtitle: "#CFD5EB",
      };
    case "monoDark":
      return {
        primary: COLORS.textPrimary,
        accent: COLORS.textPrimary,
        wordmark: COLORS.textPrimary,
        subtitle: COLORS.textSecondary,
      };
    case "monoLight":
      return {
        primary: "#FFFFFF",
        accent: "#FFFFFF",
        wordmark: "#FFFFFF",
        subtitle: "rgba(255,255,255,0.8)",
      };
    default:
      return {
        primary: COLORS.brandIndigo,
        accent: COLORS.brandSage,
        wordmark: COLORS.brandIndigo,
        subtitle: COLORS.textSecondary,
      };
  }
};

export default function BrandLogo({
  variant = "horizontal",
  tone = "brand",
  size,
  subtitle,
  style,
}: BrandLogoProps) {
  const iconSize =
    size ?? (variant === "stacked" ? 56 : variant === "icon" ? 40 : 32);
  const palette = getPalette(tone);

  const mark = (
    <Svg
      width={iconSize}
      height={iconSize}
      viewBox="0 0 64 64"
      accessibilityLabel="Logo MiBabysitter"
    >
      {/* Trazo continuo contenedor (Índigo Suave) */}
      <Path
        d="M 13 50 L 13 14 L 32 35 L 51 14"
        fill="none"
        stroke={palette.primary}
        strokeWidth={8.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Columna ascendente de cuidado/verificación (Verde Salvia) */}
      <Path
        d="M 51 32 L 51 50"
        fill="none"
        stroke={palette.accent}
        strokeWidth={8.5}
        strokeLinecap="round"
      />
    </Svg>
  );

  if (variant === "icon") {
    return <View style={style}>{mark}</View>;
  }

  const wordmarkFontSize =
    variant === "stacked"
      ? Math.max(20, Math.round(iconSize * 0.48))
      : Math.max(17, Math.round(iconSize * 0.66));

  if (variant === "stacked") {
    return (
      <View style={[styles.stackedContainer, style]}>
        {mark}
        <Text
          style={[
            styles.wordmark,
            {
              color: palette.wordmark,
              fontSize: wordmarkFontSize,
              marginTop: Math.max(8, Math.round(iconSize * 0.16)),
            },
          ]}
        >
          MiBabysitter
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: palette.subtitle }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.horizontalContainer, style]}>
      {mark}
      <View style={{ marginLeft: Math.max(8, Math.round(iconSize * 0.28)) }}>
        <Text
          style={[
            styles.wordmark,
            {
              color: palette.wordmark,
              fontSize: wordmarkFontSize,
              lineHeight: Math.round(wordmarkFontSize * 1.15),
            },
          ]}
        >
          MiBabysitter
        </Text>
        {subtitle ? (
          <Text
            style={[styles.subtitleHorizontal, { color: palette.subtitle }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  horizontalContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  stackedContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  wordmark: {
    fontFamily: FONTS.bold,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontFamily: FONTS.medium,
    fontSize: 13.5,
    marginTop: 4,
    textAlign: "center",
  },
  subtitleHorizontal: {
    fontFamily: FONTS.medium,
    fontSize: 11.5,
    marginTop: 1,
  },
});
