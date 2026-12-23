import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import ApproxLocationMap from "@/components/ApproxLocationMap";
import DirectSupportChatModal from "@/components/DirectSupportChatModal";
import PayoutAccountForm from "@/components/PayoutAccountForm";
import TermsModal from "@/components/TermsModal";
import { PayoutAccountData } from "@/utils/chileBankUtils";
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
  { label: "🌅 Mañana (07–12)", value: "Mañana" },
  { label: "☀️ Tarde (12–19)", value: "Tarde" },
  { label: "🌆 Noche (19–00)", value: "Noche" },
  { label: "🌙 Trasnoche (00–06)", value: "Trasnoche" },
];
const PLATFORM_COMMISSION_RATE = 0.3;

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

const isLocationUnlocked = (status?: string, paymentStatus?: string) => {
  const s = String(status || "")
    .toLowerCase()
    .trim();
  const p = String(paymentStatus || "")
    .toLowerCase()
    .trim();
  const isPaidOrHeld =
    p === "held" || p === "ready_for_payout" || p === "paid_out";
  return s === "accepted" && isPaidOrHeld;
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

  // Refs para Chat 2.0 (badges en vivo + typing broadcast)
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

  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [currentUserEmail, setCurrentUserEmail] = useState<string>("");

  // DATOS BANCARIOS PRIVADOS Y T&C (#17 FASE 1)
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

  const toggleBreakdown = (id: string) => {
    setExpandedBreakdownIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleApproxMap = (id: string) => {
    setExpandedApproxMapIds((prev) => ({ ...prev, [id]: !prev[id] }));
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

        // ESCUCHA EN SEGUNDO PLANO DE HILO DIRECTO DE SOPORTE (#34)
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

        // ESCUCHA EN SEGUNDO PLANO DE MENSAJES PARA BADGES EN VIVO (#24 + #34 BLINDADO)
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

              // Mensaje de hilo directo de soporte (#34): actualizar resumen y no tocar turnos
              if (incoming?.support_thread_id) {
                if (!isSupportChatOpenRef.current) {
                  fetchSupportSummary();
                }
                return;
              }

              // Blindaje estricto: solo procesar mensajes de turnos con request_id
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
              ? "🛡️ Soporte MiBabysitter está escribiendo..."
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
      // Bloqueo de solapamiento horario antes de aceptar (#17 Fase 1)
      if (newStatus === "accepted") {
        const targetReq = requests.find((r) => r.id === requestId);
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

      const updateData: any = { status: newStatus };
      if (newStatus === "accepted") {
        updateData.payment_status = "held";
      } else if (newStatus === "completed") {
        updateData.payment_status = "ready_for_payout";
        updateData.completed_by_role = "babysitter";
      } else if (newStatus === "rejected") {
        updateData.payment_status = "refunded";
        updateData.cancelled_by_role = "babysitter";
      }

      const { data: updatedRow, error } = await supabase
        .from("job_requests")
        .update(updateData)
        .eq("id", requestId)
        .select(
          "id, status, payment_status, scheduled_start_at, scheduled_end_at, completed_at, completed_by_role, payout_reference, paid_out_at",
        )
        .maybeSingle();

      if (error) throw error;

      setRequests((prev) =>
        prev.map((req) =>
          req.id === requestId
            ? {
                ...req,
                status: updatedRow?.status || newStatus,
                payment_status:
                  updatedRow?.payment_status || updateData.payment_status,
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
          payoutAccount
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
          "¡La niñera ha aceptado tu solicitud! Ya pueden coordinar por el chat.",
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
      ", acepté tu solicitud de niñera y me gustaría coordinar los detalles.";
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
        data.experience_years ? data.experience_years.toString() : "",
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
    }
    setLoadingProfile(false);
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

      const { error } = await supabase.from("babysitter_profiles").upsert({
        id: session.user.id,
        phone: quickPhoneInput.trim(),
        updated_at: new Date(),
      });
      if (error) throw error;

      setPhone(quickPhoneInput.trim());
      showAlert(
        "¡Teléfono guardado! ✅",
        "Tu número de WhatsApp quedó registrado para tus turnos y alertas.",
      );
    } catch (err: any) {
      showAlert("Error al guardar teléfono", err.message);
    } finally {
      setSavingQuickPhone(false);
    }
  };

  const saveProfile = async () => {
    if (!firstName || !lastName || !bio || !hourlyRate || !experience) {
      showAlert("Error", "Por favor completa todos los campos de texto.");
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

    const updates = {
      id: session.user.id,
      first_name: firstName,
      last_name: lastName,
      phone: phone.trim(),
      bio,
      hourly_rate: numericRate,
      experience_years: Number(experience),
      location_zone: selectedZones.join(", "),
      available_days: availableDays,
      available_shifts: availableShifts,
      updated_at: new Date(),
    };

    const { error } = await supabase
      .from("babysitter_profiles")
      .upsert(updates);
    setSavingProfile(false);

    if (error) {
      console.error("Error al guardar:", error.message);
      showAlert(
        "Error",
        "Hubo un problema al guardar tu perfil. Revisa la consola.",
      );
    } else {
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
    }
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

  // ONBOARDING BANCARIO JUST-IN-TIME (#17 FASE 1)
  const hasAcceptedOrCompletedShift = requests.some((r) => {
    const s = String(r.status || "")
      .toLowerCase()
      .trim();
    return s === "accepted" || s === "completed";
  });
  const readyForPayoutTotal = requests
    .filter(
      (r) =>
        String(r.status || "")
          .toLowerCase()
          .trim() === "completed" && r.payment_status === "ready_for_payout",
    )
    .reduce((sum, r) => {
      const total = Number(r.total_amount) || 0;
      const net =
        Number(r.babysitter_payout) ||
        Math.round(total * (1 - PLATFORM_COMMISSION_RATE));
      return sum + net;
    }, 0);
  const showBankJitBanner =
    !loadingPayoutAccount &&
    !payoutAccount &&
    (hasAcceptedOrCompletedShift || readyForPayoutTotal > 0) &&
    activeTab !== "profile";

  const allZonesSelected = AVAILABLE_ZONES.every((z) =>
    selectedZones.includes(z),
  );
  const allDaysSelected = DAYS.every((d) => availableDays.includes(d));
  const allShiftsSelected = SHIFTS.every((s) => availableShifts.includes(s));

  const getPaymentStatusBadge = (paymentStatus?: string) => {
    switch (paymentStatus) {
      case "held":
        return {
          label: "🔒 Fondos retenidos seguros",
          color: "#c05621",
          bg: "#feebc8",
        };
      case "ready_for_payout":
        return {
          label: "⏳ En proceso de transferencia (24–48h hábiles)",
          color: "#2b6cb0",
          bg: "#ebf8ff",
        };
      case "paid_out":
        return {
          label: "✅ Pago transferido",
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
        return {
          label: "↩️ Reembolsado a la familia",
          color: "#718096",
          bg: "#edf2f7",
        };
      case "expired":
        return {
          label: "⌛ Plazo de pago expirado",
          color: "#718096",
          bg: "#edf2f7",
        };
      default:
        return {
          label: "💳 Esperando confirmación",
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
      >
        <View style={styles.headerContainer}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.title}>Panel de Niñera 👩‍🍼</Text>
            <Text style={styles.subtitle}>
              Gestiona tus solicitudes y ganancias.
            </Text>
          </View>

          <View style={styles.headerActionsRow}>
            <TouchableOpacity
              style={[
                styles.supportHeaderBtn,
                supportUnreadCount > 0 && styles.supportHeaderBtnActive,
              ]}
              onPress={() => setIsSupportChatOpen(true)}
            >
              <Text style={styles.supportHeaderBtnText}>🛡️ Soporte</Text>
              {supportUnreadCount > 0 && (
                <View style={styles.supportHeaderBadge}>
                  <Text style={styles.supportHeaderBadgeText}>
                    {supportUnreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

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
        </View>

        {!loadingProfile && !hasValidPhone && (
          <View style={styles.phoneGateBanner}>
            <Text style={styles.phoneGateTitle}>
              📱 Registra tu WhatsApp para operar
            </Text>
            <Text style={styles.phoneGateSub}>
              Necesitamos tu número para coordinar tus turnos confirmados con
              las familias y enviarte avisos urgentes.
            </Text>
            <View style={styles.phoneGateRow}>
              <TextInput
                style={styles.phoneGateInput}
                placeholder="+56 9 1234 5678"
                value={quickPhoneInput}
                onChangeText={setQuickPhoneInput}
                keyboardType="phone-pad"
              />
              <TouchableOpacity
                style={styles.phoneGateBtn}
                onPress={handleQuickSavePhone}
                disabled={savingQuickPhone}
              >
                {savingQuickPhone ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.phoneGateBtnText}>Guardar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* BANNER JUST-IN-TIME PARA DATOS BANCARIOS (#17 FASE 1) */}
        {showBankJitBanner && (
          <View
            style={[
              styles.bankJitBanner,
              readyForPayoutTotal > 0 && styles.bankJitBannerUrgent,
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.bankJitTitle,
                  readyForPayoutTotal > 0 && styles.bankJitTitleUrgent,
                ]}
              >
                {readyForPayoutTotal > 0
                  ? `💰 Tienes ${formatCLP(readyForPayoutTotal)} listos para transferir`
                  : "🏦 Registra tu cuenta para recibir tus pagos"}
              </Text>
              <Text style={styles.bankJitSub}>
                {readyForPayoutTotal > 0
                  ? "Ingresa tu cuenta bancaria (CuentaRUT, Vista o Corriente) para transferirte en 24–48h hábiles."
                  : "Tus ganancias líquidas (70%) se transfieren en 24–48h hábiles tras finalizar cada turno. Solo visible para ti y Administración."}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.bankJitBtn}
              onPress={() => setShowBankModal(true)}
            >
              <Text style={styles.bankJitBtnText}>Ingresar cuenta</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.tabContainer}>
          <TouchableOpacity
            style={[styles.tab, activeTab === "requests" && styles.activeTab]}
            onPress={() => setActiveTab("requests")}
          >
            <Text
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

        {activeTab === "requests" && (
          <View style={styles.contentArea}>
            {/* BANNER DE MENSAJE DE SOPORTE SIN LEER (#34 — VISIBLE INCLUSO CON 0 TURNOS) */}
            {supportUnreadCount > 0 && (
              <TouchableOpacity
                style={styles.supportUnreadBanner}
                activeOpacity={0.85}
                onPress={() => setIsSupportChatOpen(true)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.supportUnreadBannerTitle}>
                    🛡️ Tienes {supportUnreadCount}{" "}
                    {supportUnreadCount === 1
                      ? "mensaje nuevo"
                      : "mensajes nuevos"}{" "}
                    de Soporte MiBabysitter
                  </Text>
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
                  <Text style={styles.supportUnreadBannerCtaText}>
                    Ver chat
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {loadingRequests ? (
              <ActivityIndicator
                size="large"
                color="#3182ce"
                style={{ marginVertical: 32 }}
              />
            ) : activeRequests.length === 0 ? (
              <Text style={styles.emptyText}>
                No tienes solicitudes activas por ahora.
              </Text>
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

                  // CONTROL TEMPORAL DE CICLO DE VIDA (#29 FASE 1)
                  const phaseInfo = getJobPhaseInfo(req, "babysitter", nowMs);

                  // PRIVACIDAD ESCALONADA (#22 & #28)
                  const exactLocationUnlocked = isLocationUnlocked(
                    req.status,
                    req.payment_status,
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
                  const reqTotal =
                    Number(req.total_amount) || Math.round(reqHours * myRate);
                  const reqFee =
                    Number(req.platform_fee) ||
                    Math.round(reqTotal * PLATFORM_COMMISSION_RATE);
                  const reqNet =
                    Number(req.babysitter_payout) || reqTotal - reqFee;
                  const isExpanded = Boolean(expandedBreakdownIds[req.id]);
                  const payBadge = getPaymentStatusBadge(req.payment_status);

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
                            ✨ Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <Text style={styles.highlightDismissText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      <View style={styles.cardHeader}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.requestId}>
                            Solicitud de Trabajo
                          </Text>
                          <Text style={styles.parentNameSubtitle}>
                            👨‍👩‍👧 Familia de:{" "}
                            <Text
                              style={{ fontWeight: "bold", color: "#2b6cb0" }}
                            >
                              {parentDisplayName}
                            </Text>
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.badge,
                            isAccepted
                              ? styles.badgeAccepted
                              : styles.badgePending,
                          ]}
                        >
                          {isAccepted ? "Aceptada" : "Pendiente"}
                        </Text>
                      </View>

                      {(req.job_date || req.job_time || parentInfo.address) && (
                        <View style={styles.jobDetailsBox}>
                          <Text style={styles.jobDetailsText}>
                            📅 Fecha: {req.job_date || "No especificado"}
                          </Text>
                          <Text style={styles.jobDetailsText}>
                            ⏰ Horario: {req.job_time || "No especificado"} (
                            {reqHoursLabel})
                          </Text>
                          <Text style={styles.jobDetailsText}>
                            📍 Comuna aproximada: {approximateZone}
                          </Text>
                          {reqIsOvernight && (
                            <View style={styles.overnightBadgeRow}>
                              <View style={styles.overnightBadge}>
                                <Text style={styles.overnightBadgeText}>
                                  🌙 Turno Trasnoche (+1 día)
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
                          <Text style={styles.privacyLockTitle}>
                            🔒 Dirección exacta y teléfono protegidos
                          </Text>
                          <Text style={styles.privacyLockDesc}>
                            Por seguridad de las familias, la dirección exacta y
                            el WhatsApp se desbloquean automáticamente al
                            confirmar la reserva con pago protegido.
                          </Text>

                          {/* MAPA RADIO APROXIMADO BAJO DEMANDA (#28 PASO 5) */}
                          {canShowApproxMap && (
                            <View style={styles.approxMapSection}>
                              <TouchableOpacity
                                style={styles.approxMapToggleBtn}
                                onPress={() => toggleApproxMap(String(req.id))}
                              >
                                <Text style={styles.approxMapToggleText}>
                                  {isApproxMapOpen
                                    ? "🗺️ Ocultar sector aproximado ▲"
                                    : "🗺️ Ver sector aproximado (~600 m) ▼"}
                                </Text>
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
                      >
                        <Text style={styles.breakdownToggleText}>
                          💳 Ganancia Líquida: {formatCLP(reqNet)}
                        </Text>
                        <Text style={styles.breakdownToggleArrow}>
                          {isExpanded ? "Ocultar desglose ▲" : "Ver detalle ▼"}
                        </Text>
                      </TouchableOpacity>

                      {isExpanded && (
                        <View style={styles.breakdownCard}>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Duración ({reqHoursLabel}):
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {req.job_time || "No especificado"}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Valor total del servicio:
                            </Text>
                            <Text style={styles.breakdownValue}>
                              {formatCLP(reqTotal)}
                            </Text>
                          </View>
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>
                              Comisión Uso de Plataforma (30%):
                            </Text>
                            <Text
                              style={[
                                styles.breakdownValue,
                                { color: "#e53e3e" },
                              ]}
                            >
                              -{formatCLP(reqFee)}
                            </Text>
                          </View>
                          <View style={styles.breakdownDivider} />
                          <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownTotalLabel}>
                              Monto a transferir (24–48h hábiles):
                            </Text>
                            <Text style={styles.breakdownTotalValue}>
                              {formatCLP(reqNet)}
                            </Text>
                          </View>

                          <View style={styles.legalDisclaimerBox}>
                            <Text style={styles.legalDisclaimerText}>
                              📝{" "}
                              <Text style={{ fontWeight: "bold" }}>
                                Transparencia:
                              </Text>{" "}
                              La aplicación actúa como intermediario. La
                              comisión del 30% cubre gastos de procesamiento de
                              pagos, retención segura (Escrow), soporte y uso
                              tecnológico de la plataforma.
                            </Text>
                            <TouchableOpacity
                              onPress={() => setShowTermsModal(true)}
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
                          )}
                        </View>
                      )}

                      {isAccepted && (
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
                              {req.job_date}
                            </Text>
                            .
                          </Text>
                        </View>
                      )}

                      {isAccepted && (
                        <View style={styles.parentContactBox}>
                          <View style={styles.contactBoxHeaderRow}>
                            <Text style={styles.contactBoxTitle}>
                              📍 Datos de la Familia ({parentDisplayName})
                            </Text>
                            {exactLocationUnlocked && (
                              <View style={styles.unlockedPill}>
                                <Text style={styles.unlockedPillText}>
                                  🔓 Desbloqueado
                                </Text>
                              </View>
                            )}
                          </View>

                          {exactLocationUnlocked ? (
                            <>
                              <Text style={styles.contactText}>
                                🏠 Dirección exacta:{" "}
                                <Text style={{ fontWeight: "600" }}>
                                  {parentInfo.address || "No especificada"}
                                </Text>
                              </Text>
                              {Boolean(parentInfo.address_detail) && (
                                <Text style={styles.contactText}>
                                  🏢 Depto / Ref.:{" "}
                                  <Text style={{ fontWeight: "600" }}>
                                    {parentInfo.address_detail}
                                  </Text>
                                </Text>
                              )}
                              <Text style={styles.contactText}>
                                👶 Niños:{" "}
                                {parentInfo.children_info || "No especificado"}
                              </Text>
                              <Text style={styles.contactText}>
                                📞 Teléfono:{" "}
                                {parentInfo.phone || "No especificado"}
                              </Text>
                              {parentInfo.emergency_contact ? (
                                <Text style={styles.contactText}>
                                  🚨 Emergencia: {parentInfo.emergency_contact}
                                </Text>
                              ) : null}

                              {/* MAPA INTERACTIVO/ESTÁTICO EXACTO CON PIN AL ACEPTAR (#28) */}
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

                              {/* BARRA DE TRASLADO RÁPIDO EN 1 TOQUE (#28 FASE 1) */}
                              {hasAddressOrCoords && (
                                <View style={styles.navActionsRow}>
                                  <TouchableOpacity
                                    style={[styles.navBtn, styles.navBtnMaps]}
                                    onPress={() =>
                                      handleOpenGoogleMaps(parentInfo)
                                    }
                                  >
                                    <Text style={styles.navBtnMapsText}>
                                      🗺️ Maps
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={[styles.navBtn, styles.navBtnWaze]}
                                    onPress={() => handleOpenWaze(parentInfo)}
                                  >
                                    <Text style={styles.navBtnWazeText}>
                                      🚗 Waze
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={[
                                      styles.navBtn,
                                      isCopied
                                        ? styles.navBtnCopied
                                        : styles.navBtnCopy,
                                    ]}
                                    onPress={() =>
                                      handleCopyAddress(req.id, parentInfo)
                                    }
                                  >
                                    <Text
                                      style={
                                        isCopied
                                          ? styles.navBtnCopiedText
                                          : styles.navBtnCopyText
                                      }
                                    >
                                      {isCopied ? "✅ Copiado" : "📋 Copiar"}
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              )}
                            </>
                          ) : (
                            <>
                              <Text style={styles.contactText}>
                                📍 Comuna: {approximateZone}
                              </Text>
                              <Text style={styles.contactTextMuted}>
                                🔒 Dirección exacta y teléfono disponibles al
                                acreditarse el pago.
                              </Text>
                              <Text style={styles.contactText}>
                                👶 Niños:{" "}
                                {parentInfo.children_info || "No especificado"}
                              </Text>
                            </>
                          )}

                          <TouchableOpacity
                            style={styles.chatAppButton}
                            onPress={() =>
                              openChatForRequest(
                                req,
                                parentDisplayName,
                                parentInfo,
                              )
                            }
                          >
                            <View style={styles.chatBtnContentRow}>
                              <Text style={styles.chatAppButtonText}>
                                💬 Chat con {parentDisplayName}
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
                          >
                            <Text style={styles.calendarButtonText}>
                              📅 Agregar a Google Calendar
                            </Text>
                          </TouchableOpacity>

                          {exactLocationUnlocked &&
                            Boolean(parentInfo.phone) && (
                              <TouchableOpacity
                                style={[
                                  styles.contactButton,
                                  styles.whatsappButton,
                                ]}
                                onPress={() =>
                                  handleOpenWhatsApp(parentInfo.phone)
                                }
                              >
                                <Text style={styles.contactButtonText}>
                                  📱 WhatsApp con {parentDisplayName}
                                </Text>
                              </TouchableOpacity>
                            )}
                        </View>
                      )}

                      {!isAccepted && unreadInfo.count > 0 && (
                        <TouchableOpacity
                          style={[
                            styles.chatAppButton,
                            { marginTop: 4, marginBottom: 10 },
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

                      <Text style={styles.dateText}>
                        Recibida el:{" "}
                        {new Date(req.created_at).toLocaleDateString()}
                      </Text>

                      {!isAccepted && (
                        <View style={styles.actionRow}>
                          <TouchableOpacity
                            style={[styles.actionButton, styles.acceptButton]}
                            onPress={() =>
                              handleUpdateStatus(
                                req.id,
                                req.parent_id,
                                "accepted",
                              )
                            }
                            disabled={isUpdatingThis}
                          >
                            {isUpdatingThis ? (
                              <ActivityIndicator color="#fff" size="small" />
                            ) : (
                              <Text style={styles.actionButtonText}>
                                Aceptar Trabajo
                              </Text>
                            )}
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.actionButton, styles.rejectButton]}
                            onPress={() =>
                              handleUpdateStatus(
                                req.id,
                                req.parent_id,
                                "rejected",
                              )
                            }
                            disabled={isUpdatingThis}
                          >
                            <Text style={styles.actionButtonText}>
                              Rechazar
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {isAccepted && (
                        <>
                          {phaseInfo.canComplete ? (
                            <TouchableOpacity
                              style={styles.completeButton}
                              onPress={() =>
                                setConfirmCompleteTarget({
                                  req,
                                  parentDisplayName,
                                  reqNet,
                                  reqHoursLabel,
                                })
                              }
                              disabled={isUpdatingThis}
                            >
                              {isUpdatingThis ? (
                                <ActivityIndicator color="#fff" size="small" />
                              ) : (
                                <Text style={styles.completeButtonText}>
                                  {phaseInfo.completeButtonLabel}
                                </Text>
                              )}
                            </TouchableOpacity>
                          ) : (
                            <View>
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
                                <Text style={styles.completeButtonLockedText}>
                                  {phaseInfo.completeButtonLabel}
                                </Text>
                              </TouchableOpacity>
                              {phaseInfo.hasStarted &&
                                !phaseInfo.isPaymentLocked && (
                                  <Text style={styles.earlyCloseHint}>
                                    💡 Si la familia regresó antes, pídele que
                                    finalice el servicio desde su panel.
                                  </Text>
                                )}
                            </View>
                          )}

                          <TouchableOpacity
                            style={[
                              styles.actionButton,
                              styles.rejectButton,
                              { marginTop: 8 },
                            ]}
                            onPress={() =>
                              setConfirmCancelTarget({
                                req,
                                parentDisplayName,
                                hasStarted: phaseInfo.hasStarted,
                              })
                            }
                            disabled={isUpdatingThis}
                          >
                            <Text style={styles.actionButtonText}>
                              Cancelar Trabajo
                            </Text>
                          </TouchableOpacity>
                        </>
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
            <Text style={styles.historyTitle}>Historial de Ganancias</Text>
            <Text style={styles.historySubtitle}>
              Registro de servicios completados, comprobantes y cancelados.
            </Text>
            {loadingRequests ? (
              <ActivityIndicator
                size="large"
                color="#3182ce"
                style={{ marginVertical: 32 }}
              />
            ) : historyRequests.length === 0 ? (
              <Text style={styles.emptyText}>
                Aún no tienes trabajos en tu historial.
              </Text>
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
                  const histTotal =
                    Number(req.total_amount) || Math.round(histHours * myRate);
                  const histFee =
                    Number(req.platform_fee) ||
                    Math.round(histTotal * PLATFORM_COMMISSION_RATE);
                  const histNet =
                    Number(req.babysitter_payout) || histTotal - histFee;
                  const isHistExpanded = Boolean(
                    expandedBreakdownIds["hist_" + req.id],
                  );
                  const payBadge = getPaymentStatusBadge(req.payment_status);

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
                            ✨ Turno seleccionado desde tu correo
                          </Text>
                          <TouchableOpacity
                            onPress={() => setHighlightedRequestId(null)}
                          >
                            <Text style={styles.highlightDismissText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      <View style={styles.cardHeader}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.requestId}>
                            Servicio registrado
                          </Text>
                          <Text style={styles.parentNameSubtitle}>
                            👨‍👩‍👧 Familia de:{" "}
                            <Text style={{ fontWeight: "bold" }}>
                              {parentDisplayName}
                            </Text>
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
                      {(req.job_date || req.job_time) && (
                        <View style={styles.jobDetailsBox}>
                          <Text style={styles.jobDetailsText}>
                            📅 Fecha: {req.job_date || "No especificado"}
                          </Text>
                          <Text style={styles.jobDetailsText}>
                            ⏰ Horario: {req.job_time || "No especificado"} (
                            {histHoursLabel})
                          </Text>
                          {histIsOvernight && (
                            <View style={styles.overnightBadgeRow}>
                              <View style={styles.overnightBadge}>
                                <Text style={styles.overnightBadgeText}>
                                  🌙 Turno Trasnoche (+1 día)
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
                            <Text style={styles.breakdownToggleText}>
                              💳 Ganancia Líquida: {formatCLP(histNet)}
                            </Text>
                            <Text style={styles.breakdownToggleArrow}>
                              {isHistExpanded
                                ? "Ocultar desglose ▲"
                                : "Ver detalle ▼"}
                            </Text>
                          </TouchableOpacity>
                          {isHistExpanded && (
                            <View style={styles.breakdownCard}>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Duración ({histHoursLabel}):
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {req.job_time || "No especificado"}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Valor total del servicio:
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  {formatCLP(histTotal)}
                                </Text>
                              </View>
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Comisión Uso de Plataforma (30%):
                                </Text>
                                <Text
                                  style={[
                                    styles.breakdownValue,
                                    { color: "#e53e3e" },
                                  ]}
                                >
                                  -{formatCLP(histFee)}
                                </Text>
                              </View>
                              <View style={styles.breakdownDivider} />
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownTotalLabel}>
                                  Ganancia Neta:
                                </Text>
                                <Text style={styles.breakdownTotalValue}>
                                  {formatCLP(histNet)}
                                </Text>
                              </View>

                              <View style={styles.legalDisclaimerBox}>
                                <Text style={styles.legalDisclaimerText}>
                                  📝{" "}
                                  <Text style={{ fontWeight: "bold" }}>
                                    Transparencia:
                                  </Text>{" "}
                                  La aplicación actúa como intermediario. La
                                  comisión del 30% cubre gastos de procesamiento
                                  de pagos, retención segura (Escrow), soporte y
                                  uso tecnológico de la plataforma.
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

                          {/* COMPROBANTE DE LIQUIDACIÓN TRANSFERIDA (#17 FASE 1) */}
                          {req.payment_status === "paid_out" && (
                            <View style={styles.payoutReceiptPill}>
                              <Text style={styles.payoutReceiptText}>
                                💸 Transferido
                                {req.paid_out_at
                                  ? ` el ${formatChileDateTime(req.paid_out_at)}`
                                  : ""}
                                {req.payout_reference
                                  ? ` · Comp.: ${req.payout_reference}`
                                  : ""}
                              </Text>
                            </View>
                          )}
                        </>
                      )}
                      {isCompleted && (
                        <View style={styles.parentContactBox}>
                          <Text style={styles.contactBoxTitle}>
                            📍 Familia atendida ({parentDisplayName})
                          </Text>
                          <Text style={styles.contactText}>
                            🗺️ Comuna: {approximateZone}
                          </Text>
                          <Text style={styles.historyPrivacyNote}>
                            🔒 Dirección exacta archivada al finalizar el turno
                            por privacidad de la familia.
                          </Text>
                        </View>
                      )}
                      {isCompleted && Boolean(req.completed_at) && (
                        <Text style={styles.auditMetaText}>
                          ✅ Finalizado por{" "}
                          {formatCompletedByRole(req.completed_by_role)} ·{" "}
                          {formatChileDateTime(req.completed_at)}
                        </Text>
                      )}
                      <Text style={styles.dateText}>
                        Fecha de solicitud:{" "}
                        {new Date(req.created_at).toLocaleDateString()}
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
            <View style={styles.profileCard}>
              <Text style={styles.profileCardTitle}>Tu Perfil Profesional</Text>
              <Text style={styles.profileCardSubtitle}>
                Esta información será pública para los padres.
              </Text>

              {loadingProfile ? (
                <ActivityIndicator
                  size="large"
                  color="#3182ce"
                  style={{ marginTop: 20 }}
                />
              ) : (
                <>
                  <Text style={styles.label}>Nombre</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: Camila"
                    value={firstName}
                    onChangeText={setFirstName}
                  />
                  <Text style={styles.label}>Apellido</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: Pérez"
                    value={lastName}
                    onChangeText={setLastName}
                  />
                  <Text style={styles.label}>Teléfono (WhatsApp) *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="+56 9 1234 5678"
                    value={phone}
                    onChangeText={(val) => {
                      setPhone(val);
                      setQuickPhoneInput(val);
                    }}
                    keyboardType="phone-pad"
                  />
                  <Text style={styles.label}>Sobre ti (Biografía corta)</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    placeholder="Ej: Soy estudiante, muy responsable..."
                    value={bio}
                    onChangeText={setBio}
                    multiline
                  />

                  <Text style={styles.label}>Tarifa por hora</Text>
                  <View style={styles.currencyInputContainer}>
                    <Text style={styles.currencyPrefix}>CLP</Text>
                    <TextInput
                      style={styles.currencyInput}
                      placeholder="10.000"
                      value={hourlyRate}
                      onChangeText={(val) =>
                        setHourlyRate(formatCurrencyInput(val))
                      }
                      keyboardType="numeric"
                    />
                  </View>

                  <Text style={styles.label}>Años de experiencia</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ej: 3"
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
                    <Text style={styles.sectionTitle}>
                      📍 Comunas de Trabajo
                    </Text>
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
                      options={AVAILABLE_ZONES.map((zone) => ({
                        label: `📍 ${zone}`,
                        value: zone,
                      }))}
                      mode="multi"
                      selected={selectedZones}
                      onSelect={toggleZone}
                      shape="pill"
                    />
                  </View>

                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionTitle}>📅 Días Disponibles</Text>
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
                    <Text style={styles.sectionTitle}>
                      ⏰ Horarios Disponibles
                    </Text>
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
                    <Text style={styles.trasnocheOptInHint}>
                      🌙 Activa{" "}
                      <Text style={{ fontWeight: "700" }}>
                        Trasnoche (00–06)
                      </Text>{" "}
                      solo si estás disponible para turnos nocturnos o eventos
                      que terminan de madrugada (+1 día).
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.saveButton,
                      isSaved && styles.saveButtonSuccess,
                    ]}
                    onPress={saveProfile}
                    disabled={savingProfile || isSaved}
                  >
                    {savingProfile ? (
                      <ActivityIndicator color="#fff" />
                    ) : isSaved ? (
                      <Text style={styles.saveButtonText}>¡Guardado! ✅</Text>
                    ) : (
                      <Text style={styles.saveButtonText}>
                        Guardar Perfil y Disponibilidad
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </View>

            {/* TARJETA PRIVADA DE DATOS BANCARIOS PARA PAGOS (#17 FASE 1) */}
            <View style={styles.profileCard}>
              <Text style={styles.profileCardTitle}>
                🏦 Datos Bancarios para Pagos (Privado)
              </Text>
              <Text style={styles.profileCardSubtitle}>
                Solo visible para ti y Administración. Nunca se muestra a las
                familias.
              </Text>

              {loadingPayoutAccount ? (
                <ActivityIndicator
                  size="small"
                  color="#3182ce"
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
                onPress={() => setShowTermsModal(true)}
              >
                <Text style={styles.termsInlineLink}>
                  📄 Ver Términos de Pagos, Cancelación y Privacidad (Chile)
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

      {/* MODAL JUST-IN-TIME PARA CONFIGURAR CUENTA BANCARIA (#17 FASE 1) */}
      <Modal
        visible={showBankModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowBankModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.bankModalCard}>
            <View style={styles.notificationsHeader}>
              <Text style={styles.bankModalTitle}>
                🏦 Tu Cuenta para Transferencias
              </Text>
              <TouchableOpacity onPress={() => setShowBankModal(false)}>
                <Text style={{ fontSize: 24, color: "#718096" }}>×</Text>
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

      {/* MODAL DE TÉRMINOS, PAGOS Y PRIVACIDAD (#17 FASE 1) */}
      <TermsModal
        visible={showTermsModal}
        onClose={() => setShowTermsModal(false)}
      />

      {/* MODAL CANAL DIRECTO CON SOPORTE MIBABYSITTER (#34 FASE 4) */}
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

      {/* MODAL DOBLE CONFIRMACIÓN: FINALIZAR TURNO (#29 FASE 1) */}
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
                🏁 ¿Confirmar término del turno?
              </Text>
              <Text style={styles.confirmModalSub}>
                Estás finalizando tu turno con la familia de{" "}
                <Text style={{ fontWeight: "bold", color: "#1a202c" }}>
                  {confirmCompleteTarget.parentDisplayName}
                </Text>
                .
              </Text>

              <View style={styles.confirmSummaryBox}>
                <Text style={styles.confirmSummaryLine}>
                  📅 {confirmCompleteTarget.req.job_date || "Fecha agendada"}
                </Text>
                <Text style={styles.confirmSummaryLine}>
                  ⏰ {confirmCompleteTarget.req.job_time || "Horario"} (
                  {confirmCompleteTarget.reqHoursLabel})
                </Text>
                <Text style={styles.confirmSummaryMoney}>
                  💰 Ganancia líquida a liberar:{" "}
                  {formatCLP(confirmCompleteTarget.reqNet)}
                </Text>
              </View>

              <View style={styles.confirmWarningBox}>
                <Text style={styles.confirmWarningText}>
                  🔒 Al confirmar, este turno pasará a tu{" "}
                  <Text style={{ fontWeight: "bold" }}>Historial</Text>, tu
                  liquidación se procesará en{" "}
                  <Text style={{ fontWeight: "bold" }}>24–48h hábiles</Text> y
                  la{" "}
                  <Text style={{ fontWeight: "bold" }}>
                    dirección exacta y WhatsApp de la familia se archivarán
                  </Text>{" "}
                  por privacidad.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.confirmPrimaryBtn}
                onPress={() =>
                  handleUpdateStatus(
                    confirmCompleteTarget.req.id,
                    confirmCompleteTarget.req.parent_id,
                    "completed",
                  )
                }
                disabled={updatingId === confirmCompleteTarget.req.id}
              >
                {updatingId === confirmCompleteTarget.req.id ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.confirmPrimaryBtnText}>
                    ✅ Sí, finalizar turno ahora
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

      {/* MODAL CONFIRMACIÓN: CANCELAR TURNO ACEPTADO (#29 FASE 1) */}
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
                  : "⚠️ ¿Cancelar este turno confirmado?"}
              </Text>
              <Text style={styles.confirmModalSub}>
                {confirmCancelTarget.hasStarted
                  ? `Este turno con la familia de ${confirmCancelTarget.parentDisplayName} ya comenzó. Si hubo un inconveniente, te recomendamos escribir primero por el chat o a Soporte MiBabysitter antes de cancelar.`
                  : `Vas a cancelar el turno confirmado del ${confirmCancelTarget.req.job_date || ""} con la familia de ${confirmCancelTarget.parentDisplayName}.`}
              </Text>

              <View style={styles.confirmDangerBox}>
                <Text style={styles.confirmDangerText}>
                  ↩️ Al cancelar, la reserva quedará anulada y los fondos
                  retenidos en custodia se marcarán para reembolso 100% a la
                  familia.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.confirmDangerBtn}
                onPress={() =>
                  handleUpdateStatus(
                    confirmCancelTarget.req.id,
                    confirmCancelTarget.req.parent_id,
                    "rejected",
                  )
                }
                disabled={updatingId === confirmCancelTarget.req.id}
              >
                {updatingId === confirmCancelTarget.req.id ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.confirmPrimaryBtnText}>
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

      {/* NOTIFICACIONES ACCIONABLES (SOLICITUDES + CHAT DIRECTO DE SOPORTE #34) */}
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
                  notifications.map((notif) => {
                    const isDirectSupportNotif = String(
                      notif.title || "",
                    ).includes("Mensaje directo de Soporte");
                    const isPayoutNotif = String(notif.title || "").includes(
                      "Transferencia realizada",
                    );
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
                          {new Date(notif.created_at).toLocaleString()} (
                          {isDirectSupportNotif
                            ? "Toca para abrir chat con Soporte"
                            : isPayoutNotif
                              ? "Toca para ver tu historial"
                              : "Toca para ver"}
                          )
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

      {/* CHAT CON IDENTIDAD VISIBLE DE LA FAMILIA Y SOPORTE INSTITUCIONAL */}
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
                    Chat con {activeChatParent?.parent_name || "la Familia"}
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
    paddingTop: 24,
    paddingBottom: 40,
  },

  headerContainer: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 500,
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingHorizontal: 24,
  },
  headerActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  supportHeaderBtn: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#fffaf0",
    borderWidth: 1.5,
    borderColor: "#d69e2e",
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 11,
  },
  supportHeaderBtnActive: {
    backgroundColor: "#fefcbf",
    borderColor: "#b7791f",
  },
  supportHeaderBtnText: {
    fontSize: 12.5,
    fontWeight: "bold",
    color: "#975a16",
  },
  supportHeaderBadge: {
    backgroundColor: "#e53e3e",
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    justifyContent: "center",
    alignItems: "center",
  },
  supportHeaderBadgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "bold",
  },
  title: {
    fontSize: 26,
    fontWeight: "bold",
    color: "#1a202c",
    marginBottom: 4,
  },
  subtitle: { fontSize: 14.5, color: "#718096", marginBottom: 20 },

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

  // BANNER BANCARIO JUST-IN-TIME (#17 FASE 1)
  bankJitBanner: {
    width: "90%",
    maxWidth: 500,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderLeftWidth: 4,
    borderLeftColor: "#3182ce",
    borderRadius: 12,
    padding: 13,
    marginBottom: 16,
  },
  bankJitBannerUrgent: {
    backgroundColor: "#f0fff4",
    borderColor: "#68d391",
    borderLeftColor: "#38a169",
  },
  bankJitTitle: {
    fontSize: 13.5,
    fontWeight: "bold",
    color: "#2b6cb0",
    marginBottom: 2,
  },
  bankJitTitleUrgent: {
    color: "#22543d",
  },
  bankJitSub: {
    fontSize: 12,
    color: "#2d3748",
    lineHeight: 16,
  },
  bankJitBtn: {
    backgroundColor: "#3182ce",
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 8,
  },
  bankJitBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "bold",
  },
  bankModalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 20,
    width: "100%",
    maxWidth: 480,
    maxHeight: "88%",
  },
  bankModalTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1a202c",
  },
  payoutReceiptPill: {
    backgroundColor: "#f0fff4",
    borderWidth: 1,
    borderColor: "#9ae6b4",
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  payoutReceiptText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#22543d",
  },
  termsInlineLink: {
    fontSize: 12,
    fontWeight: "600",
    color: "#3182ce",
    textDecorationLine: "underline",
  },
  profileTermsLinkBtn: {
    marginTop: 12,
    alignSelf: "flex-start",
  },

  supportUnreadBanner: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fffaf0",
    borderWidth: 1.5,
    borderColor: "#d69e2e",
    borderLeftWidth: 4,
    borderRadius: 12,
    padding: 13,
    marginBottom: 16,
  },
  supportUnreadBannerTitle: {
    fontSize: 13.5,
    fontWeight: "bold",
    color: "#975a16",
    marginBottom: 2,
  },
  supportUnreadBannerPreview: {
    fontSize: 12.5,
    color: "#744210",
    lineHeight: 17,
  },
  supportUnreadBannerCta: {
    backgroundColor: "#d69e2e",
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
  },
  supportUnreadBannerCtaText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "bold",
  },

  phoneGateBanner: {
    width: "90%",
    maxWidth: 500,
    backgroundColor: "#fffaf0",
    borderWidth: 1,
    borderColor: "#fbd38d",
    borderLeftWidth: 4,
    borderLeftColor: "#d69e2e",
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },
  phoneGateTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#9c4221",
    marginBottom: 4,
  },
  phoneGateSub: {
    fontSize: 13,
    color: "#744210",
    marginBottom: 12,
    lineHeight: 18,
  },
  phoneGateRow: {
    flexDirection: "row",
    gap: 8,
  },
  phoneGateInput: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#fbd38d",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  phoneGateBtn: {
    backgroundColor: "#d69e2e",
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 8,
  },
  phoneGateBtnText: {
    color: "#ffffff",
    fontWeight: "bold",
    fontSize: 14,
  },

  tabContainer: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderRadius: 8,
    padding: 4,
    marginBottom: 24,
    width: "100%",
    maxWidth: 500,
    alignSelf: "center",
  },
  tab: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 6 },
  activeTab: { backgroundColor: "#fff", elevation: 2 },
  tabText: { fontSize: 14, fontWeight: "600", color: "#718096" },
  activeTabText: { color: "#2b6cb0" },
  contentArea: {
    width: "100%",
    maxWidth: 500,
    alignItems: "center",
    paddingHorizontal: 24,
  },

  historyTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 4,
    alignSelf: "flex-start",
  },
  historySubtitle: {
    fontSize: 14,
    color: "#718096",
    marginBottom: 20,
    alignSelf: "flex-start",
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
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  requestId: { fontSize: 16, fontWeight: "bold", color: "#2d3748" },
  parentNameSubtitle: { fontSize: 13, color: "#4a5568", marginTop: 2 },
  badge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    fontSize: 12,
    fontWeight: "bold",
    overflow: "hidden",
  },
  badgePending: { backgroundColor: "#feebc8", color: "#c05621" },
  badgeAccepted: { backgroundColor: "#c6f6d5", color: "#22543d" },
  badgeRejected: { backgroundColor: "#fed7d7", color: "#9b2c2c" },

  jobDetailsBox: {
    backgroundColor: "#ebf8ff",
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  jobDetailsText: {
    fontSize: 14,
    color: "#2b6cb0",
    fontWeight: "600",
    marginBottom: 2,
  },
  overnightBadgeRow: {
    marginTop: 6,
    gap: 4,
  },
  overnightBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  overnightBadgeText: {
    fontSize: 11,
    fontWeight: "bold",
    color: "#2b6cb0",
  },
  overnightReturnHint: {
    fontSize: 12,
    color: "#2c5282",
    lineHeight: 16,
  },
  trasnocheOptInHint: {
    fontSize: 12,
    color: "#4a5568",
    marginTop: 8,
    lineHeight: 17,
  },

  privacyLockBanner: {
    backgroundColor: "#fffaf0",
    borderWidth: 1,
    borderColor: "#fbd38d",
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  privacyLockTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#9c4221",
    marginBottom: 2,
  },
  privacyLockDesc: {
    fontSize: 12,
    color: "#744210",
    lineHeight: 16,
  },
  approxMapSection: {
    marginTop: 10,
  },
  approxMapToggleBtn: {
    backgroundColor: "#ebf8ff",
    borderWidth: 1,
    borderColor: "#90cdf4",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  approxMapToggleText: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#2b6cb0",
  },

  breakdownToggleBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    backgroundColor: "#f0fff4",
    borderWidth: 1,
    borderColor: "#c6f6d5",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  breakdownToggleText: { fontSize: 14, fontWeight: "bold", color: "#2f855a" },
  breakdownToggleArrow: { fontSize: 12, fontWeight: "600", color: "#38a169" },
  breakdownCard: {
    width: "100%",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: 3,
  },
  breakdownLabel: { fontSize: 13, color: "#4a5568" },
  breakdownValue: { fontSize: 13, fontWeight: "600", color: "#2d3748" },
  breakdownTotalLabel: { fontSize: 13.5, fontWeight: "bold", color: "#1a202c" },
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

  legalDisclaimerBox: {
    backgroundColor: "#f7fafc",
    padding: 10,
    borderRadius: 6,
    marginTop: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  legalDisclaimerText: {
    fontSize: 11,
    color: "#718096",
    lineHeight: 15,
    textAlign: "justify",
  },

  acceptedBanner: {
    backgroundColor: "#c6f6d5",
    borderWidth: 1,
    borderColor: "#9ae6b4",
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    alignItems: "center",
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

  parentContactBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
    borderRadius: 8,
    marginBottom: 12,
  },
  contactBoxHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  contactBoxTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#4a5568",
    flex: 1,
  },
  unlockedPill: {
    backgroundColor: "#c6f6d5",
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  unlockedPillText: {
    fontSize: 11,
    fontWeight: "bold",
    color: "#22543d",
  },
  contactText: { fontSize: 14, color: "#4a5568", marginBottom: 4 },
  contactTextMuted: {
    fontSize: 13,
    color: "#9c4221",
    fontStyle: "italic",
    marginBottom: 6,
  },
  historyPrivacyNote: {
    fontSize: 12,
    color: "#718096",
    fontStyle: "italic",
    marginTop: 4,
  },
  auditMetaText: {
    fontSize: 12,
    color: "#2b6cb0",
    fontWeight: "600",
    marginBottom: 4,
  },

  // BARRA DE TRASLADO RÁPIDO (#28 FASE 1)
  navActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  navBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  navBtnMaps: {
    backgroundColor: "#ebf8ff",
    borderColor: "#90cdf4",
  },
  navBtnMapsText: {
    color: "#2b6cb0",
    fontWeight: "bold",
    fontSize: 13,
  },
  navBtnWaze: {
    backgroundColor: "#e6fffa",
    borderColor: "#81e6d9",
  },
  navBtnWazeText: {
    color: "#234e52",
    fontWeight: "bold",
    fontSize: 13,
  },
  navBtnCopy: {
    backgroundColor: "#edf2f7",
    borderColor: "#cbd5e0",
  },
  navBtnCopyText: {
    color: "#4a5568",
    fontWeight: "bold",
    fontSize: 13,
  },
  navBtnCopied: {
    backgroundColor: "#c6f6d5",
    borderColor: "#68d391",
  },
  navBtnCopiedText: {
    color: "#22543d",
    fontWeight: "bold",
    fontSize: 13,
  },

  contactButton: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
    width: "100%",
  },
  chatAppButton: {
    backgroundColor: "#805ad5",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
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
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  calendarButtonText: { color: "#744210", fontWeight: "bold", fontSize: 14 },

  whatsappButton: {
    backgroundColor: "#25D366",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  contactButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },

  completeButton: {
    backgroundColor: "#3182ce",
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  completeButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },
  completeButtonLocked: {
    backgroundColor: "#edf2f7",
    borderWidth: 1,
    borderColor: "#cbd5e0",
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  completeButtonLockedText: {
    color: "#718096",
    fontWeight: "bold",
    fontSize: 13,
    textAlign: "center",
  },
  earlyCloseHint: {
    fontSize: 12,
    color: "#4a5568",
    textAlign: "center",
    marginTop: 6,
    lineHeight: 16,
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
  confirmWarningBox: {
    backgroundColor: "#fffaf0",
    borderWidth: 1,
    borderColor: "#fbd38d",
    borderRadius: 10,
    padding: 11,
    marginBottom: 16,
  },
  confirmWarningText: {
    fontSize: 12.5,
    color: "#744210",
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

  dateText: { fontSize: 13, color: "#718096", marginBottom: 16 },
  actionRow: { flexDirection: "row", gap: 12, marginTop: 8 },
  actionButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  acceptButton: { backgroundColor: "#38a169" },
  rejectButton: { backgroundColor: "#e53e3e" },
  actionButtonText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },
  emptyText: {
    fontSize: 16,
    color: "#a0aec0",
    fontStyle: "italic",
    marginBottom: 32,
    textAlign: "center",
    marginTop: 20,
  },

  profileCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 20,
    elevation: 2,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  profileCardTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 4,
  },
  profileCardSubtitle: { fontSize: 14, color: "#718096", marginBottom: 16 },
  label: { fontSize: 14, fontWeight: "600", color: "#4a5568", marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    backgroundColor: "#f8fafc",
    marginBottom: 16,
  },
  textArea: { height: 100, textAlignVertical: "top" },

  currencyInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    backgroundColor: "#f8fafc",
    marginBottom: 16,
    overflow: "hidden",
  },
  currencyPrefix: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: "#edf2f7",
    color: "#4a5568",
    fontWeight: "bold",
    fontSize: 15,
    borderRightWidth: 1,
    borderRightColor: "#e2e8f0",
  },
  currencyInput: {
    flex: 1,
    padding: 12,
    fontSize: 15,
  },

  sectionDivider: { height: 1, backgroundColor: "#e2e8f0", marginVertical: 20 },
  availabilityHelperText: {
    fontSize: 13,
    color: "#718096",
    lineHeight: 18,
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
    backgroundColor: "#fefcbf",
    borderWidth: 1,
    borderColor: "#d69e2e",
    borderRadius: 999,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  selectionCountText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#975a16",
  },
  quickSelectBtn: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "#edf2f7",
    borderWidth: 1,
    borderColor: "#cbd5e0",
  },
  quickSelectBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2b6cb0",
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#2d3748",
  },
  gridBlock: {
    marginBottom: 18,
  },

  saveButton: {
    backgroundColor: "#3182ce",
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  saveButtonSuccess: {
    backgroundColor: "#38a169",
  },
  saveButtonText: { color: "#fff", fontSize: 16, fontWeight: "bold" },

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
  signOutButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalName: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#2d3748",
    marginBottom: 4,
    textAlign: "center",
  },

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
