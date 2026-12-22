import GoogleSignInButton, {
  consumeGoogleRawNonce,
  consumePendingGoogleRole,
} from "@/components/GoogleSignInButton";
import { supabase } from "@/utils/supabase";
import { useLocalSearchParams, useRouter } from "expo-router";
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

    if (basePath === "/admin") {
      router.replace(basePath as any);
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
      router.replace(`${basePath}?${queryParts.join("&")}` as any);
    } else {
      router.replace(basePath as any);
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
      navigateWithPendingRequest("/parent");
    } else {
      navigateWithPendingRequest("/babysitter");
    }
  };

  const routeAuthenticatedUser = async (user: any) => {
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
        navigateWithPendingRequest("/babysitter");
        return;
      }

      if (profile?.role === "parent") {
        consumePendingGoogleRole();
        await ensureSubProfileForRole(user, "parent");
        navigateWithPendingRequest("/parent");
        return;
      }

      const preselectedRole = consumePendingGoogleRole();
      if (preselectedRole) {
        await createProfileAndNavigate(user, preselectedRole);
        return;
      }

      const metadataRole = user.user_metadata?.role;
      if (metadataRole === "parent" || metadataRole === "babysitter") {
        await createProfileAndNavigate(user, metadataRole);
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
                await routeAuthenticatedUser(data.user);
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
        await routeAuthenticatedUser(session.user);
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
          routeAuthenticatedUser(session.user);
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
      await routeAuthenticatedUser(data.user);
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
        await routeAuthenticatedUser(verifiedUser);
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
        "Código reenviado 📩",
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
      await createProfileAndNavigate(pendingGoogleUser, chosenRole);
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
      <View style={[styles.container, { alignItems: "center" }]}>
        <ActivityIndicator size="large" color="#3182ce" />
        <Text style={{ marginTop: 12, color: "#718096", fontSize: 15 }}>
          Verificando tu sesión...
        </Text>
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
      style={{ flex: 1, backgroundColor: "#fff" }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.container}>
        {needsRoleSelection ? (
          <View style={styles.roleSelectionBox}>
            <Text style={styles.title}>
              ¡Hola
              {googleUserDisplayName
                ? `, ${googleUserDisplayName.split(" ")[0]}`
                : ""}
              ! 👋
            </Text>
            <Text style={styles.subtitle}>
              Para terminar de crear tu cuenta, dinos cómo quieres usar
              MiBabysitter.cl:
            </Text>

            <TouchableOpacity
              style={[styles.roleCard, styles.roleCardParent]}
              onPress={() => handleSelectRole("parent")}
              disabled={savingRole}
            >
              <Text style={styles.roleCardEmoji}>👨‍👩‍👧</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.roleCardTitle}>Busco una Niñera</Text>
                <Text style={styles.roleCardDesc}>
                  Quiero encontrar y reservar niñeras de confianza para mi
                  familia.
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.roleCard, styles.roleCardSitter]}
              onPress={() => handleSelectRole("babysitter")}
              disabled={savingRole}
            >
              <Text style={styles.roleCardEmoji}>👩‍🍼</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.roleCardTitle}>
                  Quiero trabajar como Niñera
                </Text>
                <Text style={styles.roleCardDesc}>
                  Quiero publicar mi disponibilidad, tarifa por hora y recibir
                  turnos.
                </Text>
              </View>
            </TouchableOpacity>

            {savingRole && (
              <ActivityIndicator
                size="small"
                color="#3182ce"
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
        ) : (
          <>
            <Text style={styles.title}>¡Bienvenido! 👋</Text>
            <Text style={styles.subtitle}>Inicia sesión para continuar</Text>

            {isAdminTester ? (
              <View style={styles.adminFastSwitchContainer}>
                <Text style={styles.adminFastSwitchTitle}>
                  Modo Pruebas Activado
                </Text>
                <Text style={styles.adminFastSwitchSub}>
                  Elige la vista a la que quieres entrar:
                </Text>

                <TouchableOpacity
                  style={[
                    styles.button,
                    { backgroundColor: "#38a169", marginBottom: 12 },
                  ]}
                  onPress={() => navigateWithPendingRequest("/parent")}
                >
                  <Text style={styles.buttonText}>👨‍👩‍👧 Entrar como PADRE</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.button,
                    { backgroundColor: "#805ad5", marginBottom: 12 },
                  ]}
                  onPress={() => navigateWithPendingRequest("/babysitter")}
                >
                  <Text style={styles.buttonText}>👩‍🍼 Entrar como NIÑERA</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.button,
                    { backgroundColor: "#dd6b20", marginBottom: 16 },
                  ]}
                  onPress={() => navigateWithPendingRequest("/admin")}
                >
                  <Text style={styles.buttonText}>
                    🗼 Entrar a TORRE DE CONTROL
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.switchAccountBtn}
                  onPress={handleSignOut}
                >
                  <Text style={styles.switchAccountText}>Cerrar Sesión</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <GoogleSignInButton
                  mode="signin"
                  disabled={loading}
                  onError={(msg: string) => showAlert("Error con Google", msg)}
                />

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>
                    o ingresa con tu correo
                  </Text>
                  <View style={styles.dividerLine} />
                </View>

                <View style={styles.inputContainer}>
                  <Text style={styles.label}>Correo electrónico</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="ejemplo@correo.com"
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
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPassword}
                    />
                    <TouchableOpacity
                      style={styles.eyeButton}
                      onPress={() => setShowPassword(!showPassword)}
                    >
                      <Text style={styles.eyeIcon}>
                        {showPassword ? "🙈" : "👁️"}
                      </Text>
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
                  style={styles.button}
                  onPress={handleLogin}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.buttonText}>Iniciar Sesión</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.registerContainer}>
                  <Text style={styles.registerText}>
                    ¿No tienes una cuenta?{" "}
                  </Text>
                  <TouchableOpacity onPress={() => router.push("/register")}>
                    <Text style={styles.registerLink}>Regístrate</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </>
        )}
      </View>

      {/* Modal rescate de verificación OTP cuando el usuario cerró el registro antes de confirmar */}
      <Modal
        visible={showVerifyRescueModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowVerifyRescueModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalEmoji}>📩</Text>
            <Text style={styles.modalTitle}>Verifica tu correo</Text>
            <Text style={styles.modalDesc}>
              Tu cuenta con{" "}
              <Text style={{ fontWeight: "700" }}>{rescueEmail}</Text> aún no
              está verificada. Ingresa el código de 6 dígitos que enviamos a tu
              correo o solicita uno nuevo:
            </Text>

            <TextInput
              style={styles.otpInput}
              placeholder="000000"
              placeholderTextColor="#cbd5e0"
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
                styles.button,
                { width: "100%" },
                (verifyingRescueOtp || rescueOtpCode.length < 6) && {
                  opacity: 0.65,
                },
              ]}
              onPress={handleVerifyRescueOtp}
              disabled={verifyingRescueOtp || rescueOtpCode.length < 6}
            >
              {verifyingRescueOtp ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>Confirmar y entrar</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={handleResendRescueOtp}
              disabled={rescueCooldown > 0 || resendingRescueOtp}
            >
              {resendingRescueOtp ? (
                <ActivityIndicator size="small" color="#3182ce" />
              ) : (
                <Text style={styles.modalSecondaryText}>
                  {rescueCooldown > 0
                    ? `Reenviar código en ${rescueCooldown}s`
                    : "🔄 Reenviar código de 6 dígitos"}
                </Text>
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
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  container: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    backgroundColor: "#fff",
    maxWidth: 500,
    alignSelf: "center",
    width: "100%",
  },
  title: {
    fontSize: 32,
    fontWeight: "bold",
    color: "#1a202c",
    marginBottom: 8,
  },
  subtitle: { fontSize: 16, color: "#718096", marginBottom: 28 },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: "#e2e8f0",
  },
  dividerText: {
    fontSize: 13,
    color: "#a0aec0",
    fontWeight: "500",
  },
  inputContainer: { marginBottom: 24 },
  label: { fontSize: 14, fontWeight: "600", color: "#4a5568", marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 16,
    backgroundColor: "#f7fafc",
  },
  passwordWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    backgroundColor: "#f7fafc",
    marginBottom: 8,
  },
  passwordInput: { flex: 1, padding: 12, fontSize: 16 },
  eyeButton: { padding: 12 },
  eyeIcon: { fontSize: 20 },
  forgotPasswordButton: { alignSelf: "flex-end", marginBottom: 8 },
  forgotPasswordText: { color: "#3182ce", fontSize: 14, fontWeight: "600" },
  button: {
    backgroundColor: "#3182ce",
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: "center",
  },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
  registerContainer: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 24,
  },
  registerText: { color: "#4a5568", fontSize: 15 },
  registerLink: { color: "#3182ce", fontSize: 15, fontWeight: "bold" },
  adminFastSwitchContainer: {
    backgroundColor: "#f8fafc",
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  adminFastSwitchTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 8,
    textAlign: "center",
  },
  adminFastSwitchSub: {
    fontSize: 14,
    color: "#718096",
    marginBottom: 24,
    textAlign: "center",
  },
  roleSelectionBox: {
    width: "100%",
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 18,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 14,
    gap: 14,
  },
  roleCardParent: {
    backgroundColor: "#f0fff4",
    borderColor: "#9ae6b4",
  },
  roleCardSitter: {
    backgroundColor: "#faf5ff",
    borderColor: "#d6bcfa",
  },
  roleCardEmoji: {
    fontSize: 32,
  },
  roleCardTitle: {
    fontSize: 17,
    fontWeight: "bold",
    color: "#1a202c",
    marginBottom: 4,
  },
  roleCardDesc: {
    fontSize: 13,
    color: "#4a5568",
    lineHeight: 18,
  },
  switchAccountBtn: {
    marginTop: 12,
    alignItems: "center",
    paddingVertical: 8,
  },
  switchAccountText: {
    color: "#718096",
    fontSize: 14,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
  },
  modalEmoji: {
    fontSize: 36,
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#1a202c",
    marginBottom: 8,
  },
  modalDesc: {
    fontSize: 14,
    color: "#4a5568",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 16,
  },
  otpInput: {
    width: "100%",
    height: 54,
    backgroundColor: "#f7fafc",
    borderWidth: 1.5,
    borderColor: "#3182ce",
    borderRadius: 10,
    fontSize: 26,
    fontWeight: "bold",
    letterSpacing: 10,
    textAlign: "center",
    color: "#1a202c",
    marginBottom: 16,
  },
  modalSecondaryBtn: {
    marginTop: 14,
    paddingVertical: 6,
  },
  modalSecondaryText: {
    color: "#3182ce",
    fontSize: 14,
    fontWeight: "600",
  },
  modalCancelBtn: {
    marginTop: 8,
    paddingVertical: 6,
  },
  modalCancelText: {
    color: "#718096",
    fontSize: 13,
    textDecorationLine: "underline",
  },
});
