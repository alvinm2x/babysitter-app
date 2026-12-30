import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import AddressAutocompleteInput, {
  ResolvedPlaceData,
} from "@/components/AddressAutocompleteInput";
import BrandLogo from "@/components/BrandLogo";
import DateCalendarPicker, {
  buildDateInfo,
  SelectedDateInfo,
} from "@/components/DateCalendarPicker";
import ManualTransferModal from "@/components/ManualTransferModal";
import SitterAvatar from "@/components/SitterAvatar";
import TermsModal from "@/components/TermsModal";
import TimeRangePicker from "@/components/TimeRangePicker";
import VerificationTrustCard from "@/components/VerificationTrustCard";
import {
  BADGE_TONES,
  BUTTON_STYLES,
  COLORS,
  FONTS,
  RADII,
  SHADOWS,
} from "@/theme/tokens";
import {
  consumeLandingSearchDraft,
  LandingSearchDraft,
} from "@/utils/authRouting";
import { isAvatarUnlockedForJob } from "@/utils/avatarUtils";
import { TERMS_VERSION } from "@/utils/chileBankUtils";
import {
  calculateCommissionSplit,
  DEFAULT_COMMISSION_RATE,
  DEFAULT_PAYMENT_MODE,
  fetchAppPaymentSettings,
  normalizePaymentMode,
  PaymentMode,
  resolveRequestFinancials,
} from "@/utils/pricingUtils";
import { supabase } from "@/utils/supabase";
import {
  AVAILABLE_START_TIMES,
  buildGoogleCalendarDates,
  formatChileDateTime,
  formatCompletedByRole,
  formatDurationLabel,
  formatJobTimeRange,
  getDurationHours,
  getHoursFromTimeRange,
  getJobPhaseInfo,
  getRequiredShiftsForRange,
  getShortDateLabelFromJobDate,
  getValidEndTimeOptions,
  isEndTimeNextDay,
  isOvernightTimeRange,
  minutesToHHMM,
  timeToMinutes,
} from "@/utils/timeUtils";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Landmark,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Star,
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

const FILTER_ZONES = [
  "Todas",
  "Las Condes",
  "Providencia",
  "Vitacura",
  "Santiago Centro",
  "Lo Barnechea",
  "Ñuñoa",
  "La Reina",
  "Peñalolén",
];

const PARENT_COMMUNES = [
  "Las Condes",
  "Providencia",
  "Vitacura",
  "Santiago Centro",
  "Lo Barnechea",
  "Ñuñoa",
  "La Reina",
  "Peñalolén",
  "Otra",
];

interface SitterReviewItem {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  author_label?: string | null;
  commune?: string | null;
}

const normalizeText = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const resolveLandingZone = (commune?: string | null): string => {
  const norm = normalizeText(String(commune || "").trim());
  if (!norm) return "Todas";
  if (norm === "santiago") return "Santiago Centro";
  const matched = FILTER_ZONES.find(
    (z) => z !== "Todas" && normalizeText(z) === norm,
  );
  return matched || "Todas";
};

const resolveLandingSchedulePreset = (
  draft: LandingSearchDraft,
): {
  dateInfo: SelectedDateInfo;
  startTime: string;
  endTime: string;
} => {
  const hours = Math.min(12, Math.max(2, Math.round(draft.hours || 4)));
  let startMins: number;

  if (draft.moment === "day") {
    startMins = hours >= 10 ? 9 * 60 : 10 * 60;
  } else if (draft.moment === "overnight") {
    startMins = 21 * 60;
    if (startMins + hours * 60 <= 24 * 60) {
      startMins = Math.min(23 * 60, 25 * 60 - hours * 60);
    }
    if (startMins + hours * 60 > 30 * 60) {
      startMins = 30 * 60 - hours * 60;
    }
  } else {
    startMins = hours >= 12 ? 18 * 60 : 19 * 60;
  }

  const startTime = minutesToHHMM(startMins);
  const desiredEndMins = (startMins + hours * 60) % (24 * 60);
  const desiredEndTime = minutesToHHMM(desiredEndMins);

  const validEndOptions = getValidEndTimeOptions(startTime);
  const matchedEnd = validEndOptions.find(
    (opt) => opt.value === desiredEndTime,
  );
  const endTime =
    matchedEnd?.value ||
    (validEndOptions.length > 0 ? validEndOptions[0].value : desiredEndTime);

  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const targetDate = new Date(now);
  if (startMins <= currentMins + 30) {
    targetDate.setDate(targetDate.getDate() + 1);
  }

  return {
    dateInfo: buildDateInfo(targetDate),
    startTime,
    endTime,
  };
};

const detectCommuneFromAddress = (address?: string | null): string => {
  const norm = normalizeText(String(address || ""));
  if (!norm) return "";
  for (const commune of PARENT_COMMUNES) {
    if (commune === "Otra") continue;
    if (norm.includes(normalizeText(commune))) {
      return commune;
    }
  }
  return "";
};

const formatAddressWithCommune = (rawAddress: string, commune: string) => {
  const cleanAddr = rawAddress.trim().replace(/,\s*$/, "");
  if (!commune || commune === "Otra") return cleanAddr;
  if (normalizeText(cleanAddr).includes(normalizeText(commune))) {
    return cleanAddr;
  }
  return cleanAddr ? `${cleanAddr}, ${commune}` : commune;
};

const MAX_BOOKING_DAYS_AHEAD = 30;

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

const formatReviewDate = (iso?: string | null) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-CL", {
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
};

const stripSupportPrefix = (content?: string) => {
  return String(content || "").replace(/^\[Soporte[^\]]*\]:\s*/i, "");
};

const formatExperienceLabel = (years?: number | string | null) => {
  const n = Number(years);
  if (!Number.isFinite(n) || n <= 0) return "Menos de 1 año exp.";
  return n === 1 ? "1 año exp." : `${n} años exp.`;
};

export default function ParentHomeScreen() {
  const router = useRouter();
  const { requestId: paramRequestId, openChat: paramOpenChat } =
    useLocalSearchParams<{
      requestId?: string;
      openChat?: string;
    }>();

  const mainScrollRef = useRef<ScrollView | null>(null);
  const cardPositionsRef = useRef<{ [key: string]: number }>({});
  const chatScrollRef = useRef<ScrollView | null>(null);
  const handledParamRequestIdRef = useRef<string | null>(null);
  const handledOpenChatIdRef = useRef<string | null>(null);
  const appliedLandingDraftRef = useRef<boolean>(false);

  // Refs para Chat 2.0 (badges en vivo + typing broadcast)
  const currentUserIdRef = useRef<string | null>(null);
  const activeRequestIdsRef = useRef<string[]>([]);
  const isChatOpenRef = useRef<boolean>(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const typingChannelRef = useRef<any>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // TASA DE COMISIÓN Y MODO DE PAGO DINÁMICOS (#40 + #17 FASE 2A)
  const [activeCommissionRate, setActiveCommissionRate] = useState<number>(
    DEFAULT_COMMISSION_RATE,
  );
  const [appPaymentMode, setAppPaymentMode] =
    useState<PaymentMode>(DEFAULT_PAYMENT_MODE);

  // MODAL DE TRANSFERENCIA TENPO (#17 FASE 2A)
  const [manualTransferTarget, setManualTransferTarget] = useState<{
    requestId: string;
    sitterName: string;
    jobDate?: string;
    jobTime?: string;
  } | null>(null);

  // RELOJ REACTIVO Y MODALES DE CIERRE PROTEGIDO (#29 FASE 1)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmCompleteTarget, setConfirmCompleteTarget] = useState<{
    sitter: any;
    reqData: any;
    reqTotal: number;
    reqHoursLabel: string;
    isEarlyClose: boolean;
    isPilotFree: boolean;
  } | null>(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState<{
    sitter: any;
    reqData: any;
    hasStarted: boolean;
  } | null>(null);

  // TÉRMINOS Y CONDICIONES AUDITABLES (#17 FASE 1 + 2A + #30 + #36 + #40)
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [termsHighlightSection, setTermsHighlightSection] = useState<
    "mandate" | "cancellation" | "privacy" | "verification" | undefined
  >(undefined);
  const [termsCommissionRate, setTermsCommissionRate] = useState<
    number | undefined
  >(undefined);
  const [termsPaymentMode, setTermsPaymentMode] = useState<
    PaymentMode | undefined
  >(undefined);
  const [acceptedTermsInModal, setAcceptedTermsInModal] =
    useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<"nannies" | "history" | "profile">(
    "nannies",
  );
  const [highlightedRequestId, setHighlightedRequestId] = useState<
    string | null
  >(null);
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [loadingData, setLoadingData] = useState(true);

  const [defaultTodayDate] = useState<SelectedDateInfo>(() =>
    buildDateInfo(new Date()),
  );
  const [selectedZone, setSelectedZone] = useState<string>("Todas");
  const [selectedGlobalDate, setSelectedGlobalDate] =
    useState<SelectedDateInfo>(defaultTodayDate);
  const [selectedGlobalStartTime, setSelectedGlobalStartTime] =
    useState<string>("09:00");
  const [selectedGlobalEndTime, setSelectedGlobalEndTime] =
    useState<string>("11:00");

  const [babysitters, setBabysitters] = useState<any[]>([]);
  const [completedCountsMap, setCompletedCountsMap] = useState<{
    [sitterId: string]: number;
  }>({});
  const [myRequests, setMyRequests] = useState<{ [key: string]: any }>({});
  const [activeRequestsList, setActiveRequestsList] = useState<any[]>([]);
  const [historyRequests, setHistoryRequests] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [requestingId, setRequestingId] = useState<string | null>(null);

  const [selectedSitter, setSelectedSitter] = useState<any | null>(null);
  const [showModalPriceBreakdown, setShowModalPriceBreakdown] =
    useState<boolean>(false);
  const [expandedBreakdownIds, setExpandedBreakdownIds] = useState<{
    [key: string]: boolean;
  }>({});

  // RESEÑAS ESCRITAS VISIBLES EN EL PERFIL DE LA NIÑERA (#38)
  const [sitterReviews, setSitterReviews] = useState<SitterReviewItem[]>([]);
  const [loadingSitterReviews, setLoadingSitterReviews] =
    useState<boolean>(false);
  const [showAllSitterReviews, setShowAllSitterReviews] =
    useState<boolean>(false);
  const [reviewedRequestIds, setReviewedRequestIds] = useState<{
    [reqId: string]: boolean;
  }>({});

  const [reviewingSitter, setReviewingSitter] = useState<any | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>("");
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);

  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [activeChatSitter, setActiveChatSitter] = useState<any | null>(null);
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

  // PERFIL DE PADRES + GEOLOCALIZACIÓN (#28)
  const [parentProfile, setParentProfile] = useState<{
    phone: string;
    address: string;
    address_detail: string;
    commune: string;
    google_place_id: string | null;
    lat: number | null;
    lng: number | null;
    approx_lat: number | null;
    approx_lng: number | null;
    children_info: string;
    emergency_contact: string;
  }>({
    phone: "",
    address: "",
    address_detail: "",
    commune: "",
    google_place_id: null,
    lat: null,
    lng: null,
    approx_lat: null,
    approx_lng: null,
    children_info: "",
    emergency_contact: "",
  });
  const [selectedParentCommune, setSelectedParentCommune] =
    useState<string>("");
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaveSuccess, setProfileSaveSuccess] = useState(false);

  // ESTADOS DEL GATEKEEPER JUST-IN-TIME (ÍTEM #22 FASE 1 & 2 + #31 TRASNOCHE)
  const [showOnboardingGateModal, setShowOnboardingGateModal] = useState(false);
  const [pendingSitterIdForGate, setPendingSitterIdForGate] = useState<
    string | null
  >(null);
  const [savingGateProfile, setSavingGateProfile] = useState(false);

  const openTermsModal = (
    section?: "mandate" | "cancellation" | "privacy" | "verification",
    rate?: number,
    mode?: PaymentMode,
  ) => {
    setTermsHighlightSection(section);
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

  const isAddressVerified = Boolean(
    parentProfile.google_place_id &&
    parentProfile.lat !== null &&
    parentProfile.lng !== null,
  );
  const effectiveCommune = (
    parentProfile.commune ||
    selectedParentCommune ||
    detectCommuneFromAddress(parentProfile.address)
  ).trim();
  const shouldShowManualCommuneChips = !isAddressVerified || !effectiveCommune;

  const hasCustomFilters =
    selectedZone !== "Todas" ||
    selectedGlobalDate.value !== defaultTodayDate.value ||
    selectedGlobalStartTime !== "09:00" ||
    selectedGlobalEndTime !== "11:00";

  // ESTADOS CALCULADOS DE HORARIO Y TRASNOCHE (#31)
  const isSelectedOvernight = isEndTimeNextDay(
    selectedGlobalStartTime,
    selectedGlobalEndTime,
  );
  const selectedDurationHours = getDurationHours(
    selectedGlobalStartTime,
    selectedGlobalEndTime,
  );
  const selectedDurationLabel = formatDurationLabel(selectedDurationHours);
  const globalAvailableEndTimes = getValidEndTimeOptions(
    selectedGlobalStartTime,
  );
  const sameDayShortLabel = getShortDateLabelFromJobDate(
    selectedGlobalDate.value,
    0,
  );
  const nextDayShortLabel = getShortDateLabelFromJobDate(
    selectedGlobalDate.value,
    1,
  );
  const requiredShiftsForSelection = getRequiredShiftsForRange(
    selectedGlobalStartTime,
    selectedGlobalEndTime,
  );
  const requiresTrasnoche = requiredShiftsForSelection.includes("Trasnoche");

  const handleResetFilters = () => {
    setSelectedZone("Todas");
    setSelectedGlobalDate(defaultTodayDate);
    setSelectedGlobalStartTime("09:00");
    setSelectedGlobalEndTime("11:00");
  };

  const handleAddressTextChange = (text: string) => {
    setParentProfile((prev) => ({
      ...prev,
      address: text,
      commune: "",
      google_place_id: null,
      lat: null,
      lng: null,
      approx_lat: null,
      approx_lng: null,
    }));
  };

  const handleSelectResolvedPlace = (place: ResolvedPlaceData) => {
    setParentProfile((prev) => ({
      ...prev,
      address: place.address,
      commune: place.commune,
      google_place_id: place.google_place_id,
      lat: place.lat,
      lng: place.lng,
      approx_lat: place.approx_lat,
      approx_lng: place.approx_lng,
    }));
    if (place.commune) {
      setSelectedParentCommune(place.commune);
    }
  };

  const handleClearAddress = () => {
    setParentProfile((prev) => ({
      ...prev,
      address: "",
      commune: "",
      google_place_id: null,
      lat: null,
      lng: null,
      approx_lat: null,
      approx_lng: null,
    }));
    setSelectedParentCommune("");
  };

  const toggleBreakdown = (id: string) => {
    setExpandedBreakdownIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const loadCompletedCounts = async () => {
    try {
      const { data, error } = await supabase.rpc(
        "get_babysitter_completed_counts",
      );
      if (!error && Array.isArray(data)) {
        const nextMap: { [sitterId: string]: number } = {};
        data.forEach((row: any) => {
          if (row?.babysitter_id) {
            nextMap[String(row.babysitter_id)] =
              Number(row.completed_count) || 0;
          }
        });
        setCompletedCountsMap(nextMap);
      }
    } catch (err) {
      console.error("Error cargando conteo de turnos completados:", err);
    }
  };

  const loadSitterReviews = async (sitterId: string) => {
    setLoadingSitterReviews(true);
    setSitterReviews([]);
    setShowAllSitterReviews(false);
    try {
      const { data, error } = await supabase.rpc("get_babysitter_reviews", {
        p_babysitter_id: sitterId,
        p_limit: 10,
      });

      if (!error && Array.isArray(data)) {
        setSitterReviews(data as SitterReviewItem[]);
        return;
      }

      const { data: fallbackData, error: fallbackErr } = await supabase
        .from("reviews")
        .select("id, rating, comment, created_at")
        .eq("babysitter_id", sitterId)
        .order("created_at", { ascending: false })
        .limit(10);

      if (!fallbackErr && Array.isArray(fallbackData)) {
        setSitterReviews(
          fallbackData.map((r: any) => ({
            id: String(r.id),
            rating: Number(r.rating) || 5,
            comment: r.comment || null,
            created_at: r.created_at,
            author_label: "Familia verificada",
            commune: null,
          })),
        );
      }
    } catch (err) {
      console.error("Error cargando reseñas de niñera:", err);
    } finally {
      setLoadingSitterReviews(false);
    }
  };

  // HANDOFF DE BÚSQUEDA DESDE LA PORTADA LANDING 2.0 (#43 FASE 2)
  useEffect(() => {
    if (appliedLandingDraftRef.current) return;
    appliedLandingDraftRef.current = true;

    const draft = consumeLandingSearchDraft();
    if (!draft) return;

    const nextZone = resolveLandingZone(draft.commune);
    const preset = resolveLandingSchedulePreset(draft);

    setSelectedZone(nextZone);
    setSelectedGlobalDate(preset.dateInfo);
    setSelectedGlobalStartTime(preset.startTime);
    setSelectedGlobalEndTime(preset.endTime);

    if (!paramRequestId && !paramOpenChat) {
      setActiveTab("nannies");
    }
  }, []);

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
      }
      if (!uid) return;

      const [receiptsRes, msgsRes] = await Promise.all([
        supabase
          .from("chat_read_receipts")
          .select("request_id, last_read_at")
          .in("request_id", reqIds)
          .eq("user_id", uid)
          .eq("reader_role", "parent"),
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
      console.error("Error cargando no leídos (parent):", err);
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
      }
      if (!uid) return;

      const nowIso = new Date().toISOString();
      await supabase.from("chat_read_receipts").upsert(
        {
          request_id: reqId,
          user_id: uid,
          reader_role: "parent",
          last_read_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "request_id,user_id,reader_role" },
      );
    } catch (err) {
      console.error("Error marcando chat como leído (parent):", err);
    }
  };

  const loadCounterpartReadReceipt = async (reqId: string) => {
    try {
      const { data, error } = await supabase
        .from("chat_read_receipts")
        .select("last_read_at")
        .eq("request_id", reqId)
        .eq("reader_role", "babysitter")
        .order("last_read_at", { ascending: false })
        .limit(1);

      if (!error && data && data[0]?.last_read_at) {
        setCounterpartLastReadAt(data[0].last_read_at);
      } else if (!error) {
        setCounterpartLastReadAt(null);
      }
    } catch (err) {
      console.error("Error leyendo recibo de contraparte:", err);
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
          role: "parent",
          name: "La familia",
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

  const openChatForSitter = (sitter: any, reqId?: string) => {
    if (!reqId) return;
    setActiveChatSitter(sitter);
    setActiveRequestId(reqId);
    setCounterpartLastReadAt(null);
    setTypingIndicatorText(null);
    setIsChatOpen(true);
    markChatAsRead(reqId);
  };

  // ATERRIZAJE INTELIGENTE POR ?requestId=<ID> (ÍTEM #20 FASE 2 — UNA SOLA VEZ)
  useEffect(() => {
    if (!paramRequestId) return;
    const targetId = String(paramRequestId);
    if (handledParamRequestIdRef.current === targetId) return;

    const foundInHistory = historyRequests.find(
      (item) => String(item.id) === targetId,
    );
    const foundInActive = activeRequestsList.find(
      (req: any) => String(req.id) === targetId,
    );

    if (!foundInHistory && !foundInActive) return;
    if (foundInActive && loadingData) return;

    handledParamRequestIdRef.current = targetId;
    setActiveTab(foundInHistory ? "history" : "nannies");
    setHighlightedRequestId(targetId);

    setTimeout(() => {
      const targetY = cardPositionsRef.current[targetId];
      if (typeof targetY === "number" && mainScrollRef.current) {
        mainScrollRef.current.scrollTo({
          y: Math.max(0, targetY - 24),
          animated: true,
        });
      }
    }, 450);
  }, [
    paramRequestId,
    activeRequestsList,
    historyRequests,
    babysitters,
    loadingData,
  ]);

  // APERTURA DIRECTA DE CHAT DESDE CORREO POR ?openChat=<requestId> (ÍTEM #35 FASE 3)
  useEffect(() => {
    if (!paramOpenChat) return;
    const targetId = String(paramOpenChat);
    if (handledOpenChatIdRef.current === targetId) return;

    const foundReq = activeRequestsList.find(
      (req: any) => String(req.id) === targetId,
    );
    if (!foundReq) return;

    handledOpenChatIdRef.current = targetId;

    const openTargetChat = async () => {
      let sitterObj = babysitters.find(
        (s) => String(s.id) === String(foundReq.babysitter_id),
      );

      if (!sitterObj && foundReq.babysitter_id) {
        const { data } = await supabase
          .from("babysitter_profiles")
          .select("id, first_name, last_name, phone, avatar_path")
          .eq("id", foundReq.babysitter_id)
          .maybeSingle();
        if (data) sitterObj = data;
      }

      setActiveTab("nannies");
      setHighlightedRequestId(targetId);
      openChatForSitter(
        sitterObj || { id: foundReq.babysitter_id, first_name: "Niñera" },
        String(foundReq.id),
      );
    };

    openTargetChat();
  }, [paramOpenChat, activeRequestsList, babysitters]);

  useEffect(() => {
    let reqSubscription: any = null;
    let notifSubscription: any = null;
    let bgMsgSubscription: any = null;

    const initDataAndRealtime = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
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
      }

      await Promise.all([
        loadAppPaymentSettings(),
        loadMyRequests(),
        loadHistoryRequests(),
        loadParentProfile(),
        loadNotifications(),
        loadCompletedCounts(),
      ]);

      if (user) {
        supabase.removeChannel(supabase.channel("parent_realtime_updates"));
        supabase.removeChannel(supabase.channel("parent_realtime_notifs"));
        supabase.removeChannel(supabase.channel("parent_realtime_bg_msgs"));

        reqSubscription = supabase
          .channel("parent_realtime_updates")
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "job_requests",
              filter: "parent_id=eq." + user.id,
            },
            () => {
              loadMyRequests();
              loadHistoryRequests();
              loadCompletedCounts();
            },
          )
          .subscribe();

        notifSubscription = supabase
          .channel("parent_realtime_notifs")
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

        bgMsgSubscription = supabase
          .channel("parent_realtime_bg_msgs")
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "messages",
            },
            (payload) => {
              const incoming: any = payload.new;
              if (incoming?.support_thread_id) return;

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

      const channelName = "parent_chat_" + activeRequestId;
      const receiptChannelName = "parent_receipts_" + activeRequestId;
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
            if (row?.reader_role === "babysitter" && row?.last_read_at) {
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
          if (!payload || payload.role === "parent") return;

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
              : `${payload.name || activeChatSitter?.first_name || "La niñera"} está escribiendo...`;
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

  useEffect(() => {
    loadBabysitters();
  }, [
    selectedZone,
    selectedGlobalDate,
    selectedGlobalStartTime,
    selectedGlobalEndTime,
  ]);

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
    if (!textToSend || !activeRequestId || !activeChatSitter || sendingMessage)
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
        receiver_id: activeChatSitter.id,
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
            receiver_id: activeChatSitter.id,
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

      await sendNotificationToSitter(
        activeChatSitter.id,
        "💬 Nuevo Mensaje",
        "El padre te ha enviado un mensaje en el chat.",
      );
    } catch (err: any) {
      showAlert("Error al enviar", err.message);
    } finally {
      setSendingMessage(false);
    }
  };

  const sendNotificationToSitter = async (
    sitterId: string,
    title: string,
    message: string,
  ) => {
    try {
      await supabase
        .from("notifications")
        .insert([{ user_id: sitterId, title: title, message: message }]);
    } catch (err) {
      console.error("Error al enviar notificación", err);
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

  const handleGlobalStartTimeChange = (newStartTime: string) => {
    const prevDurationMins = Math.round(
      getDurationHours(selectedGlobalStartTime, selectedGlobalEndTime) * 60,
    );
    const validEndOptions = getValidEndTimeOptions(newStartTime);

    setSelectedGlobalStartTime(newStartTime);

    if (validEndOptions.length === 0) return;

    const stillValid = validEndOptions.find(
      (opt) => opt.value === selectedGlobalEndTime,
    );
    if (stillValid) return;

    const targetExtendedMins = timeToMinutes(newStartTime) + prevDurationMins;
    const minOpt = validEndOptions[0];
    const maxOpt = validEndOptions[validEndOptions.length - 1];

    if (targetExtendedMins <= minOpt.extendedMinutes) {
      setSelectedGlobalEndTime(minOpt.value);
    } else if (targetExtendedMins >= maxOpt.extendedMinutes) {
      setSelectedGlobalEndTime(maxOpt.value);
    } else {
      setSelectedGlobalEndTime(minutesToHHMM(targetExtendedMins));
    }
  };

  const loadBabysitters = async () => {
    setLoadingData(true);
    try {
      let query = supabase
        .from("babysitter_profiles")
        .select("*")
        .eq("verification_status", "approved")
        .eq("is_active", true)
        .order("rating", { ascending: false, nullsFirst: false });

      if (selectedZone !== "Todas") {
        query = query.ilike("location_zone", "%" + selectedZone + "%");
      }

      query = query.contains("available_days", [selectedGlobalDate.dayName]);

      const shiftsRequired = getRequiredShiftsForRange(
        selectedGlobalStartTime,
        selectedGlobalEndTime,
      );
      query = query.contains("available_shifts", shiftsRequired);

      const { data, error } = await query;
      if (error) throw error;

      const validSitters = (data || []).filter((s) => {
        const isApprovedActive =
          s.verification_status === "approved" && s.is_active !== false;
        const hasMinRate = Number(s.hourly_rate) >= 10000;
        const hasFullName = Boolean(
          s.first_name?.trim() && s.last_name?.trim(),
        );
        const hasPhone = String(s.phone || "").replace(/\D/g, "").length >= 8;
        const hasBio = Boolean(s.bio && String(s.bio).trim());
        const hasZone = Boolean(
          Array.isArray(s.location_zone)
            ? s.location_zone.length > 0
            : String(s.location_zone || "").trim(),
        );
        return (
          isApprovedActive &&
          hasMinRate &&
          hasFullName &&
          hasPhone &&
          hasBio &&
          hasZone
        );
      });

      setBabysitters(validSitters);
    } catch (error: any) {
      console.error("Error al cargar niñeras:", error.message);
    } finally {
      setLoadingData(false);
    }
  };

  const loadMyRequests = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      currentUserIdRef.current = user.id;

      const { data, error } = await supabase
        .from("job_requests")
        .select(
          "id, babysitter_id, status, job_date, job_time, total_amount, commission_rate, platform_fee, babysitter_payout, payment_mode, transfer_discount_clp, payable_amount_clp, parent_marked_paid_at, parent_payment_note, payment_status, payment_expires_at, payment_confirmed_at, scheduled_start_at, scheduled_end_at, completed_at, completed_by_role, terms_version, terms_accepted_at, created_at",
        )
        .eq("parent_id", user.id)
        .in("status", ["pending", "accepted"])
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = data || [];
      const requestsMap: { [key: string]: any } = {};
      const reqIds: string[] = [];
      rows.forEach((req) => {
        if (req.id) reqIds.push(String(req.id));
        const existing = requestsMap[req.babysitter_id];
        if (
          !existing ||
          (existing.status !== "accepted" && req.status === "accepted")
        ) {
          requestsMap[req.babysitter_id] = req;
        }
      });

      activeRequestIdsRef.current = reqIds;
      setActiveRequestsList(rows);
      setMyRequests(requestsMap);
      loadUnreadStats(reqIds, user.id);
    } catch (error: any) {
      console.error("Error al cargar solicitudes:", error.message);
    }
  };

  const loadHistoryRequests = async () => {
    setLoadingHistory(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data: reqs, error } = await supabase
        .from("job_requests")
        .select("*")
        .eq("parent_id", user.id)
        .in("status", ["completed", "rejected", "dismissed"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (!reqs || reqs.length === 0) {
        setHistoryRequests([]);
        setReviewedRequestIds({});
        setLoadingHistory(false);
        return;
      }

      const sitterIds = Array.from(
        new Set(reqs.map((r) => r.babysitter_id).filter(Boolean)),
      );
      let sittersMap: { [key: string]: any } = {};

      if (sitterIds.length > 0) {
        const { data: sittersData, error: sittersErr } = await supabase
          .from("babysitter_profiles")
          .select("id, first_name, last_name, location_zone, hourly_rate")
          .in("id", sitterIds);
        if (!sittersErr && sittersData)
          sittersData.forEach((s) => {
            sittersMap[s.id] = s;
          });
      }

      // Detectar qué turnos completados ya tienen reseña publicada (#38)
      try {
        const completedIds = reqs
          .filter((r) => r.status === "completed")
          .map((r) => r.id);
        if (completedIds.length > 0) {
          const { data: myRevs, error: myRevsErr } = await supabase
            .from("reviews")
            .select("request_id")
            .eq("parent_id", user.id)
            .in("request_id", completedIds);
          if (!myRevsErr && Array.isArray(myRevs)) {
            const nextReviewed: { [reqId: string]: boolean } = {};
            myRevs.forEach((row: any) => {
              if (row?.request_id) {
                nextReviewed[String(row.request_id)] = true;
              }
            });
            setReviewedRequestIds(nextReviewed);
          }
        } else {
          setReviewedRequestIds({});
        }
      } catch {
        // Silencioso si request_id no estuviera disponible
      }

      const combined = reqs.map((r) => ({
        ...r,
        babysitter_profiles: sittersMap[r.babysitter_id] || {},
      }));
      setHistoryRequests(combined);
    } catch (error: any) {
      console.error("Error al cargar historial:", error.message);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleOpenSitterModal = (sitter: any) => {
    setSelectedSitter(sitter);
    setShowModalPriceBreakdown(false);
    setAcceptedTermsInModal(false);
    if (sitter?.id) {
      loadSitterReviews(String(sitter.id));
    } else {
      setSitterReviews([]);
    }
    fetchAppPaymentSettings().then((settings) => {
      setAppPaymentMode(settings.paymentMode);
      setActiveCommissionRate(
        settings.paymentMode === "pilot_free"
          ? 0
          : settings.activeCommissionRate,
      );
    });
  };

  const handleInitiateRequestBabysitter = (babysitterId: string) => {
    if (!acceptedTermsInModal) {
      showAlert(
        "Aceptación requerida",
        "Por favor marca la casilla de Términos del Servicio y Política de Cancelación antes de enviar tu solicitud.",
      );
      return;
    }

    const durationHours = getDurationHours(
      selectedGlobalStartTime,
      selectedGlobalEndTime,
    );

    if (durationHours < 2) {
      showAlert(
        "Duración insuficiente",
        "El servicio requiere un mínimo de 2 horas.",
      );
      return;
    }

    if (durationHours > 12) {
      showAlert(
        "Duración máxima excedida",
        "Cada turno puede tener un máximo de 12 horas continuas.",
      );
      return;
    }

    const hasPhone =
      parentProfile.phone && parentProfile.phone.replace(/\D/g, "").length >= 8;
    const hasAddress =
      parentProfile.address && parentProfile.address.trim().length >= 5;
    const hasCommune = Boolean(
      parentProfile.commune ||
      selectedParentCommune ||
      detectCommuneFromAddress(parentProfile.address),
    );
    const hasChildrenInfo =
      parentProfile.children_info &&
      parentProfile.children_info.trim().length >= 2;
    const hasEmergencyContact = Boolean(
      parentProfile.emergency_contact &&
      parentProfile.emergency_contact.trim().length >= 5,
    );
    const missingNightEmergency = isSelectedOvernight && !hasEmergencyContact;

    if (
      !hasPhone ||
      !hasAddress ||
      !hasCommune ||
      !hasChildrenInfo ||
      missingNightEmergency
    ) {
      if (
        !parentProfile.commune &&
        !selectedParentCommune &&
        selectedZone !== "Todas"
      ) {
        setSelectedParentCommune(selectedZone);
      }
      setPendingSitterIdForGate(babysitterId);
      setShowOnboardingGateModal(true);
      return;
    }

    confirmRequestBabysitter(babysitterId);
  };

  const handleSaveGateAndSubmitRequest = async () => {
    const cleanDigits = (parentProfile.phone || "").replace(/\D/g, "");
    if (cleanDigits.length < 8) {
      showAlert(
        "Teléfono requerido",
        "Por favor ingresa un número de teléfono (WhatsApp) válido para coordinar el turno.",
      );
      return;
    }
    if (!parentProfile.address || parentProfile.address.trim().length < 5) {
      showAlert(
        "Dirección requerida",
        "Por favor indica tu dirección exacta (solo se revelará cuando la reserva esté confirmada).",
      );
      return;
    }
    const resolvedCommune = (
      parentProfile.commune ||
      selectedParentCommune ||
      detectCommuneFromAddress(parentProfile.address)
    ).trim();
    if (!resolvedCommune) {
      showAlert(
        "Comuna requerida",
        "Elige una sugerencia de dirección o selecciona tu comuna abajo para que la niñera evalúe su traslado.",
      );
      return;
    }
    if (
      !parentProfile.children_info ||
      parentProfile.children_info.trim().length < 2
    ) {
      showAlert(
        "Información de los niños requerida",
        "Indica brevemente cuántos niños son y sus edades (ej: 1 niño de 3 años).",
      );
      return;
    }
    if (
      isSelectedOvernight &&
      (!parentProfile.emergency_contact ||
        parentProfile.emergency_contact.trim().length < 5)
    ) {
      showAlert(
        "Contacto de emergencia obligatorio",
        "Para turnos que cruzan la medianoche (trasnoche) necesitamos un nombre y teléfono de respaldo ante cualquier eventualidad.",
      );
      return;
    }

    setSavingGateProfile(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("No hay sesión activa");

      const finalAddress = isAddressVerified
        ? parentProfile.address.trim()
        : formatAddressWithCommune(parentProfile.address, resolvedCommune);
      const cleanCommune =
        resolvedCommune && resolvedCommune !== "Otra" ? resolvedCommune : null;
      const cleanDetail = (parentProfile.address_detail || "").trim();

      const updates = {
        id: user.id,
        phone: parentProfile.phone.trim(),
        address: finalAddress,
        address_detail: cleanDetail || null,
        commune: cleanCommune,
        google_place_id: parentProfile.google_place_id,
        lat: parentProfile.lat,
        lng: parentProfile.lng,
        approx_lat: parentProfile.approx_lat,
        approx_lng: parentProfile.approx_lng,
        children_info: parentProfile.children_info.trim(),
        emergency_contact: (parentProfile.emergency_contact || "").trim(),
        updated_at: new Date(),
      };

      const { error } = await supabase.from("parent_profiles").upsert(updates);
      if (error) throw error;

      setParentProfile((prev) => ({
        ...prev,
        address: finalAddress,
        address_detail: cleanDetail,
        commune: cleanCommune || "",
      }));
      setShowOnboardingGateModal(false);
      const targetSitterId = pendingSitterIdForGate || selectedSitter?.id;
      setPendingSitterIdForGate(null);

      if (targetSitterId) {
        await confirmRequestBabysitter(targetSitterId);
      }
    } catch (error: any) {
      showAlert("Error al guardar tus datos", error.message);
    } finally {
      setSavingGateProfile(false);
    }
  };

  // CREACIÓN INMUTABLE DE RESERVAS EN JOB_REQUESTS (#17 FASE 1 + 2A + #40)
  const confirmRequestBabysitter = async (babysitterId: string) => {
    const durationHours = getDurationHours(
      selectedGlobalStartTime,
      selectedGlobalEndTime,
    );

    if (durationHours < 2) {
      showAlert(
        "Duración insuficiente",
        "El servicio requiere un mínimo de 2 horas.",
      );
      return;
    }

    if (durationHours > 12) {
      showAlert(
        "Duración máxima excedida",
        "Cada turno puede tener un máximo de 12 horas continuas.",
      );
      return;
    }

    const hourlyRate = Number(selectedSitter?.hourly_rate) || 10000;
    const totalAmount = Math.round(durationHours * hourlyRate);
    const timeRangeString = formatJobTimeRange(
      selectedGlobalStartTime,
      selectedGlobalEndTime,
    );

    setRequestingId(babysitterId);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("No hay sesión activa");

      const settings = await fetchAppPaymentSettings(true);
      const isPilot = settings.paymentMode === "pilot_free";
      const effectiveRate = isPilot ? 0 : settings.activeCommissionRate;
      setAppPaymentMode(settings.paymentMode);
      setActiveCommissionRate(effectiveRate);

      const {
        fee: platformFee,
        payout: babysitterPayout,
        commissionRate,
      } = calculateCommissionSplit(totalAmount, effectiveRate);

      const { data: existingPending, error: checkError } = await supabase
        .from("job_requests")
        .select("id")
        .eq("parent_id", user.id)
        .eq("babysitter_id", babysitterId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (checkError) throw checkError;

      const nowIso = new Date().toISOString();
      const jobDetails = {
        status: "pending",
        job_date: selectedGlobalDate.value,
        job_time: timeRangeString,
        total_amount: totalAmount,
        commission_rate: commissionRate,
        platform_fee: platformFee,
        babysitter_payout: babysitterPayout,
        payment_mode: settings.paymentMode,
        payment_status: isPilot ? "not_required" : "unpaid",
        terms_version: TERMS_VERSION,
        terms_accepted_at: nowIso,
      };

      if (existingPending) {
        const { error: updateError } = await supabase
          .from("job_requests")
          .update(jobDetails)
          .eq("id", existingPending.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase
          .from("job_requests")
          .insert([
            { parent_id: user.id, babysitter_id: babysitterId, ...jobDetails },
          ]);
        if (insertError) throw insertError;
      }

      showAlert(
        "¡Solicitud enviada!",
        "Has solicitado a esta niñera para el " +
          selectedGlobalDate.value +
          " de " +
          timeRangeString +
          ".\nTotal estimado: " +
          formatCLP(totalAmount),
      );
      loadMyRequests();
      setSelectedSitter(null);

      await sendNotificationToSitter(
        babysitterId,
        isSelectedOvernight
          ? "🌙 Nueva Solicitud Trasnoche"
          : "Nueva Solicitud",
        "Un padre te ha enviado una solicitud de trabajo para el " +
          selectedGlobalDate.value +
          " (" +
          timeRangeString +
          " · " +
          formatCLP(babysitterPayout) +
          (isPilot ? " pago directo)." : " líquidos)."),
      );
    } catch (error: any) {
      showAlert("Error", error.message);
    } finally {
      setRequestingId(null);
    }
  };

  const handleCompleteRequest = async (
    babysitterId: string,
    reqId?: string,
    isPilotFree = false,
  ) => {
    const busyKey = reqId || babysitterId;
    setActionBusyId(busyKey);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      let updateQuery = supabase
        .from("job_requests")
        .update({
          status: "completed",
          payment_status: isPilotFree ? "not_required" : "ready_for_payout",
          completed_by_role: "parent",
        })
        .eq("parent_id", user.id);

      if (reqId) {
        updateQuery = updateQuery.eq("id", reqId);
      } else {
        updateQuery = updateQuery.eq("babysitter_id", babysitterId);
      }

      const { error } = await updateQuery;
      if (error) throw error;

      setConfirmCompleteTarget(null);
      await loadMyRequests();
      loadHistoryRequests();
      loadCompletedCounts();
      showAlert(
        "¡Servicio completado!",
        isPilotFree
          ? "El turno finalizó y ya puedes calificar la atención en tu historial."
          : "El pago ha pasado a liberación y ahora puedes calificar la atención en tu historial.",
      );
      await sendNotificationToSitter(
        babysitterId,
        "Trabajo Completado",
        isPilotFree
          ? "La familia ha marcado el servicio como completado. ¡Buen trabajo!"
          : "El padre ha marcado el servicio como completado y tu pago está listo para liquidación (24–48h hábiles). ¡Buen trabajo!",
      );
    } catch (error: any) {
      setConfirmCompleteTarget(null);
      showAlert("No se puede finalizar todavía", error.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelRequest = async (babysitterId: string, reqId?: string) => {
    const busyKey = reqId || babysitterId;
    setActionBusyId(busyKey);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      let cancelQuery = supabase
        .from("job_requests")
        .update({
          status: "dismissed",
          cancelled_by_role: "parent",
        })
        .eq("parent_id", user.id);

      if (reqId) {
        cancelQuery = cancelQuery.eq("id", reqId);
      } else {
        cancelQuery = cancelQuery.eq("babysitter_id", babysitterId);
      }

      const { error } = await cancelQuery;
      if (error) throw error;

      setConfirmCancelTarget(null);
      await loadMyRequests();
      loadHistoryRequests();
      await sendNotificationToSitter(
        babysitterId,
        "Solicitud Cancelada",
        "El padre ha cancelado la solicitud de trabajo.",
      );
    } catch (error: any) {
      setConfirmCancelTarget(null);
      showAlert("Error al cancelar", error.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenWhatsApp = (sitter: any, phone: string) => {
    const cleanPhone = String(phone).replace(/[^0-9]/g, "");
    const msg = encodeURIComponent(
      "Hola " +
        sitter.first_name +
        ", vi tu perfil en MiBabysitter y me gustaría coordinar los detalles de la solicitud.",
    );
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

  const submitReview = async () => {
    if (!reviewingSitter) return;
    setSubmittingReview(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("No hay sesión activa");

      const sitterIdToReview =
        reviewingSitter.babysitter_id || reviewingSitter.id;
      const relatedRequestId = reviewingSitter.babysitter_id
        ? reviewingSitter.id
        : null;
      const cleanComment = reviewComment.trim();

      const reviewPayload: any = {
        babysitter_id: sitterIdToReview,
        parent_id: user.id,
        rating: reviewRating,
        comment: cleanComment,
      };
      if (relatedRequestId) {
        reviewPayload.request_id = relatedRequestId;
      }

      let { error: revError } = await supabase
        .from("reviews")
        .insert([reviewPayload]);

      if (
        revError &&
        relatedRequestId &&
        String(revError.message || "")
          .toLowerCase()
          .includes("request_id")
      ) {
        delete reviewPayload.request_id;
        const retry = await supabase.from("reviews").insert([reviewPayload]);
        revError = retry.error;
      }

      if (revError) {
        if (revError.code === "23505") {
          showAlert(
            "Turno ya calificado",
            "Ya publicaste una reseña para este servicio.",
          );
          setReviewingSitter(null);
          loadHistoryRequests();
          return;
        }
        throw revError;
      }

      const { data: allReviews, error: fetchErr } = await supabase
        .from("reviews")
        .select("rating")
        .eq("babysitter_id", sitterIdToReview);
      if (fetchErr) throw fetchErr;

      const totalReviews = allReviews.length;
      const sumRatings = allReviews.reduce((acc, curr) => acc + curr.rating, 0);
      const newAverage = Number((sumRatings / totalReviews).toFixed(1));

      const { error: updateErr } = await supabase
        .from("babysitter_profiles")
        .update({ rating: newAverage, reviews_count: totalReviews })
        .eq("id", sitterIdToReview);
      if (updateErr) throw updateErr;

      if (relatedRequestId) {
        setReviewedRequestIds((prev) => ({
          ...prev,
          [String(relatedRequestId)]: true,
        }));
      }

      showAlert("¡Gracias!", "Tu reseña ha sido publicada con éxito.");
      setReviewingSitter(null);
      setReviewComment("");
      setReviewRating(5);
      loadBabysitters();
      loadHistoryRequests();

      await sendNotificationToSitter(
        sitterIdToReview,
        "Nueva Calificación",
        "¡Has recibido una nueva calificación de " +
          reviewRating +
          " estrellas!",
      );
    } catch (error: any) {
      showAlert("Error", error.message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const loadParentProfile = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from("parent_profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (error && error.code !== "PGRST116") return;
      if (data) {
        const loadedAddr = data.address || "";
        const loadedCommune =
          data.commune || detectCommuneFromAddress(loadedAddr);
        setParentProfile({
          phone: data.phone || "",
          address: loadedAddr,
          address_detail: data.address_detail || "",
          commune: data.commune || "",
          google_place_id: data.google_place_id || null,
          lat: typeof data.lat === "number" ? data.lat : null,
          lng: typeof data.lng === "number" ? data.lng : null,
          approx_lat:
            typeof data.approx_lat === "number" ? data.approx_lat : null,
          approx_lng:
            typeof data.approx_lng === "number" ? data.approx_lng : null,
          children_info: data.children_info || "",
          emergency_contact: data.emergency_contact || "",
        });
        setSelectedParentCommune(loadedCommune);
      }
    } catch (error) {}
  };

  const handleSaveProfile = async () => {
    setProfileLoading(true);
    setProfileSaveSuccess(false);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("No hay sesión activa");

      const resolvedCommune = (
        parentProfile.commune ||
        selectedParentCommune ||
        detectCommuneFromAddress(parentProfile.address)
      ).trim();

      const finalAddress = isAddressVerified
        ? parentProfile.address.trim()
        : formatAddressWithCommune(parentProfile.address, resolvedCommune);
      const cleanCommune =
        resolvedCommune && resolvedCommune !== "Otra" ? resolvedCommune : null;
      const cleanDetail = (parentProfile.address_detail || "").trim();

      const updates = {
        id: user.id,
        phone: parentProfile.phone.trim(),
        address: finalAddress,
        address_detail: cleanDetail || null,
        commune: cleanCommune,
        google_place_id: parentProfile.google_place_id,
        lat: parentProfile.lat,
        lng: parentProfile.lng,
        approx_lat: parentProfile.approx_lat,
        approx_lng: parentProfile.approx_lng,
        children_info: parentProfile.children_info.trim(),
        emergency_contact: parentProfile.emergency_contact.trim(),
        updated_at: new Date(),
      };
      const { error } = await supabase.from("parent_profiles").upsert(updates);
      if (error) throw error;
      setParentProfile((prev) => ({
        ...prev,
        address: finalAddress,
        address_detail: cleanDetail,
        commune: cleanCommune || "",
      }));
      setProfileSaveSuccess(true);
      setTimeout(() => setProfileSaveSuccess(false), 3000);
    } catch (error: any) {
      showAlert("Error", error.message);
    } finally {
      setProfileLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoadingAuth(true);
    const { error } = await supabase.auth.signOut();
    setLoadingAuth(false);
    if (!error) router.replace("/");
  };

  const unreadNotificationsCount = notifications.filter(
    (n) => !n.is_read,
  ).length;

  const isGlobalPilotFree = appPaymentMode === "pilot_free";
  const modalDurationHours = selectedDurationHours;
  const modalDurationLabel = selectedDurationLabel;
  const modalHourlyRate = Number(selectedSitter?.hourly_rate) || 10000;
  const modalTotalAmount = Math.round(modalDurationHours * modalHourlyRate);
  const modalSplit = calculateCommissionSplit(
    modalTotalAmount,
    isGlobalPilotFree ? 0 : activeCommissionRate,
  );
  const modalPlatformFee = modalSplit.fee;
  const modalSitterNet = modalSplit.payout;
  const modalCompletedCount = selectedSitter?.id
    ? completedCountsMap[String(selectedSitter.id)] || 0
    : 0;
  const selectedSitterReqData = selectedSitter?.id
    ? myRequests[selectedSitter.id]
    : null;
  const modalPhotoUnlocked = isAvatarUnlockedForJob(
    selectedSitterReqData?.status,
    selectedSitterReqData?.payment_status,
  );

  const activeChatReq =
    activeRequestsList.find(
      (r) => String(r.id) === String(activeRequestId || ""),
    ) || (activeChatSitter?.id ? myRequests[activeChatSitter.id] : null);
  const chatPhotoUnlocked = isAvatarUnlockedForJob(
    activeChatReq?.status,
    activeChatReq?.payment_status,
  );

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
          label: "Pago Protegido",
          isProtected: true,
          ...BADGE_TONES.verified,
        };
      case "ready_for_payout":
        return {
          label: "En proceso de liberación (24–48h hábiles)",
          isProtected: false,
          ...BADGE_TONES.overnight,
        };
      case "paid_out":
        return {
          label: "Liquidado a la niñera",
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
          label: "Reembolsado",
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
              label: "Transferencia avisada · Validando abono",
              isProtected: false,
              ...BADGE_TONES.overnight,
            }
          : {
              label: "Pendiente de Pago Protegido",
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
            size={30}
            subtitle="Panel de Familias"
          />

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconActionButton}
              onPress={() => setShowNotifications(true)}
              accessibilityLabel="Ver notificaciones"
              activeOpacity={0.8}
            >
              <Bell size={19} color={COLORS.textPrimary} strokeWidth={1.9} />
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
                  size={18}
                  color={COLORS.textSecondary}
                  strokeWidth={1.9}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* TABS PEGAJOSAS */}
        <View style={styles.stickyTabsWrapper}>
          <View style={styles.tabsContainer}>
            <TouchableOpacity
              style={[styles.tab, activeTab === "nannies" && styles.activeTab]}
              onPress={() => setActiveTab("nannies")}
              activeOpacity={0.85}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabText,
                  activeTab === "nannies" && styles.activeTabText,
                ]}
              >
                Buscar Niñeras
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, activeTab === "history" && styles.activeTab]}
              onPress={() => {
                setActiveTab("history");
                loadHistoryRequests();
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

        {activeTab === "nannies" && (
          <View style={styles.contentArea}>
            <View style={styles.filtersContainer}>
              <View style={styles.filtersHeaderRow}>
                <View style={styles.filtersHeaderLeft}>
                  <SlidersHorizontal
                    size={16}
                    color={COLORS.brandIndigo}
                    strokeWidth={2}
                  />
                  <Text style={styles.filtersHeaderTitle}>
                    Filtros de búsqueda
                  </Text>
                </View>

                <View style={styles.filtersHeaderActions}>
                  <View
                    style={[
                      styles.activeFilterBadge,
                      isSelectedOvernight && styles.activeFilterBadgeNight,
                    ]}
                  >
                    {isSelectedOvernight ? (
                      <Moon
                        size={12}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                    ) : (
                      <Clock
                        size={12}
                        color={COLORS.brandPeachDark}
                        strokeWidth={2}
                      />
                    )}
                    <Text
                      style={[
                        styles.activeFilterBadgeText,
                        isSelectedOvernight &&
                          styles.activeFilterBadgeTextNight,
                      ]}
                    >
                      {selectedDurationLabel}
                    </Text>
                  </View>
                  {hasCustomFilters && (
                    <TouchableOpacity
                      style={styles.clearFiltersBtn}
                      onPress={handleResetFilters}
                    >
                      <Text style={styles.clearFiltersBtnText}>Limpiar</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterLabel}>
                  1. ¿Qué día necesitas la niñera?
                </Text>
                <DateCalendarPicker
                  selectedDate={selectedGlobalDate}
                  onSelectDate={setSelectedGlobalDate}
                  maxDaysAhead={MAX_BOOKING_DAYS_AHEAD}
                />
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterLabel}>
                  2. Horario (mín. 2 hrs · máx. 12 hrs)
                </Text>
                <TimeRangePicker
                  startTime={selectedGlobalStartTime}
                  endTime={selectedGlobalEndTime}
                  startOptions={AVAILABLE_START_TIMES}
                  endOptions={globalAvailableEndTimes}
                  onChangeStart={handleGlobalStartTimeChange}
                  onChangeEnd={setSelectedGlobalEndTime}
                  minDurationHours={2}
                  maxDurationHours={12}
                  sameDayLabel={sameDayShortLabel}
                  nextDayLabel={nextDayShortLabel}
                  isEndNextDay={isSelectedOvernight}
                />

                {isSelectedOvernight && (
                  <View style={styles.overnightFilterBanner}>
                    <Moon
                      size={14}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                    <Text style={styles.overnightFilterBannerText}>
                      Turno trasnoche: {sameDayShortLabel}{" "}
                      {selectedGlobalStartTime} → {nextDayShortLabel}{" "}
                      {selectedGlobalEndTime} ({selectedDurationLabel})
                    </Text>
                  </View>
                )}
              </View>

              <View style={[styles.filterSection, { marginBottom: 0 }]}>
                <Text style={styles.filterLabel}>3. ¿En qué comuna?</Text>
                <AdaptiveChipGrid
                  options={FILTER_ZONES}
                  mode="single"
                  selected={selectedZone}
                  onSelect={setSelectedZone}
                  shape="pill"
                  maxVisible={5}
                  expandLabel="Otras comunas"
                  collapseLabel="Ver menos"
                />
              </View>
            </View>

            {/* MICRO-COPY DE CURADURÍA Y VERIFICACIÓN MANUAL (#30 FASE 2) */}
            <View style={styles.curatedNoticeRow}>
              <ShieldCheck
                size={14}
                color={COLORS.statusSuccess}
                strokeWidth={2.1}
              />
              <Text style={styles.curatedNoticeText}>
                Solo mostramos niñeras entrevistadas y verificadas manualmente
                por nuestro equipo.
              </Text>
            </View>

            {loadingData ? (
              <ActivityIndicator
                size="large"
                color={COLORS.brandIndigo}
                style={{ marginVertical: 32 }}
              />
            ) : babysitters.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  {requiresTrasnoche
                    ? "Aún no hay niñeras con turno Trasnoche activado para esta búsqueda."
                    : "Aún no tenemos niñeras disponibles para esta combinación."}
                </Text>
                <Text style={styles.emptySubText}>
                  {requiresTrasnoche
                    ? "Los turnos que pasan de las 00:00 solo muestran niñeras que habilitaron disponibilidad en madrugada (00:00–06:00). Prueba ampliando la comuna o ajustando el horario."
                    : "Prueba ampliando la comuna o ajustando el horario de tu búsqueda."}
                </Text>
                <View style={styles.emptyActionsRow}>
                  {selectedZone !== "Todas" && (
                    <TouchableOpacity
                      style={styles.emptyPrimaryBtn}
                      onPress={() => setSelectedZone("Todas")}
                    >
                      <Text style={styles.emptyPrimaryBtnText}>
                        Ver todas las comunas
                      </Text>
                    </TouchableOpacity>
                  )}
                  {hasCustomFilters && (
                    <TouchableOpacity
                      style={styles.emptySecondaryBtn}
                      onPress={handleResetFilters}
                    >
                      <RefreshCw
                        size={14}
                        color={COLORS.textPrimary}
                        strokeWidth={2}
                      />
                      <Text style={styles.emptySecondaryBtnText}>
                        Restablecer filtros
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              <View style={styles.listContainer}>
                <View style={styles.resultsSummaryRow}>
                  {isSelectedOvernight ? (
                    <Moon
                      size={14}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                  ) : (
                    <Calendar
                      size={14}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                  )}
                  <Text style={styles.resultsSummary}>
                    {babysitters.length}{" "}
                    {babysitters.length === 1
                      ? "niñera verificada disponible"
                      : "niñeras verificadas disponibles"}{" "}
                    · {selectedGlobalDate.label}, {selectedGlobalStartTime}–
                    {selectedGlobalEndTime}
                    {isSelectedOvernight ? " (+1d)" : ""}
                    {selectedZone !== "Todas" ? ` en ${selectedZone}` : ""}
                  </Text>
                </View>

                {babysitters.map((sitter) => {
                  const reqData = myRequests[sitter.id];
                  const requestStatus = reqData?.status;
                  const photoUnlocked = isAvatarUnlockedForJob(
                    reqData?.status,
                    reqData?.payment_status,
                  );
                  const isBusyThis =
                    actionBusyId === (reqData?.id || sitter.id);
                  const isHighlighted = Boolean(
                    reqData?.id && highlightedRequestId === String(reqData.id),
                  );
                  const unreadInfo = reqData?.id
                    ? unreadMap[String(reqData.id)] || {
                        count: 0,
                        hasSupport: false,
                      }
                    : { count: 0, hasSupport: false };
                  const rawPhone =
                    sitter.phone_number ||
                    sitter.phone ||
                    sitter.telefono ||
                    "";
                  const hasRating = Boolean(
                    sitter.rating && Number(sitter.rating) > 0,
                  );
                  const completedCount =
                    completedCountsMap[String(sitter.id)] || 0;

                  const phaseInfo =
                    requestStatus === "accepted"
                      ? getJobPhaseInfo(reqData, "parent", nowMs)
                      : null;

                  const reqHours = getHoursFromTimeRange(reqData?.job_time);
                  const reqHoursLabel = formatDurationLabel(reqHours);
                  const reqIsOvernight = isOvernightTimeRange(
                    reqData?.job_time,
                  );
                  const reqRate = Number(sitter.hourly_rate) || 10000;
                  const fallbackReqTotal = Math.round(reqHours * reqRate);
                  const reqFin = resolveRequestFinancials(
                    reqData,
                    activeCommissionRate,
                    fallbackReqTotal,
                  );
                  const reqTotal = reqFin.total;
                  const reqFee = reqFin.fee;
                  const reqNet = reqFin.payout;
                  const isExpanded = Boolean(
                    reqData?.id && expandedBreakdownIds[reqData.id],
                  );
                  const payBadge = getPaymentStatusBadge(
                    reqData?.payment_status,
                    reqData?.payment_mode,
                    reqData?.parent_marked_paid_at,
                  );

                  const isAwaitingPayment =
                    requestStatus === "accepted" &&
                    !reqFin.isPilotFree &&
                    reqData?.payment_status === "unpaid";
                  const isPaymentCleared =
                    requestStatus === "accepted" && !isAwaitingPayment;

                  const estimatedForSearch = Math.round(
                    selectedDurationHours * reqRate,
                  );

                  return (
                    <View
                      key={sitter.id}
                      onLayout={(e) => {
                        if (reqData?.id) {
                          cardPositionsRef.current[String(reqData.id)] =
                            e.nativeEvent.layout.y;
                        }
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

                      <TouchableOpacity
                        activeOpacity={0.78}
                        onPress={() => handleOpenSitterModal(sitter)}
                      >
                        <View style={styles.cardHeaderRow}>
                          <SitterAvatar
                            avatarPath={sitter.avatar_path}
                            unlocked={photoUnlocked}
                            firstName={sitter.first_name}
                            lastName={sitter.last_name}
                            size={46}
                            showExpandable={photoUnlocked}
                            isVerified={true}
                          />

                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={styles.cardName}>
                              {sitter.first_name} {sitter.last_name}
                            </Text>
                            <View style={styles.verifiedTagRow}>
                              <ShieldCheck
                                size={12}
                                color={COLORS.statusSuccess}
                                strokeWidth={2.2}
                              />
                              <Text style={styles.verifiedTagText}>
                                Perfil Verificado
                              </Text>
                            </View>
                            <View style={styles.zoneInlineRow}>
                              <MapPin
                                size={13}
                                color={COLORS.textMuted}
                                strokeWidth={1.9}
                              />
                              <Text style={styles.cardZone} numberOfLines={2}>
                                {sitter.location_zone}
                              </Text>
                            </View>
                          </View>

                          {hasRating ? (
                            <View style={styles.ratingBadge}>
                              <Star
                                size={12}
                                color={COLORS.statusWarn}
                                fill={COLORS.statusWarn}
                                strokeWidth={2}
                              />
                              <Text style={styles.ratingText}>
                                {Number(sitter.rating).toFixed(1)}
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.newProfileBadge}>
                              <Text style={styles.newProfileBadgeText}>
                                {completedCount === 0
                                  ? "Nuevo perfil"
                                  : "Sin reseñas"}
                              </Text>
                            </View>
                          )}
                        </View>

                        <Text style={styles.cardBio} numberOfLines={2}>
                          {sitter.bio}
                        </Text>

                        {Array.isArray(sitter.skills) &&
                          sitter.skills.length > 0 && (
                            <View style={styles.cardSkillsPreview}>
                              {sitter.skills
                                .slice(0, 3)
                                .map((skill: string, idx: number) => (
                                  <View key={idx} style={styles.skillMiniBadge}>
                                    <Text style={styles.skillMiniText}>
                                      {skill}
                                    </Text>
                                  </View>
                                ))}
                            </View>
                          )}
                      </TouchableOpacity>

                      <View style={styles.cardFooter}>
                        <View>
                          <Text style={styles.cardRate}>
                            {formatCLP(sitter.hourly_rate)}
                            <Text style={styles.cardRateUnit}> /hr</Text>
                          </Text>
                          {!requestStatus && (
                            <Text style={styles.cardEstimatedSub}>
                              {selectedDurationLabel} ·{" "}
                              {formatCLP(estimatedForSearch)}
                            </Text>
                          )}
                        </View>

                        <View style={styles.cardFooterRight}>
                          <View style={styles.expInlineRow}>
                            <Briefcase
                              size={13}
                              color={COLORS.textMuted}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.cardExp}>
                              {formatExperienceLabel(sitter.experience_years)}
                              {completedCount > 0
                                ? ` · ${completedCount} ${completedCount === 1 ? "turno" : "turnos"}`
                                : ""}
                            </Text>
                          </View>
                          {Boolean(requestStatus) && (
                            <TouchableOpacity
                              onPress={() => handleOpenSitterModal(sitter)}
                              style={styles.inlineProfileLinkBtn}
                            >
                              <Text style={styles.inlineProfileLinkText}>
                                Ver perfil
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      {!requestStatus && (
                        <TouchableOpacity
                          style={BUTTON_STYLES.primary}
                          onPress={() => handleOpenSitterModal(sitter)}
                          activeOpacity={0.85}
                        >
                          <View style={styles.btnContentRow}>
                            <Text style={BUTTON_STYLES.primaryText}>
                              Ver perfil y reservar
                            </Text>
                            <ChevronRight
                              size={17}
                              color={COLORS.textInverse}
                              strokeWidth={2.2}
                            />
                          </View>
                        </TouchableOpacity>
                      )}

                      {requestStatus === "accepted" && phaseInfo ? (
                        <View style={styles.statusBoxAccepted}>
                          <View
                            style={[
                              styles.acceptedBanner,
                              isAwaitingPayment && styles.awaitingPaymentBanner,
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
                              {isAwaitingPayment ? (
                                <Clock
                                  size={17}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2.1}
                                />
                              ) : (
                                <CheckCircle2
                                  size={17}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2.1}
                                />
                              )}
                              <Text
                                style={[
                                  styles.acceptedBannerTitle,
                                  isAwaitingPayment && {
                                    color: COLORS.brandPeachDark,
                                  },
                                ]}
                              >
                                {isAwaitingPayment
                                  ? reqData?.parent_marked_paid_at
                                    ? "Transferencia en validación"
                                    : "¡Aceptada! Completa tu pago"
                                  : reqFin.isPilotFree
                                    ? "Servicio confirmado · Piloto 0%"
                                    : "Servicio confirmado"}
                              </Text>
                            </View>

                            <Text
                              style={[
                                styles.acceptedBannerSub,
                                isAwaitingPayment && {
                                  color: COLORS.textSecondary,
                                },
                              ]}
                            >
                              {reqData?.job_date || "Día indicado"} ·{" "}
                              <Text style={styles.acceptedBannerBold}>
                                {reqData?.job_time || "Horario indicado"}
                              </Text>
                            </Text>

                            {isAwaitingPayment && (
                              <Text style={styles.awaitingPaymentSub}>
                                {reqData?.parent_marked_paid_at
                                  ? `Avisaste tu transferencia el ${formatChileDateTime(reqData.parent_marked_paid_at)}. Apenas se acredite se desbloqueará la foto verificada y WhatsApp.`
                                  : reqData?.payment_expires_at
                                    ? `Completa tu Pago Protegido antes del ${formatChileDateTime(reqData.payment_expires_at)} (CL) para desbloquear foto y WhatsApp.`
                                    : "Completa tu Pago Protegido para asegurar la reserva y desbloquear foto verificada y WhatsApp."}
                              </Text>
                            )}

                            {reqIsOvernight && (
                              <View style={styles.overnightTagPill}>
                                <Moon
                                  size={11}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={2}
                                />
                                <Text style={styles.overnightTagPillText}>
                                  Turno Trasnoche (+1 día)
                                </Text>
                              </View>
                            )}
                          </View>

                          {/* CTA PRINCIPAL DE TRANSFERENCIA TENPO (#17 FASE 2A) */}
                          {isAwaitingPayment &&
                            reqFin.paymentMode === "manual_escrow_tenpo" && (
                              <TouchableOpacity
                                style={[
                                  BUTTON_STYLES.primary,
                                  { width: "100%", marginBottom: 10 },
                                ]}
                                onPress={() =>
                                  setManualTransferTarget({
                                    requestId: String(reqData.id),
                                    sitterName:
                                      `${sitter.first_name || ""} ${sitter.last_name || ""}`.trim(),
                                    jobDate: reqData?.job_date,
                                    jobTime: reqData?.job_time,
                                  })
                                }
                                activeOpacity={0.85}
                              >
                                <View style={styles.btnContentRow}>
                                  <Landmark
                                    size={16}
                                    color={COLORS.textInverse}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.primaryText}>
                                    {reqData?.parent_marked_paid_at
                                      ? "Ver datos de transferencia"
                                      : `Completar Pago Protegido (${formatCLP(reqFin.payableAmount)})`}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            )}

                          {isAwaitingPayment &&
                            reqFin.paymentMode !== "manual_escrow_tenpo" && (
                              <View style={styles.flowPendingNotice}>
                                <Text style={styles.flowPendingNoticeText}>
                                  Pasarela automática en activación. Escríbenos
                                  por el chat del turno para coordinar el pago.
                                </Text>
                              </View>
                            )}

                          <TouchableOpacity
                            style={styles.breakdownToggleBtn}
                            onPress={() =>
                              reqData?.id && toggleBreakdown(reqData.id)
                            }
                            activeOpacity={0.8}
                          >
                            <View style={styles.breakdownToggleLeft}>
                              <ShieldCheck
                                size={14}
                                color={COLORS.brandPeachDark}
                                strokeWidth={2}
                              />
                              <Text style={styles.breakdownToggleText}>
                                {isAwaitingPayment &&
                                reqFin.transferDiscountClp > 0
                                  ? `A transferir: ${formatCLP(reqFin.payableAmount)}`
                                  : `Total: ${formatCLP(reqTotal)}`}
                              </Text>
                            </View>
                            <View style={styles.breakdownToggleRight}>
                              <Text style={styles.breakdownToggleArrow}>
                                {isExpanded ? "Ocultar" : "Detalle"}
                              </Text>
                              {isExpanded ? (
                                <ChevronUp
                                  size={15}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2}
                                />
                              ) : (
                                <ChevronDown
                                  size={15}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2}
                                />
                              )}
                            </View>
                          </TouchableOpacity>

                          {isExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Tarifa por hora
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqRate)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Duración agendada
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {reqHoursLabel}
                                </Text>
                              </View>
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  {reqFin.isPilotFree
                                    ? `Pago directo a ${sitter.first_name} (100%)`
                                    : `Pago líquido a ${sitter.first_name} (${reqFin.payoutLabel})`}
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqNet)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  {reqFin.isPilotFree
                                    ? "Comisión plataforma (Piloto 0%)"
                                    : `Servicio y Pago Protegido (${reqFin.feeLabel}${reqFin.commissionRate > 0 ? " IVA incl." : ""})`}
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqFee)}
                                </Text>
                              </View>
                              {reqFin.transferDiscountClp > 0 && (
                                <View style={styles.breakdownRow}>
                                  <Text style={styles.breakdownLabel}>
                                    Ajuste único de identificación
                                  </Text>
                                  <Text
                                    style={[
                                      styles.breakdownValue,
                                      { color: COLORS.statusSuccess },
                                    ]}
                                  >
                                    -{formatCLP(reqFin.transferDiscountClp)}
                                  </Text>
                                </View>
                              )}
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownTotalLabel}>
                                  {reqFin.transferDiscountClp > 0
                                    ? "Monto exacto a transferir"
                                    : "Total del servicio"}
                                </Text>
                                <Text style={styles.breakdownTotalValue}>
                                  {formatCLP(
                                    reqFin.transferDiscountClp > 0
                                      ? reqFin.payableAmount
                                      : reqTotal,
                                  )}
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

                          <View style={styles.secondaryActionsRow}>
                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.secondary,
                                styles.secondaryActionFlex,
                              ]}
                              onPress={() =>
                                openChatForSitter(sitter, reqData?.id)
                              }
                              activeOpacity={0.8}
                            >
                              <View style={styles.chatBtnContentRow}>
                                <MessageCircle
                                  size={16}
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
                                  "Servicio de Niñera: " + sitter.first_name,
                                  reqData?.job_date,
                                  reqData?.job_time,
                                  [
                                    parentProfile.address,
                                    parentProfile.address_detail,
                                  ]
                                    .filter(Boolean)
                                    .join(", "),
                                )
                              }
                              activeOpacity={0.8}
                            >
                              <View style={styles.chatBtnContentRow}>
                                <CalendarPlus
                                  size={16}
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
                                openChatForSitter(sitter, reqData?.id)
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

                          {isPaymentCleared && Boolean(rawPhone) && (
                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.secondary,
                                styles.fullWidthSecondaryBtn,
                              ]}
                              onPress={() =>
                                handleOpenWhatsApp(sitter, rawPhone)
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
                                  Coordinar por WhatsApp
                                </Text>
                              </View>
                            </TouchableOpacity>
                          )}

                          {phaseInfo.canComplete ? (
                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.primary,
                                styles.fullWidthPrimaryBtn,
                              ]}
                              onPress={() =>
                                setConfirmCompleteTarget({
                                  sitter,
                                  reqData,
                                  reqTotal,
                                  reqHoursLabel,
                                  isEarlyClose: phaseInfo.isEarlyCloseForParent,
                                  isPilotFree: reqFin.isPilotFree,
                                })
                              }
                              disabled={isBusyThis}
                              activeOpacity={0.85}
                            >
                              {isBusyThis ? (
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
                              disabled={isBusyThis}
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
                          )}

                          <TouchableOpacity
                            style={BUTTON_STYLES.ghostDanger}
                            onPress={() =>
                              setConfirmCancelTarget({
                                sitter,
                                reqData,
                                hasStarted: phaseInfo.hasStarted,
                              })
                            }
                            disabled={isBusyThis}
                          >
                            <Text style={BUTTON_STYLES.ghostDangerText}>
                              Cancelar reserva
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : requestStatus === "pending" ? (
                        <View style={styles.statusBoxPending}>
                          <View style={styles.pendingHeaderRow}>
                            <Clock
                              size={15}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2}
                            />
                            <Text style={styles.statusBoxTextPending}>
                              Solicitud enviada ·{" "}
                              {reqData?.job_date || "Pendiente"} (
                              {reqData?.job_time || ""})
                            </Text>
                          </View>

                          {reqIsOvernight && (
                            <View
                              style={[
                                styles.overnightTagPill,
                                { marginBottom: 8 },
                              ]}
                            >
                              <Moon
                                size={11}
                                color={COLORS.brandIndigo}
                                strokeWidth={2}
                              />
                              <Text style={styles.overnightTagPillText}>
                                Turno Trasnoche (+1 día)
                              </Text>
                            </View>
                          )}

                          <View style={styles.pendingPrivacyRow}>
                            <Lock
                              size={12}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2}
                            />
                            <Text style={styles.pendingPrivacyHint}>
                              Tu dirección exacta y WhatsApp permanecen ocultos
                              hasta que {sitter.first_name} acepte
                              {reqFin.isPilotFree
                                ? "."
                                : " y se confirme el Pago Protegido."}
                            </Text>
                          </View>

                          {unreadInfo.count > 0 && (
                            <TouchableOpacity
                              style={[
                                BUTTON_STYLES.secondary,
                                { width: "100%", marginBottom: 8 },
                              ]}
                              onPress={() =>
                                openChatForSitter(sitter, reqData?.id)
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

                          <TouchableOpacity
                            style={[
                              styles.breakdownToggleBtn,
                              { backgroundColor: COLORS.bgSurface },
                            ]}
                            onPress={() =>
                              reqData?.id && toggleBreakdown(reqData.id)
                            }
                          >
                            <Text style={styles.breakdownToggleText}>
                              Total estimado: {formatCLP(reqTotal)}
                            </Text>
                            <View style={styles.breakdownToggleRight}>
                              <Text style={styles.breakdownToggleArrow}>
                                {isExpanded ? "Ocultar" : "Detalle"}
                              </Text>
                              {isExpanded ? (
                                <ChevronUp
                                  size={15}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2}
                                />
                              ) : (
                                <ChevronDown
                                  size={15}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2}
                                />
                              )}
                            </View>
                          </TouchableOpacity>

                          {isExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Cálculo ({reqHoursLabel} ×{" "}
                                  {formatCLP(reqRate)})
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqTotal)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  {reqFin.isPilotFree
                                    ? "Comisión plataforma (Piloto 0%)"
                                    : `Servicio y Pago Protegido (${reqFin.feeLabel}${reqFin.commissionRate > 0 ? " IVA incl." : ""})`}
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqFee)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  {reqFin.isPilotFree
                                    ? "Pago directo a la niñera (100%)"
                                    : `Monto líquido para la niñera (${reqFin.payoutLabel})`}
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqNet)}
                                </Text>
                              </View>
                            </View>
                          )}

                          <TouchableOpacity
                            style={BUTTON_STYLES.ghostDanger}
                            onPress={() =>
                              handleCancelRequest(sitter.id, reqData?.id)
                            }
                            disabled={isBusyThis}
                          >
                            <Text style={BUTTON_STYLES.ghostDangerText}>
                              Cancelar solicitud
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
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
              <Text style={styles.sectionTitle}>Historial de servicios</Text>
              <Text style={styles.sectionSubtitle}>
                Consulta aquí tus turnos completados, desgloses de pago y
                calificaciones.
              </Text>
            </View>

            {loadingHistory ? (
              <ActivityIndicator
                size="large"
                color={COLORS.brandIndigo}
                style={{ marginVertical: 32 }}
              />
            ) : historyRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  Aún no tienes servicios en tu historial.
                </Text>
              </View>
            ) : (
              <View style={styles.listContainer}>
                {historyRequests.map((item) => {
                  const isHighlighted =
                    highlightedRequestId === String(item.id);
                  const sitter = item.babysitter_profiles || {};
                  const isCompleted = item.status === "completed";
                  const isRejected = item.status === "rejected";
                  const alreadyReviewed = Boolean(
                    reviewedRequestIds[String(item.id)],
                  );

                  const histHours = getHoursFromTimeRange(item.job_time);
                  const histHoursLabel = formatDurationLabel(histHours);
                  const histIsOvernight = isOvernightTimeRange(item.job_time);
                  const histRate = Number(sitter.hourly_rate) || 10000;
                  const fallbackHistTotal = Math.round(histHours * histRate);
                  const histFin = resolveRequestFinancials(
                    item,
                    activeCommissionRate,
                    fallbackHistTotal,
                  );
                  const histTotal = histFin.total;
                  const histFee = histFin.fee;
                  const histNet = histFin.payout;
                  const isHistExpanded = Boolean(
                    expandedBreakdownIds["hist_" + item.id],
                  );
                  const payBadge = getPaymentStatusBadge(
                    item.payment_status,
                    item.payment_mode,
                    item.parent_marked_paid_at,
                  );

                  return (
                    <View
                      key={item.id}
                      onLayout={(e) => {
                        cardPositionsRef.current[String(item.id)] =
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

                      <View style={styles.cardHeaderRow}>
                        {/* PRIVACIDAD ESCALONADA: EN HISTORIAL SIEMPRE VUELVE A INICIALES (#36) */}
                        <SitterAvatar
                          unlocked={false}
                          firstName={sitter.first_name}
                          lastName={sitter.last_name}
                          size={46}
                        />
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.cardName}>
                            {sitter.first_name || "Niñera"}{" "}
                            {sitter.last_name || ""}
                          </Text>
                          <View style={styles.zoneInlineRow}>
                            <MapPin
                              size={13}
                              color={COLORS.textMuted}
                              strokeWidth={1.9}
                            />
                            <Text style={styles.cardZone}>
                              {sitter.location_zone || "Sin zona"}
                            </Text>
                          </View>
                        </View>
                        <View
                          style={[
                            styles.statusPillBadge,
                            isCompleted
                              ? styles.statusPillCompleted
                              : styles.statusPillMuted,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isCompleted
                                ? styles.statusPillTextCompleted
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

                      <View style={styles.jobDetailsBox}>
                        <View style={styles.jobDetailRow}>
                          <Calendar
                            size={14}
                            color={COLORS.brandIndigo}
                            strokeWidth={1.9}
                          />
                          <Text style={styles.jobDetailsText}>
                            {item.job_date || "Fecha no especificada"}
                          </Text>
                        </View>
                        <View style={styles.jobDetailRow}>
                          <Clock
                            size={14}
                            color={COLORS.brandIndigo}
                            strokeWidth={1.9}
                          />
                          <Text style={styles.jobDetailsText}>
                            {item.job_time || "Horario no especificado"} (
                            {histHoursLabel})
                          </Text>
                        </View>
                        {histIsOvernight && (
                          <View
                            style={[
                              styles.overnightTagPill,
                              { alignSelf: "flex-start", marginTop: 4 },
                            ]}
                          >
                            <Moon
                              size={11}
                              color={COLORS.brandIndigo}
                              strokeWidth={2}
                            />
                            <Text style={styles.overnightTagPillText}>
                              Turno Trasnoche (+1 día)
                            </Text>
                          </View>
                        )}
                      </View>

                      <TouchableOpacity
                        style={styles.breakdownToggleBtn}
                        onPress={() => toggleBreakdown("hist_" + item.id)}
                      >
                        <View style={styles.breakdownToggleLeft}>
                          <ShieldCheck
                            size={14}
                            color={COLORS.brandPeachDark}
                            strokeWidth={2}
                          />
                          <Text style={styles.breakdownToggleText}>
                            Monto: {formatCLP(histTotal)}
                          </Text>
                        </View>
                        <View style={styles.breakdownToggleRight}>
                          <Text style={styles.breakdownToggleArrow}>
                            {isHistExpanded ? "Ocultar" : "Desglose"}
                          </Text>
                          {isHistExpanded ? (
                            <ChevronUp
                              size={15}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2}
                            />
                          ) : (
                            <ChevronDown
                              size={15}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2}
                            />
                          )}
                        </View>
                      </TouchableOpacity>

                      {isHistExpanded && (
                        <View style={styles.breakdownCard}>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Tarifa hora × {histHoursLabel}
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histTotal)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              {histFin.isPilotFree
                                ? "Pago directo niñera (100%)"
                                : `Pago líquido niñera (${histFin.payoutLabel})`}
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histNet)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              {histFin.isPilotFree
                                ? "Comisión plataforma (Piloto 0%)"
                                : `Servicio y Pago Protegido (${histFin.feeLabel}${histFin.commissionRate > 0 ? " IVA incl." : ""})`}
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histFee)}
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

                      {isCompleted && Boolean(item.completed_at) && (
                        <View style={styles.auditMetaRow}>
                          <CheckCircle2
                            size={13}
                            color={COLORS.statusSuccess}
                            strokeWidth={2}
                          />
                          <Text style={styles.auditMetaText}>
                            Finalizado por{" "}
                            {formatCompletedByRole(item.completed_by_role)} ·{" "}
                            {formatChileDateTime(item.completed_at)}
                          </Text>
                        </View>
                      )}

                      <Text style={styles.dateText}>
                        Registrado el{" "}
                        {new Date(item.created_at).toLocaleDateString("es-CL")}
                      </Text>

                      {isCompleted &&
                        (alreadyReviewed ? (
                          <View style={styles.reviewedDonePill}>
                            <CheckCircle2
                              size={15}
                              color={COLORS.statusSuccess}
                              strokeWidth={2.2}
                            />
                            <Text style={styles.reviewedDonePillText}>
                              Reseña publicada · ¡Gracias!
                            </Text>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={[
                              BUTTON_STYLES.primary,
                              { width: "100%", marginTop: 4 },
                            ]}
                            onPress={() => {
                              setReviewRating(5);
                              setReviewComment("");
                              setReviewingSitter(item);
                            }}
                            activeOpacity={0.85}
                          >
                            <View style={styles.btnContentRow}>
                              <Star
                                size={16}
                                color={COLORS.textInverse}
                                strokeWidth={2}
                              />
                              <Text style={BUTTON_STYLES.primaryText}>
                                Calificar niñera
                              </Text>
                            </View>
                          </TouchableOpacity>
                        ))}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {activeTab === "profile" && (
          <View style={styles.contentArea}>
            <View style={styles.profileCard}>
              <Text style={styles.sectionTitle}>Tus datos de contacto</Text>
              <Text style={styles.sectionSubtitle}>
                Esta información permite coordinar cada turno con seguridad.
              </Text>

              <View style={styles.privacyInfoBox}>
                <View style={styles.privacyHeaderRow}>
                  <Lock
                    size={14}
                    color={COLORS.brandPeachDark}
                    strokeWidth={2}
                  />
                  <Text style={styles.privacyInfoTitle}>
                    Privacidad protegida
                  </Text>
                </View>
                <Text style={styles.privacyInfoText}>
                  Antes de confirmar la reserva, la niñera solo ve tu{" "}
                  <Text style={styles.boldText}>comuna</Text>. Tu dirección
                  exacta y WhatsApp se revelan únicamente cuando el turno queda
                  confirmado
                  {isGlobalPilotFree ? "." : " con Pago Protegido."}
                </Text>
              </View>

              <Text style={styles.inputLabel}>Teléfono (WhatsApp)</Text>
              <TextInput
                style={styles.input}
                placeholder="+56 9 1234 5678"
                placeholderTextColor={COLORS.textMuted}
                value={parentProfile.phone}
                onChangeText={(text) =>
                  setParentProfile({ ...parentProfile, phone: text })
                }
                keyboardType="phone-pad"
              />

              <Text style={styles.inputLabel}>
                Dirección principal (calle y número, sin depto)
              </Text>
              <AddressAutocompleteInput
                value={parentProfile.address}
                commune={effectiveCommune}
                isVerified={isAddressVerified}
                placeholder="Ej: Av. Las Condes 9000"
                onChangeText={handleAddressTextChange}
                onSelectPlace={handleSelectResolvedPlace}
                onClear={handleClearAddress}
              />

              {shouldShowManualCommuneChips && (
                <View style={{ marginBottom: 16 }}>
                  <Text style={styles.inputLabel}>
                    Comuna (visible al solicitar — respaldo manual)
                  </Text>
                  <AdaptiveChipGrid
                    options={PARENT_COMMUNES}
                    mode="single"
                    selected={selectedParentCommune}
                    onSelect={setSelectedParentCommune}
                    shape="pill"
                    compact
                    maxVisible={6}
                    expandLabel="Más comunas"
                    collapseLabel="Ver menos"
                  />
                </View>
              )}

              <Text style={styles.inputLabel}>
                Depto / Casa / Block / Referencia (Opcional)
              </Text>
              <TextInput
                style={styles.input}
                placeholder="Ej: Depto 402, Torre B, tocar citófono 402"
                placeholderTextColor={COLORS.textMuted}
                value={parentProfile.address_detail}
                onChangeText={(text) =>
                  setParentProfile({ ...parentProfile, address_detail: text })
                }
              />

              <Text style={styles.inputLabel}>Información de los niños</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Ej: 2 niños (3 y 5 años). El mayor es alérgico al maní."
                placeholderTextColor={COLORS.textMuted}
                value={parentProfile.children_info}
                onChangeText={(text) =>
                  setParentProfile({ ...parentProfile, children_info: text })
                }
                multiline
                numberOfLines={3}
              />

              <Text style={styles.inputLabel}>
                Contacto de emergencia (obligatorio en turnos trasnoche)
              </Text>
              <TextInput
                style={styles.input}
                placeholder="Nombre y teléfono de un familiar"
                placeholderTextColor={COLORS.textMuted}
                value={parentProfile.emergency_contact}
                onChangeText={(text) =>
                  setParentProfile({
                    ...parentProfile,
                    emergency_contact: text,
                  })
                }
              />

              <TouchableOpacity
                style={[
                  BUTTON_STYLES.primary,
                  { marginTop: 6 },
                  profileSaveSuccess && styles.saveButtonSuccess,
                ]}
                onPress={handleSaveProfile}
                disabled={profileLoading}
                activeOpacity={0.85}
              >
                {profileLoading ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <View style={styles.btnContentRow}>
                    {profileSaveSuccess && (
                      <Check
                        size={17}
                        color={COLORS.textInverse}
                        strokeWidth={2.4}
                      />
                    )}
                    <Text style={BUTTON_STYLES.primaryText}>
                      {profileSaveSuccess
                        ? "Perfil guardado"
                        : "Guardar perfil"}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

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
                  Términos de Servicio, Pagos y Verificación ({TERMS_VERSION})
                </Text>
              </TouchableOpacity>

              <View style={styles.profileSignOutDivider} />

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

      {/* MODAL DE TRANSFERENCIA TENPO (#17 FASE 2A) */}
      <ManualTransferModal
        visible={Boolean(manualTransferTarget)}
        requestId={manualTransferTarget?.requestId || null}
        sitterName={manualTransferTarget?.sitterName}
        jobDate={manualTransferTarget?.jobDate}
        jobTime={manualTransferTarget?.jobTime}
        onClose={() => setManualTransferTarget(null)}
        onMarkedSent={() => loadMyRequests()}
      />

      {/* MODAL LEGAL DE TÉRMINOS, MANDATO, CANCELACIÓN Y VERIFICACIÓN */}
      <TermsModal
        visible={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        highlightSection={termsHighlightSection}
        commissionRate={termsCommissionRate ?? activeCommissionRate}
        paymentMode={termsPaymentMode ?? appPaymentMode}
      />

      {/* MODAL DOBLE CONFIRMACIÓN: FINALIZAR SERVICIO (#29 FASE 1) */}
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
                {confirmCompleteTarget.isEarlyClose
                  ? "¿Finalizar antes de término?"
                  : "¿Confirmar término del servicio?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                Estás finalizando el turno con{" "}
                <Text style={styles.boldText}>
                  {confirmCompleteTarget.sitter.first_name}{" "}
                  {confirmCompleteTarget.sitter.last_name}
                </Text>
                .
              </Text>

              <View style={styles.confirmSummaryBox}>
                <Text style={styles.confirmSummaryLine}>
                  {confirmCompleteTarget.reqData?.job_date || "Fecha agendada"}
                </Text>
                <Text style={styles.confirmSummaryLine}>
                  {confirmCompleteTarget.reqData?.job_time || "Horario"} (
                  {confirmCompleteTarget.reqHoursLabel})
                </Text>
                <Text style={styles.confirmSummaryMoney}>
                  {confirmCompleteTarget.isPilotFree
                    ? `Monto directo (Piloto 0%): ${formatCLP(confirmCompleteTarget.reqTotal)}`
                    : `Monto que pasa a liberación: ${formatCLP(confirmCompleteTarget.reqTotal)}`}
                </Text>
              </View>

              {confirmCompleteTarget.isEarlyClose && (
                <View style={styles.confirmEarlyCloseBox}>
                  <Text style={styles.confirmEarlyCloseTitle}>
                    Regreso anticipado
                  </Text>
                  <Text style={styles.confirmEarlyCloseText}>
                    Al finalizar antes del horario pactado se respeta el{" "}
                    <Text style={styles.boldText}>
                      100% del monto reservado (
                      {formatCLP(confirmCompleteTarget.reqTotal)})
                    </Text>
                    , ya que {confirmCompleteTarget.sitter.first_name} reservó
                    ese bloque completo para tu familia.
                  </Text>
                </View>
              )}

              <View style={styles.confirmInfoBox}>
                <Text style={styles.confirmInfoText}>
                  {confirmCompleteTarget.isPilotFree ? (
                    <>
                      Al confirmar, el turno pasará a tu{" "}
                      <Text style={styles.boldText}>Historial</Text> y podrás
                      calificar la atención de{" "}
                      {confirmCompleteTarget.sitter.first_name}.
                    </>
                  ) : (
                    <>
                      Al confirmar, el pago pasará a liquidación para la niñera
                      (24–48h hábiles) y podrás calificar su atención en tu{" "}
                      <Text style={styles.boldText}>Historial</Text>.
                    </>
                  )}
                </Text>
              </View>

              <TouchableOpacity
                style={[BUTTON_STYLES.primary, { marginBottom: 8 }]}
                onPress={() =>
                  handleCompleteRequest(
                    confirmCompleteTarget.sitter.id,
                    confirmCompleteTarget.reqData?.id,
                    confirmCompleteTarget.isPilotFree,
                  )
                }
                disabled={
                  actionBusyId ===
                  (confirmCompleteTarget.reqData?.id ||
                    confirmCompleteTarget.sitter.id)
                }
              >
                {actionBusyId ===
                (confirmCompleteTarget.reqData?.id ||
                  confirmCompleteTarget.sitter.id) ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <Text style={BUTTON_STYLES.primaryText}>
                    {confirmCompleteTarget.isPilotFree
                      ? "Sí, finalizar servicio"
                      : "Sí, finalizar y liberar pago"}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmSecondaryBtn}
                onPress={() => setConfirmCompleteTarget(null)}
                disabled={
                  actionBusyId ===
                  (confirmCompleteTarget.reqData?.id ||
                    confirmCompleteTarget.sitter.id)
                }
              >
                <Text style={styles.confirmSecondaryBtnText}>Volver</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL CONFIRMACIÓN: CANCELAR RESERVA CONFIRMADA (#29 FASE 1 + #17 POLÍTICA) */}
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
                  : "¿Cancelar esta reserva?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                {confirmCancelTarget.hasStarted
                  ? `Tu turno con ${confirmCancelTarget.sitter.first_name} ya comenzó. Si hubo algún inconveniente, te recomendamos escribir primero por el chat antes de cancelar.`
                  : `Vas a cancelar la reserva del ${confirmCancelTarget.reqData?.job_date || ""} con ${confirmCancelTarget.sitter.first_name}.`}
              </Text>

              <View style={styles.confirmDangerBox}>
                <Text style={styles.confirmDangerText}>
                  {confirmCancelTarget.reqData?.payment_status === "held" ? (
                    <>
                      <Text style={styles.boldText}>
                        Política de Cancelación:
                      </Text>{" "}
                      con ≥12h de anticipación (o dentro de los primeros 15 min
                      tras pagar) aplica reembolso 100%; con menos de 12h aplica
                      retención del 50% por bloqueo de agenda.
                    </>
                  ) : (
                    <>
                      <Text style={styles.boldText}>
                        Cancelación sin costo:
                      </Text>{" "}
                      al no existir un Pago Protegido acreditado, puedes
                      cancelar libremente y avisaremos de inmediato a la niñera.
                    </>
                  )}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    const cancelFin = resolveRequestFinancials(
                      confirmCancelTarget.reqData,
                      activeCommissionRate,
                    );
                    openTermsModal(
                      "cancellation",
                      cancelFin.commissionRate,
                      cancelFin.paymentMode,
                    );
                  }}
                  style={{ marginTop: 8 }}
                >
                  <Text style={styles.termsInlineLink}>
                    Ver detalle de Política de Cancelación →
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[BUTTON_STYLES.solidDanger, { marginBottom: 8 }]}
                onPress={() =>
                  handleCancelRequest(
                    confirmCancelTarget.sitter.id,
                    confirmCancelTarget.reqData?.id,
                  )
                }
                disabled={
                  actionBusyId ===
                  (confirmCancelTarget.reqData?.id ||
                    confirmCancelTarget.sitter.id)
                }
              >
                {actionBusyId ===
                (confirmCancelTarget.reqData?.id ||
                  confirmCancelTarget.sitter.id) ? (
                  <ActivityIndicator color={COLORS.textInverse} size="small" />
                ) : (
                  <Text style={BUTTON_STYLES.primaryText}>
                    Sí, cancelar reserva
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmSecondaryBtn}
                onPress={() => setConfirmCancelTarget(null)}
                disabled={
                  actionBusyId ===
                  (confirmCancelTarget.reqData?.id ||
                    confirmCancelTarget.sitter.id)
                }
              >
                <Text style={styles.confirmSecondaryBtnText}>
                  Volver y mantener reserva
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL DE PERFIL Y RESERVA CON CONFIANZA VERIFICABLE Y RESEÑAS (#30 + #36 + #38 + #17 + #40) */}
      {selectedSitter && (
        <Modal
          visible={!!selectedSitter}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSelectedSitter(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <TouchableOpacity
                style={styles.modalCornerClose}
                onPress={() => setSelectedSitter(null)}
                accessibilityLabel="Cerrar"
              >
                <X size={18} color={COLORS.textSecondary} strokeWidth={2.2} />
              </TouchableOpacity>

              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHeader}>
                  <View style={styles.modalAvatarWrap}>
                    <SitterAvatar
                      avatarPath={selectedSitter.avatar_path}
                      unlocked={modalPhotoUnlocked}
                      firstName={selectedSitter.first_name}
                      lastName={selectedSitter.last_name}
                      size={72}
                      showExpandable={modalPhotoUnlocked}
                      isVerified={true}
                    />
                  </View>
                  <Text style={styles.modalName}>
                    {selectedSitter.first_name} {selectedSitter.last_name}
                  </Text>

                  <View style={styles.modalVerifiedPill}>
                    <ShieldCheck
                      size={13}
                      color={COLORS.statusSuccess}
                      strokeWidth={2.2}
                    />
                    <Text style={styles.modalVerifiedPillText}>
                      Perfil Verificado por MiBabysitter
                    </Text>
                  </View>

                  <View style={styles.modalZoneRow}>
                    <MapPin
                      size={14}
                      color={COLORS.textMuted}
                      strokeWidth={1.9}
                    />
                    <Text style={styles.modalZone}>
                      {selectedSitter.location_zone}
                    </Text>
                  </View>

                  <View style={styles.modalStatsRow}>
                    <View style={styles.modalStatChip}>
                      {selectedSitter.rating &&
                      Number(selectedSitter.rating) > 0 ? (
                        <>
                          <Star
                            size={13}
                            color={COLORS.statusWarn}
                            fill={COLORS.statusWarn}
                            strokeWidth={2}
                          />
                          <Text style={styles.modalStatItem}>
                            {Number(selectedSitter.rating).toFixed(1)} (
                            {selectedSitter.reviews_count || 0})
                          </Text>
                        </>
                      ) : (
                        <>
                          <Star
                            size={13}
                            color={COLORS.textMuted}
                            strokeWidth={2}
                          />
                          <Text style={styles.modalStatItem}>
                            {modalCompletedCount === 0
                              ? "Nuevo perfil"
                              : "Sin reseñas"}
                          </Text>
                        </>
                      )}
                    </View>
                    <View style={styles.modalStatChip}>
                      <Briefcase
                        size={13}
                        color={COLORS.brandIndigo}
                        strokeWidth={1.9}
                      />
                      <Text style={styles.modalStatItem}>
                        {formatExperienceLabel(selectedSitter.experience_years)}
                      </Text>
                    </View>
                    {modalCompletedCount > 0 && (
                      <View style={styles.modalStatChip}>
                        <CheckCircle2
                          size={13}
                          color={COLORS.statusSuccess}
                          strokeWidth={2}
                        />
                        <Text style={styles.modalStatItem}>
                          {modalCompletedCount}{" "}
                          {modalCompletedCount === 1
                            ? "turno en MiBabysitter"
                            : "turnos en MiBabysitter"}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* TARJETA TRANSPARENTE DE VERIFICACIÓN (#30 FASE 2 + #36) */}
                <View style={styles.modalSection}>
                  <VerificationTrustCard
                    badges={selectedSitter.public_verification_badges}
                    verifiedAt={selectedSitter.verified_at}
                    hasAvatar={Boolean(selectedSitter.avatar_path)}
                    photoUnlocked={modalPhotoUnlocked}
                    onPressLegal={() => openTermsModal("verification")}
                  />
                </View>

                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Sobre mí</Text>
                  <Text style={styles.modalBioText}>{selectedSitter.bio}</Text>
                </View>

                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Habilidades</Text>
                  {Array.isArray(selectedSitter.skills) &&
                  selectedSitter.skills.length > 0 ? (
                    <View style={styles.skillsContainer}>
                      {selectedSitter.skills.map(
                        (skill: string, index: number) => (
                          <View key={index} style={styles.skillBadge}>
                            <Text style={styles.skillText}>{skill}</Text>
                          </View>
                        ),
                      )}
                    </View>
                  ) : (
                    <Text style={styles.modalEmptySkills}>
                      Sin habilidades registradas.
                    </Text>
                  )}
                </View>

                {/* RESEÑAS ESCRITAS DE FAMILIAS (#38) */}
                <View style={styles.modalSection}>
                  <View style={styles.reviewsSectionHeaderRow}>
                    <Text
                      style={[
                        styles.modalSectionTitle,
                        {
                          marginBottom: 0,
                          borderBottomWidth: 0,
                          paddingBottom: 0,
                        },
                      ]}
                    >
                      Reseñas de familias
                    </Text>
                    {sitterReviews.length > 0 && (
                      <View style={styles.reviewsCountPill}>
                        <Text style={styles.reviewsCountPillText}>
                          {sitterReviews.length}
                        </Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.reviewsSectionDivider} />

                  {loadingSitterReviews ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.brandIndigo}
                      style={{ marginVertical: 14 }}
                    />
                  ) : sitterReviews.length === 0 ? (
                    <View style={styles.reviewsEmptyBox}>
                      <Text style={styles.reviewsEmptyText}>
                        Aún no tiene reseñas escritas. Las opiniones verificadas
                        aparecen aquí después de cada turno completado.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.reviewsListWrap}>
                      {(showAllSitterReviews
                        ? sitterReviews
                        : sitterReviews.slice(0, 3)
                      ).map((rev) => {
                        const authorLabel =
                          (rev.author_label || "").trim() ||
                          "Familia verificada";
                        const communeLabel = (rev.commune || "").trim();
                        const dateLabel = formatReviewDate(rev.created_at);
                        const commentText = (rev.comment || "").trim();

                        return (
                          <View key={rev.id} style={styles.reviewItemCard}>
                            <View style={styles.reviewItemTopRow}>
                              <View style={{ flex: 1, paddingRight: 8 }}>
                                <Text style={styles.reviewAuthorText}>
                                  {authorLabel}
                                  {communeLabel ? ` · ${communeLabel}` : ""}
                                </Text>
                                {Boolean(dateLabel) && (
                                  <Text style={styles.reviewDateText}>
                                    {dateLabel}
                                  </Text>
                                )}
                              </View>
                              <View style={styles.reviewStarsBadge}>
                                <Star
                                  size={12}
                                  color={COLORS.statusWarn}
                                  fill={COLORS.statusWarn}
                                  strokeWidth={2}
                                />
                                <Text style={styles.reviewStarsBadgeText}>
                                  {Number(rev.rating || 5).toFixed(1)}
                                </Text>
                              </View>
                            </View>

                            {commentText ? (
                              <Text style={styles.reviewCommentText}>
                                &ldquo;{commentText}&rdquo;
                              </Text>
                            ) : (
                              <Text style={styles.reviewCommentMuted}>
                                Calificación verificada sin comentario escrito.
                              </Text>
                            )}

                            <View style={styles.reviewVerifiedFooter}>
                              <CheckCircle2
                                size={11}
                                color={COLORS.statusSuccess}
                                strokeWidth={2.2}
                              />
                              <Text style={styles.reviewVerifiedFooterText}>
                                Turno completado en MiBabysitter
                              </Text>
                            </View>
                          </View>
                        );
                      })}

                      {sitterReviews.length > 3 && (
                        <TouchableOpacity
                          style={styles.reviewsToggleMoreBtn}
                          onPress={() =>
                            setShowAllSitterReviews((prev) => !prev)
                          }
                        >
                          <Text style={styles.reviewsToggleMoreText}>
                            {showAllSitterReviews
                              ? "Ver menos reseñas"
                              : `Ver todas las reseñas (${sitterReviews.length})`}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>

                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    Resumen de reserva
                  </Text>
                  <TouchableOpacity
                    style={styles.modalPriceSummaryBox}
                    onPress={() =>
                      setShowModalPriceBreakdown(!showModalPriceBreakdown)
                    }
                    activeOpacity={0.82}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.modalSummaryDate}>
                          {selectedGlobalDate.label} · {modalDurationLabel}
                        </Text>
                        <Text style={styles.modalSummaryTime}>
                          {formatJobTimeRange(
                            selectedGlobalStartTime,
                            selectedGlobalEndTime,
                          )}
                        </Text>
                        {isSelectedOvernight && (
                          <View style={styles.modalOvernightRow}>
                            <Moon
                              size={12}
                              color={COLORS.brandIndigo}
                              strokeWidth={2}
                            />
                            <Text style={styles.modalOvernightText}>
                              {sameDayShortLabel} {selectedGlobalStartTime} →{" "}
                              {nextDayShortLabel} {selectedGlobalEndTime}
                            </Text>
                          </View>
                        )}
                        <Text style={styles.modalPriceText}>
                          {formatCLP(modalTotalAmount)}
                        </Text>
                      </View>
                      <View style={styles.expandPill}>
                        <Text style={styles.expandPillText}>
                          {showModalPriceBreakdown ? "Ocultar" : "Detalle"}
                        </Text>
                        {showModalPriceBreakdown ? (
                          <ChevronUp
                            size={14}
                            color={COLORS.statusSuccess}
                            strokeWidth={2}
                          />
                        ) : (
                          <ChevronDown
                            size={14}
                            color={COLORS.statusSuccess}
                            strokeWidth={2}
                          />
                        )}
                      </View>
                    </View>

                    {showModalPriceBreakdown && (
                      <View style={styles.modalBreakdownInner}>
                        <View style={styles.breakdownDivider} />
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            Tarifa por hora de {selectedSitter.first_name}
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalHourlyRate)}/hr
                          </Text>
                        </View>
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            Pago directo a la niñera ({modalSplit.payoutLabel})
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalSitterNet)}
                          </Text>
                        </View>
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            {isGlobalPilotFree
                              ? "Comisión plataforma (Piloto Directo 0%)"
                              : `Servicio y Pago Protegido (${modalSplit.feeLabel}${modalSplit.commissionRate > 0 ? " IVA incl." : ""})`}
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalPlatformFee)}
                          </Text>
                        </View>
                        <View style={styles.protectedPayHelperBox}>
                          <ShieldCheck
                            size={14}
                            color={COLORS.statusSuccess}
                            strokeWidth={2.2}
                          />
                          <Text style={styles.protectedPayHelperText}>
                            {isGlobalPilotFree
                              ? `Modalidad Piloto Directo (0% comisión): coordinas el pago directamente con ${selectedSitter.first_name} una vez que acepte tu solicitud.`
                              : `No se cobra al solicitar. Solo pagas cuando ${selectedSitter.first_name} acepte; tu Pago Protegido queda resguardado hasta el término del turno.`}
                          </Text>
                        </View>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>

                <View style={styles.legalDisclaimerBox}>
                  <Text style={styles.legalDisclaimerText}>
                    <Text style={styles.boldText}>
                      Resumen legal y cancelación:
                    </Text>{" "}
                    {isGlobalPilotFree
                      ? "MiBabysitter.cl actúa como intermediario tecnológico en modo Piloto Directo (0% comisión). Si necesitas cancelar, te pedimos avisar con al menos 12h de anticipación."
                      : "MiBabysitter.cl actúa como intermediario tecnológico con mandato de recaudación por cuenta de terceros. Cancelación gratuita ≥12h antes (o 15 min tras pagar); <12h aplica 50% de retención. Si la niñera cancela, reembolso 100%."}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openTermsModal("mandate")}
                    style={{ marginTop: 6 }}
                  >
                    <Text style={styles.termsInlineLink}>
                      Leer Términos completos y Política de Cancelación (
                      {TERMS_VERSION}) →
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.termsCheckboxRow}
                  activeOpacity={0.8}
                  onPress={() => setAcceptedTermsInModal(!acceptedTermsInModal)}
                >
                  <View
                    style={[
                      styles.termsCheckboxBox,
                      acceptedTermsInModal && styles.termsCheckboxBoxChecked,
                    ]}
                  >
                    {acceptedTermsInModal && (
                      <Check
                        size={13}
                        color={COLORS.textInverse}
                        strokeWidth={3}
                      />
                    )}
                  </View>
                  <Text style={styles.termsCheckboxLabel}>
                    Acepto los{" "}
                    <Text style={styles.boldText}>
                      {isGlobalPilotFree
                        ? "Términos de Servicio, Privacidad y Política de Cancelación"
                        : "Términos de Servicio, Mandato de Recaudación y Política de Cancelación"}
                    </Text>{" "}
                    ({TERMS_VERSION}).
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    BUTTON_STYLES.primary,
                    (requestingId === selectedSitter.id ||
                      !acceptedTermsInModal) &&
                      styles.requestButtonDisabled,
                  ]}
                  onPress={() =>
                    handleInitiateRequestBabysitter(selectedSitter.id)
                  }
                  disabled={requestingId === selectedSitter.id}
                  activeOpacity={0.85}
                >
                  {requestingId === selectedSitter.id ? (
                    <ActivityIndicator color={COLORS.textInverse} />
                  ) : (
                    <Text style={BUTTON_STYLES.primaryText}>
                      Solicitar por {formatCLP(modalTotalAmount)}
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeModalButton}
                  onPress={() => setSelectedSitter(null)}
                >
                  <Text style={styles.closeModalText}>Cancelar</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL GATEKEEPER JUST-IN-TIME DE DATOS MÍNIMOS (ÍTEM #22, #28 & #31) */}
      {showOnboardingGateModal && (
        <Modal
          visible={showOnboardingGateModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowOnboardingGateModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.modalName}>
                  Último paso para tu solicitud
                </Text>
                <Text style={styles.gateIntroText}>
                  Completa estos datos una sola vez para que{" "}
                  <Text style={styles.boldText}>
                    {selectedSitter?.first_name || "la niñera"}
                  </Text>{" "}
                  evalúe su traslado y pueda confirmar tu turno:
                </Text>

                <View style={styles.privacyInfoBox}>
                  <View style={styles.privacyHeaderRow}>
                    <Lock
                      size={14}
                      color={COLORS.brandPeachDark}
                      strokeWidth={2}
                    />
                    <Text style={styles.privacyInfoTitle}>
                      Tu privacidad está protegida
                    </Text>
                  </View>
                  <Text style={styles.privacyInfoText}>
                    La niñera solo verá tu{" "}
                    <Text style={styles.boldText}>comuna</Text> antes de
                    aceptar. Tu dirección exacta y WhatsApp se desbloquean
                    únicamente al confirmarse la reserva
                    {isGlobalPilotFree ? "." : " con Pago Protegido."}
                  </Text>
                </View>

                {isSelectedOvernight && (
                  <View style={styles.overnightGateNotice}>
                    <View style={styles.privacyHeaderRow}>
                      <Moon
                        size={14}
                        color={COLORS.brandIndigo}
                        strokeWidth={2}
                      />
                      <Text style={styles.overnightGateNoticeTitle}>
                        Resguardo para turno trasnoche
                      </Text>
                    </View>
                    <Text style={styles.overnightGateNoticeText}>
                      Como tu turno cruza la medianoche (término{" "}
                      {selectedGlobalEndTime} +1 día), requerimos un{" "}
                      <Text style={styles.boldText}>
                        Contacto de Emergencia
                      </Text>{" "}
                      para mayor tranquilidad de tu familia y de la niñera.
                    </Text>
                  </View>
                )}

                <Text style={styles.inputLabel}>
                  1. Dirección (calle y número, sin depto) *
                </Text>
                <AddressAutocompleteInput
                  value={parentProfile.address}
                  commune={effectiveCommune}
                  isVerified={isAddressVerified}
                  placeholder="Ej: Av. Las Condes 9000"
                  onChangeText={handleAddressTextChange}
                  onSelectPlace={handleSelectResolvedPlace}
                  onClear={handleClearAddress}
                />

                {shouldShowManualCommuneChips && (
                  <View style={{ marginBottom: 16 }}>
                    <Text style={styles.inputLabel}>
                      Comuna (si escribiste manualmente) *
                    </Text>
                    <AdaptiveChipGrid
                      options={PARENT_COMMUNES}
                      mode="single"
                      selected={selectedParentCommune}
                      onSelect={setSelectedParentCommune}
                      shape="pill"
                      compact
                      maxVisible={6}
                      expandLabel="Más comunas"
                      collapseLabel="Ver menos"
                    />
                  </View>
                )}

                <Text style={styles.inputLabel}>
                  2. Depto / Casa / Referencia (Opcional)
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ej: Depto 402, Torre B, citófono 402"
                  placeholderTextColor={COLORS.textMuted}
                  value={parentProfile.address_detail}
                  onChangeText={(text) =>
                    setParentProfile({ ...parentProfile, address_detail: text })
                  }
                />

                <Text style={styles.inputLabel}>
                  3. Tu teléfono (WhatsApp) *
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="+56 9 1234 5678"
                  placeholderTextColor={COLORS.textMuted}
                  value={parentProfile.phone}
                  onChangeText={(text) =>
                    setParentProfile({ ...parentProfile, phone: text })
                  }
                  keyboardType="phone-pad"
                />

                <Text style={styles.inputLabel}>
                  4. Niños a cuidar (cantidad y edades) *
                </Text>
                <TextInput
                  style={[styles.input, { height: 76 }]}
                  placeholder="Ej: 2 niños (3 y 6 años). Sin alergias."
                  placeholderTextColor={COLORS.textMuted}
                  value={parentProfile.children_info}
                  onChangeText={(text) =>
                    setParentProfile({ ...parentProfile, children_info: text })
                  }
                  multiline
                />

                <Text style={styles.inputLabel}>
                  {isSelectedOvernight
                    ? "5. Contacto de Emergencia * (obligatorio en trasnoche)"
                    : "5. Contacto de Emergencia (Opcional)"}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Nombre y teléfono de un familiar"
                  placeholderTextColor={COLORS.textMuted}
                  value={parentProfile.emergency_contact}
                  onChangeText={(text) =>
                    setParentProfile({
                      ...parentProfile,
                      emergency_contact: text,
                    })
                  }
                />
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    BUTTON_STYLES.primary,
                    savingGateProfile && styles.requestButtonDisabled,
                  ]}
                  onPress={handleSaveGateAndSubmitRequest}
                  disabled={savingGateProfile}
                  activeOpacity={0.85}
                >
                  {savingGateProfile ? (
                    <ActivityIndicator color={COLORS.textInverse} />
                  ) : (
                    <Text style={BUTTON_STYLES.primaryText}>
                      Guardar y enviar solicitud
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeModalButton}
                  onPress={() => setShowOnboardingGateModal(false)}
                >
                  <Text style={styles.closeModalText}>Volver</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL CALIFICACIÓN CON GUARDRAIL DE PRIVACIDAD (#38) */}
      {reviewingSitter && (
        <Modal
          visible={!!reviewingSitter}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setReviewingSitter(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={styles.modalName}>Calificar niñera</Text>
                <Text style={styles.gateIntroText}>
                  ¿Cómo fue tu experiencia con el servicio?
                </Text>
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    Selecciona tu calificación
                  </Text>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <TouchableOpacity
                        key={star}
                        onPress={() => setReviewRating(star)}
                        style={{ padding: 4 }}
                      >
                        <Star
                          size={32}
                          color={
                            star <= reviewRating
                              ? COLORS.statusWarn
                              : COLORS.borderStrong
                          }
                          fill={
                            star <= reviewRating
                              ? COLORS.statusWarn
                              : "transparent"
                          }
                          strokeWidth={1.8}
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    Comentario (Opcional)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      styles.textArea,
                      { marginBottom: 10 },
                    ]}
                    placeholder="Ej: Muy atenta, puntual y cariñosa durante todo el turno..."
                    placeholderTextColor={COLORS.textMuted}
                    value={reviewComment}
                    onChangeText={setReviewComment}
                    multiline
                    maxLength={500}
                  />
                  <View style={styles.reviewPrivacyNotice}>
                    <Lock
                      size={13}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                    <Text style={styles.reviewPrivacyNoticeText}>
                      Tu comentario será visible para otras familias en el
                      perfil de la niñera (solo mostraremos tu primer nombre y
                      comuna). No incluyas direcciones, teléfonos ni nombres de
                      tus hijos.
                    </Text>
                  </View>
                </View>
              </ScrollView>
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={BUTTON_STYLES.primary}
                  onPress={submitReview}
                  disabled={submittingReview}
                  activeOpacity={0.85}
                >
                  {submittingReview ? (
                    <ActivityIndicator color={COLORS.textInverse} />
                  ) : (
                    <Text style={BUTTON_STYLES.primaryText}>
                      Publicar calificación
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeModalButton}
                  onPress={() => setReviewingSitter(null)}
                >
                  <Text style={styles.closeModalText}>Cancelar</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL NOTIFICACIONES */}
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
                <View style={styles.filtersHeaderLeft}>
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
                  <Text style={styles.emptyText}>
                    No tienes notificaciones.
                  </Text>
                ) : (
                  notifications.map((notif) => (
                    <TouchableOpacity
                      key={notif.id}
                      style={[
                        styles.notificationCard,
                        !notif.is_read && styles.notificationUnread,
                      ]}
                      onPress={async () => {
                        await markNotificationAsRead(notif.id);
                        setShowNotifications(false);
                        setActiveTab("nannies");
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
                        {new Date(notif.created_at).toLocaleString("es-CL")}
                      </Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL CHAT 2.0 EN RUTA C CON MINI-FOTO SI TURNO CONFIRMADO (#36) */}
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
                  <SitterAvatar
                    avatarPath={activeChatSitter?.avatar_path}
                    unlocked={chatPhotoUnlocked}
                    firstName={activeChatSitter?.first_name}
                    lastName={activeChatSitter?.last_name}
                    size={38}
                    showExpandable={chatPhotoUnlocked}
                    isVerified={true}
                  />
                  <View>
                    <Text style={styles.chatModalName}>
                      Chat con {activeChatSitter?.first_name}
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

                    const isMe = msg.sender_id !== activeChatSitter?.id;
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

  // HEADER
  headerContainer: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconActionButton: {
    position: "relative",
    width: 40,
    height: 40,
    borderRadius: 20,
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

  // TABS PEGAJOSAS
  stickyTabsWrapper: {
    width: "100%",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    paddingVertical: 6,
    marginBottom: 14,
    zIndex: 10,
  },
  tabsContainer: {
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

  // FILTROS
  filtersContainer: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    padding: 18,
    borderRadius: RADII.lg,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.card,
  },
  filtersHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
    gap: 8,
  },
  filtersHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filtersHeaderTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  filtersHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  activeFilterBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.pill,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  activeFilterBadgeNight: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  activeFilterBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  activeFilterBadgeTextNight: {
    color: COLORS.brandIndigo,
  },
  clearFiltersBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSubtle,
  },
  clearFiltersBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  filterSection: {
    marginBottom: 16,
  },
  filterLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 9,
    paddingHorizontal: 2,
  },
  overnightFilterBanner: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  overnightFilterBannerText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    flexShrink: 1,
  },
  overnightTagPill: {
    marginTop: 6,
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
  overnightTagPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  overnightGateNotice: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 16,
  },
  overnightGateNoticeTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandIndigo,
  },
  overnightGateNoticeText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
    marginTop: 4,
  },

  // CURADURÍA Y VERIFICACIÓN (#30 FASE 2)
  curatedNoticeRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  curatedNoticeText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.statusSuccess,
    lineHeight: 17,
  },
  verifiedTagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 3,
  },
  verifiedTagText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.statusSuccess,
  },
  newProfileBadge: {
    backgroundColor: COLORS.bgSubtle,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  newProfileBadgeText: {
    fontFamily: FONTS.semiBold,
    fontSize: 11.5,
    color: COLORS.textSecondary,
  },
  modalVerifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    marginBottom: 8,
  },
  modalVerifiedPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },

  // PRIVACIDAD
  privacyInfoBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 16,
  },
  privacyHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  privacyInfoTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandPeachDark,
  },
  privacyInfoText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  pendingPrivacyRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 10,
  },
  pendingPrivacyHint: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.brandPeachDark,
    lineHeight: 17,
  },

  // RESULTADOS Y CARDS
  resultsSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  resultsSummary: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.textSecondary,
    flex: 1,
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
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 10,
  },
  cardName: {
    fontFamily: FONTS.bold,
    fontSize: 17.5,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  zoneInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  cardZone: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  ratingBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.statusWarnSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.statusWarnBorder,
  },
  ratingText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 12.5,
    color: COLORS.statusWarn,
  },
  cardBio: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 10,
    lineHeight: 20,
  },
  cardSkillsPreview: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  skillMiniBadge: {
    backgroundColor: COLORS.bgSubtle,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
  },
  skillMiniText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    paddingTop: 12,
    paddingBottom: 12,
  },
  cardRate: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 16.5,
    color: COLORS.textPrimary,
  },
  cardRateUnit: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.textMuted,
  },
  cardEstimatedSub: {
    fontFamily: FONTS.medium,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  cardFooterRight: {
    alignItems: "flex-end",
    gap: 4,
  },
  expInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  cardExp: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  inlineProfileLinkBtn: {
    paddingVertical: 2,
  },
  inlineProfileLinkText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },

  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  requestButtonDisabled: {
    opacity: 0.55,
  },

  // ESTADO PENDIENTE
  statusBoxPending: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    padding: 14,
    borderRadius: RADII.md,
    alignItems: "center",
    marginTop: 4,
    width: "100%",
  },
  pendingHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 6,
  },
  statusBoxTextPending: {
    fontFamily: FONTS.bold,
    color: COLORS.brandPeachDark,
    fontSize: 13.5,
    flexShrink: 1,
  },

  // ESTADO ACEPTADO
  statusBoxAccepted: {
    width: "100%",
    marginTop: 4,
  },
  acceptedBanner: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    padding: 13,
    borderRadius: RADII.md,
    marginBottom: 10,
    alignItems: "center",
    width: "100%",
  },
  awaitingPaymentBanner: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  awaitingPaymentSub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.brandPeachDark,
    textAlign: "center",
    lineHeight: 18,
    marginTop: 6,
  },
  flowPendingNotice: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 10,
  },
  flowPendingNoticeText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textAlign: "center",
    lineHeight: 18,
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
    marginBottom: 3,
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
  },
  acceptedBannerBold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },

  // DESGLOSE FINANCIERO
  breakdownToggleBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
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
    fontSize: 13.5,
    color: COLORS.brandPeachDark,
  },
  breakdownToggleArrow: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandPeachDark,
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
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  breakdownTotalValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 15,
    color: COLORS.brandIndigo,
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

  // BOTONES SECUNDARIOS LIMPIOS EN TARJETA ACTIVA
  secondaryActionsRow: {
    flexDirection: "row",
    gap: 8,
    width: "100%",
    marginBottom: 8,
  },
  secondaryActionFlex: {
    flex: 1,
  },
  fullWidthSecondaryBtn: {
    width: "100%",
    marginBottom: 8,
  },
  fullWidthPrimaryBtn: {
    width: "100%",
    marginTop: 2,
    marginBottom: 4,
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
    marginBottom: 8,
  },
  supportUnreadNoticeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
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
  completeButtonLocked: {
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    marginTop: 2,
    marginBottom: 4,
    width: "100%",
    alignItems: "center",
  },
  completeButtonLockedText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
  },

  // HISTORIAL
  sectionHeaderBlock: {
    width: "100%",
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  statusPillBadge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillCompleted: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  statusPillMuted: {
    backgroundColor: COLORS.bgSubtle,
    borderColor: COLORS.borderSubtle,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
  },
  statusPillTextCompleted: {
    color: COLORS.statusSuccess,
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
  jobDetailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  jobDetailsText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  auditMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  auditMetaText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusSuccess,
    flex: 1,
  },
  dateText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 10,
    marginTop: 4,
  },
  reviewedDonePill: {
    width: "100%",
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  reviewedDonePillText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.statusSuccess,
  },

  // RESEÑAS EN MODAL DE PERFIL (#38)
  reviewsSectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  reviewsSectionDivider: {
    height: 1,
    backgroundColor: COLORS.bgSubtle,
    marginBottom: 10,
  },
  reviewsCountPill: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  reviewsCountPillText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 11.5,
    color: COLORS.brandIndigo,
  },
  reviewsEmptyBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
  },
  reviewsEmptyText: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textMuted,
    lineHeight: 19,
  },
  reviewsListWrap: {
    gap: 9,
  },
  reviewItemCard: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
    gap: 6,
  },
  reviewItemTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  reviewAuthorText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  reviewDateText: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  reviewStarsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.statusWarnSoft,
    borderWidth: 1,
    borderColor: COLORS.statusWarnBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  reviewStarsBadgeText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
    color: COLORS.statusWarn,
  },
  reviewCommentText: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  reviewCommentMuted: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textMuted,
    fontStyle: "italic",
  },
  reviewVerifiedFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  reviewVerifiedFooterText: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.statusSuccess,
  },
  reviewsToggleMoreBtn: {
    alignSelf: "center",
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    marginTop: 2,
  },
  reviewsToggleMoreText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  reviewPrivacyNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 10,
  },
  reviewPrivacyNoticeText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },

  // EMPTY STATE
  emptyState: {
    width: "100%",
    alignItems: "center",
    marginTop: 8,
    padding: 24,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.subtle,
  },
  emptyText: {
    fontFamily: FONTS.bold,
    fontSize: 15.5,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  emptySubText: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 16,
  },
  emptyActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  emptyPrimaryBtn: {
    backgroundColor: COLORS.brandIndigo,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
  },
  emptyPrimaryBtnText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 13,
  },
  emptySecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
  },
  emptySecondaryBtnText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textPrimary,
    fontSize: 13,
  },

  // PERFIL
  profileCard: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    padding: 22,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 24,
    ...SHADOWS.card,
  },
  inputLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 7,
  },
  input: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 15,
  },
  textArea: {
    height: 96,
    textAlignVertical: "top",
  },
  saveButtonSuccess: {
    backgroundColor: COLORS.brandSage,
  },
  profileTermsLinkBtn: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  termsInlineLink: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },
  profileSignOutDivider: {
    height: 1,
    backgroundColor: COLORS.bgSubtle,
    marginVertical: 16,
  },

  // MODALES GENERALES
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalContent: {
    position: "relative",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 22,
    width: "100%",
    maxWidth: 480,
    maxHeight: "88%",
    ...SHADOWS.modal,
  },
  modalCornerClose: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 5,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  modalClosePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  modalHeader: {
    alignItems: "center",
    marginBottom: 18,
    marginTop: 4,
  },
  modalAvatarWrap: {
    marginBottom: 10,
  },
  modalName: {
    fontFamily: FONTS.bold,
    fontSize: 21,
    color: COLORS.textPrimary,
    marginBottom: 6,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  modalZoneRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginBottom: 12,
  },
  modalZone: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  modalStatsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  modalStatChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.bgSubtle,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  modalStatItem: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  modalSection: {
    marginBottom: 16,
  },
  modalSectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
    paddingBottom: 5,
  },
  modalBioText: {
    fontFamily: FONTS.regular,
    fontSize: 14.5,
    color: COLORS.textSecondary,
    lineHeight: 21,
  },
  modalEmptySkills: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textMuted,
    fontStyle: "italic",
  },
  skillsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  skillBadge: {
    backgroundColor: COLORS.brandSageSoft,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
  },
  skillText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.brandSageDark,
    fontSize: 12.5,
  },
  modalPriceSummaryBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 14,
  },
  modalSummaryDate: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  modalSummaryTime: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  modalOvernightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  modalOvernightText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  modalPriceText: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 22,
    color: COLORS.brandIndigo,
    marginTop: 4,
  },
  expandPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  expandPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  modalBreakdownInner: {
    marginTop: 8,
  },
  protectedPayHelperBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    padding: 9,
    borderRadius: RADII.sm,
    marginTop: 8,
  },
  protectedPayHelperText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.brandSageDark,
    lineHeight: 17,
  },
  legalDisclaimerBox: {
    backgroundColor: COLORS.bgCanvas,
    padding: 12,
    borderRadius: RADII.md,
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  legalDisclaimerText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  termsCheckboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginTop: 12,
    marginBottom: 8,
  },
  termsCheckboxBox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.brandIndigo,
    backgroundColor: COLORS.bgSurface,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  termsCheckboxBoxChecked: {
    backgroundColor: COLORS.brandIndigo,
  },
  termsCheckboxLabel: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    lineHeight: 18,
  },
  gateIntroText: {
    fontFamily: FONTS.regular,
    textAlign: "center",
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: 14,
    lineHeight: 20,
  },
  modalActions: {
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    paddingTop: 12,
    marginTop: 6,
  },
  closeModalButton: {
    paddingVertical: 10,
    alignItems: "center",
    marginTop: 4,
  },
  closeModalText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textSecondary,
    fontSize: 14,
  },

  // MODALES DE CONFIRMACIÓN (#29)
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
  confirmEarlyCloseBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 12,
  },
  confirmEarlyCloseTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandPeachDark,
    marginBottom: 3,
  },
  confirmEarlyCloseText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  confirmInfoBox: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 16,
  },
  confirmInfoText: {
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
    padding: 12,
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

  starsRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    marginVertical: 10,
  },

  // NOTIFICACIONES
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

  // CHAT 2.0 EN RUTA C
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
