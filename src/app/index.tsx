import BrandLogo from "@/components/BrandLogo";
import { completeGoogleOidcFromUrl } from "@/components/GoogleSignInButton";
import TermsModal from "@/components/TermsModal";
import {
  buildPanelTargetUrl,
  captureDeepLinkFromUrl,
  clearAllPendingRoutingState,
  hasDeepLinkInCurrentUrl,
  LandingMoment,
  saveLandingSearchDraft,
} from "@/utils/authRouting";
import {
  DEFAULT_COMMISSION_RATE,
  DEFAULT_PAYMENT_MODE,
  normalizePaymentMode,
  PaymentMode,
} from "@/utils/pricingUtils";
import { supabase } from "@/utils/supabase";
import { unsubscribeCurrentDeviceFromWebPush } from "@/utils/webPush";
import { useRouter } from "expo-router";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  HeartHandshake,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Minus,
  Moon,
  Pause,
  Phone,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  UserCheck,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

// Paleta oficial Ruta C ("Boutique Urbano")
const PALETTE = {
  canvas: "#FAF7F5",
  surface: "#FFFFFF",
  surfaceSoft: "#F3EEEA",
  ink: "#231F28",
  inkMuted: "#5E5868",
  inkSubtle: "#7A7485",
  indigo: "#333C6B",
  indigoDark: "#242B50",
  indigoSoft: "#ECEFF8",
  sage: "#4E8C7D",
  sageDark: "#36685C",
  sageSoft: "#E7F3F0",
  peach: "#E29578",
  peachDark: "#B96749",
  peachSoft: "#FDF1EC",
  border: "#E8E1DC",
  borderStrong: "#D8CEC7",
};

const FONT = {
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semibold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
};

const ACTIVE_COMMUNES = [
  "Las Condes",
  "Vitacura",
  "Providencia",
  "Ñuñoa",
  "Lo Barnechea",
  "La Reina",
  "Macul",
  "Santiago",
] as const;

const MOMENT_OPTIONS: {
  key: LandingMoment;
  label: string;
  shortHint: string;
  icon: "sun" | "moon" | "sparkles";
}[] = [
  { key: "day", label: "Día", shortHint: "07:00 – 19:00", icon: "sun" },
  { key: "night", label: "Noche", shortHint: "19:00 – 00:00", icon: "moon" },
  {
    key: "overnight",
    label: "Trasnoche",
    shortHint: "Hasta 06:00",
    icon: "sparkles",
  },
];

const QUICK_HOURS = [2, 4, 6, 8];
const DEMO_STEP_DURATION_MS = 4500;

interface DemoStepMeta {
  stepNum: string;
  shortLabel: string;
  title: string;
  description: string;
  durationTag: string;
}

const DEMO_STEPS: DemoStepMeta[] = [
  {
    stepNum: "01",
    shortLabel: "Cotiza",
    title: "Eliges comuna y horario en segundos",
    description:
      "Indicas día, noche o trasnoche hasta las 06:00 y ves disponibilidad verificada y tarifa estimada antes de crear tu cuenta.",
    durationTag: "Sin registro previo",
  },
  {
    stepNum: "02",
    shortLabel: "Verifica",
    title: "Revisas controles manuales visibles",
    description:
      "Cada perfil muestra iniciales protegidas, experiencia y el detalle de Identidad e Inhabilidades (SRCEI) con mes y año de validación.",
    durationTag: "Revisión 1 a 1",
  },
  {
    stepNum: "03",
    shortLabel: "Protege",
    title: "Solo pagas cuando la niñera acepta",
    description:
      "Tu Pago Protegido queda recaudado y resguardado hasta el término del turno, sin cargos extra sobre la tarifa por hora publicada.",
    durationTag: "Sin recargos",
  },
  {
    stepNum: "04",
    shortLabel: "Coordina",
    title: "Se desbloquean foto verificada y WhatsApp",
    description:
      "Al confirmarse el pago se habilitan el enlace temporal de foto verificada, WhatsApp directo, chat en tiempo real y cierre protegido.",
    durationTag: "Privacidad Escalonada",
  },
];

interface PreviewCard {
  card_idx: number;
  initials: string;
  commune: string;
  hourly_rate: number;
  experience_years: number;
  rating: number;
  reviews_count: number;
  supports_overnight: boolean;
  identity_checked: boolean;
  inhabilidades_checked: boolean;
  inhabilidades_checked_at: string | null;
  has_verified_photo: boolean;
}

interface LandingPreviewResponse {
  commune: string;
  moment: LandingMoment;
  hours: number;
  match_scope: "exact" | "commune" | "santiago";
  exact_count: number;
  commune_count: number;
  santiago_count: number;
  min_hourly_rate: number;
  max_hourly_rate: number;
  estimated_min_total: number;
  estimated_max_total: number;
  payment_mode: string;
  active_commission_rate: number;
  preview_cards: PreviewCard[];
}

interface SessionAccountInfo {
  role: string | null;
  isAdmin: boolean;
}

const FAQ_ITEMS = [
  {
    q: "¿Cómo verifican a cada niñera antes de que aparezca en la app?",
    a: "Ningún perfil se publica de forma automática. Nuestro equipo revisa manualmente 4 controles antes de aprobar: confirmación de identidad, consulta en el Registro de Inhabilidades para trabajar con menores (SRCEI) con mes y año visibles en el perfil, contacto/entrevista directa y revisión de foto y perfil completo.",
  },
  {
    q: "¿Cómo funciona el Pago Protegido?",
    a: "Cuando la niñera acepta tu solicitud, realizas el pago de tu turno a través de MiBabysitter. El monto queda recaudado y resguardado hasta el término del turno y se liquida a la niñera en 24–48 horas hábiles. No agregamos cargos extra sobre la tarifa por hora que ves publicada.",
  },
  {
    q: "¿Por qué veo iniciales en vez de la foto antes de confirmar?",
    a: "Aplicamos Privacidad Escalonada para proteger los datos personales de nuestras niñeras y de las familias (Ley 21.719). En cuanto se confirma tu turno con Pago Protegido, se desbloquean automáticamente la foto verificada ampliable, tu dirección exacta y el contacto directo por WhatsApp y chat.",
  },
  {
    q: "¿Puedo reservar turnos nocturnos o con trasnoche hasta la madrugada?",
    a: "Sí. Puedes agendar turnos continuos de 2 a 12 horas, con inicio entre las 07:00 y las 23:30 y término hasta las 06:00 del día siguiente. Para turnos trasnoche filtramos únicamente niñeras que habilitaron esa disponibilidad y solicitamos un contacto de emergencia familiar.",
  },
  {
    q: "¿Qué pasa si necesito cancelar un turno ya confirmado?",
    a: "Si cancelas con al menos 12 horas de anticipación (o dentro de los primeros 15 minutos tras confirmar si faltan más de 2 horas para el turno), corresponde reembolso del 100%. Con menos de 12 horas se retiene un 50% para compensar la reserva del horario. Si cancela la niñera, se reembolsa el 100%.",
  },
];

function formatClp(amount: number): string {
  const rounded = Math.round(amount || 0);
  return "$" + rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatMonthYear(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const months = [
    "Ene",
    "Feb",
    "Mar",
    "Abr",
    "May",
    "Jun",
    "Jul",
    "Ago",
    "Sep",
    "Oct",
    "Nov",
    "Dic",
  ];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

function getPaymentTrustCopy(mode: PaymentMode): string {
  if (mode === "pilot_free") return "Piloto activo sin comisión";
  if (mode === "flow_live" || mode === "flow_sandbox") {
    return "Pago Protegido online";
  }
  return "Pago Protegido por transferencia";
}

export default function LandingPage() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;
  const isTablet = width >= 680;

  const scrollRef = useRef<ScrollView>(null);
  const sectionOffsets = useRef<Record<string, number>>({});

  // Estado de sesión en portada (Opción 1: nunca secuestra al usuario logueado)
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [sessionAccount, setSessionAccount] =
    useState<SessionAccountInfo | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  // Estado del Hero interactivo
  const [selectedCommune, setSelectedCommune] = useState<string>("Las Condes");
  const [showCommuneList, setShowCommuneList] = useState(false);
  const [selectedMoment, setSelectedMoment] = useState<LandingMoment>("night");
  const [selectedHours, setSelectedHours] = useState<number>(4);

  // Preview desde RPC pública
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<LandingPreviewResponse | null>(
    null,
  );
  const [paymentMode, setPaymentMode] =
    useState<PaymentMode>(DEFAULT_PAYMENT_MODE);
  const [commissionRate, setCommissionRate] = useState<number>(
    DEFAULT_COMMISSION_RATE,
  );

  // Estados del walkthrough animado de 4 pasos (Fase 3 sin video)
  const [demoStep, setDemoStep] = useState<number>(0);
  const [demoPlaying, setDemoPlaying] = useState<boolean>(true);
  const demoProgress = useRef(new Animated.Value(0)).current;
  const demoScreenFade = useRef(new Animated.Value(1)).current;
  const demoScreenSlide = useRef(new Animated.Value(0)).current;

  // Estados interactivos de secciones inferiores
  const [privacyUnlockedDemo, setPrivacyUnlockedDemo] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [termsVisible, setTermsVisible] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await unsubscribeCurrentDeviceFromWebPush();
      clearAllPendingRoutingState();
      await supabase.auth.signOut();
      setSessionAccount(null);
    } finally {
      setSigningOut(false);
    }
  };

  // -------------------------------------------------------------------------
  // 1. Boot limpio (Opción 1): solo redirige en recovery, retorno OIDC o deep link
  // -------------------------------------------------------------------------
  useEffect(() => {
    let active = true;

    async function bootLanding() {
      try {
        let cameFromOidc = false;
        let hasUrlDeepLink = false;

        if (Platform.OS === "web" && typeof window !== "undefined") {
          const searchParams = new URLSearchParams(window.location.search);
          const hashStr = window.location.hash || "";

          // 1. Recuperación de contraseña desde correo Supabase
          if (
            searchParams.get("type") === "recovery" ||
            hashStr.includes("type=recovery")
          ) {
            router.replace("/update-password" as any);
            return;
          }

          // 2. Capturar deep links de correo si vienen en la URL
          hasUrlDeepLink = hasDeepLinkInCurrentUrl();
          if (hasUrlDeepLink) {
            captureDeepLinkFromUrl();
          }

          // 3. Completar retorno Google OIDC si volvió con id_token en el hash
          if (hashStr.includes("id_token=")) {
            const oidcResult = await completeGoogleOidcFromUrl();
            cameFromOidc = Boolean(oidcResult?.handled && oidcResult?.user);
          }
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;

        // Anónimo con deep link de correo -> enviar a /login conservando destino
        if (!session?.user) {
          setSessionAccount(null);
          if (hasUrlDeepLink) {
            router.replace("/login" as any);
            return;
          }
          setCheckingAuth(false);
          return;
        }

        const { data: profile } = await supabase
          .from("profiles")
          .select("role, is_admin")
          .eq("id", session.user.id)
          .maybeSingle();

        if (!active) return;

        const isAdmin = Boolean(profile?.is_admin);
        const role = profile?.role || session.user.user_metadata?.role || null;

        setSessionAccount({ role, isAdmin });

        // Solo redirigir automáticamente si llegó desde retorno Google OIDC o desde un deep link de correo
        if (cameFromOidc || hasUrlDeepLink) {
          if (isAdmin) {
            // Super Admin aterriza en el Fast-Switch de /login para elegir panel sin bucles
            router.replace("/login" as any);
            return;
          }

          if (!role) {
            router.replace("/login" as any);
            return;
          }

          const target = buildPanelTargetUrl(role, undefined, false);
          router.replace(target as any);
          return;
        }

        // Visita normal a mibabysitter.cl estando logueado -> mostrar portada con header adaptado
      } catch {
        // Si falla el check de sesión, mostramos la portada pública igualmente
      } finally {
        if (active) {
          setCheckingAuth(false);
        }
      }
    }

    bootLanding();

    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        setSessionAccount(null);
      }
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [router]);

  // -------------------------------------------------------------------------
  // 2. Consultar modo de pago inicial silenciosamente al abrir la portada
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (checkingAuth) return;
    let mounted = true;
    (async () => {
      try {
        const { data } = await supabase.rpc("get_public_landing_preview", {
          p_commune: "Las Condes",
          p_moment: "night",
          p_hours: 4,
        });
        if (!mounted || !data) return;
        const parsed = data as LandingPreviewResponse;
        if (parsed.payment_mode) {
          setPaymentMode(normalizePaymentMode(parsed.payment_mode));
        }
        if (typeof parsed.active_commission_rate === "number") {
          setCommissionRate(parsed.active_commission_rate);
        }
      } catch {
        // Mantener valores por defecto
      }
    })();
    return () => {
      mounted = false;
    };
  }, [checkingAuth]);

  // -------------------------------------------------------------------------
  // 3. Animación de transición y reproducción automática del walkthrough 4 pasos
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (checkingAuth) return;

    demoScreenFade.setValue(0);
    demoScreenSlide.setValue(10);

    const useNative = Platform.OS !== "web";
    const transitionAnim = Animated.parallel([
      Animated.timing(demoScreenFade, {
        toValue: 1,
        duration: 280,
        useNativeDriver: useNative,
      }),
      Animated.timing(demoScreenSlide, {
        toValue: 0,
        duration: 280,
        useNativeDriver: useNative,
      }),
    ]);
    transitionAnim.start();

    return () => {
      transitionAnim.stop();
    };
  }, [demoStep, checkingAuth, demoScreenFade, demoScreenSlide]);

  useEffect(() => {
    if (checkingAuth) return;

    if (!demoPlaying) {
      demoProgress.stopAnimation();
      return;
    }

    demoProgress.setValue(0);
    const progressAnim = Animated.timing(demoProgress, {
      toValue: 1,
      duration: DEMO_STEP_DURATION_MS,
      useNativeDriver: false,
    });

    progressAnim.start(({ finished }) => {
      if (finished) {
        setDemoStep((prev) => (prev + 1) % DEMO_STEPS.length);
      }
    });

    return () => {
      progressAnim.stop();
    };
  }, [demoStep, demoPlaying, checkingAuth, demoProgress]);

  const handleSelectDemoStep = (index: number) => {
    setDemoStep(index);
    if (!demoPlaying) {
      demoProgress.setValue(1);
    }
  };

  const handleToggleDemoPlay = () => {
    setDemoPlaying((prev) => !prev);
  };

  const handleRestartDemo = () => {
    setDemoStep(0);
    setDemoPlaying(true);
  };

  const handleAdvanceDemoFromPhone = () => {
    setDemoStep((prev) => (prev + 1) % DEMO_STEPS.length);
  };

  const runLivePreview = useCallback(
    async (commune: string, moment: LandingMoment, hours: number) => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const { data, error } = await supabase.rpc(
          "get_public_landing_preview",
          {
            p_commune: commune,
            p_moment: moment,
            p_hours: hours,
          },
        );

        if (error) {
          throw error;
        }

        const parsed = data as LandingPreviewResponse;
        setPreviewData(parsed);
        if (parsed?.payment_mode) {
          setPaymentMode(normalizePaymentMode(parsed.payment_mode));
        }
        if (typeof parsed?.active_commission_rate === "number") {
          setCommissionRate(parsed.active_commission_rate);
        }
      } catch {
        setPreviewError(
          "No pudimos consultar la disponibilidad en este momento. Puedes continuar igualmente.",
        );
      } finally {
        setPreviewLoading(false);
      }
    },
    [],
  );

  const handleSearchPress = () => {
    setShowCommuneList(false);
    runLivePreview(selectedCommune, selectedMoment, selectedHours);
  };

  const handleOvernightShortcut = () => {
    setSelectedMoment("overnight");
    setSelectedHours(6);
    setShowCommuneList(false);
    runLivePreview(selectedCommune, "overnight", 6);
    if (!isDesktop) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const handleContinueWithSearch = () => {
    saveLandingSearchDraft({
      commune: selectedCommune,
      moment: selectedMoment,
      hours: selectedHours,
    });

    if (sessionAccount) {
      if (sessionAccount.isAdmin || sessionAccount.role === "parent") {
        router.push("/parent" as any);
        return;
      }
      if (sessionAccount.role === "babysitter") {
        router.push("/babysitter" as any);
        return;
      }
      router.push("/login" as any);
      return;
    }

    router.push("/register?role=parent&from=landing_hero" as any);
  };

  const handleGoToOwnPanel = () => {
    if (!sessionAccount) {
      router.push("/login" as any);
      return;
    }
    if (sessionAccount.isAdmin) {
      router.push("/login" as any);
      return;
    }
    if (sessionAccount.role === "parent") {
      router.push("/parent" as any);
      return;
    }
    if (sessionAccount.role === "babysitter") {
      router.push("/babysitter" as any);
      return;
    }
    router.push("/login" as any);
  };

  const scrollToSection = (key: string) => {
    const y = sectionOffsets.current[key];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 76), animated: true });
    }
  };

  const scrollToHeroCotizador = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const adjustHours = (delta: number) => {
    setSelectedHours((prev) => Math.min(12, Math.max(2, prev + delta)));
  };

  if (checkingAuth) {
    return (
      <View style={styles.loadingScreen}>
        <BrandLogo variant="stacked" tone="brand" />
        <ActivityIndicator
          size="small"
          color={PALETTE.indigo}
          style={{ marginTop: 18 }}
        />
      </View>
    );
  }

  const netBabysitterPct = Math.round((1 - commissionRate) * 1000) / 10;
  const formattedNetPct = netBabysitterPct.toString().replace(".", ",");
  const paymentTrustLabel = getPaymentTrustCopy(paymentMode);
  const isPilotMode = paymentMode === "pilot_free";

  const demoProgressWidth = demoProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  const previewHeadline = (() => {
    if (!previewData) return "";
    if (previewData.match_scope === "exact") {
      const noun =
        previewData.exact_count === 1
          ? "niñera verificada cubre"
          : "niñeras verificadas cubren";
      return `${previewData.exact_count} ${noun} ${previewData.commune}`;
    }
    if (previewData.match_scope === "commune") {
      const noun =
        previewData.commune_count === 1
          ? "niñera verificada en"
          : "niñeras verificadas en";
      return `${previewData.commune_count} ${noun} ${previewData.commune} (agenda con anticipación para este bloque)`;
    }
    const noun =
      previewData.santiago_count === 1
        ? "niñera verificada activa"
        : "niñeras verificadas activas";
    return `${previewData.santiago_count} ${noun} en Santiago Oriente`;
  })();

  const renderPhoneStepContent = () => {
    if (demoStep === 0) {
      return (
        <View style={styles.phoneScreenBody}>
          <View style={styles.phoneStepPill}>
            <MapPin size={12} color={PALETTE.indigo} />
            <Text style={styles.phoneStepPillText}>
              Paso 1 · Cotiza en vivo
            </Text>
          </View>

          <View style={styles.phoneMockCard}>
            <Text style={styles.phoneMockLabel}>COMUNA Y HORARIO</Text>
            <View style={styles.phoneMockRowBetween}>
              <Text style={styles.phoneMockStrong}>Las Condes</Text>
              <View style={styles.phoneNightTag}>
                <Moon size={11} color={PALETTE.indigo} />
                <Text style={styles.phoneNightTagText}>Noche · 4h</Text>
              </View>
            </View>
            <Text style={styles.phoneMockMuted}>
              19:00 a 23:00 · También disponible trasnoche hasta 06:00
            </Text>
          </View>

          <View style={styles.phoneSageCard}>
            <View style={styles.phoneInlineRow}>
              <CheckCircle2 size={14} color={PALETTE.sageDark} />
              <Text style={styles.phoneSageTitle}>
                Niñeras verificadas disponibles
              </Text>
            </View>
            <View style={styles.phonePriceHighlightRow}>
              <View>
                <Text style={styles.phoneMockSmall}>Estimado 4 horas</Text>
                <Text style={styles.phonePriceBig}>$40.000 CLP</Text>
              </View>
              <View style={styles.phoneZeroFeeTag}>
                <Text style={styles.phoneZeroFeeText}>Sin cargos extra</Text>
              </View>
            </View>
          </View>

          <View style={styles.phoneMiniCta}>
            <Text style={styles.phoneMiniCtaText}>
              Ver perfiles verificados
            </Text>
            <ArrowRight size={13} color={PALETTE.surface} />
          </View>
        </View>
      );
    }

    if (demoStep === 1) {
      return (
        <View style={styles.phoneScreenBody}>
          <View style={styles.phoneStepPillSage}>
            <BadgeCheck size={12} color={PALETTE.sageDark} />
            <Text style={styles.phoneStepPillTextSage}>
              Paso 2 · Revisión manual 1 a 1
            </Text>
          </View>

          <View style={styles.phoneMockCard}>
            <View style={styles.phoneSitterRow}>
              <View style={styles.phoneAvatarLocked}>
                <Text style={styles.phoneAvatarInitials}>C.R.</Text>
                <View style={styles.phoneAvatarLockDot}>
                  <Lock size={9} color={PALETTE.surface} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.phoneMockStrong}>Niñera verificada</Text>
                <Text style={styles.phoneMockMuted}>
                  Las Condes · 4 años exp. · ★ 4.9
                </Text>
              </View>
              <Text style={styles.phoneRateTag}>$10.000/h</Text>
            </View>

            <View style={styles.phoneDivider} />

            <View style={styles.phoneChecksList}>
              <View style={styles.phoneCheckItem}>
                <CheckCircle2 size={13} color={PALETTE.sageDark} />
                <Text style={styles.phoneCheckText}>
                  Identidad confirmada manualmente
                </Text>
              </View>
              <View style={styles.phoneCheckItem}>
                <CheckCircle2 size={13} color={PALETTE.sageDark} />
                <Text style={styles.phoneCheckText}>
                  Inhabilidades SRCEI al día (Dic 2026)
                </Text>
              </View>
              <View style={styles.phoneCheckItem}>
                <CheckCircle2 size={13} color={PALETTE.sageDark} />
                <Text style={styles.phoneCheckText}>
                  Entrevista y foto aprobadas por el equipo
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.phonePrivacyHintBox}>
            <Lock size={12} color={PALETTE.indigo} />
            <Text style={styles.phonePrivacyHintText}>
              Foto y WhatsApp protegidos hasta confirmar el turno.
            </Text>
          </View>
        </View>
      );
    }

    if (demoStep === 2) {
      return (
        <View style={styles.phoneScreenBody}>
          <View style={styles.phoneStepPillPeach}>
            <Clock size={12} color={PALETTE.peachDark} />
            <Text style={styles.phoneStepPillTextPeach}>
              Paso 3 · ¡Solicitud aceptada!
            </Text>
          </View>

          <View style={styles.phoneMockCard}>
            <Text style={styles.phoneMockLabel}>RESUMEN DEL TURNO</Text>
            <View style={styles.phoneMockRowBetween}>
              <Text style={styles.phoneMockMuted}>4 horas × $10.000/h</Text>
              <Text style={styles.phoneMockStrong}>$40.000 CLP</Text>
            </View>
            <View style={styles.phoneMockRowBetween}>
              <Text style={styles.phoneMockMuted}>
                {isPilotMode ? "Comisión Piloto" : "Servicio y Pago Protegido"}
              </Text>
              <Text style={styles.phoneSageValue}>Incluido</Text>
            </View>
            <View style={styles.phoneDivider} />
            <View style={styles.phoneMockRowBetween}>
              <Text style={styles.phoneMockStrong}>Total a pagar</Text>
              <Text style={styles.phonePriceMedium}>$40.000 CLP</Text>
            </View>
          </View>

          <View style={styles.phoneSageBanner}>
            <ShieldCheck size={16} color={PALETTE.sageDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.phoneSageTitle}>
                {isPilotMode ? "Piloto Directo · 0%" : "Pago Protegido"}
              </Text>
              <Text style={styles.phoneSageDesc}>
                {isPilotMode
                  ? "Coordinas el pago directo sin comisión durante el piloto."
                  : "Tu pago queda resguardado hasta el término del turno y se liquida en 24–48h hábiles."}
              </Text>
            </View>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.phoneScreenBody}>
        <View style={styles.phoneStepPillSage}>
          <ShieldCheck size={12} color={PALETTE.sageDark} />
          <Text style={styles.phoneStepPillTextSage}>
            Paso 4 · Pago Protegido confirmado
          </Text>
        </View>

        <View style={styles.phoneMockCard}>
          <View style={styles.phoneSitterRow}>
            <View style={styles.phoneAvatarUnlocked}>
              <UserCheck size={18} color={PALETTE.surface} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.phoneMockStrong}>
                Foto verificada desbloqueada
              </Text>
              <Text style={styles.phoneMockMuted}>
                Enlace privado temporal · C.R. confirmada
              </Text>
            </View>
          </View>

          <View style={styles.phoneUnlockedActions}>
            <View style={styles.phoneActionChipSage}>
              <Phone size={12} color={PALETTE.sageDark} />
              <Text style={styles.phoneActionChipSageText}>WhatsApp</Text>
            </View>
            <View style={styles.phoneActionChipIndigo}>
              <MessageCircle size={12} color={PALETTE.indigo} />
              <Text style={styles.phoneActionChipIndigoText}>Chat en vivo</Text>
            </View>
          </View>
        </View>

        <View style={styles.phoneMockCardSoft}>
          <View style={styles.phoneMockRowBetween}>
            <View style={styles.phoneInlineRow}>
              <Star size={13} color="#D97706" fill="#D97706" />
              <Text style={styles.phoneMockStrong}>Cierre protegido</Text>
            </View>
            <Text style={styles.phoneSageValue}>Listo para salir</Text>
          </View>
          <Text style={styles.phoneMockMuted}>
            Al volver a casa confirmas el término del turno y calificas la
            atención.
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.pageRoot}>
      {/* Header sticky consciente de sesión (Opción 1: portada siempre accesible) */}
      <View style={styles.headerWrapper}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={() =>
              scrollRef.current?.scrollTo({ y: 0, animated: true })
            }
            accessibilityRole="button"
          >
            <BrandLogo variant="horizontal" tone="brand" />
          </Pressable>

          {isDesktop && (
            <View style={styles.headerNavLinks}>
              <Pressable
                onPress={() => scrollToSection("verificacion")}
                style={styles.navLinkBtn}
              >
                <Text style={styles.navLinkText}>Cómo verificamos</Text>
              </Pressable>
              <Pressable
                onPress={() => scrollToSection("pago-protegido")}
                style={styles.navLinkBtn}
              >
                <Text style={styles.navLinkText}>Pago Protegido</Text>
              </Pressable>
              <Pressable
                onPress={() => scrollToSection("faq")}
                style={styles.navLinkBtn}
              >
                <Text style={styles.navLinkText}>Preguntas</Text>
              </Pressable>
              <Pressable
                onPress={() => scrollToSection("nineras")}
                style={styles.navLinkBtn}
              >
                <Text style={[styles.navLinkText, styles.navLinkHighlight]}>
                  Soy niñera
                </Text>
              </Pressable>
            </View>
          )}

          <View style={styles.headerActions}>
            {sessionAccount ? (
              sessionAccount.isAdmin ? (
                <>
                  <Pressable
                    onPress={() => router.push("/login" as any)}
                    style={styles.headerLoginBtn}
                  >
                    <Text style={styles.headerLoginText}>Paneles</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => router.push("/admin" as any)}
                    style={styles.headerSignupBtn}
                  >
                    <Text style={styles.headerSignupText}>
                      Torre de Control
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSignOut}
                    disabled={signingOut}
                    accessibilityLabel="Cerrar sesión"
                    style={styles.headerSignOutBtn}
                  >
                    {signingOut ? (
                      <ActivityIndicator
                        size="small"
                        color={PALETTE.inkMuted}
                      />
                    ) : (
                      <LogOut size={16} color={PALETTE.inkMuted} />
                    )}
                  </Pressable>
                </>
              ) : (
                <>
                  <Pressable
                    onPress={handleGoToOwnPanel}
                    style={styles.headerSignupBtn}
                  >
                    <Text style={styles.headerSignupText}>
                      {sessionAccount.role
                        ? "Ir a mi panel"
                        : "Completar cuenta"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSignOut}
                    disabled={signingOut}
                    accessibilityLabel="Cerrar sesión"
                    style={styles.headerSignOutBtn}
                  >
                    {signingOut ? (
                      <ActivityIndicator
                        size="small"
                        color={PALETTE.inkMuted}
                      />
                    ) : (
                      <LogOut size={16} color={PALETTE.inkMuted} />
                    )}
                  </Pressable>
                </>
              )
            ) : (
              <>
                <Pressable
                  onPress={() => router.push("/login" as any)}
                  style={styles.headerLoginBtn}
                >
                  <Text style={styles.headerLoginText}>Iniciar sesión</Text>
                </Pressable>
                {isTablet && (
                  <Pressable
                    onPress={() => router.push("/register?role=parent" as any)}
                    style={styles.headerSignupBtn}
                  >
                    <Text style={styles.headerSignupText}>Crear cuenta</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        </View>
      </View>

      {/* Cuerpo principal scrollable */}
      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================================================================ */}
        {/* BLOQUE 1: SPLIT HERO INTERACTIVO + MOSAICO EDITORIAL 2x2         */}
        {/* ================================================================ */}
        <View style={styles.sectionContainer}>
          <View
            style={[
              styles.heroGrid,
              isDesktop ? styles.heroGridDesktop : styles.heroGridMobile,
            ]}
          >
            {/* Columna izquierda: Anclaje local + H1 + Mini-cotizador */}
            <View
              style={[
                styles.heroLeft,
                isDesktop && { flex: 1.02, paddingRight: 28 },
              ]}
            >
              {/* Anclaje geográfico */}
              <Pressable
                onPress={() => setShowCommuneList((v) => !v)}
                style={styles.geoAnchorPill}
              >
                <MapPin size={14} color={PALETTE.indigo} />
                <Text style={styles.geoAnchorText}>
                  Santiago · 8 comunas activas
                </Text>
                <Text style={styles.geoAnchorAction}>Cambiar</Text>
              </Pressable>

              <Text
                style={[styles.heroTitle, !isDesktop && styles.heroTitleMobile]}
              >
                Sal con tranquilidad. Niñeras verificadas en tu comuna.
              </Text>

              <Text style={styles.heroSubtitle}>
                Revisamos manualmente identidad e Inhabilidades (SRCEI). Sin
                cargos extra sobre la tarifa por hora.
              </Text>

              {/* Tarjeta blanca interactiva (Widget cotizador antes del login) */}
              <View style={styles.widgetCard}>
                {/* 1. Selector de comuna */}
                <View style={styles.widgetFieldBlock}>
                  <Text style={styles.widgetFieldLabel}>Comuna del turno</Text>
                  <Pressable
                    onPress={() => setShowCommuneList((v) => !v)}
                    style={styles.communeSelectBox}
                  >
                    <View style={styles.communeSelectLeft}>
                      <MapPin size={16} color={PALETTE.indigo} />
                      <Text style={styles.communeSelectValue}>
                        {selectedCommune}
                      </Text>
                    </View>
                    {showCommuneList ? (
                      <ChevronUp size={18} color={PALETTE.inkMuted} />
                    ) : (
                      <ChevronDown size={18} color={PALETTE.inkMuted} />
                    )}
                  </Pressable>

                  {showCommuneList && (
                    <View style={styles.communeChipsWrap}>
                      {ACTIVE_COMMUNES.map((commune) => {
                        const active = selectedCommune === commune;
                        return (
                          <Pressable
                            key={commune}
                            onPress={() => {
                              setSelectedCommune(commune);
                              setShowCommuneList(false);
                            }}
                            style={[
                              styles.communeChip,
                              active && styles.communeChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.communeChipText,
                                active && styles.communeChipTextActive,
                              ]}
                            >
                              {commune}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* 2. Selector de momento */}
                <View style={styles.widgetFieldBlock}>
                  <Text style={styles.widgetFieldLabel}>Momento del turno</Text>
                  <View style={styles.momentRow}>
                    {MOMENT_OPTIONS.map((opt) => {
                      const active = selectedMoment === opt.key;
                      const iconColor = active
                        ? PALETTE.surface
                        : PALETTE.indigo;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => setSelectedMoment(opt.key)}
                          style={[
                            styles.momentChip,
                            active && styles.momentChipActive,
                          ]}
                        >
                          <View style={styles.momentChipTop}>
                            {opt.icon === "sun" && (
                              <Sun size={14} color={iconColor} />
                            )}
                            {opt.icon === "moon" && (
                              <Moon size={14} color={iconColor} />
                            )}
                            {opt.icon === "sparkles" && (
                              <Sparkles size={14} color={iconColor} />
                            )}
                            <Text
                              style={[
                                styles.momentChipLabel,
                                active && styles.momentChipLabelActive,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.momentChipHint,
                              active && styles.momentChipHintActive,
                            ]}
                          >
                            {opt.shortHint}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* 3. Selector de duración (2h - 12h) */}
                <View style={styles.widgetFieldBlock}>
                  <View style={styles.hoursHeaderRow}>
                    <Text style={styles.widgetFieldLabel}>
                      Duración estimada
                    </Text>
                    <View style={styles.hoursStepper}>
                      <Pressable
                        onPress={() => adjustHours(-1)}
                        disabled={selectedHours <= 2}
                        style={[
                          styles.stepperBtn,
                          selectedHours <= 2 && styles.stepperBtnDisabled,
                        ]}
                      >
                        <Minus size={14} color={PALETTE.indigo} />
                      </Pressable>
                      <Text style={styles.stepperValue}>{selectedHours} h</Text>
                      <Pressable
                        onPress={() => adjustHours(1)}
                        disabled={selectedHours >= 12}
                        style={[
                          styles.stepperBtn,
                          selectedHours >= 12 && styles.stepperBtnDisabled,
                        ]}
                      >
                        <Plus size={14} color={PALETTE.indigo} />
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.quickHoursRow}>
                    {QUICK_HOURS.map((h) => {
                      const active = selectedHours === h;
                      return (
                        <Pressable
                          key={h}
                          onPress={() => setSelectedHours(h)}
                          style={[
                            styles.quickHourPill,
                            active && styles.quickHourPillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.quickHourText,
                              active && styles.quickHourTextActive,
                            ]}
                          >
                            {h} horas
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Botón principal + enlace de cuenta existente */}
                <View style={styles.widgetActionRow}>
                  <Pressable
                    onPress={handleSearchPress}
                    disabled={previewLoading}
                    style={[
                      styles.primaryCtaBtn,
                      previewLoading && { opacity: 0.75 },
                    ]}
                  >
                    {previewLoading ? (
                      <ActivityIndicator size="small" color={PALETTE.surface} />
                    ) : (
                      <>
                        <Text style={styles.primaryCtaText}>
                          Ver disponibilidad y tarifas
                        </Text>
                        <ArrowRight size={17} color={PALETTE.surface} />
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    onPress={handleGoToOwnPanel}
                    style={styles.secondaryInlineLink}
                  >
                    <Text style={styles.secondaryInlineText}>
                      {sessionAccount
                        ? sessionAccount.isAdmin
                          ? "Sesión Super Admin activa · Abrir selector de paneles"
                          : "Ya iniciaste sesión · Ir directo a mi panel"
                        : "¿Ya tienes cuenta? Inicia sesión para ver tus turnos"}
                    </Text>
                  </Pressable>
                </View>

                {/* Resultados en vivo (Preview anonimizado sin exigir registro) */}
                {previewError && (
                  <View style={styles.previewErrorBox}>
                    <Text style={styles.previewErrorText}>{previewError}</Text>
                    <Pressable
                      onPress={handleContinueWithSearch}
                      style={styles.previewContinueBtn}
                    >
                      <Text style={styles.previewContinueText}>
                        {sessionAccount
                          ? "Ir a mi panel"
                          : "Crear cuenta gratis"}
                      </Text>
                      <ArrowRight size={15} color={PALETTE.surface} />
                    </Pressable>
                  </View>
                )}

                {previewData && !previewError && (
                  <View style={styles.previewResultBox}>
                    <View style={styles.previewSummaryTop}>
                      <View style={styles.sagePill}>
                        <ShieldCheck size={14} color={PALETTE.sageDark} />
                        <Text style={styles.sagePillText}>
                          {previewHeadline}
                        </Text>
                      </View>
                      <Text style={styles.previewPriceLine}>
                        Desde{" "}
                        <Text style={styles.tabularStrong}>
                          {formatClp(previewData.min_hourly_rate)}/h
                        </Text>{" "}
                        · Turno de {previewData.hours}h estimado desde{" "}
                        <Text style={styles.tabularStrong}>
                          {formatClp(previewData.estimated_min_total)}
                        </Text>{" "}
                        (sin cargos extra)
                      </Text>
                    </View>

                    {previewData.preview_cards.length > 0 && (
                      <View style={styles.previewCardsList}>
                        {previewData.preview_cards.map((card) => {
                          const srceiLabel = formatMonthYear(
                            card.inhabilidades_checked_at,
                          );
                          return (
                            <View
                              key={card.card_idx}
                              style={styles.previewMiniCard}
                            >
                              <View style={styles.initialsCircle}>
                                <Text style={styles.initialsCircleText}>
                                  {card.initials}
                                </Text>
                              </View>
                              <View style={{ flex: 1 }}>
                                <View style={styles.previewCardRowTop}>
                                  <Text style={styles.previewCardTitle}>
                                    Niñera verificada · {card.commune}
                                  </Text>
                                  <Text style={styles.previewCardRate}>
                                    {formatClp(card.hourly_rate)}/h
                                  </Text>
                                </View>
                                <Text style={styles.previewCardMeta}>
                                  {card.experience_years > 0
                                    ? `${card.experience_years} años exp.`
                                    : "Experiencia verificada"}
                                  {card.reviews_count > 0
                                    ? ` · ★ ${card.rating.toFixed(1)} (${card.reviews_count})`
                                    : ""}
                                  {card.supports_overnight
                                    ? " · Trasnoche"
                                    : ""}
                                </Text>
                                <View style={styles.previewBadgesRow}>
                                  <View style={styles.microVerifiedTag}>
                                    <CheckCircle2
                                      size={11}
                                      color={PALETTE.sageDark}
                                    />
                                    <Text style={styles.microVerifiedText}>
                                      {srceiLabel
                                        ? `SRCEI ${srceiLabel}`
                                        : "Identidad y SRCEI"}
                                    </Text>
                                  </View>
                                  {card.has_verified_photo && (
                                    <View style={styles.microLockTag}>
                                      <Lock size={11} color={PALETTE.indigo} />
                                      <Text style={styles.microLockText}>
                                        Foto verificada
                                      </Text>
                                    </View>
                                  )}
                                </View>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    <View style={styles.previewPrivacyNote}>
                      <Lock size={13} color={PALETTE.inkMuted} />
                      <Text style={styles.previewPrivacyNoteText}>
                        Por privacidad de nuestras niñeras, su foto verificada y
                        WhatsApp se desbloquean automáticamente al confirmar tu
                        Pago Protegido.
                      </Text>
                    </View>

                    <Pressable
                      onPress={handleContinueWithSearch}
                      style={styles.previewContinueBtn}
                    >
                      <Text style={styles.previewContinueText}>
                        {sessionAccount
                          ? `Ver en mi panel (${selectedCommune} · ${selectedHours}h)`
                          : `Continuar con esta búsqueda (${selectedCommune} · ${selectedHours}h)`}
                      </Text>
                      <ArrowRight size={16} color={PALETTE.surface} />
                    </Pressable>
                  </View>
                )}
              </View>

              {/* Micro-pills de confianza bajo el widget */}
              <View style={styles.trustPillsRow}>
                <View style={styles.trustMicroPill}>
                  <ShieldCheck size={14} color={PALETTE.sageDark} />
                  <Text style={styles.trustMicroText}>{paymentTrustLabel}</Text>
                </View>
                <View style={styles.trustMicroPill}>
                  <CheckCircle2 size={14} color={PALETTE.sageDark} />
                  <Text style={styles.trustMicroText}>
                    Revisión manual SRCEI
                  </Text>
                </View>
                <View style={styles.trustMicroPill}>
                  <Lock size={14} color={PALETTE.indigo} />
                  <Text style={styles.trustMicroText}>
                    Foto y WhatsApp tras confirmar
                  </Text>
                </View>
              </View>
            </View>

            {/* Columna derecha: Mosaico 2x2 (Desktop) / Foto destacada (Mobile) */}
            <View
              style={[
                styles.heroRight,
                isDesktop ? { flex: 0.98 } : { marginTop: 22 },
              ]}
            >
              {isDesktop ? (
                <View style={styles.mosaicContainer}>
                  <View style={styles.mosaicRow}>
                    <View style={styles.mosaicTile}>
                      <Image
                        source={{ uri: "/landing/hero-01-couple-evening.webp" }}
                        style={styles.mosaicImage}
                        resizeMode="cover"
                        accessibilityLabel="Pareja saliendo tranquila de su departamento en Santiago"
                      />
                    </View>
                    <View style={styles.mosaicTile}>
                      <Image
                        source={{ uri: "/landing/hero-02-care-hands.webp" }}
                        style={styles.mosaicImage}
                        resizeMode="cover"
                        accessibilityLabel="Manos ordenando un cuento ilustrado y bloques de madera"
                      />
                    </View>
                  </View>

                  <View style={styles.mosaicRow}>
                    <View style={styles.mosaicTile}>
                      <Image
                        source={{ uri: "/landing/hero-03-home-phone.webp" }}
                        style={styles.mosaicImage}
                        resizeMode="cover"
                        accessibilityLabel="Madre tranquila reservando desde su celular en un living luminoso"
                      />
                    </View>
                    <View style={styles.mosaicTile}>
                      <Image
                        source={{ uri: "/landing/hero-04-cozy-living.webp" }}
                        style={styles.mosaicImage}
                        resizeMode="cover"
                        accessibilityLabel="Rincón cálido de departamento en Santiago al atardecer"
                      />
                    </View>
                  </View>

                  {/* Tarjeta flotante de mayor AOV (Noche y Trasnoche) */}
                  <View style={styles.floatingOvernightCard}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={styles.floatingOvernightTitle}>
                        ¿Cena, evento o matrimonio?
                      </Text>
                      <Text style={styles.floatingOvernightSub}>
                        Reserva turnos nocturnos y trasnoche hasta las 06:00.
                      </Text>
                    </View>
                    <Pressable
                      onPress={handleOvernightShortcut}
                      style={styles.floatingOvernightBtn}
                    >
                      <Text style={styles.floatingOvernightBtnText}>
                        Cotizar trasnoche
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.mobileHeroVisual}>
                  <Image
                    source={{ uri: "/landing/hero-01-couple-evening.webp" }}
                    style={styles.mobileHeroImage}
                    resizeMode="cover"
                    accessibilityLabel="Pareja saliendo tranquila de su departamento en Santiago"
                  />
                  <View style={styles.mobileOvernightOverlay}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.floatingOvernightTitle}>
                        ¿Cena, evento o matrimonio?
                      </Text>
                      <Text style={styles.floatingOvernightSub}>
                        Turnos nocturnos y trasnoche hasta las 06:00.
                      </Text>
                    </View>
                    <Pressable
                      onPress={handleOvernightShortcut}
                      style={styles.floatingOvernightBtn}
                    >
                      <Text style={styles.floatingOvernightBtnText}>
                        Cotizar 6h
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 2: DEMOSTRADOR INTERACTIVO DE PRIVACIDAD ESCALONADA        */}
        {/* ================================================================ */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionCardLight}>
            <View style={styles.sectionHeaderBlock}>
              <View style={styles.indigoKicker}>
                <Lock size={13} color={PALETTE.indigo} />
                <Text style={styles.indigoKickerText}>
                  Privacidad Escalonada
                </Text>
              </View>
              <Text style={styles.sectionTitle}>
                Protegemos los datos de tu familia y de cada niñera en cada paso
              </Text>
              <Text style={styles.sectionLead}>
                Nada sensible queda público en internet. Toca para ver qué se
                muestra antes y después de confirmar un turno.
              </Text>
            </View>

            <View style={styles.privacyToggleRow}>
              <Pressable
                onPress={() => setPrivacyUnlockedDemo(false)}
                style={[
                  styles.privacyToggleBtn,
                  !privacyUnlockedDemo && styles.privacyToggleBtnActive,
                ]}
              >
                <EyeOff
                  size={15}
                  color={
                    !privacyUnlockedDemo ? PALETTE.surface : PALETTE.inkMuted
                  }
                />
                <Text
                  style={[
                    styles.privacyToggleText,
                    !privacyUnlockedDemo && styles.privacyToggleTextActive,
                  ]}
                >
                  1. Al explorar perfiles
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setPrivacyUnlockedDemo(true)}
                style={[
                  styles.privacyToggleBtn,
                  privacyUnlockedDemo && styles.privacyToggleBtnSage,
                ]}
              >
                <Eye
                  size={15}
                  color={
                    privacyUnlockedDemo ? PALETTE.surface : PALETTE.inkMuted
                  }
                />
                <Text
                  style={[
                    styles.privacyToggleText,
                    privacyUnlockedDemo && styles.privacyToggleTextActive,
                  ]}
                >
                  2. Con Pago Protegido confirmado
                </Text>
              </Pressable>
            </View>

            <View
              style={[
                styles.privacyDemoGrid,
                isTablet && { flexDirection: "row" },
              ]}
            >
              <View style={styles.privacyDemoCol}>
                <Text style={styles.privacyDemoColLabel}>Lo que ves tú</Text>
                <View style={styles.privacyDemoItem}>
                  <CheckCircle2
                    size={16}
                    color={privacyUnlockedDemo ? PALETTE.sage : PALETTE.indigo}
                  />
                  <Text style={styles.privacyDemoItemText}>
                    {privacyUnlockedDemo
                      ? "Foto de rostro verificada ampliable (enlace privado temporal)"
                      : "Iniciales, años de experiencia, tarifa por hora y controles SRCEI"}
                  </Text>
                </View>
                <View style={styles.privacyDemoItem}>
                  <CheckCircle2
                    size={16}
                    color={privacyUnlockedDemo ? PALETTE.sage : PALETTE.indigo}
                  />
                  <Text style={styles.privacyDemoItemText}>
                    {privacyUnlockedDemo
                      ? "WhatsApp directo y chat en tiempo real para coordinar llegada"
                      : "Chat interno seguro disponible apenas se acepta tu solicitud"}
                  </Text>
                </View>
              </View>

              <View style={styles.privacyDemoCol}>
                <Text style={styles.privacyDemoColLabel}>
                  Lo que ve la niñera
                </Text>
                <View style={styles.privacyDemoItem}>
                  <ShieldCheck
                    size={16}
                    color={privacyUnlockedDemo ? PALETTE.sage : PALETTE.indigo}
                  />
                  <Text style={styles.privacyDemoItemText}>
                    {privacyUnlockedDemo
                      ? "Dirección exacta, acceso a Google Maps / Waze y tu teléfono"
                      : "Solo comuna y zona aproximada en mapa, nunca tu dirección ni apellido"}
                  </Text>
                </View>
                <View style={styles.privacyDemoItem}>
                  <ShieldCheck
                    size={16}
                    color={privacyUnlockedDemo ? PALETTE.sage : PALETTE.indigo}
                  />
                  <Text style={styles.privacyDemoItemText}>
                    {privacyUnlockedDemo
                      ? "Badge Verde Salvia: Pago Asegurado · Listo para el turno"
                      : "Al finalizar el turno, tus datos vuelven a archivarse automáticamente"}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 3: 4 CONTROLES DE VERIFICACIÓN MANUAL                     */}
        {/* ================================================================ */}
        <View
          style={styles.sectionContainer}
          onLayout={(e) => {
            sectionOffsets.current["verificacion"] = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.sectionHeaderBlock}>
            <View style={styles.sagePill}>
              <BadgeCheck size={14} color={PALETTE.sageDark} />
              <Text style={styles.sagePillText}>Filtro manual 1 a 1</Text>
            </View>
            <Text style={styles.sectionTitle}>
              4 controles antes de publicar cualquier perfil
            </Text>
            <Text style={styles.sectionLead}>
              No somos un clasificado abierto. Cada niñera pasa por revisión
              humana y mostramos en su perfil qué controles fueron validados.
            </Text>
          </View>

          <View
            style={[
              styles.fourColGrid,
              isDesktop
                ? styles.fourColGridDesktop
                : isTablet
                  ? styles.fourColGridTablet
                  : null,
            ]}
          >
            {[
              {
                icon: UserCheck,
                title: "Identidad confirmada",
                desc: "Validamos la identidad de la postulante antes de habilitarla, sin almacenar fotos de cédula.",
              },
              {
                icon: FileCheck2,
                title: "Inhabilidades (SRCEI)",
                desc: "Consultamos el Registro Civil de Inhabilidades para trabajar con menores y mostramos mes y año de revisión.",
              },
              {
                icon: MessageCircle,
                title: "Contacto directo",
                desc: "Confirmamos experiencia, criterio de cuidado y expectativas de servicio en contacto directo con el equipo.",
              },
              {
                icon: ShieldCheck,
                title: "Foto y perfil revisados",
                desc: "Verificamos que la foto sea clara, real y sin menores en cuadro, bloqueando datos de contacto en la bio pública.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <View
                  key={item.title}
                  style={[
                    styles.featureCard,
                    isDesktop
                      ? { width: "23.5%" }
                      : isTablet
                        ? { width: "48.5%" }
                        : { width: "100%" },
                  ]}
                >
                  <View style={styles.featureIconWrap}>
                    <Icon size={20} color={PALETTE.sageDark} />
                  </View>
                  <Text style={styles.featureTitle}>{item.title}</Text>
                  <Text style={styles.featureDesc}>{item.desc}</Text>
                </View>
              );
            })}
          </View>

          <Pressable
            onPress={() => setTermsVisible(true)}
            style={styles.inlineLegalLink}
          >
            <Text style={styles.inlineLegalLinkText}>
              Ver alcance legal de nuestra verificación (Sección 5 de Términos y
              Privacidad) →
            </Text>
          </Pressable>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 3.5: DEMOSTRACIÓN INTERACTIVA ANIMADA EN 4 PASOS (FASE 3) */}
        {/* ================================================================ */}
        <View
          style={styles.sectionContainer}
          onLayout={(e) => {
            sectionOffsets.current["demo-interactiva"] = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.demoSectionCard}>
            <View
              style={[
                styles.demoSplitLayout,
                isDesktop && styles.demoSplitLayoutDesktop,
              ]}
            >
              {/* Columna izquierda: Marco de celular animado */}
              <View
                style={[
                  styles.demoPhoneColumn,
                  isDesktop ? { flex: 0.9 } : { width: "100%" },
                ]}
              >
                <Pressable
                  onPress={handleAdvanceDemoFromPhone}
                  accessibilityRole="button"
                  accessibilityLabel="Avanzar al siguiente paso de la demostración"
                  style={styles.phoneBezel}
                >
                  {/* Barra superior del marco de celular */}
                  <View style={styles.phoneNotchBar}>
                    <Text style={styles.phoneStatusTime}>19:15</Text>
                    <View style={styles.phoneNotchPill} />
                    <Text style={styles.phoneStatusSignal}>5G</Text>
                  </View>

                  {/* Encabezado interno de la app */}
                  <View style={styles.phoneAppTopBar}>
                    <View style={styles.phoneBrandRow}>
                      <View style={styles.phoneBrandDot}>
                        <Text style={styles.phoneBrandDotText}>M</Text>
                      </View>
                      <Text style={styles.phoneAppBrandName}>MiBabysitter</Text>
                    </View>
                    <Text style={styles.phoneStepCounter}>
                      {demoStep + 1} / {DEMO_STEPS.length}
                    </Text>
                  </View>

                  {/* Barra de progreso segmentada por paso */}
                  <View style={styles.phoneProgressSegments}>
                    {DEMO_STEPS.map((s, idx) => {
                      const isDone = idx < demoStep;
                      const isCurrent = idx === demoStep;
                      return (
                        <View key={s.stepNum} style={styles.phoneProgressTrack}>
                          {isDone ? (
                            <View style={styles.phoneProgressFillFull} />
                          ) : isCurrent ? (
                            <Animated.View
                              style={[
                                styles.phoneProgressFillActive,
                                { width: demoProgressWidth },
                              ]}
                            />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>

                  {/* Pantalla animada del paso activo */}
                  <Animated.View
                    style={[
                      styles.phoneAnimatedStage,
                      {
                        opacity: demoScreenFade,
                        transform: [{ translateY: demoScreenSlide }],
                      },
                    ]}
                  >
                    {renderPhoneStepContent()}
                  </Animated.View>

                  {/* Pie discreto dentro del celular */}
                  <View style={styles.phoneFooterHint}>
                    <Text style={styles.phoneFooterHintText}>
                      Toca la pantalla para ver el siguiente paso
                    </Text>
                  </View>
                </Pressable>

                {/* Controles de reproducción */}
                <View style={styles.demoControlsRow}>
                  <Pressable
                    onPress={handleToggleDemoPlay}
                    style={styles.demoControlBtn}
                  >
                    {demoPlaying ? (
                      <>
                        <Pause size={14} color={PALETTE.indigo} />
                        <Text style={styles.demoControlBtnText}>Pausar</Text>
                      </>
                    ) : (
                      <>
                        <Play size={14} color={PALETTE.indigo} />
                        <Text style={styles.demoControlBtnText}>
                          Reproducir
                        </Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    onPress={handleRestartDemo}
                    style={styles.demoControlGhostBtn}
                  >
                    <RotateCcw size={13} color={PALETTE.inkMuted} />
                    <Text style={styles.demoControlGhostText}>Reiniciar</Text>
                  </Pressable>
                </View>
              </View>

              {/* Columna derecha: Narrativa sincronizada + selector de pasos */}
              <View
                style={[
                  styles.demoStepsColumn,
                  isDesktop
                    ? { flex: 1.1, paddingLeft: 28 }
                    : { marginTop: 22 },
                ]}
              >
                <View style={styles.indigoKicker}>
                  <Sparkles size={13} color={PALETTE.indigo} />
                  <Text style={styles.indigoKickerText}>
                    Recorrido interactivo · 20 segundos
                  </Text>
                </View>

                <Text style={styles.sectionTitle}>
                  Mira cómo se coordina un turno real desde tu celular
                </Text>
                <Text style={styles.sectionLead}>
                  Sin descargas pesadas ni llamadas incómodas. Selecciona
                  cualquier paso para inspeccionarlo en detalle.
                </Text>

                <View style={styles.demoStepCardsList}>
                  {DEMO_STEPS.map((item, idx) => {
                    const active = idx === demoStep;
                    return (
                      <Pressable
                        key={item.stepNum}
                        onPress={() => handleSelectDemoStep(idx)}
                        style={[
                          styles.demoStepCard,
                          active && styles.demoStepCardActive,
                        ]}
                      >
                        <View style={styles.demoStepCardHeader}>
                          <View style={styles.demoStepCardLeft}>
                            <View
                              style={[
                                styles.demoStepNumBadge,
                                active && styles.demoStepNumBadgeActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.demoStepNumText,
                                  active && styles.demoStepNumTextActive,
                                ]}
                              >
                                {item.stepNum}
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.demoStepTitle,
                                active && styles.demoStepTitleActive,
                              ]}
                            >
                              {item.title}
                            </Text>
                          </View>

                          <View
                            style={[
                              styles.demoStepTag,
                              active && styles.demoStepTagActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.demoStepTagText,
                                active && styles.demoStepTagTextActive,
                              ]}
                            >
                              {item.durationTag}
                            </Text>
                          </View>
                        </View>

                        {active && (
                          <View style={styles.demoStepActiveBody}>
                            <Text style={styles.demoStepDesc}>
                              {item.description}
                            </Text>
                            <View style={styles.demoStepInlineBarTrack}>
                              <Animated.View
                                style={[
                                  styles.demoStepInlineBarFill,
                                  { width: demoProgressWidth },
                                ]}
                              />
                            </View>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.demoBottomActions}>
                  <Pressable
                    onPress={scrollToHeroCotizador}
                    style={styles.primaryCtaBtn}
                  >
                    <Text style={styles.primaryCtaText}>
                      Probar cotizador arriba
                    </Text>
                    <ArrowRight size={16} color={PALETTE.surface} />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 4: CÓMO FUNCIONA EN 3 PASOS + PAGO PROTEGIDO              */}
        {/* ================================================================ */}
        <View
          style={styles.sectionContainer}
          onLayout={(e) => {
            sectionOffsets.current["pago-protegido"] = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.sectionHeaderBlock}>
            <View style={styles.sagePill}>
              <ShieldCheck size={14} color={PALETTE.sageDark} />
              <Text style={styles.sagePillText}>
                Sin cobros sorpresa · Pago Protegido
              </Text>
            </View>
            <Text style={styles.sectionTitle}>
              Reserva en 3 pasos claros y paga solo cuando te confirman
            </Text>
          </View>

          <View
            style={[styles.stepsGrid, isDesktop && { flexDirection: "row" }]}
          >
            {[
              {
                num: "01",
                title: "Elige horario y niñera",
                desc: "Selecciona fecha, horario (2h a 12h, incluso trasnoche hasta las 06:00) y envía tu solicitud sin pagar por adelantado.",
              },
              {
                num: "02",
                title: "Confirma con Pago Protegido",
                desc: "Cuando la niñera acepta, completas tu pago. El monto queda recaudado y resguardado hasta el término del turno y se desbloquean foto, dirección y WhatsApp.",
              },
              {
                num: "03",
                title: "Disfruta tu salida y cierra el turno",
                desc: "Al terminar el cuidado, confirmas el cierre desde tu panel, calificas la experiencia y MiBabysitter liquida el pago a la niñera en 24–48h hábiles.",
              },
            ].map((step) => (
              <View key={step.num} style={styles.stepCard}>
                <Text style={styles.stepNumber}>{step.num}</Text>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={styles.stepDesc}>{step.desc}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 5: EXCLUSIVO PARA NIÑERAS (PAGO ASEGURADO 84,5%)          */}
        {/* ================================================================ */}
        <View
          style={styles.sectionContainer}
          onLayout={(e) => {
            sectionOffsets.current["nineras"] = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.sitterBanner}>
            <View
              style={[
                styles.sitterBannerInner,
                isDesktop && { flexDirection: "row", alignItems: "center" },
              ]}
            >
              <View style={{ flex: 1 }}>
                <View style={styles.sitterKicker}>
                  <HeartHandshake size={14} color={PALETTE.surface} />
                  <Text style={styles.sitterKickerText}>
                    Para niñeras en Santiago
                  </Text>
                </View>
                <Text style={styles.sitterTitle}>
                  Trabaja con tus horarios, tu tarifa y Pago Asegurado
                </Text>
                <Text style={styles.sitterLead}>
                  Tú defines tu valor por hora (desde $10.000/h) y las comunas
                  que cubres. Recibes el {formattedNetPct}% líquido directo en
                  tu cuenta bancaria en 24–48 horas hábiles tras cada turno.
                </Text>

                <View style={styles.sitterBullets}>
                  <View style={styles.sitterBulletItem}>
                    <ShieldCheck size={16} color="#9FE0D0" />
                    <Text style={styles.sitterBulletText}>
                      Pago Asegurado antes de salir a cada turno
                    </Text>
                  </View>
                  <View style={styles.sitterBulletItem}>
                    <Lock size={16} color="#9FE0D0" />
                    <Text style={styles.sitterBulletText}>
                      Tu foto y WhatsApp se muestran solo en turnos confirmados
                    </Text>
                  </View>
                  <View style={styles.sitterBulletItem}>
                    <Clock size={16} color="#9FE0D0" />
                    <Text style={styles.sitterBulletText}>
                      Activa o pausa tu disponibilidad cuando quieras
                    </Text>
                  </View>
                </View>
              </View>

              <View
                style={[
                  styles.sitterActionCol,
                  !isDesktop && { marginTop: 22, width: "100%" },
                ]}
              >
                <Pressable
                  onPress={() =>
                    router.push(
                      (sessionAccount?.isAdmin ||
                      sessionAccount?.role === "babysitter"
                        ? "/babysitter"
                        : "/register?role=babysitter") as any,
                    )
                  }
                  style={styles.sitterCtaBtn}
                >
                  <Text style={styles.sitterCtaText}>
                    {sessionAccount?.role === "babysitter"
                      ? "Ir a mi panel de niñera"
                      : "Quiero postular como niñera"}
                  </Text>
                  <ArrowRight size={17} color={PALETTE.indigo} />
                </Pressable>
                <Text style={styles.sitterFootnote}>
                  Postulación gratuita · Revisión manual en 24–48h
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 6: PREGUNTAS FRECUENTES (FAQ DESPLEGABLE)                 */}
        {/* ================================================================ */}
        <View
          style={styles.sectionContainer}
          onLayout={(e) => {
            sectionOffsets.current["faq"] = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.sectionHeaderBlock}>
            <Text style={styles.sectionTitle}>Preguntas frecuentes</Text>
          </View>

          <View style={styles.faqList}>
            {FAQ_ITEMS.map((item, idx) => {
              const open = openFaqIndex === idx;
              return (
                <Pressable
                  key={item.q}
                  onPress={() => setOpenFaqIndex(open ? null : idx)}
                  style={styles.faqItem}
                >
                  <View style={styles.faqQuestionRow}>
                    <Text style={styles.faqQuestion}>{item.q}</Text>
                    {open ? (
                      <ChevronUp size={18} color={PALETTE.indigo} />
                    ) : (
                      <ChevronDown size={18} color={PALETTE.inkMuted} />
                    )}
                  </View>
                  {open && <Text style={styles.faqAnswer}>{item.a}</Text>}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* ================================================================ */}
        {/* BLOQUE 7: CTA FINAL + FOOTER LEGAL                               */}
        {/* ================================================================ */}
        <View style={styles.sectionContainer}>
          <View style={styles.finalCtaBox}>
            <Text style={styles.finalCtaTitle}>
              ¿Lista tu próxima salida en Santiago?
            </Text>
            <Text style={styles.finalCtaSub}>
              {sessionAccount
                ? "Tu sesión ya está activa. Accede directo a tu panel para gestionar turnos o buscar niñeras."
                : "Crea tu cuenta en menos de un minuto y explora niñeras verificadas en tu comuna sin compromiso."}
            </Text>
            <View style={styles.finalCtaButtons}>
              {sessionAccount ? (
                <Pressable
                  onPress={handleGoToOwnPanel}
                  style={styles.primaryCtaBtn}
                >
                  <Text style={styles.primaryCtaText}>
                    {sessionAccount.isAdmin
                      ? "Abrir selector de paneles"
                      : "Ir a mi panel"}
                  </Text>
                  <ArrowRight size={17} color={PALETTE.surface} />
                </Pressable>
              ) : (
                <>
                  <Pressable
                    onPress={() => router.push("/register?role=parent" as any)}
                    style={styles.primaryCtaBtn}
                  >
                    <Text style={styles.primaryCtaText}>Buscar una niñera</Text>
                    <ArrowRight size={17} color={PALETTE.surface} />
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      router.push("/register?role=babysitter" as any)
                    }
                    style={styles.outlineCtaBtn}
                  >
                    <Text style={styles.outlineCtaText}>
                      Postular como niñera
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        </View>

        <View style={styles.footer}>
          <View style={styles.footerInner}>
            <View style={styles.footerTopRow}>
              <BrandLogo variant="horizontal" tone="brand" />
              <View style={styles.footerLinks}>
                <Pressable onPress={() => setTermsVisible(true)}>
                  <Text style={styles.footerLinkText}>
                    Términos y Privacidad
                  </Text>
                </Pressable>
                <Pressable onPress={handleGoToOwnPanel}>
                  <Text style={styles.footerLinkText}>
                    {sessionAccount ? "Mi panel" : "Iniciar sesión"}
                  </Text>
                </Pressable>
              </View>
            </View>

            <Text style={styles.footerDisclaimer}>
              MiBabysitter.cl es una plataforma tecnológica de intermediación en
              Chile con Privacidad Escalonada y Pago Protegido (recaudación y
              resguardo por cuenta de terceros). Respeto a Ley 21.719 de Datos
              Personales, Ley 21.430 de Protección de la Niñez y Ley 19.496.
              Contacto: hola@mibabysitter.cl · soporte@mibabysitter.cl
            </Text>
          </View>
        </View>
      </ScrollView>

      <TermsModal
        visible={termsVisible}
        onClose={() => setTermsVisible(false)}
        commissionRate={commissionRate}
        paymentMode={paymentMode}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pageRoot: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
    alignItems: "center",
    justifyContent: "center",
  },

  // Header
  headerWrapper: {
    backgroundColor: "rgba(250, 247, 245, 0.96)",
    borderBottomWidth: 1,
    borderBottomColor: PALETTE.border,
    paddingHorizontal: 20,
    paddingVertical: 12,
    zIndex: 20,
  },
  headerInner: {
    width: "100%",
    maxWidth: 1160,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  headerNavLinks: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
  },
  navLinkBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  navLinkText: {
    fontFamily: FONT.medium,
    fontSize: 14,
    color: PALETTE.inkMuted,
  },
  navLinkHighlight: {
    color: PALETTE.indigo,
    fontFamily: FONT.semibold,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerLoginBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
    backgroundColor: PALETTE.surface,
  },
  headerLoginText: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.ink,
  },
  headerSignupBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: PALETTE.indigo,
  },
  headerSignupText: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.surface,
  },
  headerSignOutBtn: {
    width: 36,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
    backgroundColor: PALETTE.surface,
    alignItems: "center",
    justifyContent: "center",
  },

  // Scroll layout (NO alignItems: "center" en contentContainerStyle)
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 28,
    paddingBottom: 0,
  },
  sectionContainer: {
    width: "100%",
    maxWidth: 1160,
    alignSelf: "center",
    paddingHorizontal: 20,
    marginBottom: 56,
  },

  // Split Hero
  heroGrid: {
    width: "100%",
  },
  heroGridDesktop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  heroGridMobile: {
    flexDirection: "column",
  },
  heroLeft: {
    width: "100%",
  },
  heroRight: {
    width: "100%",
  },
  geoAnchorPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: PALETTE.surface,
    borderWidth: 1,
    borderColor: PALETTE.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 14,
  },
  geoAnchorText: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.ink,
  },
  geoAnchorAction: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.indigo,
    textDecorationLine: "underline",
    marginLeft: 2,
  },
  heroTitle: {
    fontFamily: FONT.bold,
    fontSize: 42,
    lineHeight: 48,
    color: PALETTE.ink,
    letterSpacing: -0.8,
    marginBottom: 12,
  },
  heroTitleMobile: {
    fontSize: 31,
    lineHeight: 37,
  },
  heroSubtitle: {
    fontFamily: FONT.regular,
    fontSize: 16,
    lineHeight: 24,
    color: PALETTE.inkMuted,
    marginBottom: 20,
  },

  // Interactive Widget Card
  widgetCard: {
    backgroundColor: PALETTE.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 18,
    shadowColor: "#231F28",
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
    gap: 14,
  },
  widgetFieldBlock: {
    gap: 7,
  },
  widgetFieldLabel: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.inkMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  communeSelectBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: PALETTE.canvas,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  communeSelectLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  communeSelectValue: {
    fontFamily: FONT.semibold,
    fontSize: 15,
    color: PALETTE.ink,
  },
  communeChipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 4,
  },
  communeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: PALETTE.canvas,
    borderWidth: 1,
    borderColor: PALETTE.border,
  },
  communeChipActive: {
    backgroundColor: PALETTE.indigo,
    borderColor: PALETTE.indigo,
  },
  communeChipText: {
    fontFamily: FONT.medium,
    fontSize: 13,
    color: PALETTE.ink,
  },
  communeChipTextActive: {
    color: PALETTE.surface,
    fontFamily: FONT.semibold,
  },

  momentRow: {
    flexDirection: "row",
    gap: 8,
  },
  momentChip: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
    borderWidth: 1,
    borderColor: PALETTE.border,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    gap: 3,
  },
  momentChipActive: {
    backgroundColor: PALETTE.indigo,
    borderColor: PALETTE.indigo,
  },
  momentChipTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  momentChipLabel: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.ink,
  },
  momentChipLabelActive: {
    color: PALETTE.surface,
  },
  momentChipHint: {
    fontFamily: FONT.regular,
    fontSize: 11,
    color: PALETTE.inkSubtle,
  },
  momentChipHintActive: {
    color: "rgba(255,255,255,0.82)",
  },

  hoursHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  hoursStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
    backgroundColor: PALETTE.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperBtnDisabled: {
    opacity: 0.4,
  },
  stepperValue: {
    fontFamily: FONT.bold,
    fontSize: 14,
    color: PALETTE.ink,
    minWidth: 34,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  quickHoursRow: {
    flexDirection: "row",
    gap: 8,
  },
  quickHourPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PALETTE.border,
    backgroundColor: PALETTE.canvas,
    alignItems: "center",
  },
  quickHourPillActive: {
    backgroundColor: PALETTE.indigoSoft,
    borderColor: PALETTE.indigo,
  },
  quickHourText: {
    fontFamily: FONT.medium,
    fontSize: 12,
    color: PALETTE.inkMuted,
    fontVariant: ["tabular-nums"],
  },
  quickHourTextActive: {
    color: PALETTE.indigo,
    fontFamily: FONT.bold,
  },

  widgetActionRow: {
    gap: 10,
    marginTop: 2,
  },
  primaryCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PALETTE.indigo,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  primaryCtaText: {
    fontFamily: FONT.semibold,
    fontSize: 15,
    color: PALETTE.surface,
  },
  outlineCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PALETTE.surface,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  outlineCtaText: {
    fontFamily: FONT.semibold,
    fontSize: 15,
    color: PALETTE.ink,
  },
  secondaryInlineLink: {
    alignSelf: "center",
    paddingVertical: 4,
  },
  secondaryInlineText: {
    fontFamily: FONT.medium,
    fontSize: 13,
    color: PALETTE.inkMuted,
    textDecorationLine: "underline",
  },

  // Live Preview Box inside Widget
  previewErrorBox: {
    backgroundColor: PALETTE.peachSoft,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#F2CFC0",
  },
  previewErrorText: {
    fontFamily: FONT.medium,
    fontSize: 13,
    color: PALETTE.ink,
    lineHeight: 19,
  },
  previewResultBox: {
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: PALETTE.border,
    gap: 12,
  },
  previewSummaryTop: {
    gap: 8,
  },
  sagePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.sageSoft,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  sagePillText: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.sageDark,
  },
  previewPriceLine: {
    fontFamily: FONT.regular,
    fontSize: 14,
    lineHeight: 21,
    color: PALETTE.ink,
  },
  tabularStrong: {
    fontFamily: FONT.bold,
    color: PALETTE.ink,
    fontVariant: ["tabular-nums"],
  },
  previewCardsList: {
    gap: 9,
  },
  previewMiniCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    backgroundColor: PALETTE.canvas,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 11,
  },
  initialsCircle: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: PALETTE.indigoSoft,
    borderWidth: 1.5,
    borderColor: PALETTE.sage,
    alignItems: "center",
    justifyContent: "center",
  },
  initialsCircleText: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.indigo,
  },
  previewCardRowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  previewCardTitle: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.ink,
    flexShrink: 1,
  },
  previewCardRate: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.indigo,
    fontVariant: ["tabular-nums"],
  },
  previewCardMeta: {
    fontFamily: FONT.regular,
    fontSize: 12,
    color: PALETTE.inkMuted,
    marginTop: 2,
  },
  previewBadgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },
  microVerifiedTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PALETTE.sageSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  microVerifiedText: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.sageDark,
  },
  microLockTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PALETTE.indigoSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  microLockText: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.indigo,
  },
  previewPrivacyNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: PALETTE.surfaceSoft,
    borderRadius: 10,
    padding: 10,
  },
  previewPrivacyNoteText: {
    flex: 1,
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 17,
    color: PALETTE.inkMuted,
  },
  previewContinueBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PALETTE.sage,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  previewContinueText: {
    fontFamily: FONT.semibold,
    fontSize: 14,
    color: PALETTE.surface,
  },

  trustPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 14,
  },
  trustMicroPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  trustMicroText: {
    fontFamily: FONT.medium,
    fontSize: 12,
    color: PALETTE.inkMuted,
  },

  // Editorial 2x2 Mosaic (Desktop) & Mobile Featured Photo
  mosaicContainer: {
    position: "relative",
    gap: 12,
  },
  mosaicRow: {
    flexDirection: "row",
    gap: 12,
  },
  mosaicTile: {
    flex: 1,
    aspectRatio: 4 / 3,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: PALETTE.surfaceSoft,
    borderWidth: 1,
    borderColor: PALETTE.border,
  },
  mosaicImage: {
    width: "100%",
    height: "100%",
  },
  floatingOvernightCard: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: "rgba(35, 31, 40, 0.84)",
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  floatingOvernightTitle: {
    fontFamily: FONT.bold,
    fontSize: 15,
    color: PALETTE.surface,
  },
  floatingOvernightSub: {
    fontFamily: FONT.regular,
    fontSize: 12,
    color: "rgba(255, 255, 255, 0.86)",
    marginTop: 2,
  },
  floatingOvernightBtn: {
    backgroundColor: PALETTE.surface,
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  floatingOvernightBtnText: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.ink,
  },
  mobileHeroVisual: {
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: PALETTE.surfaceSoft,
    borderWidth: 1,
    borderColor: PALETTE.border,
    position: "relative",
  },
  mobileHeroImage: {
    width: "100%",
    aspectRatio: 4 / 3,
  },
  mobileOvernightOverlay: {
    backgroundColor: "rgba(35, 31, 40, 0.88)",
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  // Sections
  sectionHeaderBlock: {
    marginBottom: 22,
    gap: 8,
    maxWidth: 740,
  },
  indigoKicker: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.indigoSoft,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  indigoKickerText: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.indigo,
  },
  sectionTitle: {
    fontFamily: FONT.bold,
    fontSize: 28,
    lineHeight: 34,
    color: PALETTE.ink,
    letterSpacing: -0.4,
  },
  sectionLead: {
    fontFamily: FONT.regular,
    fontSize: 15,
    lineHeight: 23,
    color: PALETTE.inkMuted,
  },

  // Privacy Demo Card
  sectionCardLight: {
    backgroundColor: PALETTE.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 24,
  },
  privacyToggleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 18,
  },
  privacyToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: PALETTE.canvas,
    borderWidth: 1,
    borderColor: PALETTE.borderStrong,
  },
  privacyToggleBtnActive: {
    backgroundColor: PALETTE.indigo,
    borderColor: PALETTE.indigo,
  },
  privacyToggleBtnSage: {
    backgroundColor: PALETTE.sage,
    borderColor: PALETTE.sage,
  },
  privacyToggleText: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.inkMuted,
  },
  privacyToggleTextActive: {
    color: PALETTE.surface,
  },
  privacyDemoGrid: {
    gap: 14,
  },
  privacyDemoCol: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 16,
    gap: 10,
  },
  privacyDemoColLabel: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.indigo,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  privacyDemoItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  privacyDemoItemText: {
    flex: 1,
    fontFamily: FONT.regular,
    fontSize: 14,
    lineHeight: 20,
    color: PALETTE.ink,
  },

  // 4 Controls Grid
  fourColGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  fourColGridDesktop: {
    justifyContent: "space-between",
  },
  fourColGridTablet: {
    justifyContent: "space-between",
  },
  featureCard: {
    backgroundColor: PALETTE.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 18,
    gap: 8,
  },
  featureIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: PALETTE.sageSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  featureTitle: {
    fontFamily: FONT.bold,
    fontSize: 15,
    color: PALETTE.ink,
  },
  featureDesc: {
    fontFamily: FONT.regular,
    fontSize: 13,
    lineHeight: 20,
    color: PALETTE.inkMuted,
  },
  inlineLegalLink: {
    marginTop: 14,
    alignSelf: "flex-start",
  },
  inlineLegalLinkText: {
    fontFamily: FONT.semibold,
    fontSize: 13,
    color: PALETTE.indigo,
    textDecorationLine: "underline",
  },

  // Bloque 3.5: Demostración Interactiva Animada en 4 pasos (Ruta C)
  demoSectionCard: {
    backgroundColor: PALETTE.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 24,
    shadowColor: "#231F28",
    shadowOpacity: 0.05,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  demoSplitLayout: {
    flexDirection: "column",
    alignItems: "center",
  },
  demoSplitLayoutDesktop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  demoPhoneColumn: {
    alignItems: "center",
    gap: 12,
  },
  phoneBezel: {
    width: "100%",
    maxWidth: 320,
    backgroundColor: PALETTE.canvas,
    borderRadius: 34,
    borderWidth: 7,
    borderColor: PALETTE.ink,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    shadowColor: "#231F28",
    shadowOpacity: 0.14,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 5,
  },
  phoneNotchBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  phoneStatusTime: {
    fontFamily: FONT.bold,
    fontSize: 11,
    color: PALETTE.ink,
    fontVariant: ["tabular-nums"],
  },
  phoneNotchPill: {
    width: 68,
    height: 14,
    borderRadius: 999,
    backgroundColor: PALETTE.ink,
  },
  phoneStatusSignal: {
    fontFamily: FONT.semibold,
    fontSize: 10,
    color: PALETTE.inkMuted,
  },
  phoneAppTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  phoneBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  phoneBrandDot: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: PALETTE.indigo,
    alignItems: "center",
    justifyContent: "center",
  },
  phoneBrandDotText: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.surface,
  },
  phoneAppBrandName: {
    fontFamily: FONT.bold,
    fontSize: 14,
    color: PALETTE.ink,
  },
  phoneStepCounter: {
    fontFamily: FONT.bold,
    fontSize: 11,
    color: PALETTE.indigo,
    backgroundColor: PALETTE.indigoSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    fontVariant: ["tabular-nums"],
  },
  phoneProgressSegments: {
    flexDirection: "row",
    gap: 5,
    marginBottom: 14,
  },
  phoneProgressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 999,
    backgroundColor: PALETTE.border,
    overflow: "hidden",
  },
  phoneProgressFillFull: {
    width: "100%",
    height: "100%",
    backgroundColor: PALETTE.indigo,
  },
  phoneProgressFillActive: {
    height: "100%",
    backgroundColor: PALETTE.sage,
  },
  phoneAnimatedStage: {
    minHeight: 274,
    justifyContent: "center",
  },
  phoneScreenBody: {
    gap: 10,
  },
  phoneStepPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PALETTE.indigoSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  phoneStepPillText: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.indigo,
  },
  phoneStepPillSage: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PALETTE.sageSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  phoneStepPillTextSage: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.sageDark,
  },
  phoneStepPillPeach: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PALETTE.peachSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  phoneStepPillTextPeach: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.peachDark,
  },
  phoneMockCard: {
    backgroundColor: PALETTE.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 12,
    gap: 6,
  },
  phoneMockCardSoft: {
    backgroundColor: PALETTE.surfaceSoft,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 11,
    gap: 4,
  },
  phoneMockLabel: {
    fontFamily: FONT.bold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: PALETTE.inkSubtle,
  },
  phoneMockRowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  phoneInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  phoneMockStrong: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.ink,
  },
  phoneMockMuted: {
    fontFamily: FONT.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: PALETTE.inkMuted,
  },
  phoneMockSmall: {
    fontFamily: FONT.medium,
    fontSize: 10.5,
    color: PALETTE.sageDark,
  },
  phoneNightTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PALETTE.indigoSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  phoneNightTagText: {
    fontFamily: FONT.semibold,
    fontSize: 10.5,
    color: PALETTE.indigo,
  },
  phoneSageCard: {
    backgroundColor: PALETTE.sageSoft,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#C5E2DA",
    padding: 12,
    gap: 8,
  },
  phoneSageTitle: {
    fontFamily: FONT.bold,
    fontSize: 12.5,
    color: PALETTE.sageDark,
  },
  phoneSageDesc: {
    fontFamily: FONT.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: PALETTE.sageDark,
    marginTop: 2,
  },
  phoneSageValue: {
    fontFamily: FONT.bold,
    fontSize: 12,
    color: PALETTE.sageDark,
  },
  phonePriceHighlightRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
  },
  phonePriceBig: {
    fontFamily: FONT.bold,
    fontSize: 18,
    color: PALETTE.indigo,
    fontVariant: ["tabular-nums"],
  },
  phonePriceMedium: {
    fontFamily: FONT.bold,
    fontSize: 15,
    color: PALETTE.indigo,
    fontVariant: ["tabular-nums"],
  },
  phoneZeroFeeTag: {
    backgroundColor: PALETTE.surface,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  phoneZeroFeeText: {
    fontFamily: FONT.semibold,
    fontSize: 10.5,
    color: PALETTE.sageDark,
  },
  phoneMiniCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: PALETTE.indigo,
    borderRadius: 10,
    paddingVertical: 10,
  },
  phoneMiniCtaText: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.surface,
  },
  phoneSitterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  phoneAvatarLocked: {
    width: 38,
    height: 38,
    borderRadius: 999,
    backgroundColor: PALETTE.indigoSoft,
    borderWidth: 1.5,
    borderColor: PALETTE.indigo,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  phoneAvatarInitials: {
    fontFamily: FONT.bold,
    fontSize: 12,
    color: PALETTE.indigo,
  },
  phoneAvatarLockDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 16,
    height: 16,
    borderRadius: 999,
    backgroundColor: PALETTE.indigo,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: PALETTE.surface,
  },
  phoneAvatarUnlocked: {
    width: 38,
    height: 38,
    borderRadius: 999,
    backgroundColor: PALETTE.sage,
    alignItems: "center",
    justifyContent: "center",
  },
  phoneRateTag: {
    fontFamily: FONT.bold,
    fontSize: 12,
    color: PALETTE.indigo,
    fontVariant: ["tabular-nums"],
  },
  phoneDivider: {
    height: 1,
    backgroundColor: PALETTE.border,
    marginVertical: 2,
  },
  phoneChecksList: {
    gap: 6,
  },
  phoneCheckItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  phoneCheckText: {
    fontFamily: FONT.medium,
    fontSize: 11.5,
    color: PALETTE.ink,
    flexShrink: 1,
  },
  phonePrivacyHintBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.indigoSoft,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  phonePrivacyHintText: {
    flex: 1,
    fontFamily: FONT.medium,
    fontSize: 11,
    color: PALETTE.indigo,
    lineHeight: 15,
  },
  phoneSageBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: PALETTE.sageSoft,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#C5E2DA",
    padding: 12,
  },
  phoneUnlockedActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  phoneActionChipSage: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: PALETTE.sageSoft,
    borderRadius: 10,
    paddingVertical: 8,
  },
  phoneActionChipSageText: {
    fontFamily: FONT.bold,
    fontSize: 11.5,
    color: PALETTE.sageDark,
  },
  phoneActionChipIndigo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: PALETTE.indigoSoft,
    borderRadius: 10,
    paddingVertical: 8,
  },
  phoneActionChipIndigoText: {
    fontFamily: FONT.bold,
    fontSize: 11.5,
    color: PALETTE.indigo,
  },
  phoneFooterHint: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: PALETTE.border,
    alignItems: "center",
  },
  phoneFooterHintText: {
    fontFamily: FONT.medium,
    fontSize: 10.5,
    color: PALETTE.inkSubtle,
  },
  demoControlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  demoControlBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.indigoSoft,
    borderWidth: 1,
    borderColor: "#D3D9EE",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  demoControlBtnText: {
    fontFamily: FONT.semibold,
    fontSize: 12.5,
    color: PALETTE.indigo,
  },
  demoControlGhostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PALETTE.canvas,
    borderWidth: 1,
    borderColor: PALETTE.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  demoControlGhostText: {
    fontFamily: FONT.medium,
    fontSize: 12.5,
    color: PALETTE.inkMuted,
  },
  demoStepsColumn: {
    width: "100%",
    gap: 10,
  },
  demoStepCardsList: {
    gap: 10,
    marginTop: 6,
  },
  demoStepCard: {
    backgroundColor: PALETTE.canvas,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.border,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  demoStepCardActive: {
    backgroundColor: PALETTE.surface,
    borderColor: PALETTE.indigo,
    shadowColor: "#231F28",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  demoStepCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  demoStepCardLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  demoStepNumBadge: {
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: PALETTE.surfaceSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  demoStepNumBadgeActive: {
    backgroundColor: PALETTE.indigo,
  },
  demoStepNumText: {
    fontFamily: FONT.bold,
    fontSize: 11.5,
    color: PALETTE.inkMuted,
    fontVariant: ["tabular-nums"],
  },
  demoStepNumTextActive: {
    color: PALETTE.surface,
  },
  demoStepTitle: {
    fontFamily: FONT.semibold,
    fontSize: 14.5,
    color: PALETTE.ink,
    flex: 1,
  },
  demoStepTitleActive: {
    fontFamily: FONT.bold,
    color: PALETTE.indigo,
  },
  demoStepTag: {
    backgroundColor: PALETTE.surfaceSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  demoStepTagActive: {
    backgroundColor: PALETTE.sageSoft,
  },
  demoStepTagText: {
    fontFamily: FONT.semibold,
    fontSize: 11,
    color: PALETTE.inkSubtle,
  },
  demoStepTagTextActive: {
    color: PALETTE.sageDark,
  },
  demoStepActiveBody: {
    marginTop: 10,
    paddingLeft: 38,
    gap: 10,
  },
  demoStepDesc: {
    fontFamily: FONT.regular,
    fontSize: 13.5,
    lineHeight: 20,
    color: PALETTE.inkMuted,
  },
  demoStepInlineBarTrack: {
    width: "100%",
    height: 3,
    borderRadius: 999,
    backgroundColor: PALETTE.border,
    overflow: "hidden",
  },
  demoStepInlineBarFill: {
    height: "100%",
    backgroundColor: PALETTE.sage,
  },
  demoBottomActions: {
    marginTop: 10,
    alignItems: "flex-start",
  },

  // 3 Steps
  stepsGrid: {
    gap: 14,
  },
  stepCard: {
    flex: 1,
    backgroundColor: PALETTE.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 20,
    gap: 8,
  },
  stepNumber: {
    fontFamily: FONT.bold,
    fontSize: 13,
    color: PALETTE.peachDark,
    letterSpacing: 1,
    fontVariant: ["tabular-nums"],
  },
  stepTitle: {
    fontFamily: FONT.bold,
    fontSize: 17,
    color: PALETTE.ink,
  },
  stepDesc: {
    fontFamily: FONT.regular,
    fontSize: 14,
    lineHeight: 21,
    color: PALETTE.inkMuted,
  },

  // Sitter Banner
  sitterBanner: {
    backgroundColor: PALETTE.indigo,
    borderRadius: 24,
    padding: 28,
  },
  sitterBannerInner: {
    gap: 20,
  },
  sitterKicker: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 12,
  },
  sitterKickerText: {
    fontFamily: FONT.semibold,
    fontSize: 12,
    color: PALETTE.surface,
  },
  sitterTitle: {
    fontFamily: FONT.bold,
    fontSize: 26,
    lineHeight: 33,
    color: PALETTE.surface,
    marginBottom: 10,
  },
  sitterLead: {
    fontFamily: FONT.regular,
    fontSize: 15,
    lineHeight: 23,
    color: "rgba(255,255,255,0.88)",
    marginBottom: 16,
  },
  sitterBullets: {
    gap: 8,
  },
  sitterBulletItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sitterBulletText: {
    fontFamily: FONT.medium,
    fontSize: 14,
    color: PALETTE.surface,
  },
  sitterActionCol: {
    alignItems: "flex-start",
    gap: 8,
  },
  sitterCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PALETTE.surface,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 22,
  },
  sitterCtaText: {
    fontFamily: FONT.bold,
    fontSize: 15,
    color: PALETTE.indigo,
  },
  sitterFootnote: {
    fontFamily: FONT.regular,
    fontSize: 12,
    color: "rgba(255,255,255,0.78)",
  },

  // FAQ
  faqList: {
    gap: 10,
  },
  faqItem: {
    backgroundColor: PALETTE.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 18,
  },
  faqQuestionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  faqQuestion: {
    flex: 1,
    fontFamily: FONT.semibold,
    fontSize: 15,
    color: PALETTE.ink,
  },
  faqAnswer: {
    fontFamily: FONT.regular,
    fontSize: 14,
    lineHeight: 21,
    color: PALETTE.inkMuted,
    marginTop: 10,
  },

  // Final CTA & Footer
  finalCtaBox: {
    backgroundColor: PALETTE.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 28,
    alignItems: "center",
    gap: 12,
  },
  finalCtaTitle: {
    fontFamily: FONT.bold,
    fontSize: 26,
    color: PALETTE.ink,
    textAlign: "center",
  },
  finalCtaSub: {
    fontFamily: FONT.regular,
    fontSize: 15,
    color: PALETTE.inkMuted,
    textAlign: "center",
    maxWidth: 560,
    lineHeight: 22,
  },
  finalCtaButtons: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 12,
    marginTop: 6,
  },
  footer: {
    backgroundColor: PALETTE.surface,
    borderTopWidth: 1,
    borderTopColor: PALETTE.border,
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  footerInner: {
    width: "100%",
    maxWidth: 1160,
    alignSelf: "center",
    gap: 14,
  },
  footerTopRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  footerLinks: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
  },
  footerLinkText: {
    fontFamily: FONT.medium,
    fontSize: 13,
    color: PALETTE.indigo,
  },
  footerDisclaimer: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 18,
    color: PALETTE.inkSubtle,
  },
});
