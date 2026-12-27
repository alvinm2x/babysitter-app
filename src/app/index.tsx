import BrandLogo from "@/components/BrandLogo";
import {
  consumeGoogleRawNonce,
  consumePendingGoogleRole,
} from "@/components/GoogleSignInButton";
import TermsModal from "@/components/TermsModal";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import {
  PENDING_OPEN_CHAT_STORAGE_KEY,
  PENDING_REQUEST_STORAGE_KEY,
  PENDING_SUPPORT_CHAT_STORAGE_KEY,
  buildPanelTargetUrl,
  createProfileForRole,
  ensureSubProfileForRole,
  saveSessionValue,
} from "@/utils/authRouting";
import { TERMS_VERSION } from "@/utils/chileBankUtils";
import { supabase } from "@/utils/supabase";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  EyeOff,
  FileText,
  Heart,
  Home,
  Lock,
  MapPin,
  MessageCircle,
  Moon,
  ShieldCheck,
  Unlock,
  User,
  Users,
  Wallet
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";

const ACTIVE_COMMUNES = [
  "Las Condes",
  "Providencia",
  "Vitacura",
  "Ñuñoa",
  "Lo Barnechea",
  "La Reina",
  "Peñalolén",
  "Santiago Centro",
];

const VERIFICATION_STEPS = [
  {
    key: "identity",
    icon: "user",
    title: "Identidad confirmada",
    desc: "Validamos identidad y datos reales de cada postulante sin almacenar copias de carnet ni PDFs (Ley 21.719).",
  },
  {
    key: "inhabilidades",
    icon: "clipboard",
    title: "Registro de Inhabilidades",
    desc: "Consultamos el Registro Nacional de Inhabilidades del Registro Civil para trabajar con menores.",
  },
  {
    key: "interview",
    icon: "chat",
    title: "Entrevista personal",
    desc: "Conversamos directamente con cada niñera para evaluar su trato, experiencia y disponibilidad real.",
  },
  {
    key: "quality",
    icon: "camera",
    title: "Perfil y foto revisados",
    desc: "Verificamos biografía y foto de rostro privada antes de activar el sello Perfil Verificado.",
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    num: "1",
    title: "Elige día, horario y comuna",
    desc: "Busca niñeras verificadas disponibles para tu bloque exacto, incluso turnos trasnoche hasta las 06:00.",
  },
  {
    num: "2",
    title: "Envía tu solicitud sin cobro",
    desc: "Revisa experiencia, verificación y valor total transparente. No se realiza ningún cobro al solicitar.",
  },
  {
    num: "3",
    title: "Confirma con pago protegido",
    desc: "Al aceptar la niñera y acreditarse el pago en custodia, se desbloquean foto, dirección exacta y chat en vivo.",
  },
] as const;

const FAQ_ITEMS = [
  {
    id: "verification",
    question: "¿Qué revisa MiBabysitter antes de aprobar a una niñera?",
    answer:
      "Cada perfil pasa por un filtro manual antes de publicarse: confirmación de identidad, consulta en el Registro Nacional de Inhabilidades (Registro Civil), entrevista personal y revisión de perfil y foto. En cada perfil verás el detalle de los controles realizados.",
    legalSection: "verification" as const,
    legalLabel: "Ver alcance de verificación",
  },
  {
    id: "privacy",
    question: "¿Cuándo se ven la foto de la niñera y mi dirección exacta?",
    answer:
      "Mientras buscas o esperas respuesta, solo se muestran iniciales y la comuna con un radio aproximado (~600 m). Al confirmarse el turno con pago protegido, se desbloquean la foto verificada de la niñera, tu dirección exacta y el WhatsApp. Al finalizar, todo vuelve a archivarse.",
    legalSection: "privacy" as const,
    legalLabel: "Ver política de privacidad",
  },
  {
    id: "escrow",
    question: "¿Cómo funciona el Pago Protegido en Custodia (Escrow)?",
    answer:
      "Solicitar una niñera no tiene costo. Solo cuando ella acepta se activa el pago protegido: MiBabysitter resguarda los fondos hasta el término del turno y luego transfiere la ganancia a la niñera en 24–48 horas hábiles. Contamos con política clara de cancelación y reembolso.",
    legalSection: "mandate" as const,
    legalLabel: "Ver mandato y cancelaciones",
  },
  {
    id: "relationship",
    question: "¿MiBabysitter es una agencia o existe vínculo laboral?",
    answer:
      "No. MiBabysitter.cl es una plataforma tecnológica de intermediación donde cada niñera opera de forma independiente, define su propia tarifa, comunas y bloques horarios, y decide libremente qué turnos tomar.",
    legalSection: undefined,
    legalLabel: "Leer términos completos",
  },
];

export default function LandingScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWide = width >= 680;

  const {
    requestId: paramRequestId,
    openChat: paramOpenChat,
    supportChat: paramSupportChat,
    email: paramEmail,
    preview: paramPreview,
  } = useLocalSearchParams<{
    requestId?: string;
    openChat?: string;
    supportChat?: string;
    email?: string;
    preview?: string;
  }>();

  const [checkingSession, setCheckingSession] = useState(true);
  const [openFaqId, setOpenFaqId] = useState<string | null>("verification");
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [termsHighlight, setTermsHighlight] = useState<
    "mandate" | "cancellation" | "privacy" | "verification" | undefined
  >(undefined);

  const isRoutingRef = useRef(false);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") {
      alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const openTerms = (
    section?: "mandate" | "cancellation" | "privacy" | "verification",
  ) => {
    setTermsHighlight(section);
    setShowTermsModal(true);
  };

  const routeAuthenticatedUser = async (user: any, preferPush = false) => {
    if (!user || isRoutingRef.current) return;
    isRoutingRef.current = true;

    try {
      const { data: profile, error } = await supabase
        .from("profiles")
        .select("is_admin, role")
        .eq("id", user.id)
        .maybeSingle();

      if (error) {
        console.error("Error leyendo perfil en portada:", error.message);
      }

      if (profile?.is_admin) {
        consumePendingGoogleRole();
        router.replace("/login" as any);
        return;
      }

      const navigatePanel = (basePath: "/parent" | "/babysitter") => {
        const target = buildPanelTargetUrl(basePath, {
          requestId: paramRequestId ? String(paramRequestId) : undefined,
          openChat: paramOpenChat ? String(paramOpenChat) : undefined,
          supportChat: paramSupportChat ? String(paramSupportChat) : undefined,
        });
        if (preferPush) {
          router.push(target as any);
        } else {
          router.replace(target as any);
        }
      };

      if (profile?.role === "babysitter") {
        consumePendingGoogleRole();
        await ensureSubProfileForRole(user, "babysitter");
        navigatePanel("/babysitter");
        return;
      }

      if (profile?.role === "parent") {
        consumePendingGoogleRole();
        await ensureSubProfileForRole(user, "parent");
        navigatePanel("/parent");
        return;
      }

      const preselectedRole = consumePendingGoogleRole();
      if (preselectedRole) {
        await createProfileForRole(user, preselectedRole);
        navigatePanel(preselectedRole === "parent" ? "/parent" : "/babysitter");
        return;
      }

      const metadataRole = user.user_metadata?.role;
      if (metadataRole === "parent" || metadataRole === "babysitter") {
        await createProfileForRole(user, metadataRole);
        navigatePanel(metadataRole === "parent" ? "/parent" : "/babysitter");
        return;
      }

      // Usuario autenticado sin rol aún (ej: primera vez con Google) -> selector en /login
      router.replace("/login" as any);
    } catch (err: any) {
      showAlert(
        "Error al iniciar sesión",
        err?.message || "Intenta nuevamente.",
      );
      setCheckingSession(false);
    } finally {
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

    const initLandingAuth = async () => {
      const isPreviewMode = String(paramPreview || "") === "1";

      if (Platform.OS === "web" && typeof window !== "undefined") {
        const hash = window.location.hash || "";
        const search = window.location.search || "";
        const urlInfo = hash || search;

        if (urlInfo.includes("type=recovery")) {
          setCheckingSession(false);
          router.replace("/update-password");
          return;
        }

        // Retorno oficial de Google OIDC (redirect_uri = window.location.origin)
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
            router.replace("/login" as any);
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
                router.replace("/login" as any);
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
              router.replace("/login" as any);
              return;
            }
          }
        }
      }

      if (isPreviewMode) {
        setCheckingSession(false);
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user) {
        await routeAuthenticatedUser(session.user, false);
        return;
      }

      // Si viene desde un deep link de correo sin sesión activa, llevar directo a /login
      if (paramRequestId || paramOpenChat || paramSupportChat || paramEmail) {
        const qp: string[] = [];
        if (paramRequestId)
          qp.push(`requestId=${encodeURIComponent(String(paramRequestId))}`);
        if (paramOpenChat)
          qp.push(`openChat=${encodeURIComponent(String(paramOpenChat))}`);
        if (paramSupportChat)
          qp.push(
            `supportChat=${encodeURIComponent(String(paramSupportChat))}`,
          );
        if (paramEmail)
          qp.push(`email=${encodeURIComponent(String(paramEmail))}`);
        router.replace(`/login?${qp.join("&")}` as any);
        return;
      }

      setCheckingSession(false);
    };

    initLandingAuth();
  }, [
    router,
    paramRequestId,
    paramOpenChat,
    paramSupportChat,
    paramEmail,
    paramPreview,
  ]);

  const renderVerificationIcon = (type: string) => {
    switch (type) {
      case "user":
        return <User size={18} color={COLORS.statusSuccess} strokeWidth={2} />;
      case "clipboard":
        return (
          <ClipboardCheck
            size={18}
            color={COLORS.statusSuccess}
            strokeWidth={2}
          />
        );
      case "chat":
        return (
          <MessageCircle
            size={18}
            color={COLORS.statusSuccess}
            strokeWidth={2}
          />
        );
      default:
        return (
          <Camera size={18} color={COLORS.statusSuccess} strokeWidth={2} />
        );
    }
  };

  if (checkingSession) {
    return (
      <View style={styles.checkingContainer}>
        <BrandLogo variant="stacked" size={50} />
        <ActivityIndicator
          size="large"
          color={COLORS.brandIndigo}
          style={{ marginTop: 18 }}
        />
      </View>
    );
  }

  return (
    <View style={styles.pageBg}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        stickyHeaderIndices={[0]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. HEADER STICKY MINIMAL */}
        <View style={styles.stickyHeaderWrap}>
          <View style={styles.headerInner}>
            <BrandLogo variant="horizontal" size={28} />
            <TouchableOpacity
              style={styles.headerLoginBtn}
              onPress={() => router.push("/login" as any)}
              activeOpacity={0.82}
            >
              <Text style={styles.headerLoginText}>Iniciar sesión</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 2. HERO (ABOVE THE FOLD) */}
        <View style={styles.sectionShell}>
          <View style={[styles.heroCard, isWide && styles.heroCardWide]}>
            <View style={styles.heroKickerPill}>
              <ShieldCheck
                size={13}
                color={COLORS.statusSuccess}
                strokeWidth={2.2}
              />
              <Text style={styles.heroKickerText}>
                Santiago · Verificación manual
              </Text>
            </View>

            <Text style={[styles.heroTitle, isWide && styles.heroTitleWide]}>
              Niñeras verificadas manualmente para tu hogar en Santiago
            </Text>

            <Text style={styles.heroSubtitle}>
              Entrevistamos y verificamos cada perfil antes de publicarlo.
              Reserva con privacidad escalonada y pago protegido en custodia
              hasta el término del turno.
            </Text>

            <View style={[styles.heroCtaGroup, isWide && styles.heroCtaRow]}>
              <TouchableOpacity
                style={[
                  BUTTON_STYLES.primary,
                  styles.heroPrimaryBtn,
                  isWide && { flex: 1 },
                ]}
                onPress={() => router.push("/register?role=parent" as any)}
                activeOpacity={0.86}
              >
                <View style={styles.btnContentRow}>
                  <Home size={17} color={COLORS.textInverse} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.primaryText}>
                    Busco una niñera
                  </Text>
                  <ArrowRight
                    size={16}
                    color={COLORS.textInverse}
                    strokeWidth={2.2}
                  />
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  BUTTON_STYLES.secondary,
                  styles.heroSecondaryBtn,
                  isWide && { flex: 1 },
                ]}
                onPress={() => router.push("/register?role=babysitter" as any)}
                activeOpacity={0.84}
              >
                <View style={styles.btnContentRow}>
                  <Heart size={16} color={COLORS.brandSage} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.secondaryText}>
                    Quiero trabajar como niñera
                  </Text>
                </View>
              </TouchableOpacity>
            </View>

            <Text style={styles.heroMicroCopy}>
              Registro gratuito · Sin cobros al solicitar · Pago protegido en
              custodia
            </Text>

            <View style={styles.heroProofBar}>
              <View style={styles.heroProofItem}>
                <CheckCircle2
                  size={14}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.1}
                />
                <Text style={styles.heroProofText}>
                  Registro de Inhabilidades
                </Text>
              </View>
              <View style={styles.heroProofItem}>
                <Lock
                  size={14}
                  color={COLORS.brandPeachDark}
                  strokeWidth={2.1}
                />
                <Text style={styles.heroProofText}>Privacidad escalonada</Text>
              </View>
              <View style={styles.heroProofItem}>
                <Wallet
                  size={14}
                  color={COLORS.brandIndigo}
                  strokeWidth={2.1}
                />
                <Text style={styles.heroProofText}>
                  Pago en custodia (Escrow)
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 3. DEMOSTRADOR VISUAL: PRIVACIDAD ESCALONADA */}
        <View style={styles.sectionShell}>
          <View style={styles.sectionHeadingBlock}>
            <Text style={styles.sectionEyebrow}>PRIVACIDAD ESCALONADA</Text>
            <Text style={styles.sectionHeading}>
              Cuidamos los datos de tu familia y de cada niñera en cada etapa
            </Text>
            <Text style={styles.sectionLead}>
              A diferencia de grupos abiertos o clasificados, la información
              sensible solo se comparte cuando hay una reserva confirmada.
            </Text>
          </View>

          <View style={[styles.demoGrid, isWide && styles.twoColGrid]}>
            {/* Estado 1: Al buscar y solicitar */}
            <View style={[styles.demoCard, isWide && { flex: 1 }]}>
              <View style={styles.demoStepBadgeNeutral}>
                <EyeOff
                  size={12}
                  color={COLORS.brandIndigo}
                  strokeWidth={2.1}
                />
                <Text style={styles.demoStepTextNeutral}>
                  1. Al buscar y solicitar
                </Text>
              </View>

              <View style={styles.demoMockHeader}>
                <View style={styles.demoInitialsAvatar}>
                  <Text style={styles.demoInitialsText}>JV</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.demoMockName}>Javiera V.</Text>
                  <View style={styles.demoVerifiedInline}>
                    <ShieldCheck
                      size={12}
                      color={COLORS.statusSuccess}
                      strokeWidth={2.2}
                    />
                    <Text style={styles.demoVerifiedText}>
                      Perfil Verificado
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.demoChecklist}>
                <View style={styles.demoCheckRow}>
                  <Lock size={13} color={COLORS.textMuted} strokeWidth={2} />
                  <Text style={styles.demoCheckText}>
                    Solo iniciales en búsquedas (el rostro nunca es público)
                  </Text>
                </View>
                <View style={styles.demoCheckRow}>
                  <MapPin size={13} color={COLORS.textMuted} strokeWidth={2} />
                  <Text style={styles.demoCheckText}>
                    La niñera ve únicamente tu comuna y radio aprox. (~600 m)
                  </Text>
                </View>
                <View style={styles.demoCheckRow}>
                  <Clock size={13} color={COLORS.textMuted} strokeWidth={2} />
                  <Text style={styles.demoCheckText}>
                    Sin teléfonos expuestos ni cobros al enviar tu solicitud
                  </Text>
                </View>
              </View>
            </View>

            {/* Estado 2: Al confirmar con pago protegido */}
            <View
              style={[
                styles.demoCard,
                styles.demoCardUnlocked,
                isWide && { flex: 1 },
              ]}
            >
              <View style={styles.demoStepBadgeSage}>
                <Unlock
                  size={12}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.2}
                />
                <Text style={styles.demoStepTextSage}>
                  2. Al confirmar con pago protegido
                </Text>
              </View>

              <View style={styles.demoMockHeader}>
                <View style={styles.demoUnlockedAvatarRing}>
                  <User
                    size={20}
                    color={COLORS.statusSuccess}
                    strokeWidth={2}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.demoMockName}>Turno confirmado</Text>
                  <View style={styles.demoVerifiedInline}>
                    <CheckCircle2
                      size={12}
                      color={COLORS.statusSuccess}
                      strokeWidth={2.2}
                    />
                    <Text style={styles.demoVerifiedText}>
                      Pago protegido en custodia
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.demoChecklist}>
                <View style={styles.demoCheckRow}>
                  <Camera
                    size={13}
                    color={COLORS.statusSuccess}
                    strokeWidth={2}
                  />
                  <Text style={styles.demoCheckText}>
                    Se desbloquea la foto verificada para reconocerla al llegar
                  </Text>
                </View>
                <View style={styles.demoCheckRow}>
                  <MapPin
                    size={13}
                    color={COLORS.statusSuccess}
                    strokeWidth={2}
                  />
                  <Text style={styles.demoCheckText}>
                    Dirección exacta, mapa y WhatsApp habilitados solo para el
                    turno
                  </Text>
                </View>
                <View style={styles.demoCheckRow}>
                  <MessageCircle
                    size={13}
                    color={COLORS.statusSuccess}
                    strokeWidth={2}
                  />
                  <Text style={styles.demoCheckText}>
                    Chat en vivo con soporte directo; todo se archiva al cerrar
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* 4. CÓMO VERIFICAMOS (4 FILTROS REALES) */}
        <View style={styles.sectionShell}>
          <View style={styles.sectionHeadingBlock}>
            <Text style={styles.sectionEyebrow}>SELECCIÓN MANUAL</Text>
            <Text style={styles.sectionHeading}>
              4 controles reales antes de activar cada perfil
            </Text>
            <Text style={styles.sectionLead}>
              Ninguna niñera aparece automáticamente al registrarse. Nuestro
              equipo revisa cada postulación una por una.
            </Text>
          </View>

          <View style={[styles.cardsGrid, isWide && styles.cardsGridWide]}>
            {VERIFICATION_STEPS.map((item) => (
              <View
                key={item.key}
                style={[styles.featureCard, isWide && styles.featureCardHalf]}
              >
                <View style={styles.featureIconBadge}>
                  {renderVerificationIcon(item.icon)}
                </View>
                <Text style={styles.featureTitle}>{item.title}</Text>
                <Text style={styles.featureDesc}>{item.desc}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity
            style={styles.inlineLegalBtn}
            onPress={() => openTerms("verification")}
            activeOpacity={0.78}
          >
            <FileText size={14} color={COLORS.brandIndigo} strokeWidth={2} />
            <Text style={styles.inlineLegalText}>
              Ver alcance legal de nuestra verificación (Ley 19.496 y 21.719) →
            </Text>
          </TouchableOpacity>
        </View>

        {/* 5. CÓMO FUNCIONA EN 3 PASOS + COBERTURA */}
        <View style={styles.sectionShell}>
          <View style={styles.sectionHeadingBlock}>
            <Text style={styles.sectionEyebrow}>SIMPLE Y TRANSPARENTE</Text>
            <Text style={styles.sectionHeading}>
              Reserva en 3 pasos, de día o trasnoche
            </Text>
          </View>

          <View style={[styles.stepsGrid, isWide && styles.threeColGrid]}>
            {HOW_IT_WORKS_STEPS.map((step) => (
              <View
                key={step.num}
                style={[styles.stepCard, isWide && { flex: 1 }]}
              >
                <View style={styles.stepNumCircle}>
                  <Text style={styles.stepNumText}>{step.num}</Text>
                </View>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={styles.stepDesc}>{step.desc}</Text>
              </View>
            ))}
          </View>

          {/* Cobertura comunal + trasnoche */}
          <View style={styles.coverageBox}>
            <View style={styles.coverageHeaderRow}>
              <MapPin size={15} color={COLORS.brandIndigo} strokeWidth={2} />
              <Text style={styles.coverageTitle}>
                Comunas activas en Santiago
              </Text>
            </View>
            <View style={styles.communesChipsWrap}>
              {ACTIVE_COMMUNES.map((commune) => (
                <View key={commune} style={styles.communeChip}>
                  <Text style={styles.communeChipText}>{commune}</Text>
                </View>
              ))}
            </View>
            <View style={styles.overnightHighlightRow}>
              <Moon size={14} color={COLORS.brandIndigo} strokeWidth={2} />
              <Text style={styles.overnightHighlightText}>
                Soporte para turnos de 2 a 12 horas, incluyendo horarios
                nocturnos y trasnoche (+1 día) con contacto de emergencia.
              </Text>
            </View>
          </View>
        </View>

        {/* 6. BLOQUE DEDICADO A NIÑERAS (OFERTA) */}
        <View style={styles.sectionShell}>
          <View style={styles.sitterOfferCard}>
            <View style={styles.sitterOfferBadge}>
              <Users size={13} color={COLORS.statusSuccess} strokeWidth={2.1} />
              <Text style={styles.sitterOfferBadgeText}>
                Para niñeras independientes
              </Text>
            </View>

            <Text style={styles.sitterOfferTitle}>
              ¿Trabajas cuidando niños? Postula con total autonomía
            </Text>
            <Text style={styles.sitterOfferSub}>
              Conecta con familias en tus comunas favoritas con reglas claras,
              respaldo en tus pagos y sin exponer tu imagen en internet.
            </Text>

            <View style={styles.sitterPerksList}>
              <View style={styles.sitterPerkRow}>
                <CheckCircle2
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.1}
                />
                <Text style={styles.sitterPerkText}>
                  Define tu tarifa por hora, tus comunas y tus bloques con total
                  libertad.
                </Text>
              </View>
              <View style={styles.sitterPerkRow}>
                <CheckCircle2
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.1}
                />
                <Text style={styles.sitterPerkText}>
                  Tu foto de perfil nunca es pública ni aparece en buscadores.
                </Text>
              </View>
              <View style={styles.sitterPerkRow}>
                <CheckCircle2
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2.1}
                />
                <Text style={styles.sitterPerkText}>
                  Turnos con fondos protegidos, transferencia en 24–48h hábiles
                  y canal directo con Soporte.
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[BUTTON_STYLES.primary, styles.sitterOfferBtn]}
              onPress={() => router.push("/register?role=babysitter" as any)}
              activeOpacity={0.85}
            >
              <View style={styles.btnContentRow}>
                <Heart size={16} color={COLORS.textInverse} strokeWidth={2} />
                <Text style={BUTTON_STYLES.primaryText}>
                  Postular como niñera
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* 7. FAQ RÁPIDO + CTA FINAL + FOOTER LEGAL */}
        <View style={styles.sectionShell}>
          <View style={styles.sectionHeadingBlock}>
            <Text style={styles.sectionEyebrow}>PREGUNTAS FRECUENTES</Text>
            <Text style={styles.sectionHeading}>
              Resolvemos las dudas clave antes de empezar
            </Text>
          </View>

          <View style={styles.faqList}>
            {FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <View key={item.id} style={styles.faqCard}>
                  <TouchableOpacity
                    style={styles.faqTrigger}
                    onPress={() => setOpenFaqId(isOpen ? null : item.id)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.faqQuestion}>{item.question}</Text>
                    {isOpen ? (
                      <ChevronUp
                        size={18}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                    ) : (
                      <ChevronDown
                        size={18}
                        color={COLORS.textMuted}
                        strokeWidth={2}
                      />
                    )}
                  </TouchableOpacity>

                  {isOpen && (
                    <View style={styles.faqAnswerWrap}>
                      <Text style={styles.faqAnswer}>{item.answer}</Text>
                      <TouchableOpacity
                        onPress={() => openTerms(item.legalSection)}
                        style={{ marginTop: 8, alignSelf: "flex-start" }}
                      >
                        <Text style={styles.faqLegalLink}>
                          {item.legalLabel} →
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* CTA FINAL */}
          <View style={styles.finalCtaCard}>
            <Text style={styles.finalCtaTitle}>
              ¿Listo para coordinar con tranquilidad?
            </Text>
            <Text style={styles.finalCtaSub}>
              Crea tu cuenta gratis en menos de un minuto y explora perfiles
              verificados en tu comuna.
            </Text>
            <View style={[styles.heroCtaGroup, isWide && styles.heroCtaRow]}>
              <TouchableOpacity
                style={[BUTTON_STYLES.primary, isWide && { flex: 1 }]}
                onPress={() => router.push("/register?role=parent" as any)}
                activeOpacity={0.85}
              >
                <Text style={BUTTON_STYLES.primaryText}>
                  Crear cuenta de familia
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[BUTTON_STYLES.secondary, isWide && { flex: 1 }]}
                onPress={() => router.push("/login" as any)}
                activeOpacity={0.82}
              >
                <Text style={BUTTON_STYLES.secondaryText}>Ya tengo cuenta</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* FOOTER LEGAL */}
          <View style={styles.footer}>
            <BrandLogo variant="horizontal" size={24} />
            <Text style={styles.footerLegalNote}>
              MiBabysitter.cl es una plataforma tecnológica de intermediación en
              Chile (sin vínculo laboral). Protección de datos conforme a Ley
              21.719 y derechos del consumidor Ley 19.496.
            </Text>
            <View style={styles.footerLinksRow}>
              <TouchableOpacity onPress={() => openTerms()}>
                <Text style={styles.footerLink}>
                  Términos, Pagos y Privacidad ({TERMS_VERSION})
                </Text>
              </TouchableOpacity>
              <Text style={styles.footerDot}>·</Text>
              <TouchableOpacity onPress={() => router.push("/login" as any)}>
                <Text style={styles.footerLink}>Iniciar sesión</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      <TermsModal
        visible={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        highlightSection={termsHighlight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pageBg: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
  },
  checkingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    padding: 24,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 48,
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },

  // 1. HEADER STICKY
  stickyHeaderWrap: {
    width: "100%",
    backgroundColor: COLORS.bgCanvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    paddingHorizontal: 18,
    paddingVertical: 12,
    zIndex: 20,
  },
  headerInner: {
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerLoginBtn: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.pill,
    paddingVertical: 8,
    paddingHorizontal: 15,
    ...SHADOWS.subtle,
  },
  headerLoginText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandIndigo,
  },

  // CONTENEDOR DE SECCIÓN
  sectionShell: {
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    paddingHorizontal: 18,
    marginTop: 22,
  },
  sectionHeadingBlock: {
    marginBottom: 16,
  },
  sectionEyebrow: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    letterSpacing: 1,
    color: COLORS.brandPeachDark,
    marginBottom: 6,
  },
  sectionHeading: {
    fontFamily: FONTS.bold,
    fontSize: 22,
    lineHeight: 28,
    color: COLORS.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  sectionLead: {
    fontFamily: FONTS.regular,
    fontSize: 14.5,
    lineHeight: 21,
    color: COLORS.textSecondary,
  },

  // 2. HERO
  heroCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 22,
    paddingVertical: 26,
    ...SHADOWS.card,
  },
  heroCardWide: {
    paddingHorizontal: 36,
    paddingVertical: 36,
  },
  heroKickerPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  heroKickerText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  heroTitle: {
    fontFamily: FONTS.bold,
    fontSize: 27,
    lineHeight: 33,
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  heroTitleWide: {
    fontSize: 36,
    lineHeight: 43,
    maxWidth: 680,
  },
  heroSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
    marginBottom: 22,
    maxWidth: 640,
  },
  heroCtaGroup: {
    gap: 10,
    width: "100%",
  },
  heroCtaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heroPrimaryBtn: {
    minHeight: 50,
  },
  heroSecondaryBtn: {
    minHeight: 50,
  },
  heroMicroCopy: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.textMuted,
    marginTop: 12,
    textAlign: "center",
  },
  heroProofBar: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    justifyContent: "space-between",
  },
  heroProofItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  heroProofText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },

  // 3. DEMOSTRADOR PRIVACIDAD ESCALONADA
  demoGrid: {
    gap: 12,
  },
  twoColGrid: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 14,
  },
  demoCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 18,
    ...SHADOWS.subtle,
  },
  demoCardUnlocked: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  demoStepBadgeNeutral: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  demoStepTextNeutral: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  demoStepBadgeSage: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.pill,
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  demoStepTextSage: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.statusSuccess,
  },
  demoMockHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 14,
  },
  demoInitialsAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  demoInitialsText: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.brandIndigo,
  },
  demoUnlockedAvatarRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 2,
    borderColor: COLORS.brandSage,
    alignItems: "center",
    justifyContent: "center",
  },
  demoMockName: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  demoVerifiedInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  demoVerifiedText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.statusSuccess,
  },
  demoChecklist: {
    gap: 9,
  },
  demoCheckRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  demoCheckText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 13,
    lineHeight: 18.5,
    color: COLORS.textSecondary,
  },

  // 4. VERIFICACIÓN 4 FILTROS
  cardsGrid: {
    gap: 12,
  },
  cardsGridWide: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  featureCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 17,
    ...SHADOWS.subtle,
  },
  featureCardHalf: {
    width: "48.8%",
  },
  featureIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  featureTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15.5,
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  featureDesc: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: COLORS.textSecondary,
  },
  inlineLegalBtn: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
  },
  inlineLegalText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },

  // 5. CÓMO FUNCIONA + COBERTURA
  stepsGrid: {
    gap: 12,
    marginBottom: 14,
  },
  threeColGrid: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
  },
  stepCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 17,
    ...SHADOWS.subtle,
  },
  stepNumCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.brandIndigo,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  stepNumText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: COLORS.textInverse,
  },
  stepTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 5,
  },
  stepDesc: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: COLORS.textSecondary,
  },
  coverageBox: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 17,
    ...SHADOWS.subtle,
  },
  coverageHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 10,
  },
  coverageTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  communesChipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginBottom: 12,
  },
  communeChip: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 11,
  },
  communeChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  overnightHighlightRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 11,
  },
  overnightHighlightText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.brandIndigo,
  },

  // 6. BLOQUE NIÑERAS
  sitterOfferCard: {
    backgroundColor: COLORS.brandSageSoft,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    padding: 22,
  },
  sitterOfferBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.pill,
    paddingVertical: 4,
    paddingHorizontal: 11,
    marginBottom: 12,
  },
  sitterOfferBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  sitterOfferTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    lineHeight: 26,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  sitterOfferSub: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginBottom: 14,
  },
  sitterPerksList: {
    gap: 8,
    marginBottom: 18,
  },
  sitterPerkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  sitterPerkText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.textPrimary,
  },
  sitterOfferBtn: {
    maxWidth: 320,
  },

  // 7. FAQ + CTA FINAL + FOOTER
  faqList: {
    gap: 10,
    marginBottom: 22,
  },
  faqCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    overflow: "hidden",
  },
  faqTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 15,
    gap: 10,
  },
  faqQuestion: {
    flex: 1,
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: COLORS.textPrimary,
  },
  faqAnswerWrap: {
    paddingHorizontal: 16,
    paddingBottom: 15,
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    paddingTop: 11,
  },
  faqAnswer: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  faqLegalLink: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },

  finalCtaCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 24,
    alignItems: "center",
    marginBottom: 24,
    ...SHADOWS.card,
  },
  finalCtaTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  finalCtaSub: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 18,
    maxWidth: 480,
  },

  footer: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    paddingTop: 20,
    alignItems: "center",
    gap: 10,
  },
  footerLegalNote: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.textMuted,
    textAlign: "center",
    maxWidth: 560,
  },
  footerLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  footerLink: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },
  footerDot: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
});
