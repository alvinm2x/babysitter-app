import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import ApproxLocationMap from "@/components/ApproxLocationMap";
import AvatarUploadCard from "@/components/AvatarUploadCard";
import BabysitterVerificationCard from "@/components/BabysitterVerificationCard";
import BrandLogo from "@/components/BrandLogo";
import DirectSupportChatModal from "@/components/DirectSupportChatModal";
import PayoutAccountForm from "@/components/PayoutAccountForm";
import TermsModal from "@/components/TermsModal";
import {
  BADGE_TONES,
  BUTTON_STYLES,
  COLORS,
  FONTS,
  RADII,
  SHADOWS,
} from "@/theme/tokens";
import { isAvatarUnlockedForJob } from "@/utils/avatarUtils";
import { PayoutAccountData } from "@/utils/chileBankUtils";
import {
  calculateCommissionSplit,
  DEFAULT_COMMISSION_RATE,
  DEFAULT_PAYMENT_MODE,
  fetchAppPaymentSettings,
  getCommissionLabels,
  normalizePaymentMode,
  PaymentMode,
  resolveRequestFinancials,
} from "@/utils/pricingUtils";
import { supabase } from "@/utils/supabase";
import {
  buildGoogleCalendarDates,
  formatChileDateTime,
  formatCompletedByRole,
  formatDurationLabel,
  getHoursFromTimeRange,
  getJobPhaseInfo,
  isOvernightTimeRange,
  resolveJobWindowDates,
} from "@/utils/timeUtils";
import {
  normalizeVerificationStatus,
  validateBioNoContactInfo,
  VerificationStatus,
} from "@/utils/verificationUtils";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileText,
  Landmark,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Moon,
  Navigation,
  Phone,
  Send,
  ShieldCheck,
  Unlock,
  Users,
  Wallet,
  X,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

const AVAILABLE_ZONES = [
  "Las Condes",
  "Providencia",
  "Vitacura",
  "Santiago Centro",
  "Lo Barnechea",
  "Ñuñoa",
  "La Reina",
  "Peñalolén",
];
const DAYS = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];
const SHIFTS = ["Mañana", "Tarde", "Noche", "Trasnoche"];
const SHIFT_OPTIONS = [
  { label: "Mañana (07–12)", value: "Mañana" },
  { label: "Tarde (12–19)", value: "Tarde" },
  { label: "Noche (19–00)", value: "Noche" },
  { label: "Trasnoche (00–06)", value: "Trasnoche" },
];

const SANTIAGO_COMMUNES: { label: string; aliases: string[] }[] = [
  {
    label: "Santiago Centro",
    aliases: ["santiago centro", "stgo centro", "santiago"],
  },
  { label: "Las Condes", aliases: ["las condes"] },
  { label: "Providencia", aliases: ["providencia"] },
  { label: "Vitacura", aliases: ["vitacura"] },
  {
    label: "Lo Barnechea",
    aliases: ["lo barnechea", "barnechea", "la dehesa"],
  },
  { label: "Ñuñoa", aliases: ["nunoa", "ñuñoa"] },
  { label: "La Reina", aliases: ["la reina"] },
  { label: "Peñalolén", aliases: ["penalolen", "peñalolen", "peñalolén"] },
  { label: "Macul", aliases: ["macul"] },
  { label: "San Miguel", aliases: ["san miguel"] },
  { label: "La Florida", aliases: ["la florida"] },
  { label: "Huechuraba", aliases: ["huechuraba"] },
  { label: "Independencia", aliases: ["independencia"] },
  { label: "Recoleta", aliases: ["recoleta"] },
  { label: "Estación Central", aliases: ["estacion central"] },
  { label: "Maipú", aliases: ["maipu"] },
  { label: "Puente Alto", aliases: ["puente alto"] },
  { label: "Colina / Chicureo", aliases: ["chicureo", "colina"] },
];

const normalizeText = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const extractApproximateZone = (
  address?: string | null,
  explicitZone?: string | null,
) => {
  if (explicitZone && explicitZone.trim()) {
    return explicitZone.trim();
  }
  const raw = String(address || "").trim();
  if (!raw) return "Sector no especificado";

  const normalized = normalizeText(raw);
  for (const commune of SANTIAGO_COMMUNES) {
    if (
      commune.aliases.some((alias) => normalized.includes(normalizeText(alias)))
    ) {
      return commune.label;
    }
  }

  const segments = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    const normSeg = normalizeText(seg);
    const hasNumbers = /\d/.test(seg);
    const looksLikeStreetOrApt =
      /(av\.|avenida|calle|pasaje|psje|depto|dpto|dto|piso|torre|casa|block|of\.|oficina|chile|region metropolitana|\brm\b)/i.test(
        normSeg,
      );
    if (
      !hasNumbers &&
      !looksLikeStreetOrApt &&
      seg.length >= 3 &&
      seg.length <= 35
    ) {
      return seg;
    }
  }

  return "Sector protegido (Santiago)";
};

const isLocationUnlocked = (
  status?: string,
  paymentStatus?: string,
  paymentMode?: string,
) => {
  const s = String(status || "")
    .toLowerCase()
    .trim();
  const p = String(paymentStatus || "")
    .toLowerCase()
    .trim();
  const m = String(paymentMode || "")
    .toLowerCase()
    .trim();
  const isCleared =
    p === "held" ||
    p === "ready_for_payout" ||
    p === "paid_out" ||
    p === "not_required" ||
    m === "pilot_free";
  return s === "accepted" && isCleared;
};

const hasValidCoords = (info: any) => {
  const lat = Number(info?.lat);
  const lng = Number(info?.lng);
  return (
    info?.lat !== null &&
    info?.lat !== undefined &&
    info?.lng !== null &&
    info?.lng !== undefined &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    lat !== 0 &&
    lng !== 0
  );
};

const hasValidApproxCoords = (info: any) => {
  const lat = Number(info?.approx_lat);
  const lng = Number(info?.approx_lng);
  return (
    info?.approx_lat !== null &&
    info?.approx_lat !== undefined &&
    info?.approx_lng !== null &&
    info?.approx_lng !== undefined &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    lat !== 0 &&
    lng !== 0
  );
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(title + ": " + message);
  } else {
    Alert.alert(title, message);
  }
};

const formatCLP = (amount: number | string) => {
  const num = Number(amount) || 0;
  return "$" + new Intl.NumberFormat("es-CL").format(Math.round(num)) + " CLP";
};

const formatMsgTime = (iso?: string) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "";
  }
};

const stripSupportPrefix = (content?: string) => {
  return String(content || "").replace(/^\[Soporte[^\]]*\]:\s*/i, "");
};

const formatCurrencyInput = (value: string) => {
  const cleanValue = value.replace(/\D/g, "");
  if (!cleanValue) return "";
  return new Intl.NumberFormat("es-CL").format(Number(cleanValue));
};

const getInitials = (name?: string) => {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "F";
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export default function BabysitterHomeScreen() {
  const router = useRouter();
  const {
    requestId: paramRequestId,
    openChat: paramOpenChat,
    supportChat: paramSupportChat,
  } = useLocalSearchParams<{
    requestId?: string;
    openChat?: string;
    supportChat?: string;
  }>();

  const mainScrollRef = useRef<ScrollView | null>(null);
  const cardPositionsRef = useRef<{ [key: string]: number }>({});
  const chatScrollRef = useRef<ScrollView | null>(null);
  const handledParamRequestIdRef = useRef<string | null>(null);
  const handledOpenChatIdRef = useRef<string | null>(null);
  const handledSupportChatParamRef = useRef<boolean>(false);

  const currentUserIdRef = useRef<string | null>(null);
  const activeRequestIdsRef = useRef<string[]>([]);
  const isChatOpenRef = useRef<boolean>(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const isSupportChatOpenRef = useRef<boolean>(false);
  const typingChannelRef = useRef<any>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // TASA DE COMISIÓN Y MODO DE PAGO DINÁMICOS (#40 + #17 FASE 2A)
  const [activeCommissionRate, setActiveCommissionRate] = useState<number>(
    DEFAULT_COMMISSION_RATE,
  );
  const [appPaymentMode, setAppPaymentMode] =
    useState<PaymentMode>(DEFAULT_PAYMENT_MODE);
  const [termsCommissionRate, setTermsCommissionRate] = useState<
    number | undefined
  >(undefined);
  const [termsPaymentMode, setTermsPaymentMode] = useState<
    PaymentMode | undefined
  >(undefined);

  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [currentUserEmail, setCurrentUserEmail] = useState<string>("");

  // ESTADOS DE SCREENING, VERIFICACIÓN Y FOTO PRIVADA (#30 FASE 2 + #36)
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>("incomplete");
  const [isActiveProfile, setIsActiveProfile] = useState<boolean>(true);
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [needsRecheck, setNeedsRecheck] = useState<boolean>(false);
  const [avatarPath, setAvatarPath] = useState<string | null>(null);
  const [togglingActive, setTogglingActive] = useState<boolean>(false);
  const [activeStatusFeedback, setActiveStatusFeedback] = useState<
    string | null
  >(null);

  // DATOS BANCARIOS PRIVADOS Y T&C (#17 FASE 1 + #40)
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccountData | null>(
    null,
  );
  const [loadingPayoutAccount, setLoadingPayoutAccount] =
    useState<boolean>(true);
  const [showBankModal, setShowBankModal] = useState<boolean>(false);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);

  // CANAL DIRECTO DE SOPORTE (#34 FASE 4)
  const [isSupportChatOpen, setIsSupportChatOpen] = useState(false);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [supportLastPreview, setSupportLastPreview] = useState<string | null>(
    null,
  );

  // RELOJ REACTIVO EN VIVO PARA CONTROL TEMPORAL (#29 FASE 1)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmCompleteTarget, setConfirmCompleteTarget] = useState<{
    req: any;
    parentDisplayName: string;
    reqNet: number;
    reqHoursLabel: string;
    isPilotFree: boolean;
  } | null>(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState<{
    req: any;
    parentDisplayName: string;
    hasStarted: boolean;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<
    "requests" | "history" | "profile"
  >("requests");
  const [highlightedRequestId, setHighlightedRequestId] = useState<
    string | null
  >(null);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [copiedAddressId, setCopiedAddressId] = useState<string | null>(null);
  const [expandedApproxMapIds, setExpandedApproxMapIds] = useState<{
    [key: string]: boolean;
  }>({});
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [expandedBreakdownIds, setExpandedBreakdownIds] = useState<{
    [key: string]: boolean;
  }>({});
  const [isSaved, setIsSaved] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [quickPhoneInput, setQuickPhoneInput] = useState("");
  const [savingQuickPhone, setSavingQuickPhone] = useState(false);
  const [bio, setBio] = useState("");
  const [hourlyRate, setHourlyRate] = useState("");
  const [experience, setExperience] = useState("");

  const [selectedZones, setSelectedZones] = useState<string[]>(["Las Condes"]);
  const [availableDays, setAvailableDays] = useState<string[]>([]);
  const [availableShifts, setAvailableShifts] = useState<string[]>([]);

  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(false);

  // Estados del Chat de Turnos
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [activeChatParent, setActiveChatParent] = useState<any | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);

  // ESTADOS CHAT 2.0 FASE 2 (#24)
  const [unreadMap, setUnreadMap] = useState<{
    [reqId: string]: { count: number; hasSupport: boolean };
  }>({});
  const [counterpartLastReadAt, setCounterpartLastReadAt] = useState<
    string | null
  >(null);
  const [typingIndicatorText, setTypingIndicatorText] = useState<string | null>(
    null,
  );

  const bioValidation = validateBioNoContactInfo(bio);

  const openTermsModal = (rate?: number, mode?: PaymentMode) => {
    setTermsCommissionRate(rate);
    setTermsPaymentMode(mode);
    setShowTermsModal(true);
  };

  const loadAppPaymentSettings = async () => {
    const settings = await fetchAppPaymentSettings(true);
    setAppPaymentMode(settings.paymentMode);
    setActiveCommissionRate(
      settings.paymentMode === "pilot_free" ? 0 : settings.activeCommissionRate,
    );
  };

  const toggleBreakdown = (id: string) => {
    setExpandedBreakdownIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleApproxMap = (id: string) => {
    setExpandedApproxMapIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const notifyOperationsPendingReview = async (babysitterId: string) => {
    try {
      await supabase.functions.invoke("notify-babysitter-verification", {
        body: { type: "pending_review", babysitterId },
      });
    } catch (err) {
      console.error("No se pudo avisar a operaciones (pending_review):", err);
    }
  };

  const loadPayoutAccount = async (explicitUserId?: string) => {
    setLoadingPayoutAccount(true);
    try {
      let uid = explicitUserId || currentUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
        if (user?.email) setCurrentUserEmail(user.email);
      }
      if (!uid) {
        setPayoutAccount(null);
        return;
      }

      const { data, error } = await supabase
        .from("babysitter_payout_accounts")
        .select("*")
        .eq("babysitter_id", uid)
        .maybeSingle();

      if (!error && data) {
        setPayoutAccount(data as PayoutAccountData);
      } else {
        setPayoutAccount(null);
      }
    } catch (err) {
      console.error("Error cargando cuenta bancaria privada:", err);
    } finally {
      setLoadingPayoutAccount(false);
    }
  };

  const fetchSupportSummary = async () => {
    try {
      const { data, error } = await supabase.rpc("get_support_unread_counts", {
        p_viewer_role: "user",
      });
      if (error) {
        console.error("Error cargando resumen de soporte (babysitter):", error);
        return;
      }
      const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
      setSupportUnreadCount(Number(row?.unread_count) || 0);
      setSupportLastPreview(row?.last_message_preview || null);
    } catch (err) {
      console.error("Error inesperado en resumen de soporte:", err);
    }
  };

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(clockTimer);
  }, []);

  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
    activeRequestIdRef.current = activeRequestId;
  }, [isChatOpen, activeRequestId]);

  useEffect(() => {
    isSupportChatOpenRef.current = isSupportChatOpen;
  }, [isSupportChatOpen]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
      if (statusFeedbackTimerRef.current)
        clearTimeout(statusFeedbackTimerRef.current);
    };
  }, []);

  // DEEP LINK ?supportChat=1 (UNA SOLA VEZ — #34 + #35)
  useEffect(() => {
    if (!currentUserId || handledSupportChatParamRef.current) return;
    const raw = String(paramSupportChat || "").toLowerCase();
    if (raw === "1" || raw === "true") {
      handledSupportChatParamRef.current = true;
      setIsSupportChatOpen(true);
    }
  }, [paramSupportChat, currentUserId]);

  // NAVEGACIÓN RÁPIDA EN 1 TOQUE (#28 FASE 1)
  const handleOpenGoogleMaps = (parentInfo: any) => {
    if (hasValidCoords(parentInfo)) {
      const url = `https://www.google.com/maps/dir/?api=1&destination=${parentInfo.lat},${parentInfo.lng}`;
      Linking.openURL(url);
      return;
    }
    const rawAddr = String(parentInfo?.address || "").trim();
    if (!rawAddr) {
      showAlert(
        "Sin dirección",
        "Esta familia aún no ha registrado una dirección válida.",
      );
      return;
    }
    const destination = rawAddr.toLowerCase().includes("chile")
      ? rawAddr
      : `${rawAddr}, Santiago, Chile`;
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
    );
  };

  const handleOpenWaze = (parentInfo: any) => {
    if (hasValidCoords(parentInfo)) {
      const url = `https://waze.com/ul?ll=${parentInfo.lat},${parentInfo.lng}&navigate=yes`;
      Linking.openURL(url);
      return;
    }
    const rawAddr = String(parentInfo?.address || "").trim();
    if (!rawAddr) {
      showAlert(
        "Sin dirección",
        "Esta familia aún no ha registrado una dirección válida.",
      );
      return;
    }
    const query = rawAddr.toLowerCase().includes("chile")
      ? rawAddr
      : `${rawAddr}, Santiago, Chile`;
    Linking.openURL(
      `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`,
    );
  };

  const handleCopyAddress = async (reqId: string, parentInfo: any) => {
    const parts = [
      String(parentInfo?.address || "").trim(),
      String(parentInfo?.address_detail || "").trim(),
    ].filter(Boolean);

    if (parts.length === 0) {
      showAlert(
        "Sin dirección",
        "Esta familia aún no ha registrado una dirección válida.",
      );
      return;
    }

    const fullText = parts.join(" — ");
    let copied = false;

    try {
      const nav = (globalThis as any)?.navigator;
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(fullText);
        copied = true;
      } else if (Platform.OS === "web") {
        const doc = (globalThis as any)?.document;
        if (doc?.createElement && doc?.body) {
          const textarea = doc.createElement("textarea");
          textarea.value = fullText;
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          doc.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          copied = Boolean(doc.execCommand && doc.execCommand("copy"));
          doc.body.removeChild(textarea);
        }
      }
    } catch {
      copied = false;
    }

    if (copied) {
      setCopiedAddressId(String(reqId));
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedAddressId(null);
      }, 2200);
    } else {
      showAlert("Dirección exacta", fullText);
    }
  };

  const loadUnreadStats = async (reqIds: string[], explicitUserId?: string) => {
    if (!reqIds || reqIds.length === 0) {
      setUnreadMap({});
      return;
    }
    try {
      let uid = explicitUserId || currentUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
        currentUserIdRef.current = uid;
        if (uid) setCurrentUserId(uid);
      }
      if (!uid) return;

      const [receiptsRes, msgsRes] = await Promise.all([
        supabase
          .from("chat_read_receipts")
          .select("request_id, last_read_at")
          .in("request_id", reqIds)
          .eq("user_id", uid)
          .eq("reader_role", "babysitter"),
        supabase
          .from("messages")
          .select("id, request_id, sender_id, content, created_at")
          .not("request_id", "is", null)
          .in("request_id", reqIds),
      ]);

      const readMap: { [reqId: string]: number } = {};
      receiptsRes.data?.forEach((r: any) => {
        const ts = new Date(r.last_read_at).getTime();
        if (!isNaN(ts)) readMap[String(r.request_id)] = ts;
      });

      const nextUnread: {
        [reqId: string]: { count: number; hasSupport: boolean };
      } = {};

      msgsRes.data?.forEach((m: any) => {
        if (!m.request_id) return;
        const rId = String(m.request_id);
        const isSupport = Boolean(m.content?.startsWith("[Soporte"));
        const isFromMe = m.sender_id === uid && !isSupport;
        if (isFromMe) return;

        const msgTs = new Date(m.created_at).getTime();
        const lastReadTs = readMap[rId] || 0;
        if (msgTs > lastReadTs) {
          if (!nextUnread[rId]) {
            nextUnread[rId] = { count: 0, hasSupport: false };
          }
          nextUnread[rId].count += 1;
          if (isSupport) nextUnread[rId].hasSupport = true;
        }
      });

      setUnreadMap(nextUnread);
    } catch (err) {
      console.error("Error cargando no leídos (babysitter):", err);
    }
  };

  const markChatAsRead = async (reqId: string) => {
    if (!reqId) return;
    setUnreadMap((prev) => ({
      ...prev,
      [String(reqId)]: { count: 0, hasSupport: false },
    }));

    try {
      let uid = currentUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
        currentUserIdRef.current = uid;
        if (uid) setCurrentUserId(uid);
      }
      if (!uid) return;

      const nowIso = new Date().toISOString();
      await supabase.from("chat_read_receipts").upsert(
        {
          request_id: reqId,
          user_id: uid,
          reader_role: "babysitter",
          last_read_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "request_id,user_id,reader_role" },
      );
    } catch (err) {
      console.error("Error marcando chat como leído (babysitter):", err);
    }
  };

  const loadCounterpartReadReceipt = async (reqId: string) => {
    try {
      const { data, error } = await supabase
        .from("chat_read_receipts")
        .select("last_read_at")
        .eq("request_id", reqId)
        .eq("reader_role", "parent")
        .order("last_read_at", { ascending: false })
        .limit(1);

      if (!error && data && data[0]?.last_read_at) {
        setCounterpartLastReadAt(data[0].last_read_at);
      } else if (!error) {
        setCounterpartLastReadAt(null);
      }
    } catch (err) {
      console.error("Error leyendo recibo de familia:", err);
    }
  };

  const emitTypingEvent = (isTyping: boolean) => {
    const channel = typingChannelRef.current;
    if (!channel) return;
    try {
      channel.send({
        type: "broadcast",
        event: "typing",
        payload: {
          role: "babysitter",
          name: firstName || "La niñera",
          isTyping,
        },
      });
    } catch {}
  };

  const handleChatTextChange = (text: string) => {
    setNewMessage(text);
    if (!isChatOpen || !activeRequestId) return;

    if (!text.trim()) {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      emitTypingEvent(false);
      return;
    }

    const now = Date.now();
    if (now - lastTypingEmitRef.current > 1500) {
      lastTypingEmitRef.current = now;
      emitTypingEvent(true);
    }

    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    typingStopTimerRef.current = setTimeout(() => {
      emitTypingEvent(false);
    }, 2500);
  };

  const openChatForRequest = (
    req: any,
    parentDisplayName: string,
    parentInfo: any,
  ) => {
    if (!req?.id) return;
    setActiveChatParent({
      id: req.parent_id,
      parent_name: parentDisplayName,
      ...parentInfo,
    });
    setActiveRequestId(req.id);
    setCounterpartLastReadAt(null);
    setTypingIndicatorText(null);
    setIsChatOpen(true);
    markChatAsRead(req.id);
  };

  // ATERRIZAJE INTELIGENTE POR ?requestId=<ID> (ÍTEM #20 FASE 2 — UNA SOLA VEZ)
  useEffect(() => {
    if (!paramRequestId || loadingRequests || requests.length === 0) return;

    const targetId = String(paramRequestId);
    if (handledParamRequestIdRef.current === targetId) return;

    const found = requests.find((r) => String(r.id) === targetId);
    if (!found) return;

    handledParamRequestIdRef.current = targetId;

    const s = String(found.status || "")
      .toLowerCase()
      .trim();
    const isHistory =
      s === "completed" || s === "rejected" || s === "dismissed";

    setActiveTab(isHistory ? "history" : "requests");
    setHighlightedRequestId(targetId);

    setTimeout(() => {
      const targetY = cardPositionsRef.current[targetId];
      if (typeof targetY === "number" && mainScrollRef.current) {
        mainScrollRef.current.scrollTo({
          y: Math.max(0, targetY - 24),
          animated: true,
        });
      }
    }, 400);
  }, [paramRequestId, loadingRequests, requests]);

  // APERTURA DIRECTA DE CHAT DESDE CORREO POR ?openChat=<requestId> (ÍTEM #35 FASE 3)
  useEffect(() => {
    if (!paramOpenChat || loadingRequests || requests.length === 0) return;

    const targetId = String(paramOpenChat);
    if (handledOpenChatIdRef.current === targetId) return;

    const found = requests.find((r) => String(r.id) === targetId);
    if (!found) return;

    handledOpenChatIdRef.current = targetId;

    const s = String(found.status || "")
      .toLowerCase()
      .trim();
    const isHistory =
      s === "completed" || s === "rejected" || s === "dismissed";
    const parentInfo = found.parent_profiles || {};
    const parentDisplayName = parentInfo.parent_name || "Familia";

    setActiveTab(isHistory ? "history" : "requests");
    setHighlightedRequestId(targetId);
    openChatForRequest(found, parentDisplayName, parentInfo);
  }, [paramOpenChat, loadingRequests, requests]);

  useEffect(() => {
    let reqSubscription: any = null;
    let notifSubscription: any = null;
    let bgMsgSubscription: any = null;
    let supportThreadSub: any = null;
    let profileSubscription: any = null;

    const initDataAndRealtime = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        const normalizedSupport = String(paramSupportChat || "").toLowerCase();
        if (normalizedSupport === "1" || normalizedSupport === "true") {
          router.replace("/?supportChat=1" as any);
          return;
        }
        if (paramOpenChat) {
          router.replace(
            `/?openChat=${encodeURIComponent(String(paramOpenChat))}` as any,
          );
          return;
        }
        if (paramRequestId) {
          router.replace(
            `/?requestId=${encodeURIComponent(String(paramRequestId))}` as any,
          );
          return;
        }
      } else {
        currentUserIdRef.current = user.id;
        setCurrentUserId(user.id);
        if (user.email) setCurrentUserEmail(user.email);
      }

      await Promise.all([
        loadAppPaymentSettings(),
        fetchRequests(),
        loadProfile(),
        loadNotifications(),
        fetchSupportSummary(),
        loadPayoutAccount(user?.id),
      ]);

      if (user) {
        supabase.removeChannel(
          supabase.channel("babysitter_realtime_requests"),
        );
        supabase.removeChannel(supabase.channel("babysitter_realtime_notifs"));
        supabase.removeChannel(supabase.channel("babysitter_realtime_bg_msgs"));
        supabase.removeChannel(
          supabase.channel("babysitter_realtime_support_thread"),
        );
        supabase.removeChannel(supabase.channel("babysitter_realtime_profile"));

        reqSubscription = supabase
          .channel("babysitter_realtime_requests")
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "job_requests",
              filter: "babysitter_id=eq." + user.id,
            },
            () => {
              fetchRequests();
            },
          )
          .subscribe();

        notifSubscription = supabase
          .channel("babysitter_realtime_notifs")
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "notifications",
              filter: "user_id=eq." + user.id,
            },
            () => {
              loadNotifications();
            },
          )
          .subscribe();

        // ESCUCHA EN VIVO DE CAMBIOS DE VERIFICACIÓN Y FOTO (#30 FASE 2 + #36)
        profileSubscription = supabase
          .channel("babysitter_realtime_profile")
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "babysitter_profiles",
              filter: "id=eq." + user.id,
            },
            (payload) => {
              const updated: any = payload.new;
              if (!updated) return;
              setVerificationStatus(
                normalizeVerificationStatus(updated.verification_status),
              );
              setIsActiveProfile(updated.is_active !== false);
              setReviewFeedback(updated.review_feedback || null);
              setNeedsRecheck(Boolean(updated.needs_recheck));
              if ("avatar_path" in updated) {
                setAvatarPath(updated.avatar_path || null);
              }
            },
          )
          .subscribe();

        supportThreadSub = supabase
          .channel("babysitter_realtime_support_thread")
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "support_threads",
              filter: "user_id=eq." + user.id,
            },
            () => {
              if (!isSupportChatOpenRef.current) {
                fetchSupportSummary();
              }
            },
          )
          .subscribe();

        bgMsgSubscription = supabase
          .channel("babysitter_realtime_bg_msgs")
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "messages",
            },
            (payload) => {
              const incoming: any = payload.new;

              if (incoming?.support_thread_id) {
                if (!isSupportChatOpenRef.current) {
                  fetchSupportSummary();
                }
                return;
              }

              const rId = incoming?.request_id
                ? String(incoming.request_id)
                : "";
              if (!rId || !activeRequestIdsRef.current.includes(rId)) return;

              const isSupport = Boolean(
                incoming?.content?.startsWith("[Soporte"),
              );
              const isFromMe =
                incoming?.sender_id === currentUserIdRef.current && !isSupport;
              if (isFromMe) return;

              if (isChatOpenRef.current && activeRequestIdRef.current === rId) {
                markChatAsRead(rId);
                return;
              }

              setUnreadMap((prev) => {
                const curr = prev[rId] || { count: 0, hasSupport: false };
                return {
                  ...prev,
                  [rId]: {
                    count: curr.count + 1,
                    hasSupport: curr.hasSupport || isSupport,
                  },
                };
              });
            },
          )
          .subscribe();
      }
    };

    initDataAndRealtime();

    return () => {
      if (reqSubscription) supabase.removeChannel(reqSubscription);
      if (notifSubscription) supabase.removeChannel(notifSubscription);
      if (bgMsgSubscription) supabase.removeChannel(bgMsgSubscription);
      if (supportThreadSub) supabase.removeChannel(supportThreadSub);
      if (profileSubscription) supabase.removeChannel(profileSubscription);
    };
  }, []);

  // MOTOR CHAT REALTIME 2.0 + RECIBOS ✓✓ + BROADCAST "ESCRIBIENDO..." + POLLING 4S
  useEffect(() => {
    let chatSub: any = null;
    let receiptSub: any = null;
    let typingSub: any = null;
    let pollInterval: any = null;

    if (isChatOpen && activeRequestId) {
      loadMessages(activeRequestId);
      loadCounterpartReadReceipt(activeRequestId);
      markChatAsRead(activeRequestId);

      const channelName = "sitter_chat_" + activeRequestId;
      const receiptChannelName = "sitter_receipts_" + activeRequestId;
      const typingChannelName = "chat_room_typing_" + activeRequestId;

      supabase.removeChannel(supabase.channel(channelName));
      supabase.removeChannel(supabase.channel(receiptChannelName));
      supabase.removeChannel(supabase.channel(typingChannelName));

      chatSub = supabase
        .channel(channelName)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",
            filter: "request_id=eq." + activeRequestId,
          },
          (payload) => {
            const incoming = payload.new;
            setMessages((prev) => {
              const exists = prev.some(
                (m) =>
                  m.id === incoming.id ||
                  (m._optimistic &&
                    m.sender_id === incoming.sender_id &&
                    m.content === incoming.content),
              );
              if (exists) {
                return prev.map((m) =>
                  m._optimistic &&
                  m.sender_id === incoming.sender_id &&
                  m.content === incoming.content
                    ? incoming
                    : m,
                );
              }
              return [...prev, incoming];
            });
            markChatAsRead(activeRequestId);
          },
        )
        .subscribe();

      receiptSub = supabase
        .channel(receiptChannelName)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "chat_read_receipts",
            filter: "request_id=eq." + activeRequestId,
          },
          (payload) => {
            const row: any = payload.new;
            if (row?.reader_role === "parent" && row?.last_read_at) {
              setCounterpartLastReadAt(row.last_read_at);
            }
          },
        )
        .subscribe();

      typingSub = supabase
        .channel(typingChannelName, {
          config: { broadcast: { self: false } },
        })
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (!payload || payload.role === "babysitter") return;

          if (typingClearTimerRef.current) {
            clearTimeout(typingClearTimerRef.current);
          }

          if (!payload.isTyping) {
            setTypingIndicatorText(null);
            return;
          }

          const label =
            payload.role === "admin"
              ? "Soporte MiBabysitter está escribiendo..."
              : `${activeChatParent?.parent_name || payload.name || "La familia"} está escribiendo...`;
          setTypingIndicatorText(label);

          typingClearTimerRef.current = setTimeout(() => {
            setTypingIndicatorText(null);
          }, 3200);
        })
        .subscribe();

      typingChannelRef.current = typingSub;

      pollInterval = setInterval(() => {
        loadMessages(activeRequestId, true);
        loadCounterpartReadReceipt(activeRequestId);
      }, 4000);
    }

    return () => {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      if (typingClearTimerRef.current)
        clearTimeout(typingClearTimerRef.current);
      if (typingChannelRef.current) {
        emitTypingEvent(false);
        typingChannelRef.current = null;
      }
      setTypingIndicatorText(null);
      if (chatSub) supabase.removeChannel(chatSub);
      if (receiptSub) supabase.removeChannel(receiptSub);
      if (typingSub) supabase.removeChannel(typingSub);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [isChatOpen, activeRequestId]);

  const loadMessages = async (reqId: string, silent = false) => {
    try {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("request_id", reqId)
        .order("created_at", { ascending: true });
      if (!error && data) {
        setMessages((prev) => {
          if (silent && prev.length === data.length) {
            const lastPrev = prev[prev.length - 1];
            const lastNew = data[data.length - 1];
            if (lastPrev?.id === lastNew?.id && !lastPrev?._optimistic) {
              return prev;
            }
          }
          return data;
        });
      }
    } catch (err) {
      console.error(err);
    }
  };

  const sendMessage = async () => {
    const textToSend = newMessage.trim();
    if (!textToSend || !activeRequestId || !activeChatParent || sendingMessage)
      return;

    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    emitTypingEvent(false);

    setSendingMessage(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const tempId = "temp_" + Date.now();
      const optimisticMsg = {
        id: tempId,
        request_id: activeRequestId,
        sender_id: user.id,
        receiver_id: activeChatParent.id,
        content: textToSend,
        created_at: new Date().toISOString(),
        _optimistic: true,
      };
      setMessages((prev) => [...prev, optimisticMsg]);
      setNewMessage("");

      const { data: insertedRows, error } = await supabase
        .from("messages")
        .insert([
          {
            request_id: activeRequestId,
            sender_id: user.id,
            receiver_id: activeChatParent.id,
            content: textToSend,
          },
        ])
        .select();

      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setNewMessage(textToSend);
        throw error;
      }

      if (insertedRows && insertedRows[0]) {
        const realMsg = insertedRows[0];
        setMessages((prev) => {
          const alreadyAddedByRealtime = prev.some((m) => m.id === realMsg.id);
          if (alreadyAddedByRealtime) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? realMsg : m));
        });
      }

      markChatAsRead(activeRequestId);

      await sendNotificationToParent(
        activeChatParent.id,
        "💬 Nuevo Mensaje",
        "La niñera te ha respondido en el chat de la app.",
      );
    } catch (err: any) {
      showAlert("Error al enviar", err.message);
    } finally {
      setSendingMessage(false);
    }
  };

  const sendNotificationToParent = async (
    parentId: string,
    title: string,
    message: string,
  ) => {
    if (!parentId) return;
    try {
      await supabase
        .from("notifications")
        .insert([{ user_id: parentId, title: title, message: message }]);
    } catch (err) {
      console.error("Error al enviar notificación al padre", err);
    }
  };

  const loadNotifications = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (!error && data) setNotifications(data);
    } catch (err) {
      console.error(err);
    }
  };

  const markNotificationAsRead = async (id: string) => {
    try {
      await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      );
    } catch (err) {
      console.error(err);
    }
  };

  const markAllNotificationsAsRead = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id)
        .eq("is_read", false);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (err) {
      console.error(err);
    }
  };

  const fetchRequests = async () => {
    setLoadingRequests(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      currentUserIdRef.current = user.id;
      setCurrentUserId(user.id);

      const { data: reqs, error: reqError } = await supabase
        .from("job_requests")
        .select("*")
        .eq("babysitter_id", user.id)
        .order("created_at", { ascending: false });
      if (reqError) throw reqError;
      if (!reqs || reqs.length === 0) {
        activeRequestIdsRef.current = [];
        setUnreadMap({});
        setRequests([]);
        setLoadingRequests(false);
        return;
      }

      const parentIds = Array.from(
        new Set(reqs.map((r) => r.parent_id).filter(Boolean)),
      );
      let profilesMap: { [key: string]: any } = {};
      let nameMap: { [key: string]: string } = {};

      if (parentIds.length > 0) {
        const { data: profiles, error: profError } = await supabase
          .from("parent_profiles")
          .select("*")
          .in("id", parentIds);

        if (!profError && profiles) {
          profiles.forEach((p) => {
            profilesMap[p.id] = p;
          });
        }

        const { data: masterProfiles, error: masterErr } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", parentIds);

        if (!masterErr && masterProfiles) {
          masterProfiles.forEach((mp) => {
            if (mp.full_name) nameMap[mp.id] = mp.full_name;
          });
        }
      }

      const combined = reqs.map((r) => ({
        ...r,
        parent_profiles: {
          ...(profilesMap[r.parent_id] || {}),
          parent_name: nameMap[r.parent_id] || "Familia",
        },
      }));

      const activeIds = combined
        .filter((r) => {
          const s = String(r.status || "")
            .toLowerCase()
            .trim();
          return s !== "completed" && s !== "rejected" && s !== "dismissed";
        })
        .map((r) => String(r.id));

      activeRequestIdsRef.current = activeIds;
      setRequests(combined);
      loadUnreadStats(activeIds, user.id);
    } catch (error: any) {
      console.error("Error al obtener solicitudes:", error.message);
    } finally {
      setLoadingRequests(false);
    }
  };

  const handleUpdateStatus = async (
    requestId: string,
    parentId: string,
    newStatus: "accepted" | "rejected" | "completed",
  ) => {
    setUpdatingId(requestId);
    try {
      const targetReq = requests.find((r) => r.id === requestId);
      const isPilot =
        normalizePaymentMode(targetReq?.payment_mode) === "pilot_free" ||
        String(targetReq?.payment_status || "").toLowerCase() ===
          "not_required";

      if (newStatus === "accepted") {
        const win = targetReq ? resolveJobWindowDates(targetReq) : null;
        if (win && currentUserIdRef.current) {
          const { data: hasOverlap, error: overlapErr } = await supabase.rpc(
            "check_babysitter_schedule_overlap",
            {
              p_babysitter_id: currentUserIdRef.current,
              p_start: win.start.toISOString(),
              p_end: win.end.toISOString(),
              p_exclude_request_id: requestId,
            },
          );
          if (!overlapErr && hasOverlap === true) {
            showAlert(
              "Horario superpuesto",
              "Ya tienes otro turno aceptado que se cruza con este horario. No es posible aceptar dos turnos simultáneos.",
            );
            setUpdatingId(null);
            return;
          }
        }
      }

      // En #17 Fase 2A: nunca se fuerza 'held' al aceptar; Postgres asigna 'not_required' (pilot_free) o 'unpaid' + monto único + SLA
      const updateData: any = { status: newStatus };
      if (newStatus === "accepted") {
        updateData.payment_status = isPilot ? "not_required" : "unpaid";
      } else if (newStatus === "completed") {
        updateData.payment_status = isPilot
          ? "not_required"
          : "ready_for_payout";
        updateData.completed_by_role = "babysitter";
      } else if (newStatus === "rejected") {
        if (targetReq?.payment_status === "held") {
          updateData.payment_status = "refunded";
        }
        updateData.cancelled_by_role = "babysitter";
      }

      const { data: updatedRow, error } = await supabase
        .from("job_requests")
        .update(updateData)
        .eq("id", requestId)
        .select(
          "id, status, payment_status, payment_mode, commission_rate, platform_fee, babysitter_payout, transfer_discount_clp, payable_amount_clp, payment_expires_at, parent_marked_paid_at, parent_payment_note, scheduled_start_at, scheduled_end_at, completed_at, completed_by_role, payout_reference, paid_out_at",
        )
        .maybeSingle();

      if (error) throw error;

      const resolvedPaymentStatus =
        updatedRow?.payment_status ||
        updateData.payment_status ||
        targetReq?.payment_status;
      const resolvedIsPilot =
        normalizePaymentMode(
          updatedRow?.payment_mode || targetReq?.payment_mode,
        ) === "pilot_free" || resolvedPaymentStatus === "not_required";

      setRequests((prev) =>
        prev.map((req) =>
          req.id === requestId
            ? {
                ...req,
                status: updatedRow?.status || newStatus,
                payment_status: resolvedPaymentStatus,
                payment_mode: updatedRow?.payment_mode ?? req.payment_mode,
                commission_rate:
                  updatedRow?.commission_rate ?? req.commission_rate,
                platform_fee: updatedRow?.platform_fee ?? req.platform_fee,
                babysitter_payout:
                  updatedRow?.babysitter_payout ?? req.babysitter_payout,
                transfer_discount_clp:
                  updatedRow?.transfer_discount_clp ??
                  req.transfer_discount_clp,
                payable_amount_clp:
                  updatedRow?.payable_amount_clp ?? req.payable_amount_clp,
                payment_expires_at:
                  updatedRow?.payment_expires_at ?? req.payment_expires_at,
                parent_marked_paid_at:
                  updatedRow?.parent_marked_paid_at ??
                  req.parent_marked_paid_at,
                parent_payment_note:
                  updatedRow?.parent_payment_note ?? req.parent_payment_note,
                scheduled_start_at:
                  updatedRow?.scheduled_start_at ?? req.scheduled_start_at,
                scheduled_end_at:
                  updatedRow?.scheduled_end_at ?? req.scheduled_end_at,
                completed_at:
                  updatedRow?.completed_at ??
                  (newStatus === "completed"
                    ? new Date().toISOString()
                    : req.completed_at),
                completed_by_role:
                  updatedRow?.completed_by_role ??
                  (newStatus === "completed"
                    ? "babysitter"
                    : req.completed_by_role),
                payout_reference:
                  updatedRow?.payout_reference ?? req.payout_reference,
                paid_out_at: updatedRow?.paid_out_at ?? req.paid_out_at,
              }
            : req,
        ),
      );

      if (newStatus === "completed") {
        setConfirmCompleteTarget(null);
        showAlert(
          "¡Trabajo completado!",
          resolvedIsPilot
            ? "El turno en Piloto Directo (0% comisión) ha finalizado y se movió a tu Historial."
            : payoutAccount
              ? "El servicio ha finalizado, tu ganancia pasó a liquidación (24–48h hábiles) y el turno se movió a tu Historial."
              : "El servicio ha finalizado. Recuerda ingresar tus datos bancarios en el banner o en 'Mi Perfil' para transferirte en 24–48h hábiles.",
        );
        await sendNotificationToParent(
          parentId,
          "Servicio Finalizado ✅",
          "La niñera ha marcado el trabajo como completado. ¡No olvides calificarla!",
        );
      } else if (newStatus === "accepted") {
        await sendNotificationToParent(
          parentId,
          "Solicitud Aceptada 🎉",
          resolvedIsPilot
            ? "¡La niñera aceptó tu solicitud! Ya están desbloqueados su foto verificada, WhatsApp y chat."
            : "¡La niñera aceptó tu solicitud! Entra a tu panel para completar tu Pago Protegido y desbloquear su foto verificada y WhatsApp.",
        );
      } else if (newStatus === "rejected") {
        setConfirmCancelTarget(null);
        await sendNotificationToParent(
          parentId,
          "Solicitud Cancelada",
          "La niñera ha cancelado o rechazado la solicitud.",
        );
      }
    } catch (error: any) {
      setConfirmCompleteTarget(null);
      setConfirmCancelTarget(null);
      showAlert(
        newStatus === "completed"
          ? "No se puede finalizar todavía"
          : "Error al actualizar estado",
        error.message,
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenWhatsApp = (parentPhone: string) => {
    const cleanPhone = String(parentPhone || "").replace(/[^0-9]/g, "");
    if (!cleanPhone) {
      showAlert(
        "Sin teléfono",
        "Este padre no ha registrado un número de teléfono válido.",
      );
      return;
    }
    const textMsg =
      "¡Hola! Soy " +
      firstName +
      ", acepté tu solicitud en MiBabysitter y me gustaría coordinar los detalles.";
    const msg = encodeURIComponent(textMsg);
    Linking.openURL(
      "https://api.whatsapp.com/send?phone=" + cleanPhone + "&text=" + msg,
    );
  };

  const handleAddToCalendar = (
    title: string,
    jobDate: string,
    jobTime: string,
    address: string,
  ) => {
    const text = encodeURIComponent(title);
    const datesParam = buildGoogleCalendarDates(jobDate, jobTime);
    const details = encodeURIComponent(
      "Cita agendada: " +
        (jobDate || "No especificado") +
        "\nHorario: " +
        (jobTime || "No especificado"),
    );
    const location = encodeURIComponent(address || "");
    Linking.openURL(
      "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" +
        text +
        datesParam +
        "&ctz=America%2FSantiago&details=" +
        details +
        "&location=" +
        location,
    );
  };

  const loadProfile = async () => {
    setLoadingProfile(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setLoadingProfile(false);
      return;
    }

    const { data } = await supabase
      .from("babysitter_profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle();
    if (data) {
      setFirstName(data.first_name || "");
      setLastName(data.last_name || "");
      setPhone(data.phone || "");
      setQuickPhoneInput(data.phone || "");
      setBio(data.bio || "");
      if (data.hourly_rate)
        setHourlyRate(formatCurrencyInput(data.hourly_rate.toString()));
      setExperience(
        data.experience_years !== null && data.experience_years !== undefined
          ? String(data.experience_years)
          : "",
      );
      if (data.location_zone) {
        const zones = Array.isArray(data.location_zone)
          ? data.location_zone.map((z: string) => z.trim()).filter(Boolean)
          : data.location_zone
              .split(",")
              .map((z: string) => z.trim())
              .filter(Boolean);
        setSelectedZones(zones);
      }
      if (data.available_days) setAvailableDays(data.available_days);
      if (data.available_shifts) setAvailableShifts(data.available_shifts);

      setVerificationStatus(
        normalizeVerificationStatus(data.verification_status),
      );
      setIsActiveProfile(data.is_active !== false);
      setReviewFeedback(data.review_feedback || null);
      setNeedsRecheck(Boolean(data.needs_recheck));
      setAvatarPath(data.avatar_path || null);
    }
    setLoadingProfile(false);
  };

  const handleToggleActiveProfile = async () => {
    if (verificationStatus !== "approved" || togglingActive) return;

    const nextActive = !isActiveProfile;
    setTogglingActive(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase
        .from("babysitter_profiles")
        .update({ is_active: nextActive, updated_at: new Date() })
        .eq("id", session.user.id);

      if (error) throw error;

      setIsActiveProfile(nextActive);
      setActiveStatusFeedback(
        nextActive
          ? "Perfil reactivado: vuelves a aparecer visible para las familias."
          : "Perfil en pausa: oculto temporalmente sin perder tu verificación.",
      );
      if (statusFeedbackTimerRef.current) {
        clearTimeout(statusFeedbackTimerRef.current);
      }
      statusFeedbackTimerRef.current = setTimeout(() => {
        setActiveStatusFeedback(null);
      }, 3500);
    } catch (err: any) {
      showAlert("Error", err?.message || "No se pudo actualizar tu estado.");
    } finally {
      setTogglingActive(false);
    }
  };

  const handleQuickSavePhone = async () => {
    const cleanDigits = quickPhoneInput.replace(/\D/g, "");
    if (cleanDigits.length < 8) {
      showAlert(
        "Teléfono inválido",
        "Por favor ingresa un número de WhatsApp válido (ej: +56 9 1234 5678).",
      );
      return;
    }

    setSavingQuickPhone(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const prevStatus = verificationStatus;
      const { data: savedRow, error } = await supabase
        .from("babysitter_profiles")
        .upsert({
          id: session.user.id,
          phone: quickPhoneInput.trim(),
          updated_at: new Date(),
        })
        .select(
          "verification_status, is_active, review_feedback, needs_recheck",
        )
        .maybeSingle();
      if (error) throw error;

      setPhone(quickPhoneInput.trim());

      if (savedRow) {
        const nextStatus = normalizeVerificationStatus(
          savedRow.verification_status,
        );
        setVerificationStatus(nextStatus);
        setIsActiveProfile(savedRow.is_active !== false);
        setReviewFeedback(savedRow.review_feedback || null);
        setNeedsRecheck(Boolean(savedRow.needs_recheck));

        if (
          nextStatus === "pending_review" &&
          prevStatus !== "pending_review"
        ) {
          await notifyOperationsPendingReview(session.user.id);
          showAlert(
            "¡Perfil enviado a revisión!",
            "Tu teléfono quedó guardado y tu perfil ya pasó a revisión del equipo (24–48h hábiles).",
          );
          return;
        }
      }

      showAlert(
        "¡Teléfono guardado!",
        "Tu número de WhatsApp quedó registrado para tus turnos y alertas.",
      );
    } catch (err: any) {
      showAlert("Error al guardar teléfono", err.message);
    } finally {
      setSavingQuickPhone(false);
    }
  };

  const saveProfile = async () => {
    if (
      !firstName.trim() ||
      !lastName.trim() ||
      !bio.trim() ||
      !hourlyRate.trim() ||
      experience.trim() === ""
    ) {
      showAlert("Error", "Por favor completa todos los campos de texto.");
      return;
    }
    const numericExperience = Number(experience.replace(/[^\d]/g, ""));
    if (isNaN(numericExperience) || numericExperience < 0) {
      showAlert(
        "Experiencia inválida",
        "Ingresa un número válido de años de experiencia (0 o más).",
      );
      return;
    }
    const cleanPhoneDigits = (phone || "").replace(/\D/g, "");
    if (cleanPhoneDigits.length < 8) {
      showAlert(
        "Teléfono requerido",
        "Por favor ingresa tu número de teléfono (WhatsApp) para poder coordinar tus turnos.",
      );
      return;
    }
    const bioCheck = validateBioNoContactInfo(bio);
    if (!bioCheck.isValid) {
      showAlert(
        "Revisa tu biografía",
        bioCheck.reason ||
          "Evita incluir teléfonos, correos ni redes sociales en tu biografía.",
      );
      return;
    }
    if (
      selectedZones.length === 0 ||
      availableDays.length === 0 ||
      availableShifts.length === 0
    ) {
      showAlert(
        "Error",
        "Debes seleccionar al menos una Comuna, un Día y un Horario.",
      );
      return;
    }
    const numericRate = Number(hourlyRate.replace(/\D/g, ""));
    if (numericRate < 10000) {
      showAlert(
        "Tarifa muy baja",
        "La tarifa mínima por hora debe ser de al menos $10.000 CLP.",
      );
      return;
    }

    setSavingProfile(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setSavingProfile(false);
      return;
    }

    const prevStatus = verificationStatus;
    const updates = {
      id: session.user.id,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      phone: phone.trim(),
      bio: bio.trim(),
      hourly_rate: numericRate,
      experience_years: numericExperience,
      location_zone: selectedZones.join(", "),
      available_days: availableDays,
      available_shifts: availableShifts,
      updated_at: new Date(),
    };

    const { data: savedRow, error } = await supabase
      .from("babysitter_profiles")
      .upsert(updates)
      .select("verification_status, is_active, review_feedback, needs_recheck")
      .maybeSingle();
    setSavingProfile(false);

    if (error) {
      console.error("Error al guardar:", error.message);
      showAlert(
        "Error",
        "Hubo un problema al guardar tu perfil. Revisa la consola.",
      );
      return;
    }

    if (savedRow) {
      const nextStatus = normalizeVerificationStatus(
        savedRow.verification_status,
      );
      setVerificationStatus(nextStatus);
      setIsActiveProfile(savedRow.is_active !== false);
      setReviewFeedback(savedRow.review_feedback || null);
      setNeedsRecheck(Boolean(savedRow.needs_recheck));

      if (nextStatus === "pending_review" && prevStatus !== "pending_review") {
        notifyOperationsPendingReview(session.user.id);
        showAlert(
          "¡Perfil enviado a revisión!",
          "Nuestro equipo revisará tus datos en las próximas 24 a 48 horas hábiles y te avisaremos por correo apenas quede verificado.",
        );
      }
    }

    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const toggleZone = (zone: string) => {
    setSelectedZones((prev) =>
      prev.includes(zone) ? prev.filter((z) => z !== zone) : [...prev, zone],
    );
  };
  const toggleDay = (day: string) => {
    setAvailableDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  };
  const toggleShift = (shift: string) => {
    setAvailableShifts((prev) =>
      prev.includes(shift) ? prev.filter((s) => s !== shift) : [...prev, shift],
    );
  };

  const handleToggleAllZones = () => {
    const allSelected = AVAILABLE_ZONES.every((z) => selectedZones.includes(z));
    setSelectedZones(allSelected ? [] : [...AVAILABLE_ZONES]);
  };

  const handleToggleAllDays = () => {
    const allSelected = DAYS.every((d) => availableDays.includes(d));
    setAvailableDays(allSelected ? [] : [...DAYS]);
  };

  const handleToggleAllShifts = () => {
    const allSelected = SHIFTS.every((s) => availableShifts.includes(s));
    setAvailableShifts(allSelected ? [] : [...SHIFTS]);
  };

  const handleSignOut = async () => {
    setLoadingAuth(true);
    const { error } = await supabase.auth.signOut();
    setLoadingAuth(false);
    if (!error) router.replace("/");
  };

  const activeLabels = getCommissionLabels(activeCommissionRate);
  const previewHourlyRateNum = Number(hourlyRate.replace(/\D/g, "")) || 0;
  const previewHourlySplit = calculateCommissionSplit(
    previewHourlyRateNum,
    activeCommissionRate,
  );

  const activeRequests = requests.filter((req) => {
    const s = String(req.status || "")
      .toLowerCase()
      .trim();
    return s !== "completed" && s !== "rejected" && s !== "dismissed";
  });
  const historyRequests = requests.filter((req) => {
    const s = String(req.status || "")
      .toLowerCase()
      .trim();
    return s === "completed" || s === "rejected" || s === "dismissed";
  });
  const unreadNotificationsCount = notifications.filter(
    (n) => !n.is_read,
  ).length;
  const hasValidPhone = (phone || "").replace(/\D/g, "").length >= 8;

  // Bloqueo preventivo de reemplazo de foto si hay turno confirmado en curso o <24h (#36)
  const hasImminentConfirmedShift = activeRequests.some((r) => {
    if (!isAvatarUnlockedForJob(r.status, r.payment_status)) return false;
    const win = resolveJobWindowDates(r);
    if (!win) return false;
    return (
      win.end.getTime() > nowMs &&
      win.start.getTime() <= nowMs + 24 * 60 * 60 * 1000
    );
  });

  // Invitación suave para perfiles ya aprobados sin foto (backfill sin despublicar)
  const showBackfillPhotoBanner =
    !loadingProfile &&
    verificationStatus === "approved" &&
    !avatarPath &&
    activeTab !== "profile";

  // ONBOARDING BANCARIO JUST-IN-TIME (#17 FASE 1 + 2A: oculto si solo hay turnos pilot_free)
  const hasPaidModeShift = requests.some((r) => {
    const s = String(r.status || "")
      .toLowerCase()
      .trim();
    const isPilot =
      normalizePaymentMode(r.payment_mode) === "pilot_free" ||
      String(r.payment_status || "").toLowerCase() === "not_required";
    return (s === "accepted" || s === "completed") && !isPilot;
  });
  const readyForPayoutTotal = requests
    .filter(
      (r) =>
        String(r.status || "")
          .toLowerCase()
          .trim() === "completed" && r.payment_status === "ready_for_payout",
    )
    .reduce((sum, r) => {
      const fin = resolveRequestFinancials(r, activeCommissionRate);
      return sum + fin.payout;
    }, 0);
  const showBankJitBanner =
    !loadingPayoutAccount &&
    !payoutAccount &&
    (hasPaidModeShift || readyForPayoutTotal > 0) &&
    activeTab !== "profile";

  const allZonesSelected = AVAILABLE_ZONES.every((z) =>
    selectedZones.includes(z),
  );
  const allDaysSelected = DAYS.every((d) => availableDays.includes(d));
  const allShiftsSelected = SHIFTS.every((s) => availableShifts.includes(s));

  const saveProfileCtaLabel =
    verificationStatus === "changes_requested"
      ? "Guardar y reenviar a revisión"
      : verificationStatus === "incomplete"
        ? "Guardar y enviar a revisión"
        : "Guardar perfil y disponibilidad";

  const getPaymentStatusBadge = (
    paymentStatus?: string,
    paymentMode?: string,
    parentMarkedPaidAt?: string | null,
  ) => {
    if (
      paymentStatus === "not_required" ||
      normalizePaymentMode(paymentMode) === "pilot_free"
    ) {
      return {
        label: "Piloto Directo · 0% comisión (pago directo)",
        isProtected: true,
        ...BADGE_TONES.verified,
      };
    }

    switch (paymentStatus) {
      case "held":
        return {
          label: "Pago Asegurado · Listo para el turno",
          isProtected: true,
          ...BADGE_TONES.verified,
        };
      case "ready_for_payout":
        return {
          label: "En proceso de transferencia (24–48h hábiles)",
          isProtected: false,
          ...BADGE_TONES.overnight,
        };
      case "paid_out":
        return {
          label: "Pago transferido",
          isProtected: true,
          ...BADGE_TONES.verified,
        };
      case "refund_pending":
        return {
          label: "Reembolso en proceso",
          isProtected: false,
          ...BADGE_TONES.warning,
        };
      case "refunded":
        return {
          label: "Reembolsado a la familia",
          isProtected: false,
          ...BADGE_TONES.neutral,
        };
      case "expired":
        return {
          label: "Plazo de pago expirado",
          isProtected: false,
          ...BADGE_TONES.neutral,
        };
      default:
        return parentMarkedPaidAt
          ? {
              label: "Familia avisó pago · Validando abono",
              isProtected: false,
              ...BADGE_TONES.overnight,
            }
          : {
              label: "Esperando pago de la familia",
              isProtected: false,
              ...BADGE_TONES.warning,
            };
    }
  };

  return (
    <View style={styles.mainWrapper}>
      <ScrollView
        ref={mainScrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.container}
        stickyHeaderIndices={[1]}
        keyboardShouldPersistTaps="handled"
      >
        {/* CABECERA EDITORIAL RUTA C */}
        <View style={styles.headerContainer}>
          <BrandLogo
            variant="horizontal"
            size={28}
            subtitle="Panel de Niñeras"
          />

          <View style={styles.headerActionsRow}>
            <TouchableOpacity
              style={[
                styles.supportHeaderBtn,
                supportUnreadCount > 0 && styles.supportHeaderBtnActive,
              ]}
              onPress={() => setIsSupportChatOpen(true)}
              activeOpacity={0.82}
            >
              <ShieldCheck
                size={15}
                color={COLORS.brandPeachDark}
                strokeWidth={2}
              />
              <Text style={styles.supportHeaderBtnText}>Soporte</Text>
              {supportUnreadCount > 0 && (
                <View style={styles.supportHeaderBadge}>
                  <Text style={styles.supportHeaderBadgeText}>
                    {supportUnreadCount > 9 ? "9+" : supportUnreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconActionButton}
              onPress={() => setShowNotifications(true)}
              accessibilityLabel="Ver notificaciones"
              activeOpacity={0.8}
            >
              <Bell size={18} color={COLORS.textPrimary} strokeWidth={1.9} />
              {unreadNotificationsCount > 0 && (
                <View style={styles.badgeCount}>
                  <Text style={styles.badgeCountText}>
                    {unreadNotificationsCount > 9
                      ? "9+"
                      : unreadNotificationsCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconActionButton}
              onPress={handleSignOut}
              disabled={loadingAuth}
              accessibilityLabel="Cerrar sesión"
              activeOpacity={0.8}
            >
              {loadingAuth ? (
                <ActivityIndicator size="small" color={COLORS.brandIndigo} />
              ) : (
                <LogOut
                  size={17}
                  color={COLORS.textSecondary}
                  strokeWidth={1.9}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* TABS PEGAJOSAS */}
        <View style={styles.stickyTabsWrapper}>
          <View style={styles.tabContainer}>
            <TouchableOpacity
              style={[styles.tab, activeTab === "requests" && styles.activeTab]}
              onPress={() => setActiveTab("requests")}
              activeOpacity={0.85}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabText,
                  activeTab === "requests" && styles.activeTabText,
                ]}
              >
                Solicitudes
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tab, activeTab === "history" && styles.activeTab]}
              onPress={() => {
                setActiveTab("history");
                fetchRequests();
              }}
              activeOpacity={0.85}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabText,
                  activeTab === "history" && styles.activeTabText,
                ]}
              >
                Historial
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tab, activeTab === "profile" && styles.activeTab]}
              onPress={() => setActiveTab("profile")}
              activeOpacity={0.85}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabText,
                  activeTab === "profile" && styles.activeTabText,
                ]}
              >
                Mi Perfil
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ESTADO DE VERIFICACIÓN, STEPPER Y PAUSA VOLUNTARIA (#30 FASE 2) */}
        {!loadingProfile && (
          <BabysitterVerificationCard
            verificationStatus={verificationStatus}
            isActive={isActiveProfile}
            reviewFeedback={reviewFeedback}
            needsRecheck={needsRecheck}
            togglingActive={togglingActive}
            isProfileTab={activeTab === "profile"}
            statusFeedback={activeStatusFeedback}
            onGoToProfile={() => setActiveTab("profile")}
            onOpenSupport={() => setIsSupportChatOpen(true)}
            onToggleActive={handleToggleActiveProfile}
          />
        )}

        {/* INVITACIÓN SUAVE PARA SUBIR FOTO PRIVADA (PERFILES YA APROBADOS SIN FOTO — #36) */}
        {showBackfillPhotoBanner && (
          <View style={styles.photoBackfillBanner}>
            <View style={{ flex: 1 }}>
              <View style={styles.bannerHeaderRow}>
                <Camera
                  size={15}
                  color={COLORS.statusSuccess}
                  strokeWidth={2}
                />
                <Text style={styles.photoBackfillTitle}>
                  Agrega tu foto de perfil privada
                </Text>
              </View>
              <Text style={styles.photoBackfillSub}>
                Nunca es pública en búsquedas; solo la ve la familia con un
                turno confirmado contigo para reconocerte al llegar.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.photoBackfillBtn}
              onPress={() => setActiveTab("profile")}
              activeOpacity={0.85}
            >
              <Text style={styles.photoBackfillBtnText}>Subir</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* BANNERS DE ACTIVACIÓN JUST-IN-TIME */}
        {!loadingProfile && !hasValidPhone && (
          <View style={styles.phoneGateBanner}>
            <View style={styles.bannerHeaderRow}>
              <Phone size={15} color={COLORS.brandPeachDark} strokeWidth={2} />
              <Text style={styles.phoneGateTitle}>
                Registra tu WhatsApp para operar
              </Text>
            </View>
            <Text style={styles.phoneGateSub}>
              Necesitamos tu número para coordinar turnos confirmados con las
              familias y enviarte avisos urgentes.
            </Text>
            <View style={styles.phoneGateRow}>
              <TextInput
                style={styles.phoneGateInput}
                placeholder="+56 9 1234 5678"
                placeholderTextColor={COLORS.textMuted}
                value={quickPhoneInput}
                onChangeText={setQuickPhoneInput}
                keyboardType="phone-pad"
              />
              <TouchableOpacity
                style={styles.phoneGateBtn}
                onPress={handleQuickSavePhone}
                disabled={savingQuickPhone}
                activeOpacity={0.85}
              >
                {savingQuickPhone ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <Text style={styles.phoneGateBtnText}>Guardar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {showBankJitBanner && (
          <View
            style={[
              styles.bankJitBanner,
              readyForPayoutTotal > 0 && styles.bankJitBannerUrgent,
            ]}
          >
            <View style={{ flex: 1 }}>
              <View style={styles.bannerHeaderRow}>
                {readyForPayoutTotal > 0 ? (
                  <Wallet
                    size={15}
                    color={COLORS.statusSuccess}
                    strokeWidth={2}
                  />
                ) : (
                  <Landmark
                    size={15}
                    color={COLORS.brandIndigo}
                    strokeWidth={2}
                  />
                )}
                <Text
                  style={[
                    styles.bankJitTitle,
                    readyForPayoutTotal > 0 && styles.bankJitTitleUrgent,
                  ]}
                >
                  {readyForPayoutTotal > 0
                    ? `Tienes ${formatCLP(readyForPayoutTotal)} listos para transferir`
                    : "Registra tu cuenta para recibir pagos"}
                </Text>
              </View>
              <Text style={styles.bankJitSub}>
                {readyForPayoutTotal > 0
                  ? "Ingresa tu cuenta bancaria (CuentaRUT, Vista o Corriente) para transferirte en 24–48h hábiles."
                  : `Tus ganancias líquidas (${activeLabels.payoutLabel}) se transfieren en 24–48h hábiles tras finalizar cada turno. Solo visible para ti y Administración.`}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.bankJitBtn}
              onPress={() => setShowBankModal(true)}
              activeOpacity={0.85}
            >
              <Text style={styles.bankJitBtnText}>Ingresar</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeTab === "requests" && (
          <View style={styles.contentArea}>
            {supportUnreadCount > 0 && (
              <TouchableOpacity
                style={styles.supportUnreadBanner}
                activeOpacity={0.85}
                onPress={() => setIsSupportChatOpen(true)}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.bannerHeaderRow}>
                    <ShieldCheck
                      size={15}
                      color={COLORS.brandPeachDark}
                      strokeWidth={2}
                    />
                    <Text style={styles.supportUnreadBannerTitle}>
                      {supportUnreadCount}{" "}
                      {supportUnreadCount === 1
                        ? "mensaje nuevo"
                        : "mensajes nuevos"}{" "}
                      de Soporte
                    </Text>
                  </View>
                  {supportLastPreview ? (
                    <Text
                      style={styles.supportUnreadBannerPreview}
                      numberOfLines={2}
                    >
                      “{supportLastPreview}”
                    </Text>
                  ) : null}
                </View>
                <View style={styles.supportUnreadBannerCta}>
                  <Text style={styles.supportUnreadBannerCtaText}>Abrir</Text>
                </View>
              </TouchableOpacity>
            )}

            {loadingRequests ? (
              <ActivityIndicator
                size="large"
                color={COLORS.brandIndigo}
                style={{ marginVertical: 32 }}
              />
            ) : activeRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>
                  No tienes solicitudes activas por ahora
                </Text>
                <Text style={styles.emptySub}>
                  {verificationStatus === "approved"
                    ? "Mantén actualizada tu disponibilidad en “Mi Perfil” para aparecer en las búsquedas de familias."
                    : "Una vez que tu perfil quede verificado por nuestro equipo, recibirás aquí las solicitudes de familias."}
                </Text>
              </View>
            ) : (
              <View style={styles.listContainer}>
                {activeRequests.map((req) => {
                  const isUpdatingThis = updatingId === req.id;
                  const isHighlighted = highlightedRequestId === String(req.id);
                  const isCopied = copiedAddressId === String(req.id);
                  const isApproxMapOpen = Boolean(
                    expandedApproxMapIds[String(req.id)],
                  );
                  const unreadInfo = unreadMap[String(req.id)] || {
                    count: 0,
                    hasSupport: false,
                  };
                  const statusNormalized = String(req.status || "")
                    .toLowerCase()
                    .trim();
                  const parentInfo = req.parent_profiles || {};
                  const parentDisplayName = parentInfo.parent_name || "Familia";
                  const isAccepted = statusNormalized === "accepted";

                  const phaseInfo = getJobPhaseInfo(req, "babysitter", nowMs);

                  const exactLocationUnlocked = isLocationUnlocked(
                    req.status,
                    req.payment_status,
                    req.payment_mode,
                  );
                  const approximateZone = extractApproximateZone(
                    parentInfo.address,
                    parentInfo.commune ||
                      req.location_zone ||
                      parentInfo.comuna,
                  );
                  const hasAddressOrCoords = Boolean(
                    hasValidCoords(parentInfo) ||
                    String(parentInfo.address || "").trim(),
                  );
                  const canShowApproxMap =
                    !exactLocationUnlocked && hasValidApproxCoords(parentInfo);

                  const reqHours = getHoursFromTimeRange(req.job_time);
                  const reqHoursLabel = formatDurationLabel(reqHours);
                  const reqIsOvernight = isOvernightTimeRange(req.job_time);
                  const myRate = Number(hourlyRate.replace(/\D/g, "")) || 10000;
                  const fallbackReqTotal = Math.round(reqHours * myRate);
                  const reqFin = resolveRequestFinancials(
                    req,
                    activeCommissionRate,
                    fallbackReqTotal,
                  );
                  const reqTotal = reqFin.total;
                  const reqFee = reqFin.fee;
                  const reqNet = reqFin.payout;
                  const isExpanded = Boolean(expandedBreakdownIds[req.id]);
                  const payBadge = getPaymentStatusBadge(
                    req.payment_status,
                    req.payment_mode,
                    req.parent_marked_paid_at,
                  );

                  const isAwaitingFamilyPayment =
                    isAccepted && !exactLocationUnlocked;

                  return (
                    <View
                      key={req.id}
                      onLayout={(e) => {
                        cardPositionsRef.current[String(req.id)] =
                          e.nativeEvent.layout.y;
                      }}
                      style={[
                        styles.card,
                        isHighlighted && styles.cardHighlighted,
                      ]}
                    >
                      {isHighlighted && (
                        <View style={styles.highlightBanner}>
                          <Text style={styles.highlightBannerText}>
                            Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <X
                              size={15}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2.2}
                            />
                          </TouchableOpacity>
                        </View>
                      )}

                      <View style={styles.cardHeader}>
                        <View style={styles.familyAvatarSmall}>
                          <Text style={styles.familyAvatarSmallText}>
                            {getInitials(parentDisplayName)}
                          </Text>
                        </View>
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.requestId}>
                            Familia {parentDisplayName}
                          </Text>
                          <Text style={styles.parentNameSubtitle}>
                            {isAwaitingFamilyPayment
                              ? "Aceptado · Esperando pago de la familia"
                              : isAccepted
                                ? reqFin.isPilotFree
                                  ? "Turno confirmado · Piloto 0%"
                                  : "Turno confirmado · Pago Asegurado"
                                : "Nueva solicitud de cuidado"}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusPillBadge,
                            isAccepted && exactLocationUnlocked
                              ? styles.statusPillAccepted
                              : styles.statusPillPending,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isAccepted && exactLocationUnlocked
                                ? styles.statusPillTextAccepted
                                : styles.statusPillTextPending,
                            ]}
                          >
                            {isAwaitingFamilyPayment
                              ? "Por pagar"
                              : isAccepted
                                ? "Confirmada"
                                : "Pendiente"}
                          </Text>
                        </View>
                      </View>

                      {(req.job_date || req.job_time || parentInfo.address) && (
                        <View style={styles.jobDetailsBox}>
                          <View style={styles.detailLineRow}>
                            <Calendar
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.jobDetailsText}>
                              {req.job_date || "Fecha no especificada"}
                            </Text>
                          </View>
                          <View style={styles.detailLineRow}>
                            <Clock
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.jobDetailsText}>
                              {req.job_time || "Horario no especificado"} (
                              {reqHoursLabel})
                            </Text>
                          </View>
                          <View style={styles.detailLineRow}>
                            <MapPin
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.jobDetailsText}>
                              Comuna: {approximateZone}
                            </Text>
                          </View>

                          {reqIsOvernight && (
                            <View style={styles.overnightBadgeRow}>
                              <View style={styles.overnightBadge}>
                                <Moon
                                  size={11}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={2}
                                />
                                <Text style={styles.overnightBadgeText}>
                                  Turno Trasnoche (+1 día)
                                </Text>
                              </View>
                              {!isAccepted && (
                                <Text style={styles.overnightReturnHint}>
                                  Termina de madrugada; evalúa tu traslado de
                                  regreso antes de aceptar.
                                </Text>
                              )}
                            </View>
                          )}
                        </View>
                      )}

                      {!exactLocationUnlocked && (
                        <View style={styles.privacyLockBanner}>
                          <View style={styles.bannerHeaderRow}>
                            <Lock
                              size={13}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2}
                            />
                            <Text style={styles.privacyLockTitle}>
                              Dirección exacta y teléfono protegidos
                            </Text>
                          </View>
                          <Text style={styles.privacyLockDesc}>
                            Por seguridad de las familias, la dirección exacta y
                            el WhatsApp se desbloquean{" "}
                            {reqFin.isPilotFree
                              ? "apenas aceptes la solicitud."
                              : "al acreditarse el Pago Protegido de la familia."}
                          </Text>

                          {canShowApproxMap && (
                            <View style={styles.approxMapSection}>
                              <TouchableOpacity
                                style={styles.approxMapToggleBtn}
                                onPress={() => toggleApproxMap(String(req.id))}
                                activeOpacity={0.8}
                              >
                                <MapIcon
                                  size={14}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={2}
                                />
                                <Text style={styles.approxMapToggleText}>
                                  {isApproxMapOpen
                                    ? "Ocultar sector aproximado"
                                    : "Ver sector aproximado (~600 m)"}
                                </Text>
                                {isApproxMapOpen ? (
                                  <ChevronUp
                                    size={14}
                                    color={COLORS.brandIndigo}
                                    strokeWidth={2}
                                  />
                                ) : (
                                  <ChevronDown
                                    size={14}
                                    color={COLORS.brandIndigo}
                                    strokeWidth={2}
                                  />
                                )}
                              </TouchableOpacity>

                              {isApproxMapOpen && (
                                <ApproxLocationMap
                                  approxLat={Number(parentInfo.approx_lat)}
                                  approxLng={Number(parentInfo.approx_lng)}
                                  commune={approximateZone}
                                  radiusMeters={600}
                                />
                              )}
                            </View>
                          )}
                        </View>
                      )}

                      <TouchableOpacity
                        style={styles.breakdownToggleBtn}
                        onPress={() => toggleBreakdown(req.id)}
                        activeOpacity={0.8}
                      >
                        <View style={styles.breakdownToggleLeft}>
                          <Wallet
                            size={15}
                            color={COLORS.statusSuccess}
                            strokeWidth={2}
                          />
                          <Text style={styles.breakdownToggleText}>
                            {reqFin.isPilotFree
                              ? `Pago directo (100%): ${formatCLP(reqNet)}`
                              : `Ganancia líquida: ${formatCLP(reqNet)}`}
                          </Text>
                        </View>
                        <View style={styles.breakdownToggleRight}>
                          <Text style={styles.breakdownToggleArrow}>
                            {isExpanded ? "Ocultar" : "Detalle"}
                          </Text>
                          {isExpanded ? (
                            <ChevronUp
                              size={15}
                              color={COLORS.statusSuccess}
                              strokeWidth={2}
                            />
                          ) : (
                            <ChevronDown
                              size={15}
                              color={COLORS.statusSuccess}
                              strokeWidth={2}
                            />
                          )}
                        </View>
                      </TouchableOpacity>

                      {isExpanded && (
                        <View style={styles.breakdownCard}>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Duración ({reqHoursLabel})
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {req.job_time || "No especificado"}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Valor total del servicio
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(reqTotal)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              {reqFin.isPilotFree
                                ? "Comisión plataforma (Piloto Directo 0%)"
                                : `Comisión plataforma (${reqFin.feeLabel}${reqFin.commissionRate > 0 ? " IVA incl." : ""})`}
                            </Text>
                            <Text
                              style={[
                                styles.breakdownValue,
                                {
                                  color: reqFin.isPilotFree
                                    ? COLORS.statusSuccess
                                    : COLORS.statusDanger,
                                },
                              ]}
                            >
                              {reqFin.isPilotFree
                                ? "$0 CLP"
                                : `-${formatCLP(reqFee)}`}
                            </Text>
                          </View>
                          <View style={styles.breakdownDivider} />
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownTotalLabel}>
                              {reqFin.isPilotFree
                                ? "A acordar directo con la familia (100%)"
                                : `A transferir (${reqFin.payoutLabel} · 24–48h hábiles)`}
                            </Text>
                            <Text style={styles.breakdownTotalValue}>
                              {formatCLP(reqNet)}
                            </Text>
                          </View>

                          <View style={styles.legalDisclaimerBox}>
                            <Text style={styles.legalDisclaimerText}>
                              <Text style={styles.boldText}>
                                Transparencia:
                              </Text>{" "}
                              {reqFin.isPilotFree
                                ? "Este turno opera en modalidad Piloto Directo (0% comisión): recibes el 100% directamente de la familia."
                                : `La aplicación actúa como intermediario. La comisión del ${reqFin.feeLabel}${reqFin.commissionRate > 0 ? " (IVA incluido)" : ""} cubre verificación, procesamiento de pagos, Pago Protegido, soporte y tecnología.`}
                            </Text>
                            <TouchableOpacity
                              onPress={() =>
                                openTermsModal(
                                  reqFin.commissionRate,
                                  reqFin.paymentMode,
                                )
                              }
                              style={{ marginTop: 6 }}
                            >
                              <Text style={styles.termsInlineLink}>
                                Ver Términos de Pagos y Cancelación →
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {isAccepted && (
                            <View
                              style={[
                                styles.paymentStatusPill,
                                {
                                  backgroundColor: payBadge.bg,
                                  borderColor: payBadge.border,
                                },
                              ]}
                            >
                              {payBadge.isProtected && (
                                <ShieldCheck
                                  size={14}
                                  color={payBadge.text}
                                  strokeWidth={2.2}
                                />
                              )}
                              <Text
                                style={[
                                  styles.paymentStatusPillText,
                                  { color: payBadge.text },
                                ]}
                              >
                                {payBadge.label}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {isAccepted && (
                        <View
                          style={[
                            styles.acceptedBanner,
                            isAwaitingFamilyPayment &&
                              styles.awaitingPaymentBanner,
                          ]}
                        >
                          <View
                            style={[
                              styles.phaseBadgePill,
                              {
                                backgroundColor: phaseInfo.badgeBg,
                                borderColor: phaseInfo.badgeBorder,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.phaseBadgeText,
                                { color: phaseInfo.badgeColor },
                              ]}
                            >
                              {phaseInfo.badgeLabel}
                            </Text>
                          </View>
                          <View style={styles.acceptedTitleRow}>
                            {isAwaitingFamilyPayment ? (
                              <Clock
                                size={16}
                                color={COLORS.brandPeachDark}
                                strokeWidth={2.1}
                              />
                            ) : (
                              <CheckCircle2
                                size={16}
                                color={COLORS.statusSuccess}
                                strokeWidth={2.1}
                              />
                            )}
                            <Text
                              style={[
                                styles.acceptedBannerTitle,
                                isAwaitingFamilyPayment && {
                                  color: COLORS.brandPeachDark,
                                },
                              ]}
                            >
                              {isAwaitingFamilyPayment
                                ? "Aceptado · Esperando pago"
                                : "Servicio confirmado"}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.acceptedBannerSub,
                              isAwaitingFamilyPayment && {
                                color: COLORS.textSecondary,
                              },
                            ]}
                          >
                            {isAwaitingFamilyPayment
                              ? req.parent_marked_paid_at
                                ? "La familia avisó que ya transfirió. Validando abono para desbloquear dirección y WhatsApp."
                                : req.payment_expires_at
                                  ? `La familia tiene hasta el ${formatChileDateTime(req.payment_expires_at)} (CL) para acreditar el Pago Protegido.`
                                  : "Apenas la familia acredite el Pago Protegido se desbloqueará la dirección exacta y el WhatsApp."
                              : `Agendado para el ${req.job_date || ""}`}
                          </Text>
                        </View>
                      )}

                      {isAccepted && (
                        <View style={styles.parentContactBox}>
                          <View style={styles.contactBoxHeaderRow}>
                            <Text style={styles.contactBoxTitle}>
                              Datos de la Familia ({parentDisplayName})
                            </Text>
                            {exactLocationUnlocked && (
                              <View style={styles.unlockedPill}>
                                <Unlock
                                  size={11}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2.2}
                                />
                                <Text style={styles.unlockedPillText}>
                                  Desbloqueado
                                </Text>
                              </View>
                            )}
                          </View>

                          {exactLocationUnlocked ? (
                            <>
                              <Text style={styles.contactText}>
                                <Text style={styles.boldText}>
                                  Dirección exacta:{" "}
                                </Text>
                                {parentInfo.address || "No especificada"}
                              </Text>
                              {Boolean(parentInfo.address_detail) && (
                                <Text style={styles.contactText}>
                                  <Text style={styles.boldText}>
                                    Depto / Ref.:{" "}
                                  </Text>
                                  {parentInfo.address_detail}
                                </Text>
                              )}
                              <Text style={styles.contactText}>
                                <Text style={styles.boldText}>Niños: </Text>
                                {parentInfo.children_info || "No especificado"}
                              </Text>
                              <Text style={styles.contactText}>
                                <Text style={styles.boldText}>Teléfono: </Text>
                                {parentInfo.phone || "No especificado"}
                              </Text>
                              {parentInfo.emergency_contact ? (
                                <Text style={styles.contactText}>
                                  <Text style={styles.boldText}>
                                    Emergencia:{" "}
                                  </Text>
                                  {parentInfo.emergency_contact}
                                </Text>
                              ) : null}

                              {hasValidCoords(parentInfo) && (
                                <ApproxLocationMap
                                  mode="exact"
                                  lat={Number(parentInfo.lat)}
                                  lng={Number(parentInfo.lng)}
                                  commune={approximateZone}
                                  addressLabel={
                                    parentInfo.address || approximateZone
                                  }
                                />
                              )}

                              {hasAddressOrCoords && (
                                <View style={styles.navActionsRow}>
                                  <TouchableOpacity
                                    style={styles.navBtn}
                                    onPress={() =>
                                      handleOpenGoogleMaps(parentInfo)
                                    }
                                    activeOpacity={0.8}
                                  >
                                    <MapIcon
                                      size={14}
                                      color={COLORS.brandIndigo}
                                      strokeWidth={2}
                                    />
                                    <Text style={styles.navBtnText}>Maps</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={styles.navBtn}
                                    onPress={() => handleOpenWaze(parentInfo)}
                                    activeOpacity={0.8}
                                  >
                                    <Navigation
                                      size={14}
                                      color={COLORS.brandIndigo}
                                      strokeWidth={2}
                                    />
                                    <Text style={styles.navBtnText}>Waze</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={[
                                      styles.navBtn,
                                      isCopied && styles.navBtnCopied,
                                    ]}
                                    onPress={() =>
                                      handleCopyAddress(req.id, parentInfo)
                                    }
                                    activeOpacity={0.8}
                                  >
                                    {isCopied ? (
                                      <Check
                                        size={14}
                                        color={COLORS.statusSuccess}
                                        strokeWidth={2.4}
                                      />
                                    ) : (
                                      <Copy
                                        size={14}
                                        color={COLORS.textSecondary}
                                        strokeWidth={2}
                                      />
                                    )}
                                    <Text
                                      style={[
                                        styles.navBtnText,
                                        isCopied && styles.navBtnCopiedText,
                                      ]}
                                    >
                                      {isCopied ? "Copiado" : "Copiar"}
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              )}
                            </>
                          ) : (
                            <>
                              <Text style={styles.contactText}>
                                <Text style={styles.boldText}>Comuna: </Text>
                                {approximateZone}
                              </Text>
                              <Text style={styles.contactTextMuted}>
                                Dirección exacta y teléfono disponibles al
                                acreditarse el Pago Protegido.
                              </Text>
                              <Text style={styles.contactText}>
                                <Text style={styles.boldText}>Niños: </Text>
                                {parentInfo.children_info || "No especificado"}
                              </Text>
                            </>
                          )}

                          <View style={styles.secondaryActionsRow}>
                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.secondary,
                                styles.secondaryActionFlex,
                              ]}
                              onPress={() =>
                                openChatForRequest(
                                  req,
                                  parentDisplayName,
                                  parentInfo,
                                )
                              }
                              activeOpacity={0.8}
                            >
                              <View style={styles.chatBtnContentRow}>
                                <MessageCircle
                                  size={15}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={1.9}
                                />
                                <Text style={BUTTON_STYLES.secondaryText}>
                                  Chat
                                </Text>
                                {unreadInfo.count > 0 && (
                                  <View style={styles.chatUnreadPill}>
                                    <Text style={styles.chatUnreadPillText}>
                                      {unreadInfo.count}
                                    </Text>
                                  </View>
                                )}
                              </View>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.secondary,
                                styles.secondaryActionFlex,
                              ]}
                              onPress={() =>
                                handleAddToCalendar(
                                  "Trabajo con Familia " + parentDisplayName,
                                  req.job_date,
                                  req.job_time,
                                  exactLocationUnlocked
                                    ? [
                                        parentInfo.address,
                                        parentInfo.address_detail,
                                      ]
                                        .filter(Boolean)
                                        .join(", ")
                                    : approximateZone,
                                )
                              }
                              activeOpacity={0.8}
                            >
                              <View style={styles.chatBtnContentRow}>
                                <CalendarPlus
                                  size={15}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={1.9}
                                />
                                <Text style={BUTTON_STYLES.secondaryText}>
                                  Calendario
                                </Text>
                              </View>
                            </TouchableOpacity>
                          </View>

                          {unreadInfo.hasSupport && (
                            <TouchableOpacity
                              style={styles.supportUnreadNotice}
                              onPress={() =>
                                openChatForRequest(
                                  req,
                                  parentDisplayName,
                                  parentInfo,
                                )
                              }
                            >
                              <ShieldCheck
                                size={14}
                                color={COLORS.brandPeachDark}
                                strokeWidth={2}
                              />
                              <Text style={styles.supportUnreadNoticeText}>
                                Nuevo mensaje de Soporte MiBabysitter en el chat
                              </Text>
                            </TouchableOpacity>
                          )}

                          {exactLocationUnlocked &&
                            Boolean(parentInfo.phone) && (
                              <TouchableOpacity
                                style={[
                                  BUTTON_STYLES.secondary,
                                  { width: "100%", marginTop: 8 },
                                ]}
                                onPress={() =>
                                  handleOpenWhatsApp(parentInfo.phone)
                                }
                                activeOpacity={0.8}
                              >
                                <View style={styles.chatBtnContentRow}>
                                  <Phone
                                    size={15}
                                    color={COLORS.brandSage}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.secondaryText}>
                                    WhatsApp con {parentDisplayName}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            )}
                        </View>
                      )}

                      {!isAccepted && unreadInfo.count > 0 && (
                        <TouchableOpacity
                          style={[
                            BUTTON_STYLES.secondary,
                            { width: "100%", marginBottom: 10 },
                          ]}
                          onPress={() =>
                            openChatForRequest(
                              req,
                              parentDisplayName,
                              parentInfo,
                            )
                          }
                        >
                          <View style={styles.chatBtnContentRow}>
                            <MessageCircle
                              size={15}
                              color={COLORS.brandIndigo}
                              strokeWidth={2}
                            />
                            <Text style={BUTTON_STYLES.secondaryText}>
                              Ver mensajes del turno
                            </Text>
                            <View style={styles.chatUnreadPill}>
                              <Text style={styles.chatUnreadPillText}>
                                {unreadInfo.count}
                              </Text>
                            </View>
                            {unreadInfo.hasSupport && (
                              <View style={styles.chatSupportAlertPill}>
                                <Text style={styles.chatSupportAlertText}>
                                  Soporte
                                </Text>
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>
                      )}

                      <Text style={styles.dateText}>
                        Recibida el{" "}
                        {new Date(req.created_at).toLocaleDateString("es-CL")}
                      </Text>

                      {!isAccepted && (
                        <View style={styles.actionColumn}>
                          <TouchableOpacity
                            style={[BUTTON_STYLES.primary, { width: "100%" }]}
                            onPress={() =>
                              handleUpdateStatus(
                                req.id,
                                req.parent_id,
                                "accepted",
                              )
                            }
                            disabled={isUpdatingThis}
                            activeOpacity={0.85}
                          >
                            {isUpdatingThis ? (
                              <ActivityIndicator
                                color={COLORS.textInverse}
                                size="small"
                              />
                            ) : (
                              <Text style={BUTTON_STYLES.primaryText}>
                                Aceptar trabajo
                              </Text>
                            )}
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={BUTTON_STYLES.ghostDanger}
                            onPress={() =>
                              handleUpdateStatus(
                                req.id,
                                req.parent_id,
                                "rejected",
                              )
                            }
                            disabled={isUpdatingThis}
                          >
                            <Text style={BUTTON_STYLES.ghostDangerText}>
                              Rechazar solicitud
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {isAccepted && (
                        <View style={styles.actionColumn}>
                          {phaseInfo.canComplete ? (
                            <TouchableOpacity
                              style={[BUTTON_STYLES.primary, { width: "100%" }]}
                              onPress={() =>
                                setConfirmCompleteTarget({
                                  req,
                                  parentDisplayName,
                                  reqNet,
                                  reqHoursLabel,
                                  isPilotFree: reqFin.isPilotFree,
                                })
                              }
                              disabled={isUpdatingThis}
                              activeOpacity={0.85}
                            >
                              {isUpdatingThis ? (
                                <ActivityIndicator
                                  color={COLORS.textInverse}
                                  size="small"
                                />
                              ) : (
                                <View style={styles.btnContentRow}>
                                  <CheckCircle2
                                    size={17}
                                    color={COLORS.textInverse}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.primaryText}>
                                    {phaseInfo.completeButtonLabel.replace(
                                      /^[^\wÁÉÍÓÚÑáéíóúñ]+/,
                                      "",
                                    )}
                                  </Text>
                                </View>
                              )}
                            </TouchableOpacity>
                          ) : (
                            <View style={{ width: "100%" }}>
                              <TouchableOpacity
                                activeOpacity={0.8}
                                style={styles.completeButtonLocked}
                                onPress={() =>
                                  phaseInfo.blockReason &&
                                  showAlert(
                                    "Cierre protegido",
                                    phaseInfo.blockReason,
                                  )
                                }
                                disabled={isUpdatingThis}
                              >
                                <View style={styles.btnContentRow}>
                                  <Lock
                                    size={14}
                                    color={COLORS.textMuted}
                                    strokeWidth={2}
                                  />
                                  <Text style={styles.completeButtonLockedText}>
                                    {phaseInfo.completeButtonLabel.replace(
                                      /^[^\wÁÉÍÓÚÑáéíóúñ]+/,
                                      "",
                                    )}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                              {phaseInfo.hasStarted &&
                                !phaseInfo.isPaymentLocked && (
                                  <Text style={styles.earlyCloseHint}>
                                    Si la familia regresó antes, pídele que
                                    finalice el servicio desde su panel.
                                  </Text>
                                )}
                            </View>
                          )}

                          <TouchableOpacity
                            style={BUTTON_STYLES.ghostDanger}
                            onPress={() =>
                              setConfirmCancelTarget({
                                req,
                                parentDisplayName,
                                hasStarted: phaseInfo.hasStarted,
                              })
                            }
                            disabled={isUpdatingThis}
                          >
                            <Text style={BUTTON_STYLES.ghostDangerText}>
                              Cancelar trabajo
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {activeTab === "history" && (
          <View style={styles.contentArea}>
            <View style={styles.sectionHeaderBlock}>
              <Text style={styles.historyTitle}>Historial de ganancias</Text>
              <Text style={styles.historySubtitle}>
                Registro de servicios completados, comprobantes y turnos
                cancelados.
              </Text>
            </View>

            {loadingRequests ? (
              <ActivityIndicator
                size="large"
                color={COLORS.brandIndigo}
                style={{ marginVertical: 32 }}
              />
            ) : historyRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>
                  Aún no tienes trabajos en tu historial
                </Text>
                <Text style={styles.emptySub}>
                  Aquí aparecerán tus turnos finalizados y los comprobantes de
                  transferencia.
                </Text>
              </View>
            ) : (
              <View style={styles.listContainer}>
                {historyRequests.map((req) => {
                  const isHighlighted = highlightedRequestId === String(req.id);
                  const statusNormalized = String(req.status || "")
                    .toLowerCase()
                    .trim();
                  const parentInfo = req.parent_profiles || {};
                  const parentDisplayName = parentInfo.parent_name || "Familia";
                  const isCompleted = statusNormalized === "completed";
                  const isRejected = statusNormalized === "rejected";
                  const approximateZone = extractApproximateZone(
                    parentInfo.address,
                    parentInfo.commune ||
                      req.location_zone ||
                      parentInfo.comuna,
                  );

                  const histHours = getHoursFromTimeRange(req.job_time);
                  const histHoursLabel = formatDurationLabel(histHours);
                  const histIsOvernight = isOvernightTimeRange(req.job_time);
                  const myRate = Number(hourlyRate.replace(/\D/g, "")) || 10000;
                  const fallbackHistTotal = Math.round(histHours * myRate);
                  const histFin = resolveRequestFinancials(
                    req,
                    activeCommissionRate,
                    fallbackHistTotal,
                  );
                  const histTotal = histFin.total;
                  const histFee = histFin.fee;
                  const histNet = histFin.payout;
                  const isHistExpanded = Boolean(
                    expandedBreakdownIds["hist_" + req.id],
                  );
                  const payBadge = getPaymentStatusBadge(
                    req.payment_status,
                    req.payment_mode,
                    req.parent_marked_paid_at,
                  );

                  return (
                    <View
                      key={req.id}
                      onLayout={(e) => {
                        cardPositionsRef.current[String(req.id)] =
                          e.nativeEvent.layout.y;
                      }}
                      style={[
                        styles.card,
                        isHighlighted && styles.cardHighlighted,
                      ]}
                    >
                      {isHighlighted && (
                        <View style={styles.highlightBanner}>
                          <Text style={styles.highlightBannerText}>
                            Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <X
                              size={15}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2.2}
                            />
                          </TouchableOpacity>
                        </View>
                      )}

                      <View style={styles.cardHeader}>
                        <View style={styles.familyAvatarSmall}>
                          <Text style={styles.familyAvatarSmallText}>
                            {getInitials(parentDisplayName)}
                          </Text>
                        </View>
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.requestId}>
                            Familia {parentDisplayName}
                          </Text>
                          <Text style={styles.parentNameSubtitle}>
                            {approximateZone}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusPillBadge,
                            isCompleted
                              ? styles.statusPillAccepted
                              : styles.statusPillMuted,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isCompleted
                                ? styles.statusPillTextAccepted
                                : styles.statusPillTextMuted,
                            ]}
                          >
                            {isCompleted
                              ? "Completado"
                              : isRejected
                                ? "Rechazado"
                                : "Cancelado"}
                          </Text>
                        </View>
                      </View>

                      {(req.job_date || req.job_time) && (
                        <View style={styles.jobDetailsBox}>
                          <View style={styles.detailLineRow}>
                            <Calendar
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.jobDetailsText}>
                              {req.job_date || "Fecha no especificada"}
                            </Text>
                          </View>
                          <View style={styles.detailLineRow}>
                            <Clock
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.jobDetailsText}>
                              {req.job_time || "Horario no especificado"} (
                              {histHoursLabel})
                            </Text>
                          </View>
                          {histIsOvernight && (
                            <View style={styles.overnightBadgeRow}>
                              <View style={styles.overnightBadge}>
                                <Moon
                                  size={11}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={2}
                                />
                                <Text style={styles.overnightBadgeText}>
                                  Turno Trasnoche (+1 día)
                                </Text>
                              </View>
                            </View>
                          )}
                        </View>
                      )}

                      {isCompleted && (
                        <>
                          <TouchableOpacity
                            style={styles.breakdownToggleBtn}
                            onPress={() => toggleBreakdown("hist_" + req.id)}
                          >
                            <View style={styles.breakdownToggleLeft}>
                              <Wallet
                                size={15}
                                color={COLORS.statusSuccess}
                                strokeWidth={2}
                              />
                              <Text style={styles.breakdownToggleText}>
                                {histFin.isPilotFree
                                  ? `Pago directo (100%): ${formatCLP(histNet)}`
                                  : `Ganancia líquida: ${formatCLP(histNet)}`}
                              </Text>
                            </View>
                            <View style={styles.breakdownToggleRight}>
                              <Text style={styles.breakdownToggleArrow}>
                                {isHistExpanded ? "Ocultar" : "Detalle"}
                              </Text>
                              {isHistExpanded ? (
                                <ChevronUp
                                  size={15}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2}
                                />
                              ) : (
                                <ChevronDown
                                  size={15}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2}
                                />
                              )}
                            </View>
                          </TouchableOpacity>

                          {isHistExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Duración ({histHoursLabel})
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {req.job_time || "No especificado"}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Valor total del servicio
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(histTotal)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  {histFin.isPilotFree
                                    ? "Comisión plataforma (Piloto Directo 0%)"
                                    : `Comisión plataforma (${histFin.feeLabel}${histFin.commissionRate > 0 ? " IVA incl." : ""})`}
                                </Text>
                                <Text
                                  style={[
                                    styles.breakdownValue,
                                    {
                                      color: histFin.isPilotFree
                                        ? COLORS.statusSuccess
                                        : COLORS.statusDanger,
                                    },
                                  ]}
                                >
                                  {histFin.isPilotFree
                                    ? "$0 CLP"
                                    : `-${formatCLP(histFee)}`}
                                </Text>
                              </View>
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownTotalLabel}>
                                  Ganancia neta ({histFin.payoutLabel})
                                </Text>
                                <Text style={styles.breakdownTotalValue}>
                                  {formatCLP(histNet)}
                                </Text>
                              </View>

                              <View style={styles.legalDisclaimerBox}>
                                <Text style={styles.legalDisclaimerText}>
                                  <Text style={styles.boldText}>
                                    Transparencia:
                                  </Text>{" "}
                                  {histFin.isPilotFree
                                    ? "Turno realizado en modalidad Piloto Directo (0% comisión)."
                                    : `La comisión del ${histFin.feeLabel}${histFin.commissionRate > 0 ? " (IVA incluido)" : ""} cubre verificación, procesamiento de pagos, Pago Protegido, soporte y uso de plataforma.`}
                                </Text>
                              </View>

                              <View
                                style={[
                                  styles.paymentStatusPill,
                                  {
                                    backgroundColor: payBadge.bg,
                                    borderColor: payBadge.border,
                                  },
                                ]}
                              >
                                {payBadge.isProtected && (
                                  <ShieldCheck
                                    size={14}
                                    color={payBadge.text}
                                    strokeWidth={2.2}
                                  />
                                )}
                                <Text
                                  style={[
                                    styles.paymentStatusPillText,
                                    { color: payBadge.text },
                                  ]}
                                >
                                  {payBadge.label}
                                </Text>
                              </View>
                            </View>
                          )}

                          {req.payment_status === "paid_out" && (
                            <View style={styles.payoutReceiptPill}>
                              <CheckCircle2
                                size={14}
                                color={COLORS.statusSuccess}
                                strokeWidth={2.1}
                              />
                              <Text style={styles.payoutReceiptText}>
                                Transferido
                                {req.paid_out_at
                                  ? ` el ${formatChileDateTime(req.paid_out_at)}`
                                  : ""}
                                {req.payout_reference
                                  ? ` · Comp.: ${req.payout_reference}`
                                  : ""}
                              </Text>
                            </View>
                          )}

                          <View style={styles.archivedPrivacyRow}>
                            <Lock
                              size={12}
                              color={COLORS.textMuted}
                              strokeWidth={2}
                            />
                            <Text style={styles.historyPrivacyNote}>
                              Dirección exacta archivada al finalizar el turno
                              por privacidad de la familia.
                            </Text>
                          </View>
                        </>
                      )}

                      {isCompleted && Boolean(req.completed_at) && (
                        <View style={styles.auditMetaRow}>
                          <CheckCircle2
                            size={13}
                            color={COLORS.statusSuccess}
                            strokeWidth={2}
                          />
                          <Text style={styles.auditMetaText}>
                            Finalizado por{" "}
                            {formatCompletedByRole(req.completed_by_role)} ·{" "}
                            {formatChileDateTime(req.completed_at)}
                          </Text>
                        </View>
                      )}

                      <Text style={styles.dateText}>
                        Solicitud del{" "}
                        {new Date(req.created_at).toLocaleDateString("es-CL")}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {activeTab === "profile" && (
          <View style={styles.contentArea}>
            {/* FOTO DE PERFIL PRIVADA — TARJETA INDEPENDIENTE SUPERIOR (#36) */}
            {!loadingProfile && Boolean(currentUserId) && (
              <AvatarUploadCard
                babysitterId={currentUserId}
                firstName={firstName}
                lastName={lastName}
                avatarPath={avatarPath}
                verificationStatus={verificationStatus}
                hasImminentConfirmedShift={hasImminentConfirmedShift}
                onAvatarUpdated={(nextPath, nextNeedsRecheck) => {
                  setAvatarPath(nextPath);
                  if (nextNeedsRecheck) {
                    setNeedsRecheck(true);
                  }
                }}
              />
            )}

            <View style={styles.profileCard}>
              <Text style={styles.profileCardTitle}>Tu perfil profesional</Text>
              <Text style={styles.profileCardSubtitle}>
                Esta información será visible para las familias una vez que tu
                perfil esté verificado.
              </Text>

              {loadingProfile ? (
                <ActivityIndicator
                  size="large"
                  color={COLORS.brandIndigo}
                  style={{ marginTop: 20 }}
                />
              ) : (
                <>
                  <Text style={styles.label}>Nombre</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: Camila"
                    placeholderTextColor={COLORS.textMuted}
                    value={firstName}
                    onChangeText={setFirstName}
                  />
                  <Text style={styles.label}>Apellido</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: Pérez"
                    placeholderTextColor={COLORS.textMuted}
                    value={lastName}
                    onChangeText={setLastName}
                  />
                  <Text style={styles.label}>Teléfono (WhatsApp) *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="+56 9 1234 5678"
                    placeholderTextColor={COLORS.textMuted}
                    value={phone}
                    onChangeText={(val) => {
                      setPhone(val);
                      setQuickPhoneInput(val);
                    }}
                    keyboardType="phone-pad"
                  />
                  <Text style={styles.label}>Sobre ti (biografía corta)</Text>
                  <TextInput
                    style={[
                      styles.input,
                      styles.textArea,
                      !bioValidation.isValid && styles.inputWarn,
                    ]}
                    placeholder="Ej: Soy estudiante de Educación Parvularia, responsable y con experiencia..."
                    placeholderTextColor={COLORS.textMuted}
                    value={bio}
                    onChangeText={setBio}
                    multiline
                  />
                  {!bioValidation.isValid ? (
                    <View style={styles.bioWarnRow}>
                      <AlertTriangle
                        size={13}
                        color={COLORS.statusWarn}
                        strokeWidth={2}
                      />
                      <Text style={styles.bioWarnText}>
                        {bioValidation.reason}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.bioHelperText}>
                      Por seguridad, no incluyas teléfonos, correos ni redes
                      sociales en tu biografía pública.
                    </Text>
                  )}

                  <Text style={styles.label}>Tarifa por hora</Text>
                  <View style={styles.currencyInputContainer}>
                    <Text style={styles.currencyPrefix}>CLP</Text>
                    <TextInput
                      style={styles.currencyInput}
                      placeholder="10.000"
                      placeholderTextColor={COLORS.textMuted}
                      value={hourlyRate}
                      onChangeText={(val) =>
                        setHourlyRate(formatCurrencyInput(val))
                      }
                      keyboardType="numeric"
                    />
                  </View>
                  {previewHourlyRateNum >= 10000 && (
                    <Text style={styles.bioHelperText}>
                      {appPaymentMode === "pilot_free" ? (
                        <>
                          Piloto Directo activo: recibes el{" "}
                          <Text style={styles.boldText}>
                            100% ({formatCLP(previewHourlyRateNum)}/hr)
                          </Text>{" "}
                          directo de la familia.
                        </>
                      ) : (
                        <>
                          Recibes {previewHourlySplit.payoutLabel} líquido:{" "}
                          <Text style={styles.boldText}>
                            {formatCLP(previewHourlySplit.payout)}/hr
                          </Text>{" "}
                          (comisión {previewHourlySplit.feeLabel}
                          {previewHourlySplit.commissionRate > 0
                            ? " IVA incl."
                            : ""}
                          ).
                        </>
                      )}
                    </Text>
                  )}

                  <Text style={styles.label}>Años de experiencia</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: 3 (o 0 si estás comenzando)"
                    placeholderTextColor={COLORS.textMuted}
                    value={experience}
                    onChangeText={setExperience}
                    keyboardType="numeric"
                  />

                  <View style={styles.sectionDivider} />

                  <Text style={styles.availabilityHelperText}>
                    Marca tu disponibilidad referencial. Solo recibirás
                    solicitudes que coincidan con tus comunas, días y bloques
                    elegidos.
                  </Text>

                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.bannerHeaderRow}>
                      <MapPin
                        size={15}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.sectionTitle}>
                        Comunas de trabajo
                      </Text>
                    </View>
                    <View style={styles.sectionHeaderActions}>
                      <View style={styles.selectionCountBadge}>
                        <Text style={styles.selectionCountText}>
                          {selectedZones.length}/{AVAILABLE_ZONES.length}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.quickSelectBtn}
                        onPress={handleToggleAllZones}
                      >
                        <Text style={styles.quickSelectBtnText}>
                          {allZonesSelected ? "Limpiar" : "Todas"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={styles.gridBlock}>
                    <AdaptiveChipGrid
                      options={AVAILABLE_ZONES}
                      mode="multi"
                      selected={selectedZones}
                      onSelect={toggleZone}
                      shape="pill"
                    />
                  </View>

                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.bannerHeaderRow}>
                      <Calendar
                        size={15}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.sectionTitle}>Días disponibles</Text>
                    </View>
                    <View style={styles.sectionHeaderActions}>
                      <View style={styles.selectionCountBadge}>
                        <Text style={styles.selectionCountText}>
                          {availableDays.length}/{DAYS.length}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.quickSelectBtn}
                        onPress={handleToggleAllDays}
                      >
                        <Text style={styles.quickSelectBtnText}>
                          {allDaysSelected ? "Limpiar" : "Todos"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={styles.gridBlock}>
                    <AdaptiveChipGrid
                      options={DAYS}
                      mode="multi"
                      selected={availableDays}
                      onSelect={toggleDay}
                      shape="rounded"
                      compact
                      equalWidth
                      minItemWidth={92}
                    />
                  </View>

                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.bannerHeaderRow}>
                      <Clock
                        size={15}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.sectionTitle}>
                        Horarios disponibles
                      </Text>
                    </View>
                    <View style={styles.sectionHeaderActions}>
                      <View style={styles.selectionCountBadge}>
                        <Text style={styles.selectionCountText}>
                          {availableShifts.length}/{SHIFTS.length}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.quickSelectBtn}
                        onPress={handleToggleAllShifts}
                      >
                        <Text style={styles.quickSelectBtnText}>
                          {allShiftsSelected ? "Limpiar" : "Todos"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={styles.gridBlock}>
                    <AdaptiveChipGrid
                      options={SHIFT_OPTIONS}
                      mode="multi"
                      selected={availableShifts}
                      onSelect={toggleShift}
                      shape="rounded"
                      equalWidth
                      minItemWidth={135}
                    />
                    <View style={styles.trasnocheOptInBox}>
                      <Moon
                        size={13}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.trasnocheOptInHint}>
                        Activa{" "}
                        <Text style={styles.boldText}>Trasnoche (00–06)</Text>{" "}
                        solo si estás disponible para turnos nocturnos o eventos
                        que terminan de madrugada (+1 día).
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={[
                      BUTTON_STYLES.primary,
                      { marginTop: 6 },
                      isSaved && styles.saveButtonSuccess,
                    ]}
                    onPress={saveProfile}
                    disabled={savingProfile || isSaved}
                    activeOpacity={0.85}
                  >
                    {savingProfile ? (
                      <ActivityIndicator color={COLORS.textInverse} />
                    ) : isSaved ? (
                      <View style={styles.btnContentRow}>
                        <Check
                          size={17}
                          color={COLORS.textInverse}
                          strokeWidth={2.4}
                        />
                        <Text style={BUTTON_STYLES.primaryText}>
                          Perfil guardado
                        </Text>
                      </View>
                    ) : (
                      <Text style={BUTTON_STYLES.primaryText}>
                        {saveProfileCtaLabel}
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </View>

            {/* TARJETA PRIVADA DE DATOS BANCARIOS PARA PAGOS (#17 FASE 1) */}
            <View style={styles.profileCard}>
              <View style={styles.bannerHeaderRow}>
                <Landmark
                  size={17}
                  color={COLORS.brandIndigo}
                  strokeWidth={2}
                />
                <Text style={styles.profileCardTitle}>
                  Datos bancarios para pagos (Privado)
                </Text>
              </View>
              <Text style={styles.profileCardSubtitle}>
                Solo visible para ti y Administración. Nunca se muestra a las
                familias.
              </Text>

              {loadingPayoutAccount ? (
                <ActivityIndicator
                  size="small"
                  color={COLORS.brandIndigo}
                  style={{ marginVertical: 16 }}
                />
              ) : (
                <PayoutAccountForm
                  babysitterId={currentUserId}
                  defaultHolderName={[firstName, lastName]
                    .filter(Boolean)
                    .join(" ")}
                  defaultEmail={currentUserEmail}
                  initialAccount={payoutAccount}
                  onSaved={(saved) => setPayoutAccount(saved)}
                />
              )}

              <TouchableOpacity
                style={styles.profileTermsLinkBtn}
                onPress={() => openTermsModal()}
              >
                <FileText
                  size={14}
                  color={COLORS.brandIndigo}
                  strokeWidth={1.9}
                />
                <Text style={styles.termsInlineLink}>
                  Ver Términos de Pagos, Verificación y Privacidad (Chile)
                </Text>
              </TouchableOpacity>

              <View style={styles.sectionDivider} />

              <TouchableOpacity
                style={BUTTON_STYLES.ghostDanger}
                onPress={handleSignOut}
                disabled={loadingAuth}
              >
                <View style={styles.btnContentRow}>
                  <LogOut
                    size={15}
                    color={COLORS.statusDanger}
                    strokeWidth={2}
                  />
                  <Text style={BUTTON_STYLES.ghostDangerText}>
                    Cerrar sesión
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* MODAL JUST-IN-TIME PARA CONFIGURAR CUENTA BANCARIA */}
      <Modal
        visible={showBankModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowBankModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.bankModalCard}>
            <View style={styles.notificationsHeader}>
              <View style={styles.bannerHeaderRow}>
                <Landmark
                  size={18}
                  color={COLORS.brandIndigo}
                  strokeWidth={2}
                />
                <Text style={styles.bankModalTitle}>
                  Tu cuenta para transferencias
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalClosePill}
                onPress={() => setShowBankModal(false)}
              >
                <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <PayoutAccountForm
                babysitterId={currentUserId}
                defaultHolderName={[firstName, lastName]
                  .filter(Boolean)
                  .join(" ")}
                defaultEmail={currentUserEmail}
                initialAccount={payoutAccount}
                startInEditMode={true}
                onSaved={(saved) => {
                  setPayoutAccount(saved);
                  setShowBankModal(false);
                }}
                onCancel={() => setShowBankModal(false)}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <TermsModal
        visible={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        commissionRate={termsCommissionRate ?? activeCommissionRate}
        paymentMode={termsPaymentMode ?? appPaymentMode}
      />

      <DirectSupportChatModal
        visible={isSupportChatOpen}
        onClose={() => setIsSupportChatOpen(false)}
        viewerRole="babysitter"
        currentUserId={currentUserId}
        target={
          currentUserId
            ? {
                userId: currentUserId,
                userName:
                  [firstName, lastName].filter(Boolean).join(" ") || "Niñera",
                userRole: "babysitter",
              }
            : null
        }
        onThreadUpdated={fetchSupportSummary}
      />

      {confirmCompleteTarget && (
        <Modal
          visible={!!confirmCompleteTarget}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setConfirmCompleteTarget(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.confirmModalCard}>
              <View style={styles.confirmIconCircleSage}>
                <CheckCircle2
                  size={26}
                  color={COLORS.statusSuccess}
                  strokeWidth={1.9}
                />
              </View>
              <Text style={styles.confirmModalTitle}>
                ¿Confirmar término del turno?
              </Text>
              <Text style={styles.confirmModalSub}>
                Estás finalizando tu turno con la familia de{" "}
                <Text style={styles.boldText}>
                  {confirmCompleteTarget.parentDisplayName}
                </Text>
                .
              </Text>

              <View style={styles.confirmSummaryBox}>
                <Text style={styles.confirmSummaryLine}>
                  {confirmCompleteTarget.req.job_date || "Fecha agendada"}
                </Text>
                <Text style={styles.confirmSummaryLine}>
                  {confirmCompleteTarget.req.job_time || "Horario"} (
                  {confirmCompleteTarget.reqHoursLabel})
                </Text>
                <Text style={styles.confirmSummaryMoney}>
                  {confirmCompleteTarget.isPilotFree
                    ? `Monto directo (100%): ${formatCLP(confirmCompleteTarget.reqNet)}`
                    : `Ganancia líquida a liberar: ${formatCLP(confirmCompleteTarget.reqNet)}`}
                </Text>
              </View>

              <View style={styles.confirmWarningBox}>
                <Text style={styles.confirmWarningText}>
                  {confirmCompleteTarget.isPilotFree ? (
                    <>
                      Al confirmar, este turno pasará a tu{" "}
                      <Text style={styles.boldText}>Historial</Text> y la{" "}
                      <Text style={styles.boldText}>
                        dirección exacta y WhatsApp de la familia se archivarán
                      </Text>{" "}
                      por privacidad.
                    </>
                  ) : (
                    <>
                      Al confirmar, este turno pasará a tu{" "}
                      <Text style={styles.boldText}>Historial</Text>, tu
                      liquidación se procesará en{" "}
                      <Text style={styles.boldText}>24–48h hábiles</Text> y la{" "}
                      <Text style={styles.boldText}>
                        dirección exacta y WhatsApp de la familia se archivarán
                      </Text>{" "}
                      por privacidad.
                    </>
                  )}
                </Text>
              </View>

              <TouchableOpacity
                style={[BUTTON_STYLES.primary, { marginBottom: 8 }]}
                onPress={() =>
                  handleUpdateStatus(
                    confirmCompleteTarget.req.id,
                    confirmCompleteTarget.req.parent_id,
                    "completed",
                  )
                }
                disabled={updatingId === confirmCompleteTarget.req.id}
                activeOpacity={0.85}
              >
                {updatingId === confirmCompleteTarget.req.id ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <Text style={BUTTON_STYLES.primaryText}>
                    Sí, finalizar turno ahora
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmSecondaryBtn}
                onPress={() => setConfirmCompleteTarget(null)}
                disabled={updatingId === confirmCompleteTarget.req.id}
              >
                <Text style={styles.confirmSecondaryBtnText}>Volver</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {confirmCancelTarget && (
        <Modal
          visible={!!confirmCancelTarget}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setConfirmCancelTarget(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.confirmModalCard}>
              <View style={styles.confirmIconCircleDanger}>
                <AlertTriangle
                  size={24}
                  color={COLORS.statusDanger}
                  strokeWidth={1.9}
                />
              </View>
              <Text style={styles.confirmModalTitle}>
                {confirmCancelTarget.hasStarted
                  ? "Turno ya iniciado"
                  : "¿Cancelar este turno aceptado?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                {confirmCancelTarget.hasStarted
                  ? `Este turno con la familia de ${confirmCancelTarget.parentDisplayName} ya comenzó. Si hubo un inconveniente, te recomendamos escribir primero por el chat o a Soporte MiBabysitter antes de cancelar.`
                  : `Vas a cancelar el turno del ${confirmCancelTarget.req.job_date || ""} con la familia de ${confirmCancelTarget.parentDisplayName}.`}
              </Text>

              <View style={styles.confirmDangerBox}>
                <Text style={styles.confirmDangerText}>
                  {confirmCancelTarget.req.payment_status === "held"
                    ? "Al cancelar, la reserva quedará anulada y el Pago Protegido se marcará para reembolso 100% a la familia."
                    : "Al cancelar, la reserva quedará anulada y se notificará de inmediato a la familia."}
                </Text>
              </View>

              <TouchableOpacity
                style={[BUTTON_STYLES.solidDanger, { marginBottom: 8 }]}
                onPress={() =>
                  handleUpdateStatus(
                    confirmCancelTarget.req.id,
                    confirmCancelTarget.req.parent_id,
                    "rejected",
                  )
                }
                disabled={updatingId === confirmCancelTarget.req.id}
                activeOpacity={0.85}
              >
                {updatingId === confirmCancelTarget.req.id ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <Text style={BUTTON_STYLES.primaryText}>
                    Sí, cancelar trabajo
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmSecondaryBtn}
                onPress={() => setConfirmCancelTarget(null)}
                disabled={updatingId === confirmCancelTarget.req.id}
              >
                <Text style={styles.confirmSecondaryBtnText}>
                  Volver y mantener turno
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {showNotifications && (
        <Modal
          visible={showNotifications}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowNotifications(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.notificationsModal}>
              <View style={styles.notificationsHeader}>
                <View style={styles.bannerHeaderRow}>
                  <Bell size={18} color={COLORS.brandIndigo} strokeWidth={2} />
                  <Text style={styles.notificationsModalTitle}>
                    Notificaciones
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.modalClosePill}
                  onPress={() => setShowNotifications(false)}
                >
                  <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
                </TouchableOpacity>
              </View>
              {unreadNotificationsCount > 0 && (
                <TouchableOpacity
                  onPress={markAllNotificationsAsRead}
                  style={{ marginBottom: 12, alignSelf: "flex-end" }}
                >
                  <Text style={styles.markAllReadText}>
                    Marcar todas como leídas
                  </Text>
                </TouchableOpacity>
              )}
              <ScrollView
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: 400 }}
              >
                {notifications.length === 0 ? (
                  <Text style={styles.emptyTitle}>
                    No tienes notificaciones.
                  </Text>
                ) : (
                  notifications.map((notif) => {
                    const titleStr = String(notif.title || "");
                    const isDirectSupportNotif = titleStr.includes(
                      "Mensaje directo de Soporte",
                    );
                    const isPayoutNotif = titleStr.includes(
                      "Transferencia realizada",
                    );
                    const isVerificationNotif =
                      titleStr.includes("Ajuste solicitado") ||
                      titleStr.includes("perfil fue verificado");
                    return (
                      <TouchableOpacity
                        key={notif.id}
                        style={[
                          styles.notificationCard,
                          !notif.is_read && styles.notificationUnread,
                        ]}
                        onPress={async () => {
                          await markNotificationAsRead(notif.id);
                          setShowNotifications(false);
                          if (isDirectSupportNotif) {
                            setIsSupportChatOpen(true);
                          } else if (isPayoutNotif) {
                            setActiveTab("history");
                            fetchRequests();
                          } else if (isVerificationNotif) {
                            setActiveTab("profile");
                            loadProfile();
                          } else {
                            setActiveTab("requests");
                          }
                        }}
                      >
                        <View style={styles.notificationHeaderRow}>
                          <Text style={styles.notificationTitle}>
                            {notif.title}
                          </Text>
                          {!notif.is_read && <View style={styles.unreadDot} />}
                        </View>
                        <Text style={styles.notificationMessage}>
                          {notif.message}
                        </Text>
                        <Text style={styles.notificationDate}>
                          {new Date(notif.created_at).toLocaleString("es-CL")} ·{" "}
                          {isDirectSupportNotif
                            ? "Abrir chat con Soporte"
                            : isPayoutNotif
                              ? "Ver historial"
                              : isVerificationNotif
                                ? "Ver mi perfil"
                                : "Ver solicitud"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {isChatOpen && (
        <Modal
          visible={isChatOpen}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setIsChatOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.chatModalContent}>
              <View style={styles.chatHeader}>
                <View style={styles.chatHeaderLeft}>
                  <View style={styles.chatAvatarSmall}>
                    <Users
                      size={17}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                  </View>
                  <View>
                    <Text style={styles.chatModalName}>
                      Chat con {activeChatParent?.parent_name || "la Familia"}
                    </Text>
                    <View style={styles.onlineStatusRow}>
                      <View style={styles.onlineDot} />
                      <Text style={styles.onlineStatusText}>
                        Conectado en tiempo real
                      </Text>
                    </View>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.modalClosePill}
                  onPress={() => setIsChatOpen(false)}
                >
                  <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
                </TouchableOpacity>
              </View>

              <ScrollView
                ref={chatScrollRef}
                style={styles.chatScroll}
                contentContainerStyle={{ padding: 16 }}
                onContentSizeChange={() =>
                  chatScrollRef.current?.scrollToEnd({ animated: true })
                }
              >
                {messages.length === 0 ? (
                  <Text style={styles.emptyChatText}>
                    Aún no hay mensajes en esta conversación. Escribe para
                    coordinar los detalles del turno.
                  </Text>
                ) : (
                  messages.map((msg, idx) => {
                    const isSupport = Boolean(
                      msg.content?.startsWith("[Soporte"),
                    );
                    const timeStr = formatMsgTime(msg.created_at);

                    if (isSupport) {
                      return (
                        <View
                          key={msg.id || idx}
                          style={[
                            styles.messageSupport,
                            msg._optimistic && { opacity: 0.75 },
                          ]}
                        >
                          <View style={styles.supportHeaderRow}>
                            <View style={styles.supportBadgeRow}>
                              <ShieldCheck
                                size={13}
                                color={COLORS.brandPeachDark}
                                strokeWidth={2.1}
                              />
                              <Text style={styles.supportBadgeText}>
                                Soporte MiBabysitter
                              </Text>
                            </View>
                            {Boolean(timeStr) && (
                              <Text style={styles.msgTimeSupport}>
                                {timeStr}
                              </Text>
                            )}
                          </View>
                          <Text style={styles.supportMessageText}>
                            {stripSupportPrefix(msg.content)}
                          </Text>
                        </View>
                      );
                    }

                    const isMe = msg.sender_id !== activeChatParent?.id;
                    const isReadByCounterpart =
                      isMe &&
                      !msg._optimistic &&
                      Boolean(counterpartLastReadAt) &&
                      new Date(counterpartLastReadAt as string).getTime() >=
                        new Date(msg.created_at).getTime() - 1000;

                    return (
                      <View
                        key={msg.id || idx}
                        style={[
                          styles.messageBubble,
                          isMe ? styles.messageMe : styles.messageThem,
                          msg._optimistic && { opacity: 0.75 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.messageText,
                            isMe
                              ? styles.messageTextMe
                              : styles.messageTextThem,
                          ]}
                        >
                          {msg.content}
                        </Text>
                        <View style={styles.msgMetaRow}>
                          {Boolean(timeStr) && (
                            <Text
                              style={
                                isMe ? styles.msgTimeMe : styles.msgTimeThem
                              }
                            >
                              {timeStr}
                            </Text>
                          )}
                          {isMe && (
                            <Text
                              style={
                                isReadByCounterpart
                                  ? styles.msgCheckRead
                                  : styles.msgCheckSent
                              }
                            >
                              {msg._optimistic
                                ? "..."
                                : isReadByCounterpart
                                  ? "✓✓"
                                  : "✓"}
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {Boolean(typingIndicatorText) && (
                <View style={styles.typingIndicatorBar}>
                  <Text style={styles.typingIndicatorText}>
                    {typingIndicatorText}
                  </Text>
                </View>
              )}

              <View style={styles.chatInputRow}>
                <TextInput
                  style={styles.chatInput}
                  placeholder="Escribe un mensaje..."
                  placeholderTextColor={COLORS.textMuted}
                  value={newMessage}
                  onChangeText={handleChatTextChange}
                  onSubmitEditing={sendMessage}
                  returnKeyType="send"
                />
                <TouchableOpacity
                  style={styles.chatSendButton}
                  onPress={sendMessage}
                  disabled={sendingMessage}
                  activeOpacity={0.85}
                >
                  {sendingMessage ? (
                    <ActivityIndicator
                      color={COLORS.textInverse}
                      size="small"
                    />
                  ) : (
                    <Send
                      size={17}
                      color={COLORS.textInverse}
                      strokeWidth={2}
                    />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mainWrapper: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 44,
  },
  boldText: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  bannerHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },

  headerContainer: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    gap: 8,
  },
  headerActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  supportHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1.25,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.pill,
    paddingVertical: 8,
    paddingHorizontal: 11,
  },
  supportHeaderBtnActive: {
    borderColor: COLORS.brandPeach,
  },
  supportHeaderBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandPeachDark,
  },
  supportHeaderBadge: {
    backgroundColor: COLORS.statusDanger,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    justifyContent: "center",
    alignItems: "center",
  },
  supportHeaderBadgeText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 10,
  },
  iconActionButton: {
    position: "relative",
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    ...SHADOWS.subtle,
  },
  badgeCount: {
    position: "absolute",
    top: -3,
    right: -3,
    backgroundColor: COLORS.statusDanger,
    borderRadius: 10,
    minWidth: 19,
    height: 19,
    paddingHorizontal: 4,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: COLORS.bgCanvas,
  },
  badgeCountText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 10,
  },

  stickyTabsWrapper: {
    width: "100%",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    paddingVertical: 6,
    marginBottom: 14,
    zIndex: 10,
  },
  tabContainer: {
    flexDirection: "row",
    backgroundColor: COLORS.bgSubtle,
    borderRadius: RADII.md,
    padding: 4,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: "center",
    borderRadius: RADII.sm,
  },
  activeTab: {
    backgroundColor: COLORS.bgSurface,
    ...SHADOWS.subtle,
  },
  tabText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textSecondary,
  },
  activeTabText: {
    fontFamily: FONTS.bold,
    color: COLORS.brandIndigo,
  },
  contentArea: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    alignItems: "center",
  },

  photoBackfillBanner: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.brandSage,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 14,
  },
  photoBackfillTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.statusSuccess,
    flexShrink: 1,
  },
  photoBackfillSub: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginTop: 3,
  },
  photoBackfillBtn: {
    backgroundColor: COLORS.brandSage,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: RADII.md,
  },
  photoBackfillBtnText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 12.5,
  },

  phoneGateBanner: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.brandPeach,
    borderRadius: RADII.md,
    padding: 15,
    marginBottom: 14,
  },
  phoneGateTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.brandPeachDark,
  },
  phoneGateSub: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 4,
    marginBottom: 12,
    lineHeight: 18,
  },
  phoneGateRow: {
    flexDirection: "row",
    gap: 8,
  },
  phoneGateInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  phoneGateBtn: {
    backgroundColor: COLORS.brandIndigo,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: RADII.md,
  },
  phoneGateBtnText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 13.5,
  },

  bankJitBanner: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.brandIndigo,
    borderRadius: RADII.md,
    padding: 14,
    marginBottom: 14,
  },
  bankJitBannerUrgent: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
    borderLeftColor: COLORS.brandSage,
  },
  bankJitTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.brandIndigo,
    flexShrink: 1,
  },
  bankJitTitleUrgent: {
    color: COLORS.statusSuccess,
  },
  bankJitSub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginTop: 4,
  },
  bankJitBtn: {
    backgroundColor: COLORS.brandIndigo,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: RADII.md,
  },
  bankJitBtnText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 12.5,
  },

  supportUnreadBanner: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1.25,
    borderColor: COLORS.brandPeach,
    borderLeftWidth: 4,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 14,
  },
  supportUnreadBannerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.brandPeachDark,
  },
  supportUnreadBannerPreview: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    lineHeight: 17,
    marginTop: 3,
  },
  supportUnreadBannerCta: {
    backgroundColor: COLORS.brandIndigo,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
  },
  supportUnreadBannerCtaText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 12,
  },

  emptyState: {
    width: "100%",
    alignItems: "center",
    padding: 24,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.subtle,
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15.5,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  emptySub: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },

  listContainer: {
    width: "100%",
    marginBottom: 24,
  },
  card: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    padding: 18,
    borderRadius: RADII.lg,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.card,
  },
  cardHighlighted: {
    borderColor: COLORS.brandPeach,
    borderWidth: 2,
    backgroundColor: COLORS.brandPeachSoft,
  },
  highlightBanner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.sm,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  highlightBannerText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    marginBottom: 12,
  },
  familyAvatarSmall: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  familyAvatarSmallText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.brandIndigo,
  },
  requestId: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  parentNameSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  statusPillBadge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillAccepted: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  statusPillPending: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  statusPillMuted: {
    backgroundColor: COLORS.bgSubtle,
    borderColor: COLORS.borderSubtle,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
  },
  statusPillTextAccepted: {
    color: COLORS.statusSuccess,
  },
  statusPillTextPending: {
    color: COLORS.brandPeachDark,
  },
  statusPillTextMuted: {
    color: COLORS.textSecondary,
  },

  jobDetailsBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    borderRadius: RADII.md,
    marginBottom: 10,
    gap: 5,
  },
  detailLineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  jobDetailsText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    flex: 1,
  },
  overnightBadgeRow: {
    marginTop: 5,
    gap: 4,
  },
  overnightBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  overnightBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  overnightReturnHint: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.brandIndigo,
    lineHeight: 16,
  },

  privacyLockBanner: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 10,
  },
  privacyLockTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandPeachDark,
  },
  privacyLockDesc: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginTop: 4,
  },
  approxMapSection: {
    marginTop: 10,
  },
  approxMapToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  approxMapToggleText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },

  breakdownToggleBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    marginBottom: 10,
  },
  breakdownToggleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  breakdownToggleRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  breakdownToggleText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 14,
    color: COLORS.statusSuccess,
  },
  breakdownToggleArrow: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.statusSuccess,
  },
  breakdownCard: {
    width: "100%",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 10,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: 3,
    gap: 8,
  },
  breakdownLabel: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  breakdownValue: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  breakdownTotalLabel: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  breakdownTotalValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 15,
    color: COLORS.statusSuccess,
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: COLORS.borderSubtle,
    marginVertical: 7,
  },
  paymentStatusPill: {
    marginTop: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  paymentStatusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  legalDisclaimerBox: {
    backgroundColor: COLORS.bgSurface,
    padding: 10,
    borderRadius: RADII.sm,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  legalDisclaimerText: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  termsInlineLink: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },

  acceptedBanner: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    padding: 13,
    borderRadius: RADII.md,
    marginBottom: 10,
    alignItems: "center",
  },
  awaitingPaymentBanner: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  phaseBadgePill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
    marginBottom: 6,
  },
  phaseBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
  },
  acceptedTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  acceptedBannerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15.5,
    color: COLORS.statusSuccess,
  },
  acceptedBannerSub: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.brandSageDark,
    textAlign: "center",
    lineHeight: 19,
  },

  parentContactBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 14,
    borderRadius: RADII.md,
    marginBottom: 10,
  },
  contactBoxHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  contactBoxTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.textPrimary,
    flex: 1,
  },
  unlockedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
  },
  unlockedPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.statusSuccess,
  },
  contactText: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 4,
  },
  contactTextMuted: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.brandPeachDark,
    fontStyle: "italic",
    marginBottom: 6,
  },

  navActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
    marginBottom: 10,
  },
  navBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  navBtnText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textPrimary,
    fontSize: 13,
  },
  navBtnCopied: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  navBtnCopiedText: {
    color: COLORS.statusSuccess,
  },

  secondaryActionsRow: {
    flexDirection: "row",
    gap: 8,
    width: "100%",
    marginTop: 4,
  },
  secondaryActionFlex: {
    flex: 1,
  },
  chatBtnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  chatUnreadPill: {
    backgroundColor: COLORS.statusDanger,
    borderRadius: 10,
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    justifyContent: "center",
    alignItems: "center",
  },
  chatUnreadPillText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 10.5,
  },
  chatSupportAlertPill: {
    backgroundColor: COLORS.brandPeachSoft,
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
  },
  chatSupportAlertText: {
    fontFamily: FONTS.bold,
    color: COLORS.brandPeachDark,
    fontSize: 10.5,
  },
  supportUnreadNotice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.sm,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginTop: 8,
  },
  supportUnreadNoticeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },

  dateText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 10,
    marginTop: 2,
  },
  actionColumn: {
    width: "100%",
    gap: 4,
  },
  completeButtonLocked: {
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    alignItems: "center",
  },
  completeButtonLockedText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
  },
  earlyCloseHint: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 16,
  },

  sectionHeaderBlock: {
    width: "100%",
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  historyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  historySubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  payoutReceiptPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  payoutReceiptText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.statusSuccess,
    flex: 1,
  },
  archivedPrivacyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  historyPrivacyNote: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    fontStyle: "italic",
    flex: 1,
  },
  auditMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  auditMetaText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusSuccess,
    flex: 1,
  },

  profileCard: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.card,
  },
  profileCardTitle: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  profileCardSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 19,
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
    backgroundColor: COLORS.bgCanvas,
    marginBottom: 15,
  },
  inputWarn: {
    borderColor: COLORS.statusWarn,
    backgroundColor: COLORS.statusWarnSoft,
  },
  textArea: {
    height: 96,
    textAlignVertical: "top",
  },
  bioWarnRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: -10,
    marginBottom: 14,
  },
  bioWarnText: {
    flex: 1,
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusWarn,
    lineHeight: 17,
  },
  bioHelperText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: -10,
    marginBottom: 14,
    lineHeight: 16,
  },
  currencyInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgCanvas,
    marginBottom: 15,
    overflow: "hidden",
  },
  currencyPrefix: {
    paddingHorizontal: 13,
    paddingVertical: 12,
    backgroundColor: COLORS.bgSubtle,
    fontFamily: FONTS.bold,
    color: COLORS.textSecondary,
    fontSize: 14,
    borderRightWidth: 1,
    borderRightColor: COLORS.borderSubtle,
  },
  currencyInput: {
    flex: 1,
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: COLORS.bgSubtle,
    marginVertical: 18,
  },
  availabilityHelperText: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 16,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    gap: 8,
  },
  sectionHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  selectionCountBadge: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  selectionCountText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  quickSelectBtn: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSubtle,
  },
  quickSelectBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  gridBlock: {
    marginBottom: 18,
  },
  trasnocheOptInBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.sm,
    padding: 10,
    marginTop: 10,
  },
  trasnocheOptInHint: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  saveButtonSuccess: {
    backgroundColor: COLORS.brandSage,
  },
  profileTermsLinkBtn: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalClosePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  bankModalCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 20,
    width: "100%",
    maxWidth: 480,
    maxHeight: "88%",
    ...SHADOWS.modal,
  },
  bankModalTitle: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },

  confirmModalCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 22,
    width: "100%",
    maxWidth: 440,
    ...SHADOWS.modal,
  },
  confirmIconCircleSage: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 12,
  },
  confirmIconCircleDanger: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 12,
  },
  confirmModalTitle: {
    fontFamily: FONTS.bold,
    fontSize: 19,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  confirmModalSub: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 14,
  },
  confirmSummaryBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 12,
    gap: 4,
  },
  confirmSummaryLine: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  confirmSummaryMoney: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 14.5,
    color: COLORS.statusSuccess,
    marginTop: 4,
  },
  confirmWarningBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 16,
  },
  confirmWarningText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  confirmDangerBox: {
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 16,
  },
  confirmDangerText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.statusDanger,
    lineHeight: 18,
  },
  confirmSecondaryBtn: {
    paddingVertical: 10,
    alignItems: "center",
  },
  confirmSecondaryBtnText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textSecondary,
    fontSize: 14,
  },

  notificationsModal: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 20,
    width: "100%",
    maxWidth: 480,
    maxHeight: "80%",
    ...SHADOWS.modal,
  },
  notificationsHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
    paddingBottom: 12,
  },
  notificationsModalTitle: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
  },
  markAllReadText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandIndigo,
  },
  notificationCard: {
    padding: 13,
    backgroundColor: COLORS.bgCanvas,
    borderRadius: RADII.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  notificationUnread: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  notificationHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  notificationTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: COLORS.brandIndigo,
  },
  notificationMessage: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 5,
  },
  notificationDate: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textMuted,
  },

  chatModalContent: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    width: "100%",
    maxWidth: 480,
    height: "82%",
    overflow: "hidden",
    ...SHADOWS.modal,
  },
  chatHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
  },
  chatHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  chatAvatarSmall: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  chatModalName: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: COLORS.textPrimary,
  },
  onlineStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 1,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.brandSage,
  },
  onlineStatusText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.brandSageDark,
  },
  chatScroll: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
  },
  emptyChatText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: "center",
    marginTop: 28,
    lineHeight: 20,
  },
  messageBubble: {
    maxWidth: "82%",
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    marginBottom: 8,
  },
  messageMe: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.brandIndigo,
    borderBottomRightRadius: 4,
  },
  messageThem: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderBottomLeftRadius: 4,
  },
  messageSupport: {
    alignSelf: "stretch",
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1.25,
    borderColor: COLORS.brandPeach,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 10,
  },
  supportHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  supportBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  supportBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  supportMessageText: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    lineHeight: 19,
  },
  messageText: {
    fontFamily: FONTS.regular,
    fontSize: 14.5,
    lineHeight: 20,
  },
  messageTextMe: {
    color: COLORS.textInverse,
  },
  messageTextThem: {
    color: COLORS.textPrimary,
  },
  msgMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  msgTimeMe: {
    fontFamily: FONTS.regular,
    fontSize: 10,
    color: "#CFD5EB",
  },
  msgTimeThem: {
    fontFamily: FONTS.regular,
    fontSize: 10,
    color: COLORS.textMuted,
  },
  msgTimeSupport: {
    fontFamily: FONTS.medium,
    fontSize: 10,
    color: COLORS.brandPeachDark,
  },
  msgCheckSent: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: "#CFD5EB",
  },
  msgCheckRead: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: "#7AC1AE",
  },
  typingIndicatorBar: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    backgroundColor: COLORS.bgCanvas,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  typingIndicatorText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    fontStyle: "italic",
    color: COLORS.brandIndigo,
  },
  chatInputRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
    gap: 8,
  },
  chatInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14.5,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.bgCanvas,
  },
  chatSendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.brandIndigo,
    alignItems: "center",
    justifyContent: "center",
  },
});
