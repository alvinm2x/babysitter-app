import { COLORS, FONTS, RADII } from "@/theme/tokens";
import {
  PublicVerificationBadges,
  formatVerificationMonthYear,
} from "@/utils/verificationUtils";
import { CheckCircle2, Lock, ShieldCheck } from "lucide-react-native";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

interface VerificationTrustCardProps {
  badges?: PublicVerificationBadges | null;
  verifiedAt?: string | null;
  hasAvatar?: boolean;
  photoUnlocked?: boolean;
  onPressLegal?: () => void;
}

export default function VerificationTrustCard({
  badges,
  verifiedAt,
  hasAvatar = false,
  photoUnlocked = false,
  onPressLegal,
}: VerificationTrustCardProps) {
  const safeBadges = badges || {};
  const inhabilidadesDate = formatVerificationMonthYear(
    safeBadges.inhabilidades_checked_at || verifiedAt,
  );
  const verifiedDate = formatVerificationMonthYear(verifiedAt);

  const items: {
    key: string;
    title: string;
    detail: string;
    lockedIcon?: boolean;
  }[] = [];

  if (safeBadges.identity_checked) {
    items.push({
      key: "identity",
      title: "Identidad confirmada",
      detail: "Titularidad y datos personales validados por el equipo.",
    });
  }

  if (safeBadges.inhabilidades_checked) {
    items.push({
      key: "inhabilidades",
      title: "Registro Nacional de Inhabilidades consultado",
      detail: inhabilidadesDate
        ? `Sin inhabilidades vigentes para trabajar con menores (consulta: ${inhabilidadesDate}).`
        : "Sin inhabilidades vigentes para trabajar con menores.",
    });
  }

  if (safeBadges.interview_done) {
    items.push({
      key: "interview",
      title: "Entrevista personal realizada",
      detail: "Validación directa de experiencia, trato y disponibilidad.",
    });
  }

  if (safeBadges.profile_quality_ok) {
    items.push({
      key: "quality",
      title: "Perfil y trayectoria revisados",
      detail: "Cumple los estándares de calidad y seguridad de MiBabysitter.",
    });
  }

  if (hasAvatar) {
    items.push({
      key: "avatar",
      title: "Foto de rostro verificada",
      detail: photoUnlocked
        ? "Foto desbloqueada para reconocerla al recibirla en tu domicilio."
        : "Protegida por privacidad; se desbloquea automáticamente al confirmar tu reserva.",
      lockedIcon: !photoUnlocked,
    });
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <ShieldCheck
            size={16}
            color={COLORS.statusSuccess}
            strokeWidth={2.1}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>¿Qué revisó MiBabysitter?</Text>
          <Text style={styles.subtitle}>
            Perfil aprobado manualmente por nuestro equipo
            {verifiedDate ? ` · ${verifiedDate}` : ""}
          </Text>
        </View>
      </View>

      {items.length > 0 ? (
        <View style={styles.list}>
          {items.map((item) => (
            <View key={item.key} style={styles.checkRow}>
              {item.lockedIcon ? (
                <Lock
                  size={14}
                  color={COLORS.brandSageDark}
                  strokeWidth={2.1}
                  style={{ marginTop: 2 }}
                />
              ) : (
                <CheckCircle2
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.1}
                  style={{ marginTop: 1 }}
                />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.checkTitle}>{item.title}</Text>
                <Text style={styles.checkDetail}>{item.detail}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.fallbackText}>
          Esta niñera superó la revisión manual de perfil y contacto del equipo
          de MiBabysitter antes de ser publicada.
        </Text>
      )}

      <View style={styles.footerRow}>
        <Text style={styles.legalNote}>
          Diligencia razonable al activar el perfil (sin vínculo laboral).
        </Text>
        {onPressLegal && (
          <TouchableOpacity onPress={onPressLegal} activeOpacity={0.75}>
            <Text style={styles.legalLink}>Ver alcance →</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 11,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: COLORS.statusSuccess,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.brandSageDark,
    marginTop: 1,
  },
  list: {
    gap: 8,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  checkTitle: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  checkDetail: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 16.5,
    marginTop: 1,
  },
  fallbackText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  footerRow: {
    marginTop: 11,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.brandSageBorder,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  legalNote: {
    fontFamily: FONTS.regular,
    fontSize: 11,
    color: COLORS.brandSageDark,
    flexShrink: 1,
  },
  legalLink: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },
});
