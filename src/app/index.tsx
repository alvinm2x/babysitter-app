import BrandLogo from "@/components/BrandLogo";
import GoogleSignInButton, {
  consumeGoogleRawNonce,
  consumePendingGoogleRole,
} from "@/components/GoogleSignInButton";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ChevronRight,
  Eye,
  EyeOff,
  Heart,
  Home,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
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

const PENDING_REQUEST_STORAGE_KEY = "mibabysitter_pending_request_id";
const PENDING_OPEN_CHAT_STORAGE_KEY = "mibabysitter_pending_open_chat_id";
const PENDING_SUPPORT_CHAT_STORAGE_KEY = "mibabysitter_pending_support_chat";

const saveSessionValue = (key: string, value?: string) => {
  if (!value || Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
};

const consumeSessionValue = (key: string): string | null => {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    const stored = window.sessionStorage.getItem(key);
    if (stored) {
      window.sessionStorage.removeItem(key);
      return stored;
    }
  } catch {}
  return null;
};

const translateLoginError = (rawMessage?: string): string => {
  const msg = String(rawMessage || "").toLowerCase();
  if (msg.includes("invalid login credentials")) {
    return "Correo o contraseña incorrectos. Verifica tus datos o usa '¿Olvidaste tu contraseña?'.";
  }
  if (msg.includes("email not confirmed")) {
    return "Tu correo aún no ha sido verificado. Ingresa el código de 6 dígitos que enviamos a tu bandeja.";
  }
  if (msg.includes("too many requests") || msg.includes("rate limit")) {
    return "Demasiados intentos seguidos. Espera un par de minutos e intenta nuevamente.";
  }
  if (msg.includes("token has expired") || msg.includes("otp_expired")) {
    return "El código expiró. Presiona 'Reenviar código' para recibir uno nuevo.";
  }
  if (msg.includes("invalid token") || msg.includes("otp")) {
    return "El código de 6 dígitos no coincide. Revisa tu correo e intenta nuevamente.";
  }
  return rawMessage || "No se pudo iniciar sesión. Intenta nuevamente.";
};

export default function LoginScreen() {
  const router = useRouter();
  const {
    requestId: paramRequestId,
    openChat: paramOpenChat,
    supportChat: paramSupportChat,
    email: paramEmail,
  } = useLocalSearchParams<{
    requestId?: string;
    openChat?: string;
    supportChat?: string;
    email?: string;
  }>();

  const [email, setEmail] = useState(
    paramEmail ? String(paramEmail).trim() : "",
  );
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  const [showPassword, setShowPassword] = useState(false);
  const [isAdminTester, setIsAdminTester] = useState(false);

  const [needsRoleSelection, setNeedsRoleSelection] = useState(false);
  const [pendingGoogleUser, setPendingGoogleUser] = useState<any | null>(null);
  const [savingRole, setSavingRole] = useState(false);

  // Rescate de cuentas creadas pero pendientes de verificar código OTP
  const [showVerifyRescueModal, setShowVerifyRescueModal] = useState(false);
  const [rescueEmail, setRescueEmail] = useState("");
  const [rescueOtpCode, setRescueOtpCode] = useState("");
  const [verifyingRescueOtp, setVerifyingRescueOtp] = useState(false);
  const [resendingRescueOtp, setResendingRescueOtp] = useState(false);
  const [rescueCooldown, setRescueCooldown] = useState(0);

  const isRoutingRef = useRef(false);

  useEffect(() => {
    if (paramEmail) {
      setEmail(String(paramEmail).trim());
    }
  }, [paramEmail]);

  useEffect(() => {
    if (rescueCooldown <= 0) return;
    const timer = setInterval(() => {
      setRescueCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [rescueCooldown]);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") {
      alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const navigateWithPendingRequest = (
    basePath: "/parent" | "/babysitter" | "/admin",
    useReplace = false,
  ) => {
    const storedReqId = consumeSessionValue(PENDING_REQUEST_STORAGE_KEY);
    const storedOpenChatId = consumeSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY);
    const storedSupportFlag = consumeSessionValue(
      PENDING_SUPPORT_CHAT_STORAGE_KEY,
    );

    const pendingReqId =
      (paramRequestId ? String(paramRequestId) : null) || storedReqId;
    const pendingOpenChatId =
      (paramOpenChat ? String(paramOpenChat) : null) || storedOpenChatId;
    const pendingSupportFlag =
      (paramSupportChat ? String(paramSupportChat) : null) || storedSupportFlag;

    const goTo = (target: string) => {
      if (useReplace) {
        router.replace(target as any);
      } else {
        router.push(target as any);
      }
    };

    if (basePath === "/admin") {
      goTo(basePath);
      return;
    }

    const queryParts: string[] = [];
    const normalizedSupport = String(pendingSupportFlag || "").toLowerCase();
    if (
      basePath === "/babysitter" &&
      (normalizedSupport === "1" || normalizedSupport === "true")
    ) {
      queryParts.push("supportChat=1");
    } else if (pendingOpenChatId) {
      queryParts.push(`openChat=${encodeURIComponent(pendingOpenChatId)}`);
    }

    if (pendingReqId) {
      queryParts.push(`requestId=${encodeURIComponent(pendingReqId)}`);
    }

    if (queryParts.length > 0) {
      goTo(`${basePath}?${queryParts.join("&")}`);
    } else {
      goTo(basePath);
    }
  };

  const ensureSubProfileForRole = async (
    user: any,
    chosenRole: "parent" | "babysitter",
  ) => {
    const fullName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Usuario";

    if (chosenRole === "parent") {
      await supabase
        .from("parent_profiles")
        .upsert({ id: user.id }, { onConflict: "id", ignoreDuplicates: true });
    } else {
      const nameParts = String(fullName).trim().split(/\s+/);
      const firstName = nameParts[0] || "Niñera";
      const lastName = nameParts.slice(1).join(" ") || "";

      await supabase.from("babysitter_profiles").upsert(
        {
          id: user.id,
          first_name: firstName,
          last_name: lastName,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
    }
  };

  const createProfileAndNavigate = async (
    user: any,
    chosenRole: "parent" | "babysitter",
    preferPush = true,
  ) => {
    const fullName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Usuario";

    const { error: profileError } = await supabase.from("profiles").upsert(
      {
        id: user.id,
        full_name: fullName,
        role: chosenRole,
        is_admin: false,
      },
      { onConflict: "id" },
    );

    if (profileError) throw profileError;

    await ensureSubProfileForRole(user, chosenRole);

    if (chosenRole === "parent") {
      navigateWithPendingRequest("/parent", !preferPush);
    } else {
      navigateWithPendingRequest("/babysitter", !preferPush);
    }
  };

  const routeAuthenticatedUser = async (user: any, preferPush = true) => {
    if (!user || isRoutingRef.current) return;
    isRoutingRef.current = true;

    try {
      const { data: profile, error } = await supabase
        .from("profiles")
        .select("is_admin, role, full_name")
        .eq("id", user.id)
        .maybeSingle();

      if (error) {
        console.error("Error leyendo perfil:", error.message);
      }

      if (profile?.is_admin) {
        consumePendingGoogleRole();
        setIsAdminTester(true);
        setNeedsRoleSelection(false);
        return;
      }

      if (profile?.role === "babysitter") {
        consumePendingGoogleRole();
        await ensureSubProfileForRole(user, "babysitter");
        navigateWithPendingRequest("/babysitter", !preferPush);
        return;
      }

      if (profile?.role === "parent") {
        consumePendingGoogleRole();
        await ensureSubProfileForRole(user, "parent");
        navigateWithPendingRequest("/parent", !preferPush);
        return;
      }

      const preselectedRole = consumePendingGoogleRole();
      if (preselectedRole) {
        await createProfileAndNavigate(user, preselectedRole, preferPush);
        return;
      }

      const metadataRole = user.user_metadata?.role;
      if (metadataRole === "parent" || metadataRole === "babysitter") {
        await createProfileAndNavigate(user, metadataRole, preferPush);
        return;
      }

      setPendingGoogleUser(user);
      setNeedsRoleSelection(true);
    } catch (err: any) {
      showAlert(
        "Error al configurar perfil",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setCheckingSession(false);
      isRoutingRef.current = false;
    }
  };

  useEffect(() => {
    if (paramRequestId) {
      saveSessionValue(PENDING_REQUEST_STORAGE_KEY, String(paramRequestId));
    }
    if (paramOpenChat) {
      saveSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY, String(paramOpenChat));
    }
    if (paramSupportChat) {
      saveSessionValue(
        PENDING_SUPPORT_CHAT_STORAGE_KEY,
        String(paramSupportChat),
      );
    }

    const initAuth = async () => {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const hash = window.location.hash || "";
        const search = window.location.search || "";
        const urlInfo = hash || search;

        if (urlInfo.includes("type=recovery")) {
          setCheckingSession(false);
          router.replace("/update-password");
          return;
        }

        if (hash.includes("id_token=") || hash.includes("error=")) {
          const hashParams = new URLSearchParams(hash.replace(/^#/, ""));
          const idToken = hashParams.get("id_token");
          const oauthError = hashParams.get("error");

          window.history.replaceState(
            null,
            "",
            window.location.pathname + window.location.search,
          );

          if (oauthError) {
            consumeGoogleRawNonce();
            consumePendingGoogleRole();
            if (oauthError !== "access_denied") {
              showAlert(
                "Error con Google",
                `No se pudo iniciar (${oauthError}).`,
              );
            }
            setCheckingSession(false);
            return;
          }

          if (idToken) {
            const rawNonce = consumeGoogleRawNonce();
            try {
              const { data, error } = await supabase.auth.signInWithIdToken({
                provider: "google",
                token: idToken,
                ...(rawNonce ? { nonce: rawNonce } : {}),
              });

              if (error) {
                consumePendingGoogleRole();
                showAlert("Error con Google", error.message);
                setCheckingSession(false);
                return;
              }

              if (data?.user) {
                await routeAuthenticatedUser(data.user, true);
                return;
              }
            } catch (err: any) {
              consumePendingGoogleRole();
              showAlert(
                "Error con Google",
                err?.message || "No se pudo validar tu cuenta de Google.",
              );
              setCheckingSession(false);
              return;
            }
          }
        }
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user) {
        await routeAuthenticatedUser(session.user, false);
      } else {
        setCheckingSession(false);
      }
    };

    initAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === "PASSWORD_RECOVERY") {
          router.replace("/update-password");
          return;
        }
        if (event === "SIGNED_IN" && session?.user) {
          routeAuthenticatedUser(session.user, true);
        }
        if (event === "SIGNED_OUT") {
          setIsAdminTester(false);
          setNeedsRoleSelection(false);
          setPendingGoogleUser(null);
          setCheckingSession(false);
        }
      },
    );

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, [router, paramRequestId, paramOpenChat, paramSupportChat]);

  const handleLogin = async () => {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      showAlert("Campos requeridos", "Por favor ingresa correo y contraseña.");
      return;
    }

    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: password,
    });

    setLoading(false);

    if (error) {
      const msgLower = String(error.message || "").toLowerCase();
      if (msgLower.includes("email not confirmed")) {
        setRescueEmail(cleanEmail);
        setRescueOtpCode("");
        setShowVerifyRescueModal(true);
        return;
      }
      showAlert(
        "Error de Inicio de Sesión",
        translateLoginError(error.message),
      );
    } else if (data.user) {
      await routeAuthenticatedUser(data.user, true);
    }
  };

  const handleVerifyRescueOtp = async () => {
    const cleanToken = rescueOtpCode.replace(/\D/g, "").trim();
    if (cleanToken.length !== 6) {
      showAlert(
        "Código incompleto",
        "Ingresa los 6 dígitos que enviamos a tu correo.",
      );
      return;
    }

    setVerifyingRescueOtp(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: rescueEmail,
        token: cleanToken,
        type: "signup",
      });

      if (error) throw error;

      setShowVerifyRescueModal(false);

      const verifiedUser = data?.user || data?.session?.user;
      if (verifiedUser) {
        await routeAuthenticatedUser(verifiedUser, true);
      } else if (password) {
        await handleLogin();
      }
    } catch (err: any) {
      showAlert("Código inválido", translateLoginError(err?.message));
    } finally {
      setVerifyingRescueOtp(false);
    }
  };

  const handleResendRescueOtp = async () => {
    if (rescueCooldown > 0 || resendingRescueOtp || !rescueEmail) return;

    setResendingRescueOtp(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: rescueEmail,
      });
      if (error) throw error;

      setRescueCooldown(60);
      showAlert(
        "Código reenviado",
        `Enviamos un nuevo código de 6 dígitos a ${rescueEmail}.`,
      );
    } catch (err: any) {
      showAlert("No se pudo reenviar", translateLoginError(err?.message));
    } finally {
      setResendingRescueOtp(false);
    }
  };

  const handleSelectRole = async (chosenRole: "parent" | "babysitter") => {
    if (!pendingGoogleUser || savingRole) return;
    setSavingRole(true);

    try {
      await createProfileAndNavigate(pendingGoogleUser, chosenRole, true);
    } catch (err: any) {
      showAlert("Error al configurar perfil", err.message);
    } finally {
      setSavingRole(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setIsAdminTester(false);
    setNeedsRoleSelection(false);
    setPendingGoogleUser(null);
  };

  if (checkingSession) {
    return (
      <View style={styles.checkingContainer}>
        <BrandLogo variant="stacked" size={52} />
        <ActivityIndicator
          size="large"
          color={COLORS.brandIndigo}
          style={{ marginTop: 20 }}
        />
        <Text style={styles.checkingText}>Verificando tu sesión...</Text>
      </View>
    );
  }

  const googleUserDisplayName =
    pendingGoogleUser?.user_metadata?.full_name ||
    pendingGoogleUser?.user_metadata?.name ||
    "";

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      style={styles.pageBg}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.brandHeader}>
          <BrandLogo
            variant="stacked"
            size={48}
            subtitle="Confianza y cuidado en casa"
          />
        </View>

        {needsRoleSelection ? (
          <View style={styles.roleSelectionBox}>
            <Text style={styles.sectionTitle}>
              ¡Hola
              {googleUserDisplayName
                ? `, ${googleUserDisplayName.split(" ")[0]}`
                : ""}
              !
            </Text>
            <Text style={styles.sectionSubtitle}>
              Para terminar de crear tu cuenta, elige cómo quieres usar
              MiBabysitter.cl:
            </Text>

            <TouchableOpacity
              style={[styles.roleCard, styles.roleCardParent]}
              onPress={() => handleSelectRole("parent")}
              disabled={savingRole}
              activeOpacity={0.85}
            >
              <View style={[styles.roleIconCircle, styles.roleIconParent]}>
                <Home size={22} color={COLORS.brandIndigo} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.roleCardTitle}>Busco una Niñera</Text>
                <Text style={styles.roleCardDesc}>
                  Encuentra y reserva niñeras verificadas con pago protegido
                  para tu familia.
                </Text>
              </View>
              <ChevronRight size={18} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.roleCard, styles.roleCardSitter]}
              onPress={() => handleSelectRole("babysitter")}
              disabled={savingRole}
              activeOpacity={0.85}
            >
              <View style={[styles.roleIconCircle, styles.roleIconSitter]}>
                <Heart size={22} color={COLORS.brandSage} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.roleCardTitle}>
                  Quiero trabajar como Niñera
                </Text>
                <Text style={styles.roleCardDesc}>
                  Publica tu disponibilidad, define tu tarifa por hora y recibe
                  turnos seguros.
                </Text>
              </View>
              <ChevronRight size={18} color={COLORS.textMuted} />
            </TouchableOpacity>

            {savingRole && (
              <ActivityIndicator
                size="small"
                color={COLORS.brandIndigo}
                style={{ marginTop: 12 }}
              />
            )}

            <TouchableOpacity
              style={styles.switchAccountBtn}
              onPress={handleSignOut}
              disabled={savingRole}
            >
              <Text style={styles.switchAccountText}>
                Usar otra cuenta de correo
              </Text>
            </TouchableOpacity>
          </View>
        ) : isAdminTester ? (
          <View style={styles.adminFastSwitchContainer}>
            <View style={styles.adminPill}>
              <ShieldCheck
                size={14}
                color={COLORS.brandPeachDark}
                strokeWidth={2}
              />
              <Text style={styles.adminPillText}>
                Modo Operaciones · Super Admin
              </Text>
            </View>

            <Text style={styles.sectionTitle}>Elige tu panel</Text>
            <Text style={styles.sectionSubtitle}>
              Accede directamente a cualquiera de las vistas de la plataforma:
            </Text>

            <TouchableOpacity
              style={[BUTTON_STYLES.primary, styles.adminPrimaryBtn]}
              onPress={() => navigateWithPendingRequest("/admin", false)}
              activeOpacity={0.85}
            >
              <View style={styles.btnContentRow}>
                <ShieldCheck
                  size={18}
                  color={COLORS.textInverse}
                  strokeWidth={1.8}
                />
                <Text style={BUTTON_STYLES.primaryText}>
                  Entrar a Torre de Control
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[BUTTON_STYLES.secondary, styles.adminSecondaryBtn]}
              onPress={() => navigateWithPendingRequest("/parent", false)}
              activeOpacity={0.85}
            >
              <View style={styles.adminSecondaryInner}>
                <View style={[styles.miniIconBadge, styles.roleIconParent]}>
                  <Home
                    size={16}
                    color={COLORS.brandIndigo}
                    strokeWidth={1.8}
                  />
                </View>
                <Text style={BUTTON_STYLES.secondaryText}>
                  Entrar como Familia
                </Text>
              </View>
              <ChevronRight size={17} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[BUTTON_STYLES.secondary, styles.adminSecondaryBtn]}
              onPress={() => navigateWithPendingRequest("/babysitter", false)}
              activeOpacity={0.85}
            >
              <View style={styles.adminSecondaryInner}>
                <View style={[styles.miniIconBadge, styles.roleIconSitter]}>
                  <Heart size={16} color={COLORS.brandSage} strokeWidth={1.8} />
                </View>
                <Text style={BUTTON_STYLES.secondaryText}>
                  Entrar como Niñera
                </Text>
              </View>
              <ChevronRight size={17} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.signOutLinkBtn}
              onPress={handleSignOut}
            >
              <LogOut
                size={15}
                color={COLORS.textSecondary}
                strokeWidth={1.8}
              />
              <Text style={styles.switchAccountText}>Cerrar sesión</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.formSection}>
            <Text style={styles.sectionTitle}>Te damos la bienvenida</Text>
            <Text style={styles.sectionSubtitle}>
              Inicia sesión para gestionar tus reservas o turnos.
            </Text>

            <GoogleSignInButton
              mode="signin"
              disabled={loading}
              onError={(msg: string) => showAlert("Error con Google", msg)}
            />

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>o ingresa con tu correo</Text>
              <View style={styles.dividerLine} />
            </View>

            <View style={styles.inputContainer}>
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
                  placeholder="••••••••"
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
                    <Eye
                      size={19}
                      color={COLORS.textSecondary}
                      strokeWidth={1.8}
                    />
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => router.push("/forgot-password" as any)}
                style={styles.forgotPasswordButton}
              >
                <Text style={styles.forgotPasswordText}>
                  ¿Olvidaste tu contraseña?
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[BUTTON_STYLES.primary, loading && { opacity: 0.7 }]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.textInverse} />
              ) : (
                <Text style={BUTTON_STYLES.primaryText}>Iniciar sesión</Text>
              )}
            </TouchableOpacity>

            <View style={styles.registerContainer}>
              <Text style={styles.registerText}>¿Aún no tienes cuenta? </Text>
              <TouchableOpacity onPress={() => router.push("/register")}>
                <Text style={styles.registerLink}>Crear cuenta</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      <Text style={styles.footerBrandNote}>
        MiBabysitter.cl · Privacidad escalonada y pago en custodia
      </Text>

      {/* Modal rescate de verificación OTP cuando el usuario cerró el registro antes de confirmar */}
      <Modal
        visible={showVerifyRescueModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowVerifyRescueModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconCircle}>
              <Mail size={26} color={COLORS.brandIndigo} strokeWidth={1.8} />
            </View>
            <Text style={styles.modalTitle}>Verifica tu correo</Text>
            <Text style={styles.modalDesc}>
              Tu cuenta con{" "}
              <Text style={styles.modalDescBold}>{rescueEmail}</Text> aún no
              está verificada. Ingresa el código de 6 dígitos que enviamos a tu
              bandeja o solicita uno nuevo:
            </Text>

            <TextInput
              style={styles.otpInput}
              placeholder="000000"
              placeholderTextColor={COLORS.borderStrong}
              value={rescueOtpCode}
              onChangeText={(txt) =>
                setRescueOtpCode(txt.replace(/\D/g, "").slice(0, 6))
              }
              keyboardType="number-pad"
              maxLength={6}
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
            />

            <TouchableOpacity
              style={[
                BUTTON_STYLES.primary,
                { width: "100%" },
                (verifyingRescueOtp || rescueOtpCode.length < 6) && {
                  opacity: 0.6,
                },
              ]}
              onPress={handleVerifyRescueOtp}
              disabled={verifyingRescueOtp || rescueOtpCode.length < 6}
            >
              {verifyingRescueOtp ? (
                <ActivityIndicator color={COLORS.textInverse} />
              ) : (
                <Text style={BUTTON_STYLES.primaryText}>
                  Confirmar y entrar
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={handleResendRescueOtp}
              disabled={rescueCooldown > 0 || resendingRescueOtp}
            >
              {resendingRescueOtp ? (
                <ActivityIndicator size="small" color={COLORS.brandIndigo} />
              ) : (
                <View style={styles.resendRow}>
                  <RefreshCw
                    size={14}
                    color={COLORS.brandIndigo}
                    strokeWidth={2}
                  />
                  <Text style={styles.modalSecondaryText}>
                    {rescueCooldown > 0
                      ? `Reenviar código en ${rescueCooldown}s`
                      : "Reenviar código de 6 dígitos"}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setShowVerifyRescueModal(false)}
            >
              <Text style={styles.modalCancelText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  checkingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    padding: 24,
  },
  checkingText: {
    marginTop: 12,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    fontSize: 14.5,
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
    marginBottom: 22,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
  },
  formSection: {
    width: "100%",
  },
  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 22,
    color: COLORS.textPrimary,
    textAlign: "center",
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  sectionSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 22,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 18,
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
  inputContainer: {
    marginBottom: 20,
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
    marginBottom: 14,
    backgroundColor: COLORS.bgCanvas,
  },
  passwordWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgCanvas,
    marginBottom: 8,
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
  forgotPasswordButton: {
    alignSelf: "flex-end",
    marginTop: 2,
  },
  forgotPasswordText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.brandIndigo,
    fontSize: 13,
  },
  registerContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 20,
  },
  registerText: {
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  registerLink: {
    fontFamily: FONTS.bold,
    color: COLORS.brandIndigo,
    fontSize: 14,
  },
  footerBrandNote: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 18,
    textAlign: "center",
  },

  // Fast-Switch Admin
  adminFastSwitchContainer: {
    width: "100%",
    alignItems: "center",
  },
  adminPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 14,
  },
  adminPillText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  adminPrimaryBtn: {
    width: "100%",
    marginBottom: 10,
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  adminSecondaryBtn: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    paddingVertical: 12,
  },
  adminSecondaryInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  miniIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  signOutLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    paddingVertical: 8,
  },

  // Selección de rol Google
  roleSelectionBox: {
    width: "100%",
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    marginBottom: 12,
    gap: 14,
  },
  roleCardParent: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  roleCardSitter: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  roleIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  roleIconParent: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
  },
  roleIconSitter: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
  },
  roleCardTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.textPrimary,
    marginBottom: 3,
  },
  roleCardDesc: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  switchAccountBtn: {
    marginTop: 10,
    alignItems: "center",
    paddingVertical: 8,
  },
  switchAccountText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textDecorationLine: "underline",
  },

  // Modal rescate OTP
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 24,
    alignItems: "center",
    ...SHADOWS.modal,
  },
  modalIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  modalTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  modalDesc: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 16,
  },
  modalDescBold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  otpInput: {
    width: "100%",
    height: 56,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1.5,
    borderColor: COLORS.brandIndigo,
    borderRadius: RADII.md,
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 26,
    letterSpacing: 10,
    textAlign: "center",
    color: COLORS.textPrimary,
    marginBottom: 16,
  },
  modalSecondaryBtn: {
    marginTop: 14,
    paddingVertical: 6,
  },
  resendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  modalSecondaryText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.brandIndigo,
    fontSize: 13.5,
  },
  modalCancelBtn: {
    marginTop: 8,
    paddingVertical: 6,
  },
  modalCancelText: {
    fontFamily: FONTS.medium,
    color: COLORS.textMuted,
    fontSize: 13,
    textDecorationLine: "underline",
  },
});
