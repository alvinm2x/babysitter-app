import BrandLogo from "@/components/BrandLogo";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import { useRouter } from "expo-router";
import { ArrowLeft, KeyRound, MailCheck } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") alert(`${title}: ${message}`);
    else Alert.alert(title, message);
  };

  const handleResetPassword = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      showAlert("Error", "Por favor ingresa tu correo electrónico.");
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo:
        Platform.OS === "web"
          ? window.location.origin + "/update-password"
          : undefined,
    });
    setLoading(false);

    if (error) {
      showAlert("Error", error.message);
    } else {
      setSent(true);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      style={styles.pageBg}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.brandHeader}>
          <BrandLogo variant="horizontal" size={32} />
        </View>

        {sent ? (
          <View style={styles.successBox}>
            <View style={styles.successIconCircle}>
              <MailCheck
                size={26}
                color={COLORS.statusSuccess}
                strokeWidth={1.8}
              />
            </View>
            <Text style={styles.successTitle}>¡Correo enviado!</Text>
            <Text style={styles.successText}>
              Revisa tu bandeja de entrada o spam para restablecer tu
              contraseña.
            </Text>
            <TouchableOpacity
              style={[BUTTON_STYLES.primary, { width: "100%" }]}
              onPress={() => router.replace("/login" as any)}
              activeOpacity={0.85}
            >
              <Text style={BUTTON_STYLES.primaryText}>
                Volver al inicio de sesión
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.formSection}>
            <View style={styles.iconCircle}>
              <KeyRound
                size={24}
                color={COLORS.brandIndigo}
                strokeWidth={1.8}
              />
            </View>
            <Text style={styles.title}>Recuperar contraseña</Text>
            <Text style={styles.subtitle}>
              Ingresa tu correo y te enviaremos un enlace para crear una nueva
              contraseña.
            </Text>

            <Text style={styles.label}>Correo electrónico</Text>
            <TextInput
              style={styles.input}
              placeholder="ejemplo@correo.com"
              placeholderTextColor={COLORS.textMuted}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <TouchableOpacity
              style={[
                BUTTON_STYLES.primary,
                { width: "100%" },
                loading && { opacity: 0.7 },
              ]}
              onPress={handleResetPassword}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.textInverse} />
              ) : (
                <Text style={BUTTON_STYLES.primaryText}>Enviar enlace</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.backButton}
              onPress={() =>
                router.canGoBack()
                  ? router.back()
                  : router.replace("/login" as any)
              }
            >
              <ArrowLeft
                size={15}
                color={COLORS.textSecondary}
                strokeWidth={1.9}
              />
              <Text style={styles.backButtonText}>Volver atrás</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pageBg: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 32,
  },
  card: {
    width: "100%",
    maxWidth: 440,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 24,
    paddingVertical: 28,
    ...SHADOWS.card,
  },
  brandHeader: {
    alignItems: "center",
    marginBottom: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
  },
  formSection: {
    width: "100%",
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 14,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 22,
    color: COLORS.textPrimary,
    textAlign: "center",
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 22,
    lineHeight: 20,
  },
  label: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 7,
  },
  input: {
    fontFamily: FONTS.regular,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 20,
    backgroundColor: COLORS.bgCanvas,
  },
  backButton: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
  },
  backButtonText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  successBox: {
    backgroundColor: COLORS.brandSageSoft,
    padding: 20,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
  },
  successIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  successTitle: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.statusSuccess,
    marginBottom: 6,
    textAlign: "center",
  },
  successText: {
    fontFamily: FONTS.regular,
    color: COLORS.textPrimary,
    fontSize: 14.5,
    marginBottom: 20,
    textAlign: "center",
    lineHeight: 21,
  },
});
