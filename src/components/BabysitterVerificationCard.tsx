import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import {
  VerificationStatus,
  getVerificationStatusBadge,
} from "@/utils/verificationUtils";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react-native";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface BabysitterVerificationCardProps {
  verificationStatus: VerificationStatus;
  isActive: boolean;
  reviewFeedback: string | null;
  needsRecheck: boolean;
  togglingActive: boolean;
  isProfileTab: boolean;
  statusFeedback?: string | null;
  onGoToProfile: () => void;
  onOpenSupport: () => void;
  onToggleActive: () => void;
}

export default function BabysitterVerificationCard({
  verificationStatus,
  isActive,
  reviewFeedback,
  needsRecheck,
  togglingActive,
  isProfileTab,
  statusFeedback,
  onGoToProfile,
  onOpenSupport,
  onToggleActive,
}: BabysitterVerificationCardProps) {
  const badge = getVerificationStatusBadge(verificationStatus, isActive);

  // Si está aprobada y activa fuera de la pestaña Perfil, no ocupa espacio extra en Solicitudes
  if (verificationStatus === "approved" && isActive && !isProfileTab) {
    return null;
  }

  // Si está aprobada (activa en Perfil o en pausa en cualquier pestaña)
  if (verificationStatus === "approved") {
    return (
      <View
        style={[
          styles.card,
          isActive ? styles.cardApproved : styles.cardPaused,
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.titleGroup}>
            {isActive ? (
              <ShieldCheck
                size={18}
                color={COLORS.statusSuccess}
                strokeWidth={2.1}
              />
            ) : (
              <PauseCircle
                size={18}
                color={COLORS.textSecondary}
                strokeWidth={2.1}
              />
            )}
            <Text
              style={[
                styles.title,
                isActive ? { color: COLORS.statusSuccess } : null,
              ]}
            >
              {isActive ? "Perfil Verificado y Visible" : "Perfil en Pausa"}
            </Text>
          </View>

          <View
            style={[
              styles.pill,
              { backgroundColor: badge.bg, borderColor: badge.border },
            ]}
          >
            <Text style={[styles.pillText, { color: badge.text }]}>
              {badge.label}
            </Text>
          </View>
        </View>

        <Text style={styles.desc}>
          {isActive
            ? "Apareces visible para las familias en tus comunas y horarios. Puedes pausar tu perfil cuando salgas de vacaciones sin perder tu verificación."
            : "Estás oculta temporalmente de nuevas búsquedas. Tus turnos ya confirmados siguen activos y puedes reactivarte cuando quieras."}
        </Text>

        {Boolean(statusFeedback) && (
          <View style={styles.inlineFeedbackPill}>
            <CheckCircle2
              size={13}
              color={COLORS.statusSuccess}
              strokeWidth={2.2}
            />
            <Text style={styles.inlineFeedbackText}>{statusFeedback}</Text>
          </View>
        )}

        {needsRecheck && (
          <View style={styles.recheckNote}>
            <Clock size={13} color={COLORS.brandIndigo} strokeWidth={2} />
            <Text style={styles.recheckNoteText}>
              Editaste tu perfil; sigues activa mientras el equipo revisa tus
              cambios.
            </Text>
          </View>
        )}

        <TouchableOpacity
          style={[
            BUTTON_STYLES.secondary,
            { marginTop: 10, paddingVertical: 10 },
          ]}
          onPress={onToggleActive}
          disabled={togglingActive}
          activeOpacity={0.82}
        >
          {togglingActive ? (
            <ActivityIndicator size="small" color={COLORS.brandIndigo} />
          ) : (
            <View style={styles.btnRow}>
              {isActive ? (
                <PauseCircle
                  size={15}
                  color={COLORS.brandIndigo}
                  strokeWidth={2}
                />
              ) : (
                <PlayCircle
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2}
                />
              )}
              <Text style={BUTTON_STYLES.secondaryText}>
                {isActive
                  ? "Pausar perfil temporalmente"
                  : "Reactivar y volver a estar disponible"}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  // Estados previos a aprobación: Stepper de 3 pasos
  const step1Done =
    verificationStatus === "pending_review" ||
    verificationStatus === "rejected";
  const step2Active = verificationStatus === "pending_review";

  const renderStepper = () => (
    <View style={styles.stepperRow}>
      <View style={styles.stepItem}>
        <View
          style={[
            styles.stepCircle,
            step1Done ? styles.stepCircleDone : styles.stepCircleActive,
          ]}
        >
          {step1Done ? (
            <Check size={12} color={COLORS.textInverse} strokeWidth={3} />
          ) : (
            <Text style={styles.stepNumActive}>1</Text>
          )}
        </View>
        <Text style={styles.stepLabel}>Completa perfil</Text>
      </View>

      <View
        style={[styles.stepConnector, step1Done && styles.stepConnectorDone]}
      />

      <View style={styles.stepItem}>
        <View
          style={[styles.stepCircle, step2Active && styles.stepCircleActive]}
        >
          <Text
            style={step2Active ? styles.stepNumActive : styles.stepNumInactive}
          >
            2
          </Text>
        </View>
        <Text style={styles.stepLabel}>Revisión 24–48h</Text>
      </View>

      <View style={styles.stepConnector} />

      <View style={styles.stepItem}>
        <View style={styles.stepCircle}>
          <Text style={styles.stepNumInactive}>3</Text>
        </View>
        <Text style={styles.stepLabel}>Activa</Text>
      </View>
    </View>
  );

  if (verificationStatus === "pending_review") {
    return (
      <View style={[styles.card, styles.cardPending]}>
        <View style={styles.topRow}>
          <View style={styles.titleGroup}>
            <UserCheck size={18} color={COLORS.brandIndigo} strokeWidth={2} />
            <Text style={[styles.title, { color: COLORS.brandIndigo }]}>
              Perfil en revisión
            </Text>
          </View>
          <View
            style={[
              styles.pill,
              { backgroundColor: badge.bg, borderColor: badge.border },
            ]}
          >
            <Text style={[styles.pillText, { color: badge.text }]}>
              {badge.label}
            </Text>
          </View>
        </View>

        {renderStepper()}

        <Text style={styles.desc}>
          Recibimos tu perfil completo. Nuestro equipo revisará tus datos y te
          contactará en las próximas{" "}
          <Text style={styles.bold}>24 a 48 horas hábiles</Text> para activar tu
          sello <Text style={styles.bold}>Perfil Verificado</Text>.
        </Text>

        <TouchableOpacity
          style={[
            BUTTON_STYLES.secondary,
            { marginTop: 10, paddingVertical: 10 },
          ]}
          onPress={onOpenSupport}
          activeOpacity={0.82}
        >
          <View style={styles.btnRow}>
            <ShieldCheck
              size={15}
              color={COLORS.brandPeachDark}
              strokeWidth={2}
            />
            <Text style={BUTTON_STYLES.secondaryText}>Escribir a Soporte</Text>
          </View>
        </TouchableOpacity>
      </View>
    );
  }

  if (verificationStatus === "changes_requested") {
    return (
      <View style={[styles.card, styles.cardChanges]}>
        <View style={styles.topRow}>
          <View style={styles.titleGroup}>
            <AlertTriangle
              size={18}
              color={COLORS.statusWarn}
              strokeWidth={2}
            />
            <Text style={[styles.title, { color: COLORS.statusWarn }]}>
              Ajuste solicitado
            </Text>
          </View>
          <View
            style={[
              styles.pill,
              { backgroundColor: badge.bg, borderColor: badge.border },
            ]}
          >
            <Text style={[styles.pillText, { color: badge.text }]}>
              {badge.label}
            </Text>
          </View>
        </View>

        {renderStepper()}

        <Text style={styles.desc}>
          Estamos muy cerca de activar tu perfil. Por favor realiza este ajuste
          y guarda los cambios para volver a revisión prioritaria:
        </Text>

        {reviewFeedback ? (
          <View style={styles.feedbackBox}>
            <Text style={styles.feedbackText}>“{reviewFeedback}”</Text>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          {!isProfileTab && (
            <TouchableOpacity
              style={[BUTTON_STYLES.primary, { flex: 1, paddingVertical: 10 }]}
              onPress={onGoToProfile}
              activeOpacity={0.85}
            >
              <Text style={BUTTON_STYLES.primaryText}>Ir a Mi Perfil</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[BUTTON_STYLES.secondary, { flex: 1, paddingVertical: 10 }]}
            onPress={onOpenSupport}
            activeOpacity={0.82}
          >
            <Text style={BUTTON_STYLES.secondaryText}>Escribir a Soporte</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (verificationStatus === "rejected") {
    return (
      <View style={[styles.card, styles.cardRejected]}>
        <View style={styles.topRow}>
          <View style={styles.titleGroup}>
            <XCircle size={18} color={COLORS.statusDanger} strokeWidth={2} />
            <Text style={[styles.title, { color: COLORS.statusDanger }]}>
              Perfil no aprobado
            </Text>
          </View>
          <View
            style={[
              styles.pill,
              { backgroundColor: badge.bg, borderColor: badge.border },
            ]}
          >
            <Text style={[styles.pillText, { color: badge.text }]}>
              {badge.label}
            </Text>
          </View>
        </View>

        <Text style={styles.desc}>
          En esta oportunidad tu perfil no fue activado para recibir reservas.
          Si tienes dudas, puedes escribir directamente a nuestro equipo.
        </Text>

        {reviewFeedback ? (
          <View style={styles.feedbackBox}>
            <Text style={styles.feedbackText}>“{reviewFeedback}”</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[
            BUTTON_STYLES.secondary,
            { marginTop: 10, paddingVertical: 10 },
          ]}
          onPress={onOpenSupport}
          activeOpacity={0.82}
        >
          <Text style={BUTTON_STYLES.secondaryText}>Contactar a Soporte</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // incomplete
  return (
    <View style={[styles.card, styles.cardIncomplete]}>
      <View style={styles.topRow}>
        <View style={styles.titleGroup}>
          <Clock size={17} color={COLORS.brandPeachDark} strokeWidth={2} />
          <Text style={[styles.title, { color: COLORS.brandPeachDark }]}>
            Activa tu perfil profesional
          </Text>
        </View>
        <View
          style={[
            styles.pill,
            { backgroundColor: badge.bg, borderColor: badge.border },
          ]}
        >
          <Text style={[styles.pillText, { color: badge.text }]}>
            {badge.label}
          </Text>
        </View>
      </View>

      {renderStepper()}

      <Text style={styles.desc}>
        Completa tus datos, biografía, tarifa, comunas y disponibilidad en{" "}
        <Text style={styles.bold}>Mi Perfil</Text> para enviarlo a revisión del
        equipo y aparecer visible para las familias.
      </Text>

      {!isProfileTab && (
        <TouchableOpacity
          style={[
            BUTTON_STYLES.primary,
            { marginTop: 10, paddingVertical: 10 },
          ]}
          onPress={onGoToProfile}
          activeOpacity={0.85}
        >
          <Text style={BUTTON_STYLES.primaryText}>Completar Mi Perfil</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 15,
    marginBottom: 14,
    ...SHADOWS.subtle,
  },
  cardApproved: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
    borderLeftColor: COLORS.brandSage,
  },
  cardPaused: {
    backgroundColor: COLORS.bgSurface,
    borderColor: COLORS.borderStrong,
    borderLeftColor: COLORS.textMuted,
  },
  cardPending: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
    borderLeftColor: COLORS.brandIndigo,
  },
  cardChanges: {
    backgroundColor: COLORS.statusWarnSoft,
    borderColor: COLORS.statusWarnBorder,
    borderLeftColor: COLORS.statusWarn,
  },
  cardRejected: {
    backgroundColor: COLORS.statusDangerSoft,
    borderColor: COLORS.statusDangerBorder,
    borderLeftColor: COLORS.statusDanger,
  },
  cardIncomplete: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
    borderLeftColor: COLORS.brandPeach,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  titleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  pill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  pillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  desc: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  bold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  inlineFeedbackPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 9,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
  },
  inlineFeedbackText: {
    flex: 1,
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  recheckNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    padding: 8,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
  },
  recheckNoteText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginVertical: 10,
    paddingHorizontal: 2,
  },
  stepItem: {
    alignItems: "center",
    gap: 4,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  stepCircleActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  stepCircleDone: {
    backgroundColor: COLORS.brandSage,
    borderColor: COLORS.brandSage,
  },
  stepNumActive: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.textInverse,
  },
  stepNumInactive: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.textMuted,
  },
  stepLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  stepConnector: {
    flex: 1,
    height: 2,
    backgroundColor: COLORS.borderSubtle,
    marginHorizontal: 6,
    marginBottom: 14,
  },
  stepConnectorDone: {
    backgroundColor: COLORS.brandSage,
  },
  feedbackBox: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
    marginTop: 10,
  },
  feedbackText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.textPrimary,
    lineHeight: 19,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
});
