import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import AddressAutocompleteInput, {
  ResolvedPlaceData,
} from "@/components/AddressAutocompleteInput";
import DateCalendarPicker, {
  buildDateInfo,
  SelectedDateInfo,
} from "@/components/DateCalendarPicker";
import TermsModal from "@/components/TermsModal";
import TimeRangePicker from "@/components/TimeRangePicker";
import { TERMS_VERSION } from "@/utils/chileBankUtils";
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

const normalizeText = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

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
const PLATFORM_COMMISSION_RATE = 0.3;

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

  // RELOJ REACTIVO Y MODALES DE CIERRE PROTEGIDO (#29 FASE 1)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmCompleteTarget, setConfirmCompleteTarget] = useState<{
    sitter: any;
    reqData: any;
    reqTotal: number;
    reqHoursLabel: string;
    isEarlyClose: boolean;
  } | null>(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState<{
    sitter: any;
    reqData: any;
    hasStarted: boolean;
  } | null>(null);

  // TÉRMINOS Y CONDICIONES AUDITABLES (#17 FASE 1)
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [termsHighlightSection, setTermsHighlightSection] = useState<
    "mandate" | "cancellation" | "privacy" | undefined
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

  const openTermsModal = (section?: "mandate" | "cancellation" | "privacy") => {
    setTermsHighlightSection(section);
    setShowTermsModal(true);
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
          .select("id, first_name, last_name, phone")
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

      await loadMyRequests();
      await loadHistoryRequests();
      await loadParentProfile();
      await loadNotifications();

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

        // ESCUCHA EN SEGUNDO PLANO DE MENSAJES PARA BADGES EN VIVO (#24 FASE 2 — BLINDADO)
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
              ? "🛡️ Soporte MiBabysitter está escribiendo..."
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
        return hasMinRate && hasFullName && hasPhone && hasBio && hasZone;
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
          "id, babysitter_id, status, job_date, job_time, total_amount, platform_fee, babysitter_payout, payment_status, payment_expires_at, payment_confirmed_at, scheduled_start_at, scheduled_end_at, completed_at, completed_by_role, terms_version, terms_accepted_at, created_at",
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
        // Prioriza mostrar una reserva aceptada sobre una pendiente si existen varias con la misma niñera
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
  };

  const handleInitiateRequestBabysitter = (babysitterId: string) => {
    if (!acceptedTermsInModal) {
      showAlert(
        "Aceptación requerida",
        "Por favor marca la casilla de Términos del Servicio, Mandato de Pago y Política de Cancelación antes de enviar tu solicitud.",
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

  // CREACIÓN INMUTABLE DE RESERVAS EN JOB_REQUESTS (#17 FASE 1)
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
    const platformFee = Math.round(totalAmount * PLATFORM_COMMISSION_RATE);
    const babysitterPayout = totalAmount - platformFee;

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

      // Solo reutilizamos si existe una solicitud 'pending' vigente sin responder;
      // NUNCA sobrescribimos turnos históricos (completed/rejected/dismissed) ni aceptados.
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
        platform_fee: platformFee,
        babysitter_payout: babysitterPayout,
        payment_status: "unpaid",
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
          " líquidos).",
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
          payment_status: "ready_for_payout",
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
      showAlert(
        "¡Servicio completado!",
        "El pago ha pasado a liberación y ahora puedes calificar la atención en tu historial.",
      );
      await sendNotificationToSitter(
        babysitterId,
        "Trabajo Completado",
        "El padre ha marcado el servicio como completado y tu pago está listo para liquidación (24–48h hábiles). ¡Buen trabajo!",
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
        ", vi tu perfil y me gustaría coordinar los detalles de la solicitud.",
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
      const { error: revError } = await supabase.from("reviews").insert([
        {
          babysitter_id: sitterIdToReview,
          parent_id: user.id,
          rating: reviewRating,
          comment: reviewComment,
        },
      ]);
      if (revError) throw revError;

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

  const modalDurationHours = selectedDurationHours;
  const modalDurationLabel = selectedDurationLabel;
  const modalHourlyRate = Number(selectedSitter?.hourly_rate) || 10000;
  const modalTotalAmount = Math.round(modalDurationHours * modalHourlyRate);
  const modalPlatformFee = Math.round(
    modalTotalAmount * PLATFORM_COMMISSION_RATE,
  );
  const modalSitterNet = modalTotalAmount - modalPlatformFee;

  const getPaymentStatusBadge = (paymentStatus?: string) => {
    switch (paymentStatus) {
      case "held":
        return {
          label: "🔒 Pago Retenido en Garantía (Escrow)",
          color: "#c05621",
          bg: "#feebc8",
        };
      case "ready_for_payout":
        return {
          label: "⏳ En proceso de liberación a niñera (24–48h hábiles)",
          color: "#2b6cb0",
          bg: "#ebf8ff",
        };
      case "paid_out":
        return {
          label: "✅ Liquidado a la niñera",
          color: "#22543d",
          bg: "#c6f6d5",
        };
      case "refund_pending":
        return {
          label: "⏳ Reembolso en proceso",
          color: "#9c4221",
          bg: "#feebc8",
        };
      case "refunded":
        return { label: "↩️ Reembolsado", color: "#718096", bg: "#edf2f7" };
      case "expired":
        return {
          label: "⌛ Plazo de pago expirado",
          color: "#718096",
          bg: "#edf2f7",
        };
      default:
        return {
          label: "💳 Pendiente de cobro / retención",
          color: "#744210",
          bg: "#fefcbf",
        };
    }
  };

  return (
    <View style={styles.mainWrapper}>
      <ScrollView
        ref={mainScrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.container}
        stickyHeaderIndices={[2]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerContainer}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Panel de Padres 👨‍👩‍👧</Text>
            <Text style={styles.subtitle}>
              Encuentra a la niñera ideal para ti.
            </Text>
          </View>
          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => setShowNotifications(true)}
          >
            <Text style={styles.bellIcon}>🔔</Text>
            {unreadNotificationsCount > 0 && (
              <View style={styles.badgeCount}>
                <Text style={styles.badgeCountText}>
                  {unreadNotificationsCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <View style={{ height: 16 }} />

        <View style={styles.tabsContainer}>
          <TouchableOpacity
            style={[styles.tab, activeTab === "nannies" && styles.activeTab]}
            onPress={() => setActiveTab("nannies")}
          >
            <Text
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
          >
            <Text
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
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "profile" && styles.activeTabText,
              ]}
            >
              Mi Perfil
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === "nannies" && (
          <View style={styles.contentArea}>
            <View style={styles.filtersContainer}>
              <View style={styles.filtersHeaderRow}>
                <Text style={styles.filtersHeaderTitle}>
                  🔍 Filtros de búsqueda
                </Text>
                <View style={styles.filtersHeaderActions}>
                  <View
                    style={[
                      styles.activeFilterBadge,
                      isSelectedOvernight && styles.activeFilterBadgeNight,
                    ]}
                  >
                    <Text
                      style={[
                        styles.activeFilterBadgeText,
                        isSelectedOvernight &&
                          styles.activeFilterBadgeTextNight,
                      ]}
                    >
                      {isSelectedOvernight ? "🌙" : "⏱️"}{" "}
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
                  2. Horario (Mín. 2 hrs · Máx. 12 hrs)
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
                    <Text style={styles.overnightFilterBannerText}>
                      🌙 Turno trasnoche: {sameDayShortLabel}{" "}
                      {selectedGlobalStartTime} → {nextDayShortLabel}{" "}
                      {selectedGlobalEndTime} ({selectedDurationLabel})
                    </Text>
                  </View>
                )}
              </View>

              <View style={[styles.filterSection, { marginBottom: 0 }]}>
                <Text style={styles.filterLabel}>3. ¿En qué comuna?</Text>
                <AdaptiveChipGrid
                  options={FILTER_ZONES.map((zone) => ({
                    label: zone === "Todas" ? "🌎 Todas" : `📍 ${zone}`,
                    value: zone,
                  }))}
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

            {loadingData ? (
              <ActivityIndicator
                size="large"
                color="#3182ce"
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
                        🌎 Ver todas las comunas
                      </Text>
                    </TouchableOpacity>
                  )}
                  {hasCustomFilters && (
                    <TouchableOpacity
                      style={styles.emptySecondaryBtn}
                      onPress={handleResetFilters}
                    >
                      <Text style={styles.emptySecondaryBtnText}>
                        🔄 Restablecer filtros
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              <View style={styles.listContainer}>
                <Text style={styles.resultsSummary}>
                  {isSelectedOvernight ? "🌙" : "✨"} Mostrando niñeras
                  disponibles para el {selectedGlobalDate.label} de{" "}
                  {selectedGlobalStartTime} a {selectedGlobalEndTime}
                  {isSelectedOvernight
                    ? ` (${nextDayShortLabel} · +1 día)`
                    : ""}
                  {selectedZone !== "Todas" ? ` en ${selectedZone}` : ""}
                </Text>
                {babysitters.map((sitter) => {
                  const reqData = myRequests[sitter.id];
                  const requestStatus = reqData?.status;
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
                  const ratingLabel = sitter.rating
                    ? Number(sitter.rating).toFixed(1)
                    : "Nuevo";

                  // CONTROL TEMPORAL DE CICLO DE VIDA (#29 FASE 1)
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
                  const reqTotal =
                    Number(reqData?.total_amount) ||
                    Math.round(reqHours * reqRate);
                  const reqFee =
                    Number(reqData?.platform_fee) ||
                    Math.round(reqTotal * PLATFORM_COMMISSION_RATE);
                  const reqNet =
                    Number(reqData?.babysitter_payout) || reqTotal - reqFee;
                  const isExpanded = Boolean(
                    reqData?.id && expandedBreakdownIds[reqData.id],
                  );
                  const payBadge = getPaymentStatusBadge(
                    reqData?.payment_status,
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
                            ✨ Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <Text style={styles.highlightDismissText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => handleOpenSitterModal(sitter)}
                      >
                        <View style={styles.cardHeaderRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.cardName}>
                              {sitter.first_name} {sitter.last_name}
                            </Text>
                            <Text style={styles.cardZone}>
                              📍 {sitter.location_zone}
                            </Text>
                          </View>
                          <View style={styles.ratingBadge}>
                            <Text style={styles.ratingText}>
                              ⭐ {ratingLabel}
                            </Text>
                          </View>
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
                        <Text style={styles.cardRate}>
                          {formatCLP(sitter.hourly_rate)}/hr
                        </Text>
                        <Text style={styles.cardExp}>
                          ⭐ {sitter.experience_years} años exp.
                        </Text>
                      </View>

                      <TouchableOpacity
                        style={styles.viewProfileButton}
                        onPress={() => handleOpenSitterModal(sitter)}
                      >
                        <Text style={styles.viewProfileButtonText}>
                          🔍 Ver Perfil y Confirmar Reserva
                        </Text>
                      </TouchableOpacity>

                      {requestStatus === "accepted" && phaseInfo ? (
                        <View
                          style={[styles.statusBox, styles.statusBoxAccepted]}
                        >
                          <View style={styles.acceptedBanner}>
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
                            <Text style={styles.acceptedBannerTitle}>
                              🎉 ¡Servicio Confirmado!
                            </Text>
                            <Text style={styles.acceptedBannerSub}>
                              Agendado para el{" "}
                              <Text style={{ fontWeight: "bold" }}>
                                {reqData?.job_date || "día indicado"}
                              </Text>{" "}
                              de{" "}
                              <Text style={{ fontWeight: "bold" }}>
                                {reqData?.job_time || "horario indicado"}
                              </Text>
                              .
                            </Text>
                            {reqIsOvernight && (
                              <View style={styles.overnightTagPill}>
                                <Text style={styles.overnightTagPillText}>
                                  🌙 Turno Trasnoche (+1 día)
                                </Text>
                              </View>
                            )}
                          </View>

                          <TouchableOpacity
                            style={styles.breakdownToggleBtn}
                            onPress={() =>
                              reqData?.id && toggleBreakdown(reqData.id)
                            }
                          >
                            <Text style={styles.breakdownToggleText}>
                              💳 Total a Pagar: {formatCLP(reqTotal)}
                            </Text>
                            <Text style={styles.breakdownToggleArrow}>
                              {isExpanded
                                ? "Ocultar detalle ▲"
                                : "Ver detalle ▼"}
                            </Text>
                          </TouchableOpacity>

                          {isExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Tarifa por hora:
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqRate)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Duración agendada:
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {reqHoursLabel} ({reqData?.job_time})
                                </Text>
                              </View>
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Pago líquido a {sitter.first_name} (70%):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqNet)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Comisión y Garantía App (30%):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqFee)}
                                </Text>
                              </View>
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownTotalLabel}>
                                  Total del Servicio:
                                </Text>
                                <Text style={styles.breakdownTotalValue}>
                                  {formatCLP(reqTotal)}
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.paymentStatusPill,
                                  { backgroundColor: payBadge.bg },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.paymentStatusPillText,
                                    { color: payBadge.color },
                                  ]}
                                >
                                  {payBadge.label}
                                </Text>
                              </View>
                            </View>
                          )}

                          <TouchableOpacity
                            style={styles.chatAppButton}
                            onPress={() =>
                              openChatForSitter(sitter, reqData?.id)
                            }
                          >
                            <View style={styles.chatBtnContentRow}>
                              <Text style={styles.chatAppButtonText}>
                                💬 Chat en la App
                              </Text>
                              {unreadInfo.count > 0 && (
                                <View style={styles.chatUnreadPill}>
                                  <Text style={styles.chatUnreadPillText}>
                                    {unreadInfo.count}
                                  </Text>
                                </View>
                              )}
                              {unreadInfo.hasSupport && (
                                <View style={styles.chatSupportAlertPill}>
                                  <Text style={styles.chatSupportAlertText}>
                                    🛡️ Soporte
                                  </Text>
                                </View>
                              )}
                            </View>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.calendarButton}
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
                          >
                            <Text style={styles.calendarButtonText}>
                              📅 Agregar a Google Calendar
                            </Text>
                          </TouchableOpacity>

                          {Boolean(rawPhone) && (
                            <TouchableOpacity
                              style={[
                                styles.contactButton,
                                styles.whatsappButton,
                              ]}
                              onPress={() =>
                                handleOpenWhatsApp(sitter, rawPhone)
                              }
                            >
                              <Text style={styles.contactButtonText}>
                                📱 WhatsApp
                              </Text>
                            </TouchableOpacity>
                          )}

                          {phaseInfo.canComplete ? (
                            <TouchableOpacity
                              style={styles.completeButton}
                              onPress={() =>
                                setConfirmCompleteTarget({
                                  sitter,
                                  reqData,
                                  reqTotal,
                                  reqHoursLabel,
                                  isEarlyClose: phaseInfo.isEarlyCloseForParent,
                                })
                              }
                              disabled={isBusyThis}
                            >
                              {isBusyThis ? (
                                <ActivityIndicator color="#fff" size="small" />
                              ) : (
                                <Text style={styles.completeButtonText}>
                                  {phaseInfo.completeButtonLabel}
                                </Text>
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
                              <Text style={styles.completeButtonLockedText}>
                                {phaseInfo.completeButtonLabel}
                              </Text>
                            </TouchableOpacity>
                          )}

                          <TouchableOpacity
                            style={styles.cancelAcceptedButton}
                            onPress={() =>
                              setConfirmCancelTarget({
                                sitter,
                                reqData,
                                hasStarted: phaseInfo.hasStarted,
                              })
                            }
                            disabled={isBusyThis}
                          >
                            <Text style={styles.cancelAcceptedButtonText}>
                              Cerrar / Cancelar
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : requestStatus === "pending" ? (
                        <View
                          style={[styles.statusBox, styles.statusBoxPending]}
                        >
                          <Text style={styles.statusBoxTextPending}>
                            ⏳ Solicitud enviada (
                            {reqData?.job_date || "Pendiente"} •{" "}
                            {reqData?.job_time || ""})
                          </Text>
                          {reqIsOvernight && (
                            <View
                              style={[
                                styles.overnightTagPill,
                                { marginBottom: 8 },
                              ]}
                            >
                              <Text style={styles.overnightTagPillText}>
                                🌙 Turno Trasnoche (+1 día)
                              </Text>
                            </View>
                          )}
                          <Text style={styles.pendingPrivacyHint}>
                            🔒 Tu dirección exacta y teléfono permanecen ocultos
                            hasta que {sitter.first_name} acepte y el pago quede
                            confirmado.
                          </Text>

                          {unreadInfo.count > 0 && (
                            <TouchableOpacity
                              style={[
                                styles.chatAppButton,
                                { marginBottom: 8 },
                              ]}
                              onPress={() =>
                                openChatForSitter(sitter, reqData?.id)
                              }
                            >
                              <View style={styles.chatBtnContentRow}>
                                <Text style={styles.chatAppButtonText}>
                                  💬 Ver mensajes del turno
                                </Text>
                                <View style={styles.chatUnreadPill}>
                                  <Text style={styles.chatUnreadPillText}>
                                    {unreadInfo.count}
                                  </Text>
                                </View>
                                {unreadInfo.hasSupport && (
                                  <View style={styles.chatSupportAlertPill}>
                                    <Text style={styles.chatSupportAlertText}>
                                      🛡️ Soporte
                                    </Text>
                                  </View>
                                )}
                              </View>
                            </TouchableOpacity>
                          )}

                          <TouchableOpacity
                            style={[
                              styles.breakdownToggleBtn,
                              {
                                backgroundColor: "#fffaf0",
                                borderColor: "#fbd38d",
                              },
                            ]}
                            onPress={() =>
                              reqData?.id && toggleBreakdown(reqData.id)
                            }
                          >
                            <Text
                              style={[
                                styles.breakdownToggleText,
                                { color: "#9c4221" },
                              ]}
                            >
                              💳 Total estimado: {formatCLP(reqTotal)}
                            </Text>
                            <Text
                              style={[
                                styles.breakdownToggleArrow,
                                { color: "#c05621" },
                              ]}
                            >
                              {isExpanded ? "Ocultar ▲" : "Ver detalle ▼"}
                            </Text>
                          </TouchableOpacity>

                          {isExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Cálculo ({reqHoursLabel} ×{" "}
                                  {formatCLP(reqRate)}):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqTotal)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Incluye Garantía y Soporte App (30%):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqFee)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Monto para la niñera (70%):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(reqNet)}
                                </Text>
                              </View>
                            </View>
                          )}

                          <TouchableOpacity
                            style={styles.cancelButton}
                            onPress={() =>
                              handleCancelRequest(sitter.id, reqData?.id)
                            }
                            disabled={isBusyThis}
                          >
                            <Text style={styles.cancelButtonText}>
                              Cancelar Solicitud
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
            <Text style={styles.sectionTitle}>Historial de Servicios</Text>
            <Text style={styles.sectionSubtitle}>
              Consulta aquí los servicios completados, sus cobros y
              calificaciones.
            </Text>

            {loadingHistory ? (
              <ActivityIndicator
                size="large"
                color="#3182ce"
                style={{ marginVertical: 32 }}
              />
            ) : historyRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  No tienes servicios en tu historial todavía.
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

                  const histHours = getHoursFromTimeRange(item.job_time);
                  const histHoursLabel = formatDurationLabel(histHours);
                  const histIsOvernight = isOvernightTimeRange(item.job_time);
                  const histRate = Number(sitter.hourly_rate) || 10000;
                  const histTotal =
                    Number(item.total_amount) ||
                    Math.round(histHours * histRate);
                  const histFee =
                    Number(item.platform_fee) ||
                    Math.round(histTotal * PLATFORM_COMMISSION_RATE);
                  const histNet =
                    Number(item.babysitter_payout) || histTotal - histFee;
                  const isHistExpanded = Boolean(
                    expandedBreakdownIds["hist_" + item.id],
                  );
                  const payBadge = getPaymentStatusBadge(item.payment_status);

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
                            ✨ Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <Text style={styles.highlightDismissText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      <View style={styles.cardHeaderRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardName}>
                            {sitter.first_name || "Niñera"}{" "}
                            {sitter.last_name || ""}
                          </Text>
                          <Text style={styles.cardZone}>
                            📍 {sitter.location_zone || "Sin zona"}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.badge,
                            isCompleted
                              ? styles.badgeAccepted
                              : styles.badgeRejected,
                          ]}
                        >
                          {isCompleted
                            ? "Completado"
                            : isRejected
                              ? "Rechazado"
                              : "Cancelado"}
                        </Text>
                      </View>

                      <View style={styles.jobDetailsBox}>
                        <Text style={styles.jobDetailsText}>
                          📅 Fecha: {item.job_date || "No especificado"}
                        </Text>
                        <Text style={styles.jobDetailsText}>
                          ⏰ Horario: {item.job_time || "No especificado"} (
                          {histHoursLabel})
                        </Text>
                        {histIsOvernight && (
                          <View
                            style={[
                              styles.overnightTagPill,
                              { alignSelf: "flex-start", marginTop: 6 },
                            ]}
                          >
                            <Text style={styles.overnightTagPillText}>
                              🌙 Turno Trasnoche (+1 día)
                            </Text>
                          </View>
                        )}
                      </View>

                      <TouchableOpacity
                        style={styles.breakdownToggleBtn}
                        onPress={() => toggleBreakdown("hist_" + item.id)}
                      >
                        <Text style={styles.breakdownToggleText}>
                          💳 Monto del Servicio: {formatCLP(histTotal)}
                        </Text>
                        <Text style={styles.breakdownToggleArrow}>
                          {isHistExpanded
                            ? "Ocultar detalle ▲"
                            : "Ver desglose ▼"}
                        </Text>
                      </TouchableOpacity>

                      {isHistExpanded && (
                        <View style={styles.breakdownCard}>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Tarifa hora × {histHoursLabel}:
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histTotal)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Pago líquido niñera (70%):
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histNet)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Comisión Plataforma (30%):
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(histFee)}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.paymentStatusPill,
                              { backgroundColor: payBadge.bg },
                            ]}
                          >
                            <Text
                              style={[
                                styles.paymentStatusPillText,
                                { color: payBadge.color },
                              ]}
                            >
                              {payBadge.label}
                            </Text>
                          </View>
                        </View>
                      )}

                      {isCompleted && Boolean(item.completed_at) && (
                        <Text style={styles.auditMetaText}>
                          ✅ Finalizado por{" "}
                          {formatCompletedByRole(item.completed_by_role)} ·{" "}
                          {formatChileDateTime(item.completed_at)}
                        </Text>
                      )}

                      <Text style={styles.dateText}>
                        Registrado el:{" "}
                        {new Date(item.created_at).toLocaleDateString()}
                      </Text>

                      {isCompleted && (
                        <TouchableOpacity
                          style={styles.reviewButton}
                          onPress={() => setReviewingSitter(item)}
                        >
                          <Text style={styles.reviewButtonText}>
                            ⭐ Calificar o Recalificar Niñera
                          </Text>
                        </TouchableOpacity>
                      )}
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
              <Text style={styles.sectionTitle}>Tus Datos de Contacto</Text>

              <View style={styles.privacyInfoBox}>
                <Text style={styles.privacyInfoTitle}>
                  🔒 Privacidad protegida
                </Text>
                <Text style={styles.privacyInfoText}>
                  Antes de confirmar el pago, la niñera solo ve tu{" "}
                  <Text style={{ fontWeight: "bold" }}>comuna</Text>. Tu
                  dirección exacta y WhatsApp se revelan únicamente cuando la
                  reserva queda confirmada con pago protegido.
                </Text>
              </View>

              <Text style={styles.inputLabel}>Teléfono (WhatsApp)</Text>
              <TextInput
                style={styles.input}
                placeholder="+56 9 1234 5678"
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
                value={parentProfile.address_detail}
                onChangeText={(text) =>
                  setParentProfile({ ...parentProfile, address_detail: text })
                }
              />

              <Text style={styles.inputLabel}>Información de los Niños</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Ej: 2 niños (3 y 5 años). El mayor es alérgico al maní."
                value={parentProfile.children_info}
                onChangeText={(text) =>
                  setParentProfile({ ...parentProfile, children_info: text })
                }
                multiline
                numberOfLines={3}
              />
              <Text style={styles.inputLabel}>
                Contacto de Emergencia (Obligatorio en turnos trasnoche)
              </Text>
              <TextInput
                style={styles.input}
                placeholder="Nombre y teléfono de un familiar"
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
                  styles.saveButton,
                  profileSaveSuccess && styles.saveButtonSuccess,
                ]}
                onPress={handleSaveProfile}
                disabled={profileLoading}
              >
                {profileLoading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.saveButtonText}>
                    {profileSaveSuccess ? "¡Guardado! ✅" : "Guardar Perfil"}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.profileTermsLinkBtn}
                onPress={() => openTermsModal()}
              >
                <Text style={styles.termsInlineLink}>
                  📄 Ver Términos de Servicio, Pagos y Política de Cancelación (
                  {TERMS_VERSION})
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      <View style={styles.footerContainer}>
        <TouchableOpacity
          style={styles.signOutButton}
          onPress={handleSignOut}
          disabled={loadingAuth}
        >
          {loadingAuth ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.signOutButtonText}>Cerrar Sesión</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* MODAL LEGAL DE TÉRMINOS, MANDATO Y CANCELACIÓN (#17 FASE 1) */}
      <TermsModal
        visible={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        highlightSection={termsHighlightSection}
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
              <Text style={styles.confirmModalTitle}>
                {confirmCompleteTarget.isEarlyClose
                  ? "🏁 ¿Finalizar servicio antes de término?"
                  : "🏁 ¿Confirmar término del servicio?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                Estás finalizando el turno con{" "}
                <Text style={{ fontWeight: "bold", color: "#1a202c" }}>
                  {confirmCompleteTarget.sitter.first_name}{" "}
                  {confirmCompleteTarget.sitter.last_name}
                </Text>
                .
              </Text>

              <View style={styles.confirmSummaryBox}>
                <Text style={styles.confirmSummaryLine}>
                  📅{" "}
                  {confirmCompleteTarget.reqData?.job_date || "Fecha agendada"}
                </Text>
                <Text style={styles.confirmSummaryLine}>
                  ⏰ {confirmCompleteTarget.reqData?.job_time || "Horario"} (
                  {confirmCompleteTarget.reqHoursLabel})
                </Text>
                <Text style={styles.confirmSummaryMoney}>
                  💳 Monto que pasa a liberación:{" "}
                  {formatCLP(confirmCompleteTarget.reqTotal)}
                </Text>
              </View>

              {confirmCompleteTarget.isEarlyClose && (
                <View style={styles.confirmEarlyCloseBox}>
                  <Text style={styles.confirmEarlyCloseTitle}>
                    ℹ️ Regreso anticipado
                  </Text>
                  <Text style={styles.confirmEarlyCloseText}>
                    Al finalizar antes del horario pactado se respeta el{" "}
                    <Text style={{ fontWeight: "bold" }}>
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
                  ⭐ Al confirmar, el pago pasará a liquidación para la niñera
                  (24–48h hábiles) y podrás calificar su atención inmediatamente
                  en tu <Text style={{ fontWeight: "bold" }}>Historial</Text>.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.confirmPrimaryBtn}
                onPress={() =>
                  handleCompleteRequest(
                    confirmCompleteTarget.sitter.id,
                    confirmCompleteTarget.reqData?.id,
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
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.confirmPrimaryBtnText}>
                    ✅ Sí, finalizar y liberar pago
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
              <Text style={styles.confirmModalTitle}>
                {confirmCancelTarget.hasStarted
                  ? "⚠️ Turno ya iniciado"
                  : "⚠️ ¿Cancelar reserva confirmada?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                {confirmCancelTarget.hasStarted
                  ? `Tu turno con ${confirmCancelTarget.sitter.first_name} ya comenzó. Si hubo algún inconveniente, te recomendamos escribir primero por el chat o a Soporte MiBabysitter antes de cancelar.`
                  : `Vas a cancelar la reserva confirmada del ${confirmCancelTarget.reqData?.job_date || ""} con ${confirmCancelTarget.sitter.first_name}.`}
              </Text>

              <View style={styles.confirmDangerBox}>
                <Text style={styles.confirmDangerText}>
                  ↩️{" "}
                  <Text style={{ fontWeight: "bold" }}>
                    Política de Cancelación:
                  </Text>{" "}
                  con ≥12h de anticipación (o dentro de los primeros 15 min tras
                  pagar) aplica reembolso 100%; con menos de 12h aplica
                  retención del 50% por bloqueo de agenda.
                </Text>
                <TouchableOpacity
                  onPress={() => openTermsModal("cancellation")}
                  style={{ marginTop: 6 }}
                >
                  <Text style={styles.termsInlineLink}>
                    Ver detalle de Política de Cancelación →
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.confirmDangerBtn}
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
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.confirmPrimaryBtnText}>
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

      {/* MODAL DE RESERVA CON RESUMEN, POLÍTICA Y ACEPTACIÓN AUDITABLE DE T&C (#17 FASE 1) */}
      {selectedSitter && (
        <Modal
          visible={!!selectedSitter}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSelectedSitter(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHeader}>
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarText}>
                      {selectedSitter.first_name?.[0]?.toUpperCase() || "👩‍🍼"}
                    </Text>
                  </View>
                  <Text style={styles.modalName}>
                    {selectedSitter.first_name} {selectedSitter.last_name}
                  </Text>
                  <Text style={styles.modalZone}>
                    📍 {selectedSitter.location_zone}
                  </Text>
                  <View style={styles.modalStatsRow}>
                    <Text style={styles.modalStatItem}>
                      ⭐{" "}
                      {selectedSitter.rating
                        ? Number(selectedSitter.rating).toFixed(1)
                        : "Nuevo"}{" "}
                      ({selectedSitter.reviews_count || 0})
                    </Text>
                    <Text style={styles.modalStatItem}>
                      💼 {selectedSitter.experience_years} años exp.
                    </Text>
                  </View>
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
                            <Text style={styles.skillText}>✨ {skill}</Text>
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

                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    💰 Resumen y Confirmación de Reserva
                  </Text>
                  <TouchableOpacity
                    style={styles.modalPriceSummaryBox}
                    onPress={() =>
                      setShowModalPriceBreakdown(!showModalPriceBreakdown)
                    }
                    activeOpacity={0.8}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text
                          style={{
                            fontSize: 13,
                            color: "#4a5568",
                            fontWeight: "bold",
                          }}
                        >
                          📅 {selectedGlobalDate.label}
                        </Text>
                        <Text
                          style={{
                            fontSize: 13,
                            color: "#4a5568",
                            fontWeight: "600",
                          }}
                        >
                          ⏰ {modalDurationLabel} (
                          {formatJobTimeRange(
                            selectedGlobalStartTime,
                            selectedGlobalEndTime,
                          )}
                          )
                        </Text>
                        {isSelectedOvernight && (
                          <Text
                            style={{
                              fontSize: 12,
                              color: "#2b6cb0",
                              fontWeight: "700",
                              marginTop: 2,
                            }}
                          >
                            🌙 {sameDayShortLabel} {selectedGlobalStartTime} →{" "}
                            {nextDayShortLabel} {selectedGlobalEndTime}
                          </Text>
                        )}
                        <Text style={styles.modalPriceText}>
                          {formatCLP(modalTotalAmount)}
                        </Text>
                      </View>
                      <View style={styles.expandPill}>
                        <Text style={styles.expandPillText}>
                          {showModalPriceBreakdown
                            ? "Ocultar ▲"
                            : "Ver detalle ▼"}
                        </Text>
                      </View>
                    </View>

                    {showModalPriceBreakdown && (
                      <View style={styles.modalBreakdownInner}>
                        <View style={styles.breakdownDivider} />
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            Tarifa por hora de {selectedSitter.first_name}:
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalHourlyRate)}/hr
                          </Text>
                        </View>
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            Pago directo a la niñera (70%):
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalSitterNet)}
                          </Text>
                        </View>
                        <View style={styles.breakdownRow}>
                          <Text style={styles.breakdownLabel}>
                            Comisión Gestión y Garantía Escrow (30%):
                          </Text>
                          <Text style={styles.breakdownValue}>
                            {formatCLP(modalPlatformFee)}
                          </Text>
                        </View>
                        <Text style={styles.escrowHelperText}>
                          🛡️ No se realiza ningún cobro al solicitar. Solo pagas
                          cuando {selectedSitter.first_name} acepte el turno; el
                          pago queda en custodia (Escrow) y se libera al
                          finalizar el servicio.
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>

                <View style={styles.legalDisclaimerBox}>
                  <Text style={styles.legalDisclaimerText}>
                    📝{" "}
                    <Text style={{ fontWeight: "bold" }}>
                      Resumen Legal y Cancelación:
                    </Text>{" "}
                    MiBabysitter.cl actúa como intermediario tecnológico con
                    mandato de recaudación por cuenta de terceros. Cancelación
                    gratuita ≥12h antes (o 15 min tras pagar); &lt;12h aplica
                    50% de retención. Si la niñera cancela, reembolso 100%.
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
                      <Text style={styles.termsCheckboxTick}>✓</Text>
                    )}
                  </View>
                  <Text style={styles.termsCheckboxLabel}>
                    Acepto los{" "}
                    <Text style={{ fontWeight: "bold", color: "#1a202c" }}>
                      Términos de Servicio, Mandato de Recaudación y Política de
                      Cancelación
                    </Text>{" "}
                    ({TERMS_VERSION}).
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    styles.requestButton,
                    (requestingId === selectedSitter.id ||
                      !acceptedTermsInModal) &&
                      styles.requestButtonDisabled,
                  ]}
                  onPress={() =>
                    handleInitiateRequestBabysitter(selectedSitter.id)
                  }
                  disabled={requestingId === selectedSitter.id}
                >
                  {requestingId === selectedSitter.id ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.requestButtonText}>
                      ✨ Solicitar por {formatCLP(modalTotalAmount)}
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
                  📍 ¡Último paso para tu solicitud!
                </Text>
                <Text
                  style={{
                    textAlign: "center",
                    color: "#4a5568",
                    fontSize: 14,
                    marginBottom: 12,
                    lineHeight: 20,
                  }}
                >
                  Completa estos datos una sola vez para que{" "}
                  <Text style={{ fontWeight: "bold" }}>
                    {selectedSitter?.first_name || "la niñera"}
                  </Text>{" "}
                  evalúe su traslado y pueda confirmar tu turno:
                </Text>

                <View style={styles.privacyInfoBox}>
                  <Text style={styles.privacyInfoTitle}>
                    🔒 Tu privacidad está protegida
                  </Text>
                  <Text style={styles.privacyInfoText}>
                    La niñera solo verá tu{" "}
                    <Text style={{ fontWeight: "bold" }}>comuna</Text> antes de
                    aceptar. Tu dirección exacta y WhatsApp se desbloquean
                    únicamente al confirmarse la reserva con pago protegido.
                  </Text>
                </View>

                {isSelectedOvernight && (
                  <View style={styles.overnightGateNotice}>
                    <Text style={styles.overnightGateNoticeTitle}>
                      🌙 Resguardo para turno trasnoche
                    </Text>
                    <Text style={styles.overnightGateNoticeText}>
                      Como tu turno cruza la medianoche (término{" "}
                      {selectedGlobalEndTime} +1 día), requerimos un{" "}
                      <Text style={{ fontWeight: "bold" }}>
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
                  value={parentProfile.address_detail}
                  onChangeText={(text) =>
                    setParentProfile({ ...parentProfile, address_detail: text })
                  }
                />

                <Text style={styles.inputLabel}>
                  3. Tu Teléfono (WhatsApp) *
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="+56 9 1234 5678"
                  value={parentProfile.phone}
                  onChangeText={(text) =>
                    setParentProfile({ ...parentProfile, phone: text })
                  }
                  keyboardType="phone-pad"
                />

                <Text style={styles.inputLabel}>
                  4. Niños a cuidar (Cantidad y edades) *
                </Text>
                <TextInput
                  style={[styles.input, { height: 76 }]}
                  placeholder="Ej: 2 niños (3 y 6 años). Sin alergias."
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
                    styles.requestButton,
                    { backgroundColor: "#d69e2e" },
                    savingGateProfile && styles.requestButtonDisabled,
                  ]}
                  onPress={handleSaveGateAndSubmitRequest}
                  disabled={savingGateProfile}
                >
                  {savingGateProfile ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.requestButtonText}>
                      ✅ Guardar y Enviar Solicitud Ahora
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
                <Text style={styles.modalName}>Calificar Niñera</Text>
                <Text
                  style={{
                    textAlign: "center",
                    color: "#718096",
                    marginBottom: 20,
                  }}
                >
                  ¿Cómo fue tu experiencia con el servicio?
                </Text>
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    Selecciona tu Calificación
                  </Text>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <TouchableOpacity
                        key={star}
                        onPress={() => setReviewRating(star)}
                      >
                        <Text style={{ fontSize: 32 }}>
                          {star <= reviewRating ? "⭐" : "☆"}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>
                    Comentario (Opcional)
                  </Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    placeholder="Ej: Muy atenta y puntual..."
                    value={reviewComment}
                    onChangeText={setReviewComment}
                    multiline
                  />
                </View>
              </ScrollView>
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.requestButton, { backgroundColor: "#38a169" }]}
                  onPress={submitReview}
                  disabled={submittingReview}
                >
                  {submittingReview ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.requestButtonText}>
                      Publicar Calificación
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
                <Text style={styles.modalName}>Notificaciones 🔔</Text>
                <TouchableOpacity onPress={() => setShowNotifications(false)}>
                  <Text style={{ fontSize: 24, color: "#718096" }}>×</Text>
                </TouchableOpacity>
              </View>
              {unreadNotificationsCount > 0 && (
                <TouchableOpacity
                  onPress={markAllNotificationsAsRead}
                  style={{ marginBottom: 12, alignSelf: "flex-end" }}
                >
                  <Text style={{ color: "#3182ce", fontWeight: "bold" }}>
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
                        {new Date(notif.created_at).toLocaleString()} (Toca para
                        ver)
                      </Text>
                    </TouchableOpacity>
                  ))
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
                <View>
                  <Text style={styles.chatModalName}>
                    Chat con {activeChatSitter?.first_name}
                  </Text>
                  <Text style={{ fontSize: 12, color: "#38a169" }}>
                    ● Conectado en tiempo real
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setIsChatOpen(false)}>
                  <Text style={{ fontSize: 24, color: "#718096" }}>×</Text>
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
                  <Text style={styles.emptyText}>
                    No hay mensajes en esta conversación. ¡Di hola!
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
                            <Text style={styles.supportBadgeText}>
                              🛡️ Soporte MiBabysitter
                            </Text>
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
                                ? "🕒"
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
                    ✍️ {typingIndicatorText}
                  </Text>
                </View>
              )}

              <View style={styles.chatInputRow}>
                <TextInput
                  style={styles.chatInput}
                  placeholder="Escribe un mensaje..."
                  value={newMessage}
                  onChangeText={handleChatTextChange}
                  onSubmitEditing={sendMessage}
                  returnKeyType="send"
                />
                <TouchableOpacity
                  style={styles.chatSendButton}
                  onPress={sendMessage}
                  disabled={sendingMessage}
                >
                  {sendingMessage ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.chatSendButtonText}>Enviar</Text>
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
  mainWrapper: { flex: 1, backgroundColor: "#f7fafc" },
  container: {
    flexGrow: 1,
    alignItems: "center",
    padding: 24,
    paddingBottom: 40,
  },

  headerContainer: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 500,
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginTop: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#1a202c",
    marginBottom: 4,
  },
  subtitle: { fontSize: 15, color: "#718096", marginBottom: 8 },

  bellButton: {
    position: "relative",
    padding: 8,
    backgroundColor: "#edf2f7",
    borderRadius: 20,
  },
  bellIcon: { fontSize: 20 },
  badgeCount: {
    position: "absolute",
    top: -2,
    right: -4,
    backgroundColor: "#e53e3e",
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#f7fafc",
  },
  badgeCountText: { color: "#fff", fontSize: 10, fontWeight: "bold" },

  tabsContainer: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderRadius: 8,
    padding: 4,
    marginBottom: 24,
    width: "100%",
    maxWidth: 500,
  },
  tab: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 6 },
  activeTab: { backgroundColor: "#ffffff", elevation: 2 },
  tabText: { fontSize: 14, fontWeight: "600", color: "#718096" },
  activeTabText: { color: "#2b6cb0" },
  contentArea: { width: "100%", maxWidth: 500, alignItems: "center" },

  filtersContainer: {
    width: "100%",
    backgroundColor: "#ffffff",
    padding: 16,
    borderRadius: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  filtersHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#edf2f7",
    gap: 8,
  },
  filtersHeaderTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1a202c",
  },
  filtersHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  activeFilterBadge: {
    backgroundColor: "#fefcbf",
    borderWidth: 1,
    borderColor: "#d69e2e",
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  activeFilterBadgeNight: {
    backgroundColor: "#ebf8ff",
    borderColor: "#90cdf4",
  },
  activeFilterBadgeText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#975a16",
  },
  activeFilterBadgeTextNight: {
    color: "#2b6cb0",
  },
  clearFiltersBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "#edf2f7",
    borderWidth: 1,
    borderColor: "#cbd5e0",
  },
  clearFiltersBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2b6cb0",
  },
  filterSection: { marginBottom: 16 },
  filterLabel: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#4a5568",
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  overnightFilterBanner: {
    marginTop: 10,
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  overnightFilterBannerText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2b6cb0",
    textAlign: "center",
  },
  overnightTagPill: {
    marginTop: 6,
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  overnightTagPillText: {
    fontSize: 11,
    fontWeight: "bold",
    color: "#2b6cb0",
  },
  overnightGateNotice: {
    backgroundColor: "#f0f5ff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  overnightGateNoticeTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#2b6cb0",
    marginBottom: 2,
  },
  overnightGateNoticeText: {
    fontSize: 12,
    color: "#2c5282",
    lineHeight: 17,
  },

  privacyInfoBox: {
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#bee3f8",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  privacyInfoTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#2b6cb0",
    marginBottom: 2,
  },
  privacyInfoText: {
    fontSize: 12,
    color: "#2c5282",
    lineHeight: 17,
  },
  pendingPrivacyHint: {
    fontSize: 12,
    color: "#744210",
    textAlign: "center",
    marginBottom: 10,
    lineHeight: 16,
  },

  resultsSummary: {
    fontSize: 13,
    color: "#3182ce",
    fontWeight: "bold",
    marginBottom: 16,
    alignSelf: "flex-start",
    paddingHorizontal: 4,
  },

  listContainer: { width: "100%", marginBottom: 32 },
  card: {
    width: "100%",
    backgroundColor: "#fff",
    padding: 20,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardHighlighted: {
    borderColor: "#d69e2e",
    borderWidth: 2.5,
    backgroundColor: "#fffff0",
  },
  highlightBanner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fefcbf",
    borderWidth: 1,
    borderColor: "#f6e05e",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  highlightBannerText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#975a16",
  },
  highlightDismissText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#975a16",
    paddingHorizontal: 4,
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  cardName: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 4,
  },
  cardZone: { fontSize: 14, color: "#718096", marginBottom: 12 },
  ratingBadge: {
    backgroundColor: "#fffaf0",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fbd38d",
  },
  ratingText: { fontSize: 13, fontWeight: "bold", color: "#dd6b20" },
  cardBio: { fontSize: 15, color: "#4a5568", marginBottom: 12, lineHeight: 22 },
  cardSkillsPreview: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  skillMiniBadge: {
    backgroundColor: "#e6fffa",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#b2f5ea",
  },
  skillMiniText: { color: "#285e61", fontSize: 12, fontWeight: "600" },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#edf2f7",
    paddingTop: 12,
    paddingBottom: 12,
  },
  cardRate: { fontSize: 16, fontWeight: "bold", color: "#38a169" },
  cardExp: { fontSize: 14, color: "#4a5568", fontWeight: "500" },

  viewProfileButton: {
    backgroundColor: "#edf2f7",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#cbd5e0",
  },
  viewProfileButtonText: { color: "#2b6cb0", fontSize: 14, fontWeight: "bold" },

  requestButton: {
    backgroundColor: "#4299e1",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
    elevation: 2,
    marginTop: 4,
  },
  requestButtonDisabled: { opacity: 0.65 },
  requestButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
    letterSpacing: 0.3,
  },

  statusBox: {
    padding: 16,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 4,
    width: "100%",
  },
  statusBoxPending: { backgroundColor: "#feebc8" },
  statusBoxTextPending: {
    color: "#c05621",
    fontWeight: "600",
    fontSize: 14,
    marginBottom: 6,
    textAlign: "center",
  },
  cancelButton: {
    backgroundColor: "#e53e3e",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    marginTop: 8,
  },
  cancelButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 13 },

  statusBoxAccepted: { backgroundColor: "#ffffff", padding: 0 },
  acceptedBanner: {
    backgroundColor: "#c6f6d5",
    borderWidth: 1,
    borderColor: "#9ae6b4",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: "center",
    width: "100%",
  },
  phaseBadgePill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
    marginBottom: 6,
  },
  phaseBadgeText: {
    fontSize: 11.5,
    fontWeight: "bold",
  },
  acceptedBannerTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#22543d",
    marginBottom: 4,
  },
  acceptedBannerSub: { fontSize: 14, color: "#2f855a", textAlign: "center" },

  breakdownToggleBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#bee3f8",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  breakdownToggleText: { fontSize: 14, fontWeight: "bold", color: "#2b6cb0" },
  breakdownToggleArrow: { fontSize: 12, fontWeight: "600", color: "#3182ce" },
  breakdownCard: {
    width: "100%",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: 3,
  },
  breakdownLabel: { fontSize: 13, color: "#4a5568" },
  breakdownValue: { fontSize: 13, fontWeight: "600", color: "#2d3748" },
  breakdownTotalLabel: { fontSize: 14, fontWeight: "bold", color: "#1a202c" },
  breakdownTotalValue: { fontSize: 15, fontWeight: "bold", color: "#2f855a" },
  breakdownDivider: {
    height: 1,
    backgroundColor: "#e2e8f0",
    marginVertical: 6,
  },
  paymentStatusPill: {
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignItems: "center",
  },
  paymentStatusPillText: { fontSize: 12, fontWeight: "bold" },

  modalPriceSummaryBox: {
    backgroundColor: "#f0fff4",
    borderWidth: 1,
    borderColor: "#9ae6b4",
    borderRadius: 10,
    padding: 14,
  },
  expandPill: {
    backgroundColor: "#c6f6d5",
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  expandPillText: { fontSize: 12, fontWeight: "bold", color: "#22543d" },
  modalBreakdownInner: { marginTop: 8 },
  escrowHelperText: {
    fontSize: 12,
    color: "#2f855a",
    marginTop: 8,
    lineHeight: 17,
    backgroundColor: "#e6fffa",
    padding: 8,
    borderRadius: 6,
  },

  legalDisclaimerBox: {
    backgroundColor: "#f7fafc",
    padding: 12,
    borderRadius: 8,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  legalDisclaimerText: {
    fontSize: 12,
    color: "#4a5568",
    lineHeight: 17,
  },
  termsInlineLink: {
    fontSize: 12,
    fontWeight: "600",
    color: "#3182ce",
    textDecorationLine: "underline",
  },
  profileTermsLinkBtn: {
    marginTop: 14,
    alignSelf: "center",
  },
  termsCheckboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#bee3f8",
    borderRadius: 10,
    padding: 11,
    marginTop: 12,
    marginBottom: 8,
  },
  termsCheckboxBox: {
    width: 21,
    height: 21,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#3182ce",
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  termsCheckboxBoxChecked: {
    backgroundColor: "#3182ce",
  },
  termsCheckboxTick: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  termsCheckboxLabel: {
    flex: 1,
    fontSize: 12.5,
    color: "#2c5282",
    lineHeight: 17,
  },

  chatAppButton: {
    backgroundColor: "#805ad5",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 4,
    width: "100%",
  },
  chatBtnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  chatUnreadPill: {
    backgroundColor: "#e53e3e",
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    justifyContent: "center",
    alignItems: "center",
  },
  chatUnreadPillText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "bold",
  },
  chatSupportAlertPill: {
    backgroundColor: "#fefcbf",
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: "#d69e2e",
  },
  chatSupportAlertText: {
    color: "#975a16",
    fontSize: 11,
    fontWeight: "bold",
  },
  chatAppButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },

  calendarButton: {
    backgroundColor: "#ecc94b",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginBottom: 8,
    width: "100%",
    alignItems: "center",
    marginTop: 8,
  },
  calendarButtonText: { color: "#744210", fontWeight: "bold", fontSize: 14 },

  contactButton: {
    backgroundColor: "#25D366",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginBottom: 8,
    width: "100%",
    alignItems: "center",
  },
  whatsappButton: {},
  contactButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },

  completeButton: {
    backgroundColor: "#3182ce",
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginBottom: 8,
    width: "100%",
    alignItems: "center",
  },
  completeButtonText: {
    color: "#ffffff",
    fontWeight: "bold",
    fontSize: 14,
    textAlign: "center",
  },
  completeButtonLocked: {
    backgroundColor: "#edf2f7",
    borderWidth: 1,
    borderColor: "#cbd5e0",
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 6,
    marginBottom: 8,
    width: "100%",
    alignItems: "center",
  },
  completeButtonLockedText: {
    color: "#718096",
    fontWeight: "bold",
    fontSize: 13,
    textAlign: "center",
  },
  auditMetaText: {
    fontSize: 12,
    color: "#2b6cb0",
    fontWeight: "600",
    marginTop: 4,
  },

  // MODALES DE DOBLE CONFIRMACIÓN (#29 FASE 1)
  confirmModalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 22,
    width: "100%",
    maxWidth: 440,
  },
  confirmModalTitle: {
    fontSize: 19,
    fontWeight: "bold",
    color: "#1a202c",
    textAlign: "center",
    marginBottom: 8,
  },
  confirmModalSub: {
    fontSize: 14,
    color: "#4a5568",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 14,
  },
  confirmSummaryBox: {
    backgroundColor: "#f0fff4",
    borderWidth: 1,
    borderColor: "#9ae6b4",
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 4,
  },
  confirmSummaryLine: {
    fontSize: 13.5,
    color: "#2d3748",
    fontWeight: "600",
  },
  confirmSummaryMoney: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#22543d",
    marginTop: 4,
  },
  confirmEarlyCloseBox: {
    backgroundColor: "#fffaf0",
    borderWidth: 1,
    borderColor: "#fbd38d",
    borderRadius: 10,
    padding: 11,
    marginBottom: 12,
  },
  confirmEarlyCloseTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#9c4221",
    marginBottom: 3,
  },
  confirmEarlyCloseText: {
    fontSize: 12.5,
    color: "#744210",
    lineHeight: 18,
  },
  confirmInfoBox: {
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#bee3f8",
    borderRadius: 10,
    padding: 11,
    marginBottom: 16,
  },
  confirmInfoText: {
    fontSize: 12.5,
    color: "#2c5282",
    lineHeight: 18,
  },
  confirmDangerBox: {
    backgroundColor: "#fff5f5",
    borderWidth: 1,
    borderColor: "#feb2b2",
    borderRadius: 10,
    padding: 11,
    marginBottom: 16,
  },
  confirmDangerText: {
    fontSize: 12.5,
    color: "#9b2c2c",
    lineHeight: 18,
  },
  confirmPrimaryBtn: {
    backgroundColor: "#3182ce",
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 8,
  },
  confirmDangerBtn: {
    backgroundColor: "#e53e3e",
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 8,
  },
  confirmPrimaryBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "bold",
  },
  confirmSecondaryBtn: {
    paddingVertical: 10,
    alignItems: "center",
  },
  confirmSecondaryBtnText: {
    color: "#718096",
    fontSize: 14,
    fontWeight: "bold",
  },

  reviewButton: {
    backgroundColor: "#d69e2e",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginBottom: 8,
    width: "100%",
    alignItems: "center",
  },
  reviewButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },
  starsRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
    marginVertical: 10,
  },

  cancelAcceptedButton: {
    backgroundColor: "#c53030",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    width: "100%",
    alignItems: "center",
  },
  cancelAcceptedButtonText: {
    color: "#ffffff",
    fontWeight: "bold",
    fontSize: 12,
  },
  statusBoxRejected: { backgroundColor: "#fed7d7" },
  statusBoxTextRejected: {
    color: "#9b2c2c",
    fontWeight: "600",
    fontSize: 14,
    textAlign: "center",
    marginBottom: 8,
  },

  badge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    fontSize: 12,
    fontWeight: "bold",
    overflow: "hidden",
  },
  badgeAccepted: { backgroundColor: "#c6f6d5", color: "#22543d" },
  badgeRejected: { backgroundColor: "#fed7d7", color: "#9b2c2c" },
  jobDetailsBox: {
    backgroundColor: "#ebf8ff",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
  },
  jobDetailsText: { fontSize: 14, color: "#2b6cb0", fontWeight: "600" },
  dateText: { fontSize: 13, color: "#718096", marginBottom: 12, marginTop: 4 },

  emptyState: {
    width: "100%",
    alignItems: "center",
    marginTop: 12,
    padding: 20,
    backgroundColor: "#ffffff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  emptyText: {
    fontSize: 16,
    color: "#2d3748",
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: 6,
  },
  emptySubText: {
    fontSize: 14,
    color: "#718096",
    textAlign: "center",
    marginBottom: 14,
  },
  emptyActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  emptyPrimaryBtn: {
    backgroundColor: "#3182ce",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  emptyPrimaryBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  emptySecondaryBtn: {
    backgroundColor: "#edf2f7",
    borderWidth: 1,
    borderColor: "#cbd5e0",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  emptySecondaryBtnText: {
    color: "#2d3748",
    fontSize: 13,
    fontWeight: "bold",
  },

  profileCard: {
    width: "100%",
    backgroundColor: "#ffffff",
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 32,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 12,
  },
  sectionSubtitle: { fontSize: 14, color: "#718096", marginBottom: 24 },
  inputLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4a5568",
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e0",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#2d3748",
    marginBottom: 16,
  },
  textArea: { height: 100, textAlignVertical: "top" },
  saveButton: {
    backgroundColor: "#3182ce",
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  saveButtonSuccess: { backgroundColor: "#38a169" },
  saveButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "bold" },

  footerContainer: {
    padding: 16,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    alignItems: "center",
    width: "100%",
  },
  signOutButton: {
    backgroundColor: "#e53e3e",
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    width: "100%",
    maxWidth: 500,
    alignItems: "center",
  },
  signOutButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "bold" },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalContent: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 480,
    maxHeight: "88%",
  },
  modalHeader: { alignItems: "center", marginBottom: 20 },
  avatarPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#ebf8ff",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
    borderWidth: 2,
    borderColor: "#3182ce",
  },
  avatarText: { fontSize: 28, fontWeight: "bold", color: "#3182ce" },
  modalName: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 4,
    textAlign: "center",
  },
  modalZone: {
    fontSize: 14,
    color: "#718096",
    marginBottom: 12,
    textAlign: "center",
  },
  modalStatsRow: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: "#edf2f7",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  modalStatItem: { fontSize: 13, fontWeight: "600", color: "#4a5568" },
  modalSection: { marginBottom: 18 },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#edf2f7",
    paddingBottom: 4,
  },
  modalBioText: { fontSize: 15, color: "#4a5568", lineHeight: 22 },
  modalEmptySkills: { fontSize: 14, color: "#a0aec0", fontStyle: "italic" },

  skillsContainer: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  skillBadge: {
    backgroundColor: "#e6fffa",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#319795",
  },
  skillText: { color: "#285e61", fontSize: 13, fontWeight: "600" },
  modalPriceText: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#2f855a",
    marginTop: 2,
  },
  modalActions: {
    borderTopWidth: 1,
    borderTopColor: "#edf2f7",
    paddingTop: 12,
    marginTop: 4,
  },
  closeModalButton: { paddingVertical: 10, alignItems: "center", marginTop: 4 },
  closeModalText: { color: "#718096", fontSize: 15, fontWeight: "bold" },

  notificationsModal: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 480,
    maxHeight: "80%",
  },
  notificationsHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#edf2f7",
    paddingBottom: 12,
  },
  notificationCard: {
    padding: 12,
    backgroundColor: "#f7fafc",
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#edf2f7",
  },
  notificationUnread: { backgroundColor: "#ebf8ff", borderColor: "#bee3f8" },
  notificationHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  notificationTitle: { fontSize: 15, fontWeight: "bold", color: "#2d3748" },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#3182ce",
  },
  notificationMessage: { fontSize: 14, color: "#4a5568", marginBottom: 6 },
  notificationDate: { fontSize: 12, color: "#a0aec0" },

  chatModalContent: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    width: "100%",
    maxWidth: 480,
    height: "80%",
    display: "flex",
    flexDirection: "column",
  },
  chatHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#edf2f7",
  },
  chatModalName: { fontSize: 18, fontWeight: "bold", color: "#2d3748" },
  chatScroll: { flex: 1, backgroundColor: "#f7fafc" },
  messageBubble: {
    maxWidth: "80%",
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  messageMe: {
    alignSelf: "flex-end",
    backgroundColor: "#805ad5",
    borderBottomRightRadius: 4,
  },
  messageThem: {
    alignSelf: "flex-start",
    backgroundColor: "#e2e8f0",
    borderBottomLeftRadius: 4,
  },
  messageSupport: {
    alignSelf: "stretch",
    backgroundColor: "#fffaf0",
    borderWidth: 1.5,
    borderColor: "#d69e2e",
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  supportHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  supportBadgeText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#9c4221",
  },
  supportMessageText: {
    fontSize: 14,
    color: "#744210",
    lineHeight: 20,
  },
  messageText: { fontSize: 15 },
  messageTextMe: { color: "#ffffff" },
  messageTextThem: { color: "#2d3748" },
  msgMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  msgTimeMe: {
    fontSize: 10,
    color: "#e9d8fd",
  },
  msgTimeThem: {
    fontSize: 10,
    color: "#718096",
  },
  msgTimeSupport: {
    fontSize: 10,
    color: "#975a16",
  },
  msgCheckSent: {
    fontSize: 11,
    color: "#e9d8fd",
    fontWeight: "bold",
  },
  msgCheckRead: {
    fontSize: 11,
    color: "#90cdf4",
    fontWeight: "bold",
  },
  typingIndicatorBar: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: "#f7fafc",
    borderTopWidth: 1,
    borderTopColor: "#edf2f7",
  },
  typingIndicatorText: {
    fontSize: 12,
    fontStyle: "italic",
    color: "#805ad5",
    fontWeight: "600",
  },
  chatInputRow: {
    flexDirection: "row",
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: "#edf2f7",
    backgroundColor: "#ffffff",
  },
  chatInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e0",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: "#f8fafc",
    marginRight: 8,
  },
  chatSendButton: {
    backgroundColor: "#805ad5",
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 20,
  },
  chatSendButtonText: { color: "#ffffff", fontWeight: "bold" },
});
