import SitterAvatar from "@/components/SitterAvatar";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import {
  ScreeningRecordData,
  VerificationStatus,
  formatVerificationMonthYear,
  getVerificationStatusBadge,
  validateBioNoContactInfo,
} from "@/utils/verificationUtils";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  Save,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

export interface ScreeningModalSitter {
  id: string;
  displayName: string;
  displayFirstName: string;
  firstName?: string;
  lastName?: string;
  avatarPath?: string | null;
  avatarSignedUrl?: string | null;
  phone: string;
  bio: string;
  hourlyRate: number;
  experienceYears: number;
  zones: string[];
  days: string[];
  shifts: string[];
  missingFields: string[];
  verificationStatus: VerificationStatus;
  isActive: boolean;
  verifiedAt: string | null;
  reviewFeedback: string | null;
  needsRecheck: boolean;
  acceptedJobsCount: number;
  completedJobsCount: number;
}

interface BabysitterScreeningModalProps {
  visible: boolean;
  onClose: () => void;
  adminUserId: string;
  sitter: ScreeningModalSitter | null;
  initialRecord: ScreeningRecordData | null;
  onUpdated: () => Promise<void> | void;
}

const REGISTRO_CIVIL_INHABILIDADES_URL =
  "https://inhabilidades.srcei.cl/ConsInhab/consultaInhabilidad.do";

const FEEDBACK_TEMPLATES = [
  {
    id: "photo",
    label: "Pedir foto válida",
    text: "Por favor sube una foto de perfil nítida donde aparezcas solo tú (sin niños ni terceras personas), con buena luz y rostro despejado. Tu foto nunca será pública en búsquedas.",
  },
  {
    id: "bio_contact",
    label: "Quitar contacto de bio",
    text: "Por favor quita teléfonos, correos o redes sociales de tu biografía pública. Por seguridad, el contacto se comparte solo al confirmar una reserva.",
  },
];

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
};

const confirmAction = (
  title: string,
  message: string,
  onConfirm: () => void,
  confirmLabel = "Confirmar",
  isDestructive = false,
) => {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      const ok = window.confirm(`${title}\n\n${message}`);
      if (ok) onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancelar", style: "cancel" },
    {
      text: confirmLabel,
      style: isDestructive ? "destructive" : "default",
      onPress: onConfirm,
    },
  ]);
};

export default function BabysitterScreeningModal({
  visible,
  onClose,
  adminUserId,
  sitter,
  initialRecord,
  onUpdated,
}: BabysitterScreeningModalProps) {
  const [identityChecked, setIdentityChecked] = useState(false);
  const [inhabilidadesChecked, setInhabilidadesChecked] = useState(false);
  const [interviewDone, setInterviewDone] = useState(false);
  const [profileQualityOk, setProfileQualityOk] = useState(false);
  const [adminNotes, setAdminNotes] = useState("");
  const [feedbackDraft, setFeedbackDraft] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !sitter) return;
    setIdentityChecked(Boolean(initialRecord?.identity_checked));
    setInhabilidadesChecked(Boolean(initialRecord?.inhabilidades_checked));
    setInterviewDone(Boolean(initialRecord?.interview_done));
    setProfileQualityOk(Boolean(initialRecord?.profile_quality_ok));
    setAdminNotes(initialRecord?.admin_notes || "");
    setFeedbackDraft(sitter.reviewFeedback || "");
  }, [visible, sitter, initialRecord]);

  if (!sitter) return null;

  const statusBadge = getVerificationStatusBadge(
    sitter.verificationStatus,
    sitter.isActive,
  );
  const bioCheck = validateBioNoContactInfo(sitter.bio);
  const inhabilidadesDateLabel = formatVerificationMonthYear(
    initialRecord?.inhabilidades_checked_at,
  );
  const checkedCount = [
    identityChecked,
    inhabilidadesChecked,
    interviewDone,
    profileQualityOk,
  ].filter(Boolean).length;

  const hasPhoto = Boolean(sitter.avatarPath);
  const nameParts = String(sitter.displayName || "")
    .trim()
    .split(/\s+/);
  const derivedFirstName = sitter.firstName || nameParts[0] || "";
  const derivedLastName = sitter.lastName || nameParts.slice(1).join(" ") || "";

  const upsertScreeningRecord = async () => {
    const nowIso = new Date().toISOString();
    const inhabilidadesAt = inhabilidadesChecked
      ? initialRecord?.inhabilidades_checked_at || nowIso
      : null;

    const { error } = await supabase
      .from("babysitter_screening_records")
      .upsert(
        {
          babysitter_id: sitter.id,
          identity_checked: identityChecked,
          inhabilidades_checked: inhabilidadesChecked,
          inhabilidades_checked_at: inhabilidadesAt,
          interview_done: interviewDone,
          profile_quality_ok: profileQualityOk,
          admin_notes: adminNotes.trim() || null,
          reviewed_by: adminUserId || null,
          updated_at: nowIso,
        },
        { onConflict: "babysitter_id" },
      );

    if (error) throw error;
  };

  const sendFeedbackToSupportThread = async (feedbackText: string) => {
    if (!adminUserId) return;
    try {
      let threadId: string | null = null;
      const { data: existing } = await supabase
        .from("support_threads")
        .select("id")
        .eq("user_id", sitter.id)
        .maybeSingle();

      if (existing?.id) {
        threadId = existing.id;
      } else {
        const { data: created } = await supabase
          .from("support_threads")
          .insert({ user_id: sitter.id, user_role: "babysitter" })
          .select("id")
          .single();
        threadId = created?.id || null;
      }

      if (!threadId) return;

      await supabase.from("messages").insert({
        support_thread_id: threadId,
        sender_id: adminUserId,
        receiver_id: sitter.id,
        sender_role: "admin",
        content: `Hola ${sitter.displayFirstName}, revisamos tu perfil para activarlo y necesitamos este pequeño ajuste: ${feedbackText}. Apenas lo guardes en "Mi Perfil", volverá a revisión prioritaria.`,
      });
    } catch (err) {
      console.error("No se pudo copiar feedback al hilo de soporte:", err);
    }
  };

  const triggerVerificationEmail = async (
    type: "approved" | "changes_requested",
  ) => {
    try {
      await supabase.functions.invoke("notify-babysitter-verification", {
        body: { type, babysitterId: sitter.id },
      });
    } catch (err) {
      console.error("No se pudo disparar correo de verificación:", err);
    }
  };

  const handleSaveChecklistOnly = async (clearRecheck = false) => {
    setBusyAction(clearRecheck ? "recheck" : "save");
    try {
      await upsertScreeningRecord();

      if (clearRecheck) {
        const { error } = await supabase
          .from("babysitter_profiles")
          .update({ needs_recheck: false })
          .eq("id", sitter.id);
        if (error) throw error;
      }

      await onUpdated();
      showAlert(
        clearRecheck ? "Re-chequeo aprobado" : "Checklist guardado",
        clearRecheck
          ? `Los cambios de ${sitter.displayName} fueron revisados y el aviso se limpió.`
          : "Las notas y controles de screening quedaron guardados.",
      );
      if (clearRecheck) onClose();
    } catch (err: any) {
      showAlert("Error al guardar", err?.message || "Intenta nuevamente.");
    } finally {
      setBusyAction(null);
    }
  };

  const executeApprove = async () => {
    setBusyAction("approve");
    try {
      await upsertScreeningRecord();

      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from("babysitter_profiles")
        .update({
          verification_status: "approved",
          is_active: true,
          verified_at: sitter.verifiedAt || nowIso,
          review_feedback: null,
          needs_recheck: false,
        })
        .eq("id", sitter.id);

      if (error) throw error;

      await supabase.from("notifications").insert([
        {
          user_id: sitter.id,
          title: "✅ ¡Tu perfil fue verificado y publicado!",
          message:
            "Ya apareces visible con el sello Perfil Verificado para las familias de tus comunas.",
        },
      ]);

      await triggerVerificationEmail("approved");
      await onUpdated();

      showAlert(
        "Perfil aprobado",
        `${sitter.displayName} quedó publicada con sello Perfil Verificado y fue notificada por correo y en la app.`,
      );
      onClose();
    } catch (err: any) {
      showAlert("Error al aprobar", err?.message || "Intenta nuevamente.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprovePress = () => {
    // Foto obligatoria para aprobar nuevas postulantes (#36)
    if (!hasPhoto) {
      if (!feedbackDraft.trim()) {
        setFeedbackDraft(FEEDBACK_TEMPLATES[0].text);
      }
      showAlert(
        "Foto de perfil obligatoria",
        `${sitter.displayName} aún no ha subido su foto de perfil. Para aprobar nuevas niñeras primero debemos validar su foto (solo ella, sin niños). Dejamos listo el mensaje abajo en "Pedir ajustes" para solicitársela.`,
      );
      return;
    }

    const missingChecks: string[] = [];
    if (!identityChecked) missingChecks.push("Identidad confirmada");
    if (!inhabilidadesChecked)
      missingChecks.push("Inhabilidades Registro Civil");
    if (!interviewDone) missingChecks.push("Entrevista / contacto");
    if (!profileQualityOk) missingChecks.push("Bio limpia y perfil completo");

    if (missingChecks.length > 0) {
      confirmAction(
        "Aprobar con controles pendientes",
        `Aún faltan marcar estos controles:\n• ${missingChecks.join("\n• ")}\n\n¿Confirmas que deseas aprobar y publicar a ${sitter.displayName} de todas formas?`,
        executeApprove,
        "Sí, aprobar y publicar",
        false,
      );
      return;
    }

    executeApprove();
  };

  const handleRequestChanges = async () => {
    const cleanFeedback = feedbackDraft.trim();
    if (cleanFeedback.length < 6) {
      showAlert(
        "Detalle requerido",
        "Escribe brevemente qué ajuste debe hacer la niñera en su perfil antes de enviarlo.",
      );
      return;
    }

    setBusyAction("changes");
    try {
      await upsertScreeningRecord();

      const { error } = await supabase
        .from("babysitter_profiles")
        .update({
          verification_status: "changes_requested",
          review_feedback: cleanFeedback,
          needs_recheck: false,
        })
        .eq("id", sitter.id);

      if (error) throw error;

      await Promise.all([
        sendFeedbackToSupportThread(cleanFeedback),
        supabase.from("notifications").insert([
          {
            user_id: sitter.id,
            title: "📝 Ajuste solicitado en tu perfil",
            message:
              cleanFeedback.length > 110
                ? `${cleanFeedback.slice(0, 107)}...`
                : cleanFeedback,
          },
        ]),
      ]);

      await triggerVerificationEmail("changes_requested");
      await onUpdated();

      showAlert(
        "Ajustes enviados",
        `Se guardó el feedback, se envió al Chat de Soporte y se notificó a ${sitter.displayName}.`,
      );
      onClose();
    } catch (err: any) {
      showAlert(
        "Error al pedir ajustes",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleActive = () => {
    const nextActive = !sitter.isActive;
    const executeToggle = async () => {
      setBusyAction("toggle_active");
      try {
        const { error } = await supabase
          .from("babysitter_profiles")
          .update({ is_active: nextActive })
          .eq("id", sitter.id);
        if (error) throw error;

        await onUpdated();
        showAlert(
          nextActive ? "Perfil reactivado" : "Perfil pausado",
          nextActive
            ? `${sitter.displayName} vuelve a aparecer disponible en las búsquedas.`
            : `${sitter.displayName} fue pausada temporalmente sin perder su verificación.`,
        );
        onClose();
      } catch (err: any) {
        showAlert("Error", err?.message || "No se pudo cambiar el estado.");
      } finally {
        setBusyAction(null);
      }
    };

    if (!nextActive && sitter.acceptedJobsCount > 0) {
      confirmAction(
        "Pausar perfil con turnos activos",
        `${sitter.displayName} tiene ${sitter.acceptedJobsCount} ${sitter.acceptedJobsCount === 1 ? "turno confirmado" : "turnos confirmados"}. Pausar su perfil solo la ocultará de nuevas búsquedas, sin cancelar sus turnos actuales. ¿Continuar?`,
        executeToggle,
        "Pausar perfil",
        false,
      );
      return;
    }

    executeToggle();
  };

  const handleRejectPress = () => {
    const activeShiftWarn =
      sitter.acceptedJobsCount > 0
        ? `\n\nATENCIÓN: Tiene ${sitter.acceptedJobsCount} ${sitter.acceptedJobsCount === 1 ? "turno aceptado vigente" : "turnos aceptados vigentes"}. Coordina primero su reasignación o cancelación desde Alertas/Escrow.`
        : "";

    confirmAction(
      "Rechazar perfil de niñera",
      `¿Confirmas marcar a ${sitter.displayName} como "No aprobada"? Quedará oculta para las familias y no podrá reactivarse por sí sola.${activeShiftWarn}`,
      async () => {
        setBusyAction("reject");
        try {
          await upsertScreeningRecord();
          const { error } = await supabase
            .from("babysitter_profiles")
            .update({
              verification_status: "rejected",
              is_active: false,
              review_feedback: feedbackDraft.trim() || null,
              needs_recheck: false,
            })
            .eq("id", sitter.id);
          if (error) throw error;

          await onUpdated();
          showAlert(
            "Perfil rechazado",
            `${sitter.displayName} quedó marcada como No aprobada.`,
          );
          onClose();
        } catch (err: any) {
          showAlert("Error al rechazar", err?.message || "Intenta nuevamente.");
        } finally {
          setBusyAction(null);
        }
      },
      "Sí, rechazar",
      true,
    );
  };

  const isBusy = Boolean(busyAction);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <View style={styles.headerTopRow}>
                <ClipboardCheck
                  size={16}
                  color={COLORS.brandIndigo}
                  strokeWidth={2}
                />
                <Text style={styles.headerKicker}>Screening Manual</Text>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor: statusBadge.bg,
                      borderColor: statusBadge.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.statusPillText, { color: statusBadge.text }]}
                  >
                    {statusBadge.label}
                  </Text>
                </View>
                {sitter.needsRecheck && (
                  <View style={styles.recheckPill}>
                    <Text style={styles.recheckPillText}>Re-chequear</Text>
                  </View>
                )}
              </View>
              <Text style={styles.title}>{sitter.displayName}</Text>
              <Text style={styles.subtitle}>
                {sitter.phone || "Sin WhatsApp"} ·{" "}
                {sitter.hourlyRate >= 10000
                  ? `$${new Intl.NumberFormat("es-CL").format(sitter.hourlyRate)}/hr`
                  : "Sin tarifa"}{" "}
                · {sitter.experienceYears} años exp.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              disabled={isBusy}
              accessibilityLabel="Cerrar screening"
            >
              <X size={18} color={COLORS.textSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* REVISIÓN VISUAL DE FOTO DE PERFIL PRIVADA (#36) */}
            <View
              style={[
                styles.photoReviewCard,
                !hasPhoto && styles.photoReviewCardMissing,
              ]}
            >
              <SitterAvatar
                avatarPath={sitter.avatarPath}
                signedUrl={sitter.avatarSignedUrl}
                unlocked={true}
                firstName={derivedFirstName}
                lastName={derivedLastName}
                size={68}
                showExpandable={true}
                isVerified={sitter.verificationStatus === "approved"}
                viewerNote="Vista interna de Operaciones. Valida que aparezca solo la postulante (sin niños, filtros extremos ni datos de contacto)."
              />
              <View style={{ flex: 1 }}>
                <View style={styles.photoHeaderRow}>
                  <Camera
                    size={14}
                    color={
                      hasPhoto ? COLORS.statusSuccess : COLORS.brandPeachDark
                    }
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      styles.photoTitle,
                      !hasPhoto && { color: COLORS.brandPeachDark },
                    ]}
                  >
                    {hasPhoto
                      ? "Foto cargada (toca para ampliar)"
                      : "Falta foto de perfil"}
                  </Text>
                </View>
                <Text style={styles.photoDesc}>
                  {hasPhoto
                    ? "Verifica que aparezca solo la postulante, con rostro nítido y sin niños (Ley 21.430) ni texto/teléfonos."
                    : "Obligatoria para aprobar nuevas niñeras. Puedes solicitarla en 1 clic usando el chip rápido en 'Pedir ajustes'."}
                </Text>
              </View>
            </View>

            {/* ALERTA DE BIO CON DATOS DE CONTACTO O CAMPOS FALTANTES */}
            {!bioCheck.isValid && (
              <View style={styles.warnBanner}>
                <AlertTriangle
                  size={15}
                  color={COLORS.statusWarn}
                  strokeWidth={2}
                />
                <Text style={styles.warnBannerText}>
                  Bio con posible dato de contacto: {bioCheck.reason}
                </Text>
              </View>
            )}

            {sitter.missingFields.length > 0 && (
              <View style={styles.warnBanner}>
                <AlertTriangle
                  size={15}
                  color={COLORS.brandPeachDark}
                  strokeWidth={2}
                />
                <Text style={styles.warnBannerText}>
                  Campos pendientes del perfil:{" "}
                  {sitter.missingFields.join(", ")}
                </Text>
              </View>
            )}

            {/* RESUMEN DEL PERFIL PÚBLICO */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Biografía y cobertura</Text>
              <Text style={styles.bioText}>
                {sitter.bio || "Sin biografía registrada."}
              </Text>
              <View style={styles.metaDivider} />
              <Text style={styles.metaLine}>
                <Text style={styles.bold}>Comunas: </Text>
                {sitter.zones.length > 0 ? sitter.zones.join(", ") : "Ninguna"}
              </Text>
              <Text style={styles.metaLine}>
                <Text style={styles.bold}>Días: </Text>
                {sitter.days.length > 0 ? sitter.days.join(", ") : "Ninguno"}
              </Text>
              <Text style={styles.metaLine}>
                <Text style={styles.bold}>Bloques: </Text>
                {sitter.shifts.length > 0
                  ? sitter.shifts.join(" · ")
                  : "Ninguno"}
              </Text>
            </View>

            {/* CHECKLIST DE SCREENING (4 CONTROLES) */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.inlineRow}>
                  <ShieldCheck
                    size={16}
                    color={COLORS.brandSage}
                    strokeWidth={2}
                  />
                  <Text style={styles.sectionTitle}>
                    Controles de verificación ({checkedCount}/4)
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.externalLinkBtn}
                  onPress={() =>
                    Linking.openURL(REGISTRO_CIVIL_INHABILIDADES_URL)
                  }
                >
                  <Text style={styles.externalLinkText}>Registro Civil</Text>
                  <ExternalLink
                    size={12}
                    color={COLORS.brandIndigo}
                    strokeWidth={2.2}
                  />
                </TouchableOpacity>
              </View>

              <Text style={styles.sectionHint}>
                Los controles marcados se muestran como verificación
                transparente a las familias (nunca tus notas privadas).
              </Text>

              {[
                {
                  key: "identity",
                  checked: identityChecked,
                  toggle: () => setIdentityChecked((v) => !v),
                  title: "Identidad confirmada",
                  desc: "Titularidad, rostro y datos personales validados (sin guardar foto de carnet).",
                },
                {
                  key: "inhabilidades",
                  checked: inhabilidadesChecked,
                  toggle: () => setInhabilidadesChecked((v) => !v),
                  title: "Inhabilidades Registro Civil (sin registro)",
                  desc: inhabilidadesDateLabel
                    ? `Última consulta registrada: ${inhabilidadesDateLabel}.`
                    : "Consulta en Registro Nacional de Inhabilidades para trabajar con menores.",
                },
                {
                  key: "interview",
                  checked: interviewDone,
                  toggle: () => setInterviewDone((v) => !v),
                  title: "Entrevista / contacto completado",
                  desc: "Validación humana de experiencia, trato y disponibilidad real.",
                },
                {
                  key: "quality",
                  checked: profileQualityOk,
                  toggle: () => setProfileQualityOk((v) => !v),
                  title: "Bio limpia, foto válida y perfil completo",
                  desc: "Redacción clara, foto solo de la postulante (sin niños) y sin teléfonos expuestos.",
                },
              ].map((item) => (
                <TouchableOpacity
                  key={item.key}
                  style={[
                    styles.checkRow,
                    item.checked && styles.checkRowChecked,
                  ]}
                  onPress={item.toggle}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.checkbox,
                      item.checked && styles.checkboxChecked,
                    ]}
                  >
                    {item.checked && (
                      <Check
                        size={13}
                        color={COLORS.textInverse}
                        strokeWidth={3}
                      />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.checkTitle}>{item.title}</Text>
                    <Text style={styles.checkDesc}>{item.desc}</Text>
                  </View>
                </TouchableOpacity>
              ))}

              <Text style={[styles.inputLabel, { marginTop: 10 }]}>
                Notas internas de Operaciones (solo Admin, privadas)
              </Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Ej: Entrevistada por videollamada el 24/12, estudiante de Pedagogía, excelente disposición..."
                placeholderTextColor={COLORS.textMuted}
                value={adminNotes}
                onChangeText={setAdminNotes}
                multiline
              />

              <TouchableOpacity
                style={BUTTON_STYLES.secondary}
                onPress={() => handleSaveChecklistOnly(false)}
                disabled={isBusy}
                activeOpacity={0.8}
              >
                {busyAction === "save" ? (
                  <ActivityIndicator size="small" color={COLORS.brandIndigo} />
                ) : (
                  <View style={styles.btnRow}>
                    <Save
                      size={15}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                    <Text style={BUTTON_STYLES.secondaryText}>
                      Guardar avance sin cambiar estado
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            {/* DECISIÓN: APROBAR, RE-CHEQUEAR, PEDIR AJUSTES, PAUSAR O RECHAZAR */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Decisión operativa</Text>

              {sitter.needsRecheck &&
                sitter.verificationStatus === "approved" && (
                  <TouchableOpacity
                    style={[
                      BUTTON_STYLES.primary,
                      { marginBottom: 10, backgroundColor: COLORS.brandSage },
                    ]}
                    onPress={() => handleSaveChecklistOnly(true)}
                    disabled={isBusy}
                    activeOpacity={0.85}
                  >
                    {busyAction === "recheck" ? (
                      <ActivityIndicator
                        size="small"
                        color={COLORS.textInverse}
                      />
                    ) : (
                      <View style={styles.btnRow}>
                        <CheckCircle2
                          size={16}
                          color={COLORS.textInverse}
                          strokeWidth={2}
                        />
                        <Text style={BUTTON_STYLES.primaryText}>
                          Confirmar cambios (limpiar re-chequeo)
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                )}

              {sitter.verificationStatus !== "approved" && (
                <TouchableOpacity
                  style={[
                    BUTTON_STYLES.primary,
                    { marginBottom: 12 },
                    !hasPhoto && { opacity: 0.65 },
                  ]}
                  onPress={handleApprovePress}
                  disabled={isBusy}
                  activeOpacity={0.85}
                >
                  {busyAction === "approve" ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.textInverse}
                    />
                  ) : (
                    <View style={styles.btnRow}>
                      <CheckCircle2
                        size={16}
                        color={COLORS.textInverse}
                        strokeWidth={2}
                      />
                      <Text style={BUTTON_STYLES.primaryText}>
                        {hasPhoto
                          ? "Aprobar y publicar perfil"
                          : "Falta foto para aprobar"}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}

              {sitter.verificationStatus === "approved" && (
                <TouchableOpacity
                  style={[BUTTON_STYLES.secondary, { marginBottom: 12 }]}
                  onPress={handleToggleActive}
                  disabled={isBusy}
                  activeOpacity={0.8}
                >
                  {busyAction === "toggle_active" ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.brandIndigo}
                    />
                  ) : (
                    <View style={styles.btnRow}>
                      {sitter.isActive ? (
                        <PauseCircle
                          size={16}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                      ) : (
                        <PlayCircle
                          size={16}
                          color={COLORS.statusSuccess}
                          strokeWidth={2}
                        />
                      )}
                      <Text style={BUTTON_STYLES.secondaryText}>
                        {sitter.isActive
                          ? "Pausar perfil temporalmente"
                          : "Reactivar perfil en búsquedas"}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}

              <Text style={styles.inputLabel}>
                Mensaje para la niñera (si pides ajustes o rechazas)
              </Text>

              <View style={styles.templateChipsRow}>
                {FEEDBACK_TEMPLATES.map((tpl) => (
                  <TouchableOpacity
                    key={tpl.id}
                    style={styles.templateChip}
                    onPress={() => setFeedbackDraft(tpl.text)}
                    disabled={isBusy}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.templateChipText}>+ {tpl.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={[styles.input, { minHeight: 72 }]}
                placeholder="Ej: Por favor sube una foto nítida donde aparezcas solo tú (sin niños)..."
                placeholderTextColor={COLORS.textMuted}
                value={feedbackDraft}
                onChangeText={setFeedbackDraft}
                multiline
              />

              <TouchableOpacity
                style={[BUTTON_STYLES.secondary, { marginBottom: 8 }]}
                onPress={handleRequestChanges}
                disabled={isBusy}
                activeOpacity={0.8}
              >
                {busyAction === "changes" ? (
                  <ActivityIndicator size="small" color={COLORS.brandIndigo} />
                ) : (
                  <Text style={BUTTON_STYLES.secondaryText}>
                    Pedir ajustes (notifica en app, chat y correo)
                  </Text>
                )}
              </TouchableOpacity>

              {sitter.verificationStatus !== "rejected" && (
                <TouchableOpacity
                  style={BUTTON_STYLES.ghostDanger}
                  onPress={handleRejectPress}
                  disabled={isBusy}
                >
                  <View style={styles.btnRow}>
                    <XCircle
                      size={15}
                      color={COLORS.statusDanger}
                      strokeWidth={2}
                    />
                    <Text style={BUTTON_STYLES.ghostDangerText}>
                      Rechazar perfil
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.bgCanvas,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    height: "90%",
    maxWidth: 620,
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    backgroundColor: COLORS.bgSurface,
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
    marginBottom: 5,
  },
  headerKicker: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  statusPill: {
    paddingVertical: 2,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  recheckPill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.statusWarnSoft,
    borderWidth: 1,
    borderColor: COLORS.statusWarnBorder,
  },
  recheckPillText: {
    fontFamily: FONTS.bold,
    fontSize: 10.5,
    color: COLORS.statusWarn,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 19,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  photoReviewCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.lg,
    padding: 14,
  },
  photoReviewCardMissing: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  photoHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  photoTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.statusSuccess,
    flexShrink: 1,
  },
  photoDesc: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  warnBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 12,
  },
  warnBannerText: {
    flex: 1,
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandPeachDark,
    lineHeight: 18,
  },
  sectionCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 16,
    ...SHADOWS.subtle,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
    flexWrap: "wrap",
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  sectionHint: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    lineHeight: 17,
    marginBottom: 12,
  },
  externalLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  externalLinkText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  bioText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  metaDivider: {
    height: 1,
    backgroundColor: COLORS.bgSubtle,
    marginVertical: 10,
  },
  metaLine: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 3,
  },
  bold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 8,
  },
  checkRowChecked: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgSurface,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: COLORS.brandSage,
    borderColor: COLORS.brandSage,
  },
  checkTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  checkDesc: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  inputLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  templateChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginBottom: 8,
  },
  templateChip: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  templateChipText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  input: {
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 12,
    textAlignVertical: "top",
  },
  textArea: {
    minHeight: 76,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
});
