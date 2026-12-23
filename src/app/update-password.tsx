import BrandLogo from "@/components/BrandLogo";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import { useRouter } from "expo-router";
import { Eye, EyeOff, KeyRound } from "lucide-react-native";
import { useEffect, useState } from "react";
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

export default function UpdatePasswordScreen() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Intercepta la sesión inmediatamente al cargar la pantalla
  useEffect(() => {
    const setupManualSession = async () => {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const url = window.location.href;

        if (url.includes("access_token=")) {
          // Extrae los parámetros de la URL independientemente de si usa # o ?
          const paramsString = url.includes("#")
            ? url.split("#")[1]
            : url.split("?")[1];
          const params = new URLSearchParams(paramsString);

          const accessToken = params.get("access_token");
          const refreshToken = params.get("refresh_token");

          if (accessToken && refreshToken) {
            await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
          }
        }
      }
    };

    setupManualSession();
  }, []);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") alert(`${title}: ${message}`);
    else Alert.alert(title, message);
  };

  const handleUpdatePassword = async () => {
    if (!password || !confirmPassword) {
      showAlert("Error", "Por favor completa ambos campos.");
      return;
    }

    if (password.length < 6) {
      showAlert("Error", "La contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (password !== confirmPassword) {
      showAlert("Error", "Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);

    // Barrera de seguridad: Verificar que Supabase capturó la sesión
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setLoading(false);
      showAlert(
        "Enlace expirado",
        "Por seguridad, este enlace ya caducó o fue utilizado. Por favor, vuelve al inicio y solicita un correo nuevo.",
      );
      return;
    }

    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (error) {
      showAlert("Error", error.message);
    } else {
      showAlert(
        "¡Contraseña actualizada!",
        "Tu contraseña ha sido cambiada con éxito. Ya puedes iniciar sesión.",
      );
      router.replace("/");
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

        <View style={styles.iconCircle}>
          <KeyRound size={24} color={COLORS.brandIndigo} strokeWidth={1.8} />
        </View>

        <Text style={styles.title}>Nueva contraseña</Text>
        <Text style={styles.subtitle}>
          Ingresa una nueva contraseña para tu cuenta de MiBabysitter.cl.
        </Text>

        <Text style={styles.label}>Nueva contraseña</Text>
        <View style={styles.passwordWrapper}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Mínimo 6 caracteres"
            placeholderTextColor={COLORS.textMuted}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
          />
          <TouchableOpacity
            style={styles.eyeButton}
            onPress={() => setShowPassword(!showPassword)}
            accessibilityLabel={
              showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
            }
          >
            {showPassword ? (
              <EyeOff
                size={19}
                color={COLORS.textSecondary}
                strokeWidth={1.8}
              />
            ) : (
              <Eye size={19} color={COLORS.textSecondary} strokeWidth={1.8} />
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.label}>Confirma la contraseña</Text>
        <TextInput
          style={styles.input}
          placeholder="Repite tu contraseña"
          placeholderTextColor={COLORS.textMuted}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry={!showPassword}
        />

        <TouchableOpacity
          style={[
            BUTTON_STYLES.primary,
            { width: "100%", marginTop: 6 },
            loading && { opacity: 0.7 },
          ]}
          onPress={handleUpdatePassword}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={COLORS.textInverse} />
          ) : (
            <Text style={BUTTON_STYLES.primaryText}>Actualizar contraseña</Text>
          )}
        </TouchableOpacity>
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
    marginBottom: 16,
    backgroundColor: COLORS.bgCanvas,
  },
  passwordWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgCanvas,
    marginBottom: 14,
  },
  passwordInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  eyeButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
