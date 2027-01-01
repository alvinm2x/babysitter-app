import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import {
  getWebPushState,
  sendTestWebPush,
  subscribeCurrentDeviceToWebPush,
  unsubscribeCurrentDeviceFromWebPush,
  WebPushState,
} from "@/utils/webPush";
import {
  AlertTriangle,
  BellOff,
  BellRing,
  CheckCircle2,
  Send,
  Share,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface WebPushSettingsCardProps {
  title?: string;
  subtitle?: string;
}

export default function WebPushSettingsCard({
  title = "Alertas en este navegador",
  subtitle = "Recibe avisos instantáneos en tu computador o celular sin revelar datos privados en pantalla bloqueada.",
}: WebPushSettingsCardProps) {
  const [pushState, setPushState] = useState<WebPushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    let active = true;
    getWebPushState().then((st) => {
      if (active) setPushState(st);
    });
    return () => {
      active = false;
    };
  }, []);

  if (
    Platform.OS !== "web" ||
    !pushState ||
    pushState.status === "unsupported"
  ) {
    return null;
  }

  const handleEnable = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const next = await subscribeCurrentDeviceToWebPush();
      setPushState(next);
      if (next.status === "active") {
        setFeedback({
          tone: "success",
          text: `Alertas activadas en ${next.deviceLabel}.`,
        });
      } else if (next.status === "denied") {
        setFeedback({
          tone: "error",
          text: "El navegador bloqueó el permiso. Puedes reactivarlo desde el ícono de candado/ajustes junto a la URL.",
        });
      }
    } catch (err: any) {
      setFeedback({
        tone: "error",
        text: err?.message || "No se pudieron activar las notificaciones.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await unsubscribeCurrentDeviceFromWebPush();
      const next = await getWebPushState();
      setPushState(next);
      setFeedback({
        tone: "success",
        text: "Alertas desactivadas en este navegador.",
      });
    } catch (err: any) {
      setFeedback({
        tone: "error",
        text: err?.message || "No se pudieron desactivar las notificaciones.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await sendTestWebPush();
      if (res.sent > 0) {
        setFeedback({
          tone: "success",
          text: `Prueba enviada a ${res.sent} ${res.sent === 1 ? "dispositivo" : "dispositivos"}.`,
        });
      } else {
        setFeedback({
          tone: "error",
          text: "No se encontraron dispositivos activos. Intenta desactivar y volver a activar.",
        });
      }
    } catch (err: any) {
      setFeedback({
        tone: "error",
        text: err?.message || "No se pudo enviar la prueba.",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconCircle,
            pushState.status === "active"
              ? styles.iconCircleActive
              : styles.iconCircleIdle,
          ]}
        >
          {pushState.status === "active" ? (
            <CheckCircle2
              size={18}
              color={COLORS.statusSuccess}
              strokeWidth={2.1}
            />
          ) : (
            <BellRing size={18} color={COLORS.brandIndigo} strokeWidth={2} />
          )}
        </View>

        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{title}</Text>
            <View
              style={[
                styles.statusPill,
                pushState.status === "active"
                  ? styles.statusPillActive
                  : pushState.status === "denied"
                    ? styles.statusPillWarn
                    : styles.statusPillIdle,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  pushState.status === "active"
                    ? styles.statusPillTextActive
                    : pushState.status === "denied"
                      ? styles.statusPillTextWarn
                      : styles.statusPillTextIdle,
                ]}
              >
                {pushState.status === "active"
                  ? `Activas · ${pushState.deviceLabel}`
                  : pushState.status === "denied"
                    ? "Bloqueadas"
                    : pushState.status === "ios_install_required"
                      ? "Requiere pantalla de inicio"
                      : "Desactivadas"}
              </Text>
            </View>
          </View>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
      </View>

      {pushState.status === "ios_install_required" && (
        <View style={styles.infoBox}>
          <Share size={15} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.infoBoxText}>
            En iPhone o iPad, Apple requiere abrir la app desde tu pantalla de
            inicio: toca <Text style={styles.bold}>Compartir</Text> →{" "}
            <Text style={styles.bold}>Agregar a pantalla de inicio</Text> y
            vuelve a entrar desde ese ícono.
          </Text>
        </View>
      )}

      {pushState.status === "denied" && (
        <View style={styles.warnBox}>
          <AlertTriangle
            size={15}
            color={COLORS.brandPeachDark}
            strokeWidth={2}
          />
          <Text style={styles.warnBoxText}>
            Las notificaciones están bloqueadas en este navegador. Haz clic en
            el ícono de candado o ajustes junto a{" "}
            <Text style={styles.bold}>mibabysitter.cl</Text>, permite{" "}
            <Text style={styles.bold}>Notificaciones</Text> y recarga la página.
          </Text>
        </View>
      )}

      {pushState.status === "inactive" && (
        <TouchableOpacity
          style={BUTTON_STYLES.primary}
          onPress={handleEnable}
          disabled={busy}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator size="small" color={COLORS.textInverse} />
          ) : (
            <View style={styles.btnRow}>
              <BellRing size={15} color={COLORS.textInverse} strokeWidth={2} />
              <Text style={BUTTON_STYLES.primaryText}>
                Activar alertas en este dispositivo
              </Text>
            </View>
          )}
        </TouchableOpacity>
      )}

      {pushState.status === "active" && (
        <View style={styles.activeActionsRow}>
          <TouchableOpacity
            style={[BUTTON_STYLES.secondary, { flex: 1 }]}
            onPress={handleTest}
            disabled={testing || busy}
            activeOpacity={0.82}
          >
            {testing ? (
              <ActivityIndicator size="small" color={COLORS.brandIndigo} />
            ) : (
              <View style={styles.btnRow}>
                <Send size={14} color={COLORS.brandIndigo} strokeWidth={2} />
                <Text style={BUTTON_STYLES.secondaryText}>
                  Probar notificación
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.disableBtn}
            onPress={handleDisable}
            disabled={busy || testing}
            activeOpacity={0.8}
          >
            {busy ? (
              <ActivityIndicator size="small" color={COLORS.textSecondary} />
            ) : (
              <View style={styles.btnRow}>
                <BellOff
                  size={14}
                  color={COLORS.textSecondary}
                  strokeWidth={2}
                />
                <Text style={styles.disableBtnText}>Desactivar</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      )}

      {feedback && (
        <Text
          style={[
            styles.feedbackText,
            feedback.tone === "error"
              ? styles.feedbackError
              : styles.feedbackSuccess,
          ]}
        >
          {feedback.text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 15,
    marginBottom: 14,
    gap: 12,
    ...SHADOWS.subtle,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  iconCircleIdle: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  iconCircleActive: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
    marginBottom: 3,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  statusPill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillActive: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  statusPillWarn: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  statusPillIdle: {
    backgroundColor: COLORS.bgSubtle,
    borderColor: COLORS.borderSubtle,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  statusPillTextActive: {
    color: COLORS.statusSuccess,
  },
  statusPillTextWarn: {
    color: COLORS.brandPeachDark,
  },
  statusPillTextIdle: {
    color: COLORS.textSecondary,
  },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 11,
  },
  infoBoxText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textPrimary,
  },
  warnBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 11,
  },
  warnBoxText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.brandPeachDark,
  },
  bold: {
    fontFamily: FONTS.bold,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  activeActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  disableBtn: {
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  disableBtnText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  feedbackText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  feedbackSuccess: {
    color: COLORS.statusSuccess,
  },
  feedbackError: {
    color: COLORS.statusDanger,
  },
});
