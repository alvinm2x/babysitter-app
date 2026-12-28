import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

const GOOGLE_WEB_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || ""
).trim();

const GOOGLE_NONCE_KEY = "mibabysitter_google_raw_nonce";
const GOOGLE_PENDING_ROLE_KEY = "mibabysitter_pending_google_role";

let inFlightOidcToken: string | null = null;
let inFlightOidcPromise: Promise<GoogleOidcResult> | null = null;

export interface GoogleOidcResult {
  handled: boolean;
  user?: any;
  error?: string;
  cancelled?: boolean;
}

const getSharedCookieDomain = (): string => {
  if (typeof window === "undefined") return "";
  const host = (window.location.hostname || "").toLowerCase();
  if (host === "mibabysitter.cl" || host.endsWith(".mibabysitter.cl")) {
    return "; Domain=.mibabysitter.cl";
  }
  return "";
};

const writePersistentValue = (key: string, value: string) => {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {}
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    const domain = getSharedCookieDomain();
    document.cookie = `${key}=${encodeURIComponent(value)}; Path=/; Max-Age=600; SameSite=Lax${domain}${secure}`;
  } catch {}
};

const readPersistentValue = (key: string): string | null => {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    const ls = window.localStorage.getItem(key);
    if (ls) return ls;
  } catch {}
  try {
    const ss = window.sessionStorage.getItem(key);
    if (ss) return ss;
  } catch {}
  try {
    const cookies = (document.cookie || "").split(";");
    for (const part of cookies) {
      const [rawName, ...rest] = part.trim().split("=");
      if (rawName === key && rest.length > 0) {
        const decoded = decodeURIComponent(rest.join("="));
        if (decoded) return decoded;
      }
    }
  } catch {}
  return null;
};

const clearPersistentValue = (key: string) => {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {}
  try {
    window.sessionStorage.removeItem(key);
  } catch {}
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    const domain = getSharedCookieDomain();
    document.cookie = `${key}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    if (domain) {
      document.cookie = `${key}=; Path=/; Max-Age=0; SameSite=Lax${domain}${secure}`;
    }
  } catch {}
};

const jwtHasNonceClaim = (jwt: string): boolean => {
  try {
    const parts = jwt.split(".");
    if (parts.length < 2) return false;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "=",
    );
    const payload = JSON.parse(window.atob(padded));
    return Boolean(
      payload && typeof payload.nonce === "string" && payload.nonce.length > 0,
    );
  } catch {
    return false;
  }
};

export const peekGoogleRawNonce = (): string | null => {
  return readPersistentValue(GOOGLE_NONCE_KEY);
};

export const clearGoogleRawNonce = () => {
  clearPersistentValue(GOOGLE_NONCE_KEY);
};

export const consumeGoogleRawNonce = (): string | null => {
  const val = readPersistentValue(GOOGLE_NONCE_KEY);
  if (val) clearPersistentValue(GOOGLE_NONCE_KEY);
  return val;
};

export const consumePendingGoogleRole = (): "parent" | "babysitter" | null => {
  const val = readPersistentValue(GOOGLE_PENDING_ROLE_KEY);
  if (val) clearPersistentValue(GOOGLE_PENDING_ROLE_KEY);
  if (val === "parent" || val === "babysitter") return val;
  return null;
};

/**
 * Procesa el retorno OIDC de Google (#id_token= o #error=) de forma idempotente,
 * compartiendo el nonce entre mibabysitter.cl y www.mibabysitter.cl y evitando
 * dobles consumos si dos rutas o efectos se montan al mismo tiempo.
 */
export const completeGoogleOidcFromUrl =
  async (): Promise<GoogleOidcResult> => {
    if (Platform.OS !== "web" || typeof window === "undefined") {
      return { handled: false };
    }

    const hash = window.location.hash || "";
    if (!hash.includes("id_token=") && !hash.includes("error=")) {
      if (inFlightOidcPromise) {
        return inFlightOidcPromise;
      }
      return { handled: false };
    }

    const hashParams = new URLSearchParams(hash.replace(/^#/, ""));
    const idToken = hashParams.get("id_token");
    const oauthError = hashParams.get("error");

    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );

    if (oauthError) {
      clearGoogleRawNonce();
      consumePendingGoogleRole();
      if (oauthError === "access_denied") {
        return { handled: true, cancelled: true };
      }
      return {
        handled: true,
        error: `No se pudo iniciar con Google (${oauthError}).`,
      };
    }

    if (!idToken) {
      return { handled: false };
    }

    if (inFlightOidcToken === idToken && inFlightOidcPromise) {
      return inFlightOidcPromise;
    }

    inFlightOidcToken = idToken;
    inFlightOidcPromise = (async (): Promise<GoogleOidcResult> => {
      try {
        const rawNonce = peekGoogleRawNonce();
        const tokenRequiresNonce = jwtHasNonceClaim(idToken);

        if (tokenRequiresNonce && !rawNonce) {
          // Si ya existe sesión activa (ej: pestaña previa o botón atrás), evitar error 400
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.user) {
            return { handled: true, user: session.user };
          }
          consumePendingGoogleRole();
          return {
            handled: true,
            error:
              "La sesión temporal de Google expiró al volver. Presiona 'Continuar con Google' nuevamente.",
          };
        }

        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: idToken,
          ...(rawNonce ? { nonce: rawNonce } : {}),
        });

        clearGoogleRawNonce();

        if (error) {
          consumePendingGoogleRole();
          return {
            handled: true,
            error: error.message || "No se pudo validar tu cuenta de Google.",
          };
        }

        if (data?.user) {
          return { handled: true, user: data.user };
        }

        return {
          handled: true,
          error: "Google no devolvió un usuario válido. Intenta nuevamente.",
        };
      } catch (err: any) {
        clearGoogleRawNonce();
        consumePendingGoogleRole();
        return {
          handled: true,
          error: err?.message || "No se pudo validar tu cuenta de Google.",
        };
      } finally {
        inFlightOidcToken = null;
        inFlightOidcPromise = null;
      }
    })();

    return inFlightOidcPromise;
  };

const generateNoncePair = async () => {
  const randomBytes = new Uint8Array(32);
  window.crypto.getRandomValues(randomBytes);
  const rawNonce = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const encoder = new TextEncoder();
  const hashBuffer = await window.crypto.subtle.digest(
    "SHA-256",
    encoder.encode(rawNonce),
  );
  const hashedNonce = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return { rawNonce, hashedNonce };
};

const GoogleLogoIcon = () => {
  if (Platform.OS !== "web") return null;
  return React.createElement(
    "svg",
    { width: 20, height: 20, viewBox: "0 0 48 48" },
    React.createElement("path", {
      fill: "#EA4335",
      d: "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z",
    }),
    React.createElement("path", {
      fill: "#4285F4",
      d: "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z",
    }),
    React.createElement("path", {
      fill: "#FBBC05",
      d: "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z",
    }),
    React.createElement("path", {
      fill: "#34A853",
      d: "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z",
    }),
  );
};

interface GoogleSignInButtonProps {
  mode?: "signin" | "signup";
  preselectedRole?: "parent" | "babysitter";
  label?: string;
  onBeforePress?: () => boolean;
  onError: (message: string) => void;
  disabled?: boolean;
}

export default function GoogleSignInButton({
  mode = "signin",
  preselectedRole,
  label,
  onBeforePress,
  onError,
  disabled = false,
}: GoogleSignInButtonProps) {
  const [redirecting, setRedirecting] = useState(false);

  if (Platform.OS !== "web") {
    return null;
  }

  const handlePress = async () => {
    if (typeof window === "undefined") return;

    if (onBeforePress && !onBeforePress()) {
      return;
    }

    if (!GOOGLE_WEB_CLIENT_ID) {
      onError("Falta configurar EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID en Vercel.");
      return;
    }

    setRedirecting(true);
    try {
      const { rawNonce, hashedNonce } = await generateNoncePair();
      writePersistentValue(GOOGLE_NONCE_KEY, rawNonce);

      if (preselectedRole) {
        writePersistentValue(GOOGLE_PENDING_ROLE_KEY, preselectedRole);
      } else {
        clearPersistentValue(GOOGLE_PENDING_ROLE_KEY);
      }

      const params = new URLSearchParams({
        client_id: GOOGLE_WEB_CLIENT_ID,
        redirect_uri: window.location.origin,
        response_type: "id_token",
        scope: "openid email profile",
        nonce: hashedNonce,
        prompt: "select_account",
      });

      window.location.assign(
        `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      );
    } catch (err: any) {
      setRedirecting(false);
      onError(err?.message || "No se pudo redirigir a Google.");
    }
  };

  const buttonText =
    label ||
    (mode === "signup" ? "Registrarse con Google" : "Continuar con Google");

  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        style={[
          styles.button,
          (disabled || redirecting) && styles.buttonDisabled,
        ]}
        onPress={handlePress}
        disabled={disabled || redirecting}
        activeOpacity={0.85}
      >
        {redirecting ? (
          <View style={styles.inner}>
            <ActivityIndicator size="small" color={COLORS.brandIndigo} />
            <Text style={styles.buttonText}>Abriendo Google...</Text>
          </View>
        ) : (
          <View style={styles.inner}>
            <GoogleLogoIcon />
            <Text style={styles.buttonText}>{buttonText}</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
    alignSelf: "center",
    marginBottom: 16,
  },
  button: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    ...SHADOWS.subtle,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  buttonText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textPrimary,
    fontSize: 14.5,
  },
});
