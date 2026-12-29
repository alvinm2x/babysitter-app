import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { formatRut } from "@/utils/chileBankUtils";
import { supabase } from "@/utils/supabase";
import { formatChileDateTime } from "@/utils/timeUtils";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Landmark,
  ShieldCheck,
  X,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

interface ManualPaymentInstructions {
  request_id: string;
  status: string;
  payment_status: string;
  payment_mode: string;
  total_amount: number;
  transfer_discount_clp: number;
  payable_amount_clp: number;
  payment_expires_at: string | null;
  parent_marked_paid_at: string | null;
  parent_payment_note: string | null;
  is_configured: boolean;
  provider: string;
  account_holder_name: string;
  rut: string;
  bank_name: string;
  account_type: string;
  account_number: string;
  notification_email: string;
}

interface ManualTransferModalProps {
  visible: boolean;
  requestId: string | null;
  sitterName?: string;
  jobDate?: string;
  jobTime?: string;
  onClose: () => void;
  onMarkedSent?: () => void;
}

const formatCLP = (amount: number) =>
  "$" + new Intl.NumberFormat("es-CL").format(Math.round(amount)) + " CLP";

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function ManualTransferModal({
  visible,
  requestId,
  sitterName,
  jobDate,
  jobTime,
  onClose,
  onMarkedSent,
}: ManualTransferModalProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<ManualPaymentInstructions | null>(null);
  const [note, setNote] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!visible || !requestId) return;
    loadInstructions(requestId);
  }, [visible, requestId]);

  const loadInstructions = async (reqId: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: res, error } = await supabase.rpc(
        "get_manual_payment_instructions",
        { p_request_id: reqId },
      );
      if (error) throw error;
      const parsed = res as ManualPaymentInstructions;
      setData(parsed);
      setNote(parsed?.parent_payment_note || "");
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          "No se pudieron cargar las instrucciones de transferencia.",
      );
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = async (
    key: string,
    value: string,
    fallbackLabel: string,
  ) => {
    const clean = String(value || "").trim();
    if (!clean) return;
    let copied = false;

    try {
      const nav = (globalThis as any)?.navigator;
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(clean);
        copied = true;
      } else if (Platform.OS === "web") {
        const doc = (globalThis as any)?.document;
        if (doc?.createElement && doc?.body) {
          const textarea = doc.createElement("textarea");
          textarea.value = clean;
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          doc.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          copied = Boolean(doc.execCommand && doc.execCommand("copy"));
          doc.body.removeChild(textarea);
        }
      }
    } catch {
      copied = false;
    }

    if (copied) {
      setCopiedKey(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2200);
    } else {
      showAlert(fallbackLabel, clean);
    }
  };

  const handleCopyAll = () => {
    if (!data) return;
    const lines = [
      `Titular: ${data.account_holder_name}`,
      `RUT: ${formatRut(data.rut)}`,
      `Banco: ${data.bank_name}`,
      `Tipo de cuenta: ${data.account_type}`,
      `N° Cuenta: ${data.account_number}`,
      data.notification_email ? `Correo: ${data.notification_email}` : "",
      `Monto exacto a transferir: ${formatCLP(data.payable_amount_clp)}`,
    ]
      .filter(Boolean)
      .join("\n");

    copyToClipboard("all", lines, "Datos de transferencia");
  };

  const handleMarkTransferSent = async () => {
    if (!requestId || submitting) return;
    setSubmitting(true);
    try {
      const { data: res, error } = await supabase.rpc(
        "mark_manual_transfer_sent",
        {
          p_request_id: requestId,
          p_note: note.trim() || null,
        },
      );
      if (error) throw error;

      setData((prev) =>
        prev
          ? {
              ...prev,
              parent_marked_paid_at:
                (res as any)?.parent_marked_paid_at || new Date().toISOString(),
              parent_payment_note: note.trim() || prev.parent_payment_note,
            }
          : prev,
      );
      onMarkedSent?.();
      showAlert(
        "Aviso enviado",
        "Recibimos tu aviso de transferencia. Apenas se acredite el abono, tu Pago Protegido quedará activo y se desbloqueará la foto verificada y WhatsApp.",
      );
    } catch (err: any) {
      showAlert(
        "No se pudo registrar el aviso",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isAlreadyHeld = data?.payment_status === "held";
  const hasMarkedSent = Boolean(data?.parent_marked_paid_at);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.shieldCircle}>
                <ShieldCheck
                  size={18}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.2}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Completar Pago Protegido</Text>
                <Text style={styles.subtitle}>
                  Transferencia directa · Sin recargos
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityLabel="Cerrar"
            >
              <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={COLORS.brandIndigo} />
                <Text style={styles.loadingText}>
                  Cargando datos de transferencia...
                </Text>
              </View>
            ) : errorMsg ? (
              <View style={styles.errorBox}>
                <AlertTriangle
                  size={20}
                  color={COLORS.statusDanger}
                  strokeWidth={2}
                />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : !data ? null : isAlreadyHeld ? (
              <View style={styles.confirmedBox}>
                <CheckCircle2
                  size={28}
                  color={COLORS.statusSuccess}
                  strokeWidth={2}
                />
                <Text style={styles.confirmedTitle}>
                  ¡Tu Pago Protegido ya está acreditado!
                </Text>
                <Text style={styles.confirmedSub}>
                  Tu reserva está confirmada y ya puedes ver la foto verificada
                  y coordinar por chat o WhatsApp desde tu panel.
                </Text>
              </View>
            ) : !data.is_configured ? (
              <View style={styles.warningBox}>
                <AlertTriangle
                  size={20}
                  color={COLORS.brandPeachDark}
                  strokeWidth={2}
                />
                <Text style={styles.warningTitle}>
                  Cuenta recaudadora en configuración
                </Text>
                <Text style={styles.warningSub}>
                  Estamos terminando de habilitar los datos de transferencia.
                  Escríbenos por el chat del turno para asistirte de inmediato.
                </Text>
              </View>
            ) : (
              <>
                {(sitterName || jobDate) && (
                  <View style={styles.shiftMiniCard}>
                    <Text style={styles.shiftMiniText}>
                      <Text style={styles.bold}>Turno:</Text>{" "}
                      {sitterName ? `${sitterName} · ` : ""}
                      {jobDate || ""}
                      {jobTime ? ` (${jobTime})` : ""}
                    </Text>
                    {data.payment_expires_at && (
                      <View style={styles.slaRow}>
                        <Clock
                          size={13}
                          color={COLORS.brandPeachDark}
                          strokeWidth={2}
                        />
                        <Text style={styles.slaText}>
                          Plazo límite:{" "}
                          {formatChileDateTime(data.payment_expires_at)} (CL)
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {/* MONTO ÚNICO EXACTO */}
                <View style={styles.amountHeroBox}>
                  <Text style={styles.amountHeroLabel}>
                    Transfiere este monto exacto
                  </Text>
                  <Text style={styles.amountHeroValue}>
                    {formatCLP(data.payable_amount_clp)}
                  </Text>

                  {data.transfer_discount_clp > 0 && (
                    <Text style={styles.discountNote}>
                      Incluye{" "}
                      <Text style={styles.bold}>
                        -${data.transfer_discount_clp} CLP
                      </Text>{" "}
                      de ajuste único sobre {formatCLP(data.total_amount)} para
                      identificar tu abono al instante sin escribir códigos. La
                      niñera sigue recibiendo su ganancia íntegra.
                    </Text>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.copyHeroBtn,
                      copiedKey === "amount" && styles.copyBtnDone,
                    ]}
                    onPress={() =>
                      copyToClipboard(
                        "amount",
                        String(data.payable_amount_clp),
                        "Monto exacto",
                      )
                    }
                    activeOpacity={0.85}
                  >
                    {copiedKey === "amount" ? (
                      <Check
                        size={14}
                        color={COLORS.textInverse}
                        strokeWidth={2.5}
                      />
                    ) : (
                      <Copy
                        size={14}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                    )}
                    <Text
                      style={[
                        styles.copyHeroBtnText,
                        copiedKey === "amount" && styles.copyBtnDoneText,
                      ]}
                    >
                      {copiedKey === "amount"
                        ? "Monto copiado"
                        : `Copiar monto (${data.payable_amount_clp})`}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* DATOS BANCARIOS DE RECAUDACIÓN */}
                <View style={styles.bankCard}>
                  <View style={styles.bankCardHeader}>
                    <View style={styles.inlineRow}>
                      <Landmark
                        size={15}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.bankCardTitle}>
                        Datos de cuenta MiBabysitter
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.copySmallBtn,
                        copiedKey === "all" && styles.copyBtnDone,
                      ]}
                      onPress={handleCopyAll}
                    >
                      {copiedKey === "all" ? (
                        <Check
                          size={12}
                          color={COLORS.textInverse}
                          strokeWidth={2.4}
                        />
                      ) : (
                        <Copy
                          size={12}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                      )}
                      <Text
                        style={[
                          styles.copySmallBtnText,
                          copiedKey === "all" && styles.copyBtnDoneText,
                        ]}
                      >
                        {copiedKey === "all" ? "Copiado" : "Copiar todo"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Titular</Text>
                    <Text style={styles.bankValue}>
                      {data.account_holder_name}
                    </Text>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>RUT</Text>
                    <TouchableOpacity
                      style={styles.copyInlineTap}
                      onPress={() =>
                        copyToClipboard("rut", formatRut(data.rut), "RUT")
                      }
                    >
                      <Text style={styles.bankValueTabular}>
                        {formatRut(data.rut)}
                      </Text>
                      {copiedKey === "rut" ? (
                        <Check
                          size={13}
                          color={COLORS.statusSuccess}
                          strokeWidth={2.4}
                        />
                      ) : (
                        <Copy
                          size={13}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                      )}
                    </TouchableOpacity>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Banco</Text>
                    <Text style={styles.bankValue}>{data.bank_name}</Text>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Tipo de cuenta</Text>
                    <Text style={styles.bankValue}>{data.account_type}</Text>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>N° de cuenta</Text>
                    <TouchableOpacity
                      style={styles.copyInlineTap}
                      onPress={() =>
                        copyToClipboard(
                          "account",
                          data.account_number,
                          "Número de cuenta",
                        )
                      }
                    >
                      <Text style={styles.bankValueTabular}>
                        {data.account_number}
                      </Text>
                      {copiedKey === "account" ? (
                        <Check
                          size={13}
                          color={COLORS.statusSuccess}
                          strokeWidth={2.4}
                        />
                      ) : (
                        <Copy
                          size={13}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                      )}
                    </TouchableOpacity>
                  </View>

                  {Boolean(data.notification_email) && (
                    <View style={[styles.bankRow, { borderBottomWidth: 0 }]}>
                      <Text style={styles.bankLabel}>Correo comprobante</Text>
                      <TouchableOpacity
                        style={styles.copyInlineTap}
                        onPress={() =>
                          copyToClipboard(
                            "email",
                            data.notification_email,
                            "Correo",
                          )
                        }
                      >
                        <Text style={styles.bankValue} numberOfLines={1}>
                          {data.notification_email}
                        </Text>
                        {copiedKey === "email" ? (
                          <Check
                            size={13}
                            color={COLORS.statusSuccess}
                            strokeWidth={2.4}
                          />
                        ) : (
                          <Copy
                            size={13}
                            color={COLORS.brandIndigo}
                            strokeWidth={2}
                          />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* ESTADO "YA TRANSFERÍ" */}
                {hasMarkedSent ? (
                  <View style={styles.sentNoticeBox}>
                    <View style={styles.inlineRow}>
                      <CheckCircle2
                        size={16}
                        color={COLORS.statusSuccess}
                        strokeWidth={2.2}
                      />
                      <Text style={styles.sentNoticeTitle}>
                        Aviso de transferencia enviado
                      </Text>
                    </View>
                    <Text style={styles.sentNoticeSub}>
                      Recibimos tu confirmación el{" "}
                      {formatChileDateTime(data.parent_marked_paid_at || "")}.
                      Estamos validando el abono en cuenta; apenas se acredite
                      se desbloquearán la foto verificada y los datos de
                      contacto.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.reportBox}>
                    <Text style={styles.reportLabel}>
                      ¿Transferiste desde otra cuenta? (Opcional)
                    </Text>
                    <TextInput
                      style={styles.reportInput}
                      placeholder="Ej: Transferí desde cuenta de Juan Pérez"
                      placeholderTextColor={COLORS.textMuted}
                      value={note}
                      onChangeText={setNote}
                      maxLength={200}
                    />
                    <TouchableOpacity
                      style={[
                        BUTTON_STYLES.primary,
                        submitting && { opacity: 0.65 },
                      ]}
                      onPress={handleMarkTransferSent}
                      disabled={submitting}
                      activeOpacity={0.85}
                    >
                      {submitting ? (
                        <ActivityIndicator
                          color={COLORS.textInverse}
                          size="small"
                        />
                      ) : (
                        <View style={styles.inlineRow}>
                          <CheckCircle2
                            size={16}
                            color={COLORS.textInverse}
                            strokeWidth={2}
                          />
                          <Text style={BUTTON_STYLES.primaryText}>
                            Ya realicé la transferencia
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  </View>
                )}

                <View style={styles.shieldFooterBox}>
                  <ShieldCheck
                    size={14}
                    color={COLORS.statusSuccess}
                    strokeWidth={2.1}
                  />
                  <Text style={styles.shieldFooterText}>
                    Tu Pago Protegido queda resguardado por MiBabysitter hasta
                    el término del turno y cuenta con política de reembolso ante
                    cancelaciones.
                  </Text>
                </View>
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={BUTTON_STYLES.secondary}
              onPress={onClose}
              activeOpacity={0.82}
            >
              <Text style={BUTTON_STYLES.secondaryText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 480,
    maxHeight: "90%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    overflow: "hidden",
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  shieldCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    backgroundColor: COLORS.bgCanvas,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  bold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  centerBox: {
    paddingVertical: 32,
    alignItems: "center",
    gap: 10,
  },
  loadingText: {
    fontFamily: FONTS.medium,
    fontSize: 13.5,
    color: COLORS.textSecondary,
  },
  errorBox: {
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    borderRadius: RADII.md,
    padding: 14,
    alignItems: "center",
    gap: 8,
  },
  errorText: {
    fontFamily: FONTS.medium,
    fontSize: 13.5,
    color: COLORS.statusDanger,
    textAlign: "center",
  },
  confirmedBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  confirmedTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.statusSuccess,
    textAlign: "center",
  },
  confirmedSub: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  warningBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 16,
    alignItems: "center",
    gap: 6,
  },
  warningTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.brandPeachDark,
    textAlign: "center",
  },
  warningSub: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  shiftMiniCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
    gap: 5,
  },
  shiftMiniText: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  slaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  slaText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  amountHeroBox: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1.5,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 16,
    alignItems: "center",
  },
  amountHeroLabel: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: COLORS.brandIndigo,
  },
  amountHeroValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 28,
    color: COLORS.brandIndigoDark,
    marginVertical: 4,
  },
  discountNote: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 17,
    marginBottom: 12,
  },
  copyHeroBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  copyHeroBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  bankCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 14,
  },
  bankCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    gap: 8,
  },
  bankCardTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  copySmallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.sm,
    paddingVertical: 5,
    paddingHorizontal: 9,
  },
  copySmallBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  copyBtnDone: {
    backgroundColor: COLORS.brandSage,
    borderColor: COLORS.brandSage,
  },
  copyBtnDoneText: {
    color: COLORS.textInverse,
  },
  bankRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
    gap: 10,
  },
  bankLabel: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.textMuted,
  },
  bankValue: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    textAlign: "right",
    flexShrink: 1,
  },
  bankValueTabular: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  copyInlineTap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  sentNoticeBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 13,
    gap: 5,
  },
  sentNoticeTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.statusSuccess,
  },
  sentNoticeSub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  reportBox: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 13,
    gap: 8,
  },
  reportLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  reportInput: {
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  shieldFooterBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.sm,
    padding: 10,
  },
  shieldFooterText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.brandSageDark,
    lineHeight: 17,
  },
  footer: {
    padding: 14,
    backgroundColor: COLORS.bgSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
});
