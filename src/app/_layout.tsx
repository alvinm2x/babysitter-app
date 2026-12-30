import BrandLogo from "@/components/BrandLogo";
import { COLORS } from "@/theme/tokens";
import {
  captureDeepLinkFromUrl,
  clearAllPendingRoutingState,
  hasDeepLinkInCurrentUrl,
} from "@/utils/authRouting";
import { supabase } from "@/utils/supabase";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import {
  DefaultTheme,
  Slot,
  ThemeProvider,
  useRouter,
  useSegments,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";

SplashScreen.preventAutoHideAsync().catch(() => {});

const BRAND_THEME = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: COLORS.brandIndigo,
    background: COLORS.bgCanvas,
    card: COLORS.bgSurface,
    text: COLORS.textPrimary,
    border: COLORS.borderSubtle,
    notification: COLORS.brandPeach,
  },
};

interface AuthState {
  isLoaded: boolean;
  userId: string | null;
  role: string | null;
  isAdmin: boolean;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [session, setSession] = useState<any>(null);
  const [authData, setAuthData] = useState<AuthState>({
    isLoaded: false,
    userId: null,
    role: null,
    isAdmin: false,
  });

  const isRecoveryFlow = useRef<boolean>(false);
  const inFlightUserIdRef = useRef<string | null>(null);
  const resolvedUserIdRef = useRef<string | null>(null);
  const router = useRouter();
  const segments = useSegments();

  if (Platform.OS === "web" && typeof window !== "undefined") {
    const fullUrl = window.location.href;
    if (
      fullUrl.includes("type=recovery") ||
      window.location.pathname.includes("update-password")
    ) {
      isRecoveryFlow.current = true;
    }
  }

  const fetchUserRole = async (user: any, force = false) => {
    if (!user?.id) {
      resolvedUserIdRef.current = null;
      setAuthData({ isLoaded: true, userId: null, role: null, isAdmin: false });
      return;
    }

    if (!force && inFlightUserIdRef.current === user.id) {
      return;
    }
    if (!force && resolvedUserIdRef.current === user.id) {
      return;
    }

    inFlightUserIdRef.current = user.id;
    try {
      const { data } = await supabase
        .from("profiles")
        .select("role, is_admin")
        .eq("id", user.id)
        .maybeSingle();

      const userRole = data?.role || user?.user_metadata?.role || null;
      const adminFlag = Boolean(data?.is_admin);

      if (__DEV__) {
        console.log("🔍 ROL OBTENIDO:", userRole, "| ADMIN:", adminFlag);
      }

      resolvedUserIdRef.current = user.id;
      setAuthData({
        isLoaded: true,
        userId: user.id,
        role: userRole,
        isAdmin: adminFlag,
      });
    } catch (err) {
      console.error("Error al obtener el rol:", err);
      setAuthData({
        isLoaded: true,
        userId: user.id,
        role: user?.user_metadata?.role || null,
        isAdmin: false,
      });
    } finally {
      if (inFlightUserIdRef.current === user.id) {
        inFlightUserIdRef.current = null;
      }
    }
  };

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (!active) return;
      setSession(initialSession);
      if (initialSession?.user) {
        fetchUserRole(initialSession.user);
      } else {
        resolvedUserIdRef.current = null;
        setAuthData({
          isLoaded: true,
          userId: null,
          role: null,
          isAdmin: false,
        });
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, currentSession) => {
      if (!active) return;

      if (event === "PASSWORD_RECOVERY") {
        isRecoveryFlow.current = true;
        setSession(currentSession);
        setAuthData((prev) => ({ ...prev, isLoaded: true }));
        router.replace("/update-password" as any);
        return;
      }

      if (event === "SIGNED_OUT") {
        isRecoveryFlow.current = false;
        resolvedUserIdRef.current = null;
        inFlightUserIdRef.current = null;
        clearAllPendingRoutingState();
        setSession(null);
        setAuthData({
          isLoaded: true,
          userId: null,
          role: null,
          isAdmin: false,
        });
        return;
      }

      setSession(currentSession);
      if (currentSession?.user) {
        if (!isRecoveryFlow.current) {
          const shouldForce = event === "SIGNED_IN" || event === "USER_UPDATED";
          await fetchUserRole(currentSession.user, shouldForce);
        } else {
          setAuthData((prev) => ({ ...prev, isLoaded: true }));
        }
      } else {
        resolvedUserIdRef.current = null;
        setAuthData({
          isLoaded: true,
          userId: null,
          role: null,
          isAdmin: false,
        });
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const isAppReady = authData.isLoaded && (fontsLoaded || Boolean(fontError));

  useEffect(() => {
    if (isAppReady) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isAppReady]);

  // Guard centralizado de rutas protegidas (Opción 1: la portada "/" siempre es accesible)
  useEffect(() => {
    if (!authData.isLoaded) return;

    const currentSegment = segments[0] as string | undefined;
    const isWebOnUpdatePassword =
      Platform.OS === "web" &&
      typeof window !== "undefined" &&
      window.location.pathname.includes("update-password");

    // 1. Flujo de recuperación de contraseña tiene prioridad absoluta
    if (
      isRecoveryFlow.current ||
      currentSegment === "update-password" ||
      isWebOnUpdatePassword
    ) {
      if (currentSegment !== "update-password") {
        router.replace("/update-password" as any);
      }
      return;
    }

    // 2. Rutas públicas siempre permitidas (la portada "/", /login, /register, /forgot-password)
    const isProtectedPanel =
      currentSegment === "parent" ||
      currentSegment === "babysitter" ||
      currentSegment === "admin";

    if (!isProtectedPanel) {
      return;
    }

    // 3. Usuario anónimo intentando entrar a una ruta protegida
    if (!session) {
      if (hasDeepLinkInCurrentUrl()) {
        captureDeepLinkFromUrl();
        router.replace("/login" as any);
      } else {
        router.replace("/" as any);
      }
      return;
    }

    // 4. Super Admin: pase libre a /admin, /parent y /babysitter sin redirecciones forzadas
    if (authData.isAdmin) {
      return;
    }

    // 5. Usuario autenticado sin rol aún (ej. Google OIDC recién creado)
    if (!authData.role) {
      router.replace("/login" as any);
      return;
    }

    // 6. Control estricto de rol en paneles internos (bloquea /admin y panel ajeno)
    if (authData.role === "parent" && currentSegment !== "parent") {
      router.replace("/parent" as any);
    } else if (
      authData.role === "babysitter" &&
      currentSegment !== "babysitter"
    ) {
      router.replace("/babysitter" as any);
    }
  }, [session, authData, segments, router]);

  return (
    <ThemeProvider value={BRAND_THEME}>
      {!isAppReady ? (
        <View style={styles.loadingContainer}>
          <BrandLogo variant="stacked" size={56} />
          <ActivityIndicator
            size="large"
            color={COLORS.brandIndigo}
            style={{ marginTop: 20 }}
          />
        </View>
      ) : (
        <Slot />
      )}
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
  },
});
