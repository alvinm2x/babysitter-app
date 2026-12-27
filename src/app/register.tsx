import BrandLogo from "@/components/BrandLogo";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Heart,
  Home,
  ShieldCheck,
} from "lucide-react-native";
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

export default function RegisterScreen() {
  const router = useRouter();
  const { role: paramRole } = useLocalSearchParams<{ role?: string }>();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<"parent" | "babysitter">(
    paramRole === "babysitter" ? "babysitter" : "parent",
  );
  const [loading, setLoading] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    if (paramRole === "babysitter" || paramRole === "parent") {
      setRole(paramRole);
    }
  }, [paramRole]);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") {
      alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const ensureRoleSubProfile = async (
    userId: string,
    selectedRole: "parent" | "babysitter",
    userFullName: string,
  ) => {
    if (selectedRole === "parent") {
      await supabase
        .from("parent_profiles")
        .upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });
    } else {
      const nameParts = String(userFullName).trim().split(/\s+/);
      const firstName = nameParts[0] || "Niñera";
      const lastName = nameParts.slice(1).join(" ") || "";

      await supabase.from("babysitter_profiles").upsert(
        {
          id: userId,
          first_name: firstName,
          last_name: lastName,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
    }
  };

  const handleRegister = async () => {
    if (!email || !password || !confirmPassword || !fullName) {
      showAlert("Campos requeridos", "Por favor completa todos los campos.");
      return;
    }

    if (password.length < 6) {
      showAlert(
        "Contraseña corta",
        "La contraseña debe tener al menos 6 caracteres.",
      );
      return;
    }

    if (password !== confirmPassword) {
      showAlert(
        "Error",
        "Las contraseñas no coinciden. Por favor verifícalas.",
      );
      return;
    }

    setLoading(true);

    try {
      const cleanName = fullName.trim();

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: cleanName, role: role },
        },
      });

      if (error) throw error;

      if (data.user) {
        const { error: profileError } = await supabase.from("profiles").upsert({
          id: data.user.id,
          full_name: cleanName,
          role: role,
          is_admin: false,
        });

        if (profileError) throw profileError;

        await ensureRoleSubProfile(data.user.id, role, cleanName);
      }

      showAlert(
        "¡Cuenta creada!",
        `Registrado como ${role === "babysitter" ? "Niñera" : "Familia"}`,
      );

      if (role === "babysitter") {
        router.replace("/babysitter");
      } else {
        router.replace("/parent");
      }
    } catch (err: any) {
      showAlert(
        "Error al registrar",
        err.message || "Ocurrió un error inesperado",
      );
    } finally {
      setLoading(false);
    }
  };

  const isParent = role === "parent";

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      style={styles.pageBg}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.topBackWrap}>
        <TouchableOpacity
          style={styles.backToLandingBtn}
          onPress={() => router.replace("/")}
          activeOpacity={0.8}
        >
          <ArrowLeft size={15} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.backToLandingText}>Volver al inicio</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <View style={styles.brandHeader}>
          <BrandLogo variant="horizontal" size={34} />
        </View>

        <Text style={styles.title}>Crear cuenta</Text>
        <Text style={styles.subtitle}>
          Selecciona tu perfil e ingresa tus datos para comenzar.
        </Text>

        <View style={styles.roleContainer}>
          <TouchableOpacity
            style={[
              styles.roleButton,
              isParent && styles.roleButtonParentActive,
            ]}
            onPress={() => setRole("parent")}
            activeOpacity={0.85}
          >
            <Home
              size={18}
              color={isParent ? COLORS.brandIndigo : COLORS.textSecondary}
              strokeWidth={1.9}
            />
            <Text
              style={[styles.roleText, isParent && styles.roleTextParentActive]}
            >
              Familia
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.roleButton,
              !isParent && styles.roleButtonSitterActive,
            ]}
            onPress={() => setRole("babysitter")}
            activeOpacity={0.85}
          >
            <Heart
              size={18}
              color={!isParent ? COLORS.brandSageDark : COLORS.textSecondary}
              strokeWidth={1.9}
            />
            <Text
              style={[
                styles.roleText,
                !isParent && styles.roleTextSitterActive,
              ]}
            >
              Niñera
            </Text>
          </TouchableOpacity>
        </View>

        <GoogleSignInButton
          mode="signup"
          preselectedRole={role}
          disabled={loading}
          onError={(msg) => showAlert("Error con Google", msg)}
        />

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>o regístrate con tu correo</Text>
          <View style={styles.dividerLine} />
        </View>

        <View style={styles.fieldsWrap}>
          <Text style={styles.label}>Nombre completo</Text>
          <TextInput
            style={styles.input}
            placeholder="Ej: Camila Pérez"
            placeholderTextColor={COLORS.textMuted}
            value={fullName}
            onChangeText={setFullName}
          />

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

          <Text style={styles.label}>Contraseña</Text>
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

          <Text style={styles.label}>Confirmar contraseña</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Repite tu contraseña"
              placeholderTextColor={COLORS.textMuted}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry={!showConfirmPassword}
            />
            <TouchableOpacity
              style={styles.eyeButton}
              onPress={() => setShowConfirmPassword(!showConfirmPassword)}
              accessibilityLabel={
                showConfirmPassword
                  ? "Ocultar confirmación"
                  : "Mostrar confirmación"
              }
            >
              {showConfirmPassword ? (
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
        </View>

        <TouchableOpacity
          style={[
            BUTTON_STYLES.primary,
            { width: "100%", marginTop: 6 },
            loading && { opacity: 0.7 },
          ]}
          onPress={handleRegister}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={COLORS.textInverse} />
          ) : (
            <Text style={BUTTON_STYLES.primaryText}>Crear cuenta</Text>
          )}
        </TouchableOpacity>

        <View style={styles.trustRow}>
          <ShieldCheck size={15} color={COLORS.brandSage} strokeWidth={2} />
          <Text style={styles.trustText}>
            Privacidad escalonada y pago protegido en cada reserva.
          </Text>
        </View>

        <View style={styles.loginLinkRow}>
          <Text style={styles.loginLinkMuted}>¿Ya tienes cuenta? </Text>
          <Link href="/login" style={styles.link}>
            Inicia sesión aquí
          </Link>
        </View>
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
    paddingVertical: 28,
  },
  topBackWrap: {
    width: "100%",
    maxWidth: 440,
    alignItems: "flex-start",
    marginBottom: 12,
  },
  backToLandingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  backToLandingText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  card: {
    width: "100%",
    maxWidth: 440,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 24,
    paddingVertical: 26,
    ...SHADOWS.card,
  },
  brandHeader: {
    alignItems: "center",
    marginBottom: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 22,
    color: COLORS.textPrimary,
    textAlign: "center",
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 20,
  },
  roleContainer: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 18,
    width: "100%",
  },
  roleButton: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgCanvas,
  },
  roleButtonParentActive: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigo,
  },
  roleButtonSitterActive: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSage,
  },
  roleText: {
    fontFamily: FONTS.semiBold,
    fontSize: 14.5,
    color: COLORS.textSecondary,
  },
  roleTextParentActive: {
    color: COLORS.brandIndigo,
  },
  roleTextSitterActive: {
    color: COLORS.brandSageDark,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    marginBottom: 16,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.borderSubtle,
  },
  dividerText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.textMuted,
  },
  fieldsWrap: {
    width: "100%",
    marginBottom: 10,
  },
  label: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  input: {
    width: "100%",
    height: 46,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    marginBottom: 12,
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  passwordWrapper: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    marginBottom: 12,
  },
  passwordInput: {
    flex: 1,
    height: 46,
    paddingHorizontal: 14,
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  eyeButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  trustRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 14,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: COLORS.brandSageSoft,
    borderRadius: RADII.sm,
  },
  trustText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.statusSuccess,
    flexShrink: 1,
  },
  loginLinkRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 18,
  },
  loginLinkMuted: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  link: {
    fontFamily: FONTS.bold,
    color: COLORS.brandIndigo,
    fontSize: 14,
  },
});
