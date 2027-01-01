import BabysitterScreeningModal, {
  ScreeningModalSitter,
} from "@/components/BabysitterScreeningModal";
import BrandLogo from "@/components/BrandLogo";
import DirectSupportChatModal, {
  SupportChatTarget,
} from "@/components/DirectSupportChatModal";
import SitterAvatar from "@/components/SitterAvatar";
import WebPushSettingsCard from "@/components/WebPushSettingsCard";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { clearAllPendingRoutingState } from "@/utils/authRouting";
import { getSignedAvatarUrlsBatch } from "@/utils/avatarUtils";
import {
  PayoutAccountData,
  buildPayoutClipboardText,
  cleanRut,
  formatRut,
  isValidChileanRut,
  maskAccountNumber,
} from "@/utils/chileBankUtils";
import {
  DEFAULT_COMMISSION_RATE,
  DEFAULT_PAYMENT_MODE,
  PaymentMode,
  fetchAppPaymentSettings,
  getCommissionLabels,
  getPaymentModeMeta,
  invalidateAppSettingsCache,
  normalizePaymentMode,
  resolveRequestFinancials,
} from "@/utils/pricingUtils";
import { supabase } from "@/utils/supabase";
import {
  formatChileDateTime,
  formatCompletedByRole,
  isOvernightTimeRange,
  resolveJobWindowDates,
} from "@/utils/timeUtils";
import {
  ScreeningRecordData,
  formatVerificationMonthYear,
  getVerificationStatusBadge,
  normalizeVerificationStatus,
} from "@/utils/verificationUtils";
import { unsubscribeCurrentDeviceFromWebPush } from "@/utils/webPush";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  Flame,
  Landmark,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Phone,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Star,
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

const COVERAGE_ZONES = [
  "Las Condes",
  "Providencia",
  "Vitacura",
  "Santiago Centro",
];
const COVERAGE_SHIFTS = ["Mañana", "Tarde", "Noche", "Trasnoche"];

interface SupportThreadSummary {
  thread_id: string;
  user_id: string;
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_sender_role: string | null;
}

interface PlatformCollectionAccount {
  provider: string;
  account_holder_name: string;
  rut: string;
  bank_name: string;
  account_type: string;
  account_number: string;
  notification_email: string;
  is_configured: boolean;
}

interface SiiMonthlySummary {
  month_start: string;
  distinct_senders: number;
  total_transfers: number;
  total_amount_clp: number;
  sii_monthly_limit: number;
}

const DEFAULT_COLLECTION_ACCOUNT: PlatformCollectionAccount = {
  provider: "tenpo",
  account_holder_name: "",
  rut: "",
  bank_name: "Tenpo Prepago",
  account_type: "Cuenta Vista / Prepago",
  account_number: "",
  notification_email: "pagos@mibabysitter.cl",
  is_configured: false,
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(title + ": " + message);
  } else {
    Alert.alert(title, message);
  }
};

const confirmAction = (
  title: string,
  message: string,
  onConfirm: () => void,
  confirmLabel = "Confirmar",
  isDestructive = false,
) => {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      const ok = window.confirm(`${title}\n\n${message}`);
      if (ok) onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancelar", style: "cancel" },
    {
      text: confirmLabel,
      style: isDestructive ? "destructive" : "default",
      onPress: onConfirm,
    },
  ]);
};

const formatCLP = (amount: number) => {
  return (
    "$" + new Intl.NumberFormat("es-CL").format(Math.round(amount)) + " CLP"
  );
};

const formatCLPCompact = (amount: number) => {
  return "$" + new Intl.NumberFormat("es-CL").format(Math.round(amount));
};

const formatRateInputValue = (rate: number) => {
  const pct = Number((Math.max(0, rate) * 100).toFixed(2));
  return String(pct).replace(".", ",");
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

const formatShortDate = (iso?: string | null) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return "";
  }
};

const stripSupportPrefix = (content?: string) => {
  return String(content || "").replace(/^\[Soporte[^\]]*\]:\s*/i, "");
};

const normalizeText = (text: string) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const parseZonesList = (rawZones: any): string[] => {
  if (Array.isArray(rawZones)) {
    return rawZones.map((z) => String(z || "").trim()).filter(Boolean);
  }
  if (typeof rawZones === "string") {
    return rawZones
      .split(",")
      .map((z) => z.trim())
      .filter(Boolean);
  }
  return [];
};

const evaluateBabysitterReadiness = (sitterRow: any, masterRow?: any) => {
  const firstName = String(sitterRow?.first_name || "").trim();
  const lastName = String(sitterRow?.last_name || "").trim();
  const fallbackFullName = String(masterRow?.full_name || "").trim();
  const displayName =
    [firstName, lastName].filter(Boolean).join(" ") ||
    fallbackFullName ||
    "Sin nombre";
  const displayFirstName =
    firstName || fallbackFullName.split(" ")[0] || "Hola";

  const phone = String(sitterRow?.phone || "").trim();
  const hasValidPhone = phone.replace(/\D/g, "").length >= 8;
  const bio = String(sitterRow?.bio || "").trim();
  const hourlyRate = Number(sitterRow?.hourly_rate) || 0;
  const zones = parseZonesList(sitterRow?.location_zone);
  const days: string[] = Array.isArray(sitterRow?.available_days)
    ? sitterRow.available_days.filter(Boolean)
    : [];
  const shifts: string[] = Array.isArray(sitterRow?.available_shifts)
    ? sitterRow.available_shifts.filter(Boolean)
    : [];

  const missingFields: string[] = [];
  if (!firstName || !lastName) missingFields.push("Nombre y apellido");
  if (!hasValidPhone) missingFields.push("WhatsApp");
  if (!bio) missingFields.push("Biografía");
  if (hourlyRate < 10000) missingFields.push("Tarifa (mín. $10.000)");
  if (zones.length === 0) missingFields.push("Comunas");
  if (days.length === 0) missingFields.push("Días disponibles");
  if (shifts.length === 0) missingFields.push("Bloques horarios");

  const isProfileComplete = missingFields.length === 0;
  const verificationStatus = normalizeVerificationStatus(
    sitterRow?.verification_status,
  );
  const isActive = sitterRow?.is_active !== false;
  const isPublished =
    verificationStatus === "approved" && isActive && isProfileComplete;

  return {
    id: String(sitterRow?.id || masterRow?.id || ""),
    firstName,
    lastName,
    avatarPath: sitterRow?.avatar_path || null,
    displayName,
    displayFirstName,
    phone,
    hasValidPhone,
    bio,
    hourlyRate,
    experienceYears: Number(sitterRow?.experience_years) || 0,
    rating: sitterRow?.rating ? Number(sitterRow.rating) : null,
    reviewsCount: Number(sitterRow?.reviews_count) || 0,
    zones,
    days,
    shifts,
    isOperational: isPublished,
    isProfileComplete,
    missingFields,
    verificationStatus,
    isActive,
    verifiedAt: sitterRow?.verified_at || null,
    reviewFeedback: sitterRow?.review_feedback || null,
    needsRecheck: Boolean(sitterRow?.needs_recheck),
    isAdminAccount: Boolean(masterRow?.is_admin),
    updatedAt:
      sitterRow?.updated_at ||
      sitterRow?.created_at ||
      masterRow?.created_at ||
      null,
  };
};

const getRequestFinancials = (
  req: any,
  fallbackRate = DEFAULT_COMMISSION_RATE,
) => {
  return resolveRequestFinancials(req, fallbackRate);
};

const parseJobWindow = (req: any) => {
  const resolved = resolveJobWindowDates(req);
  if (resolved) {
    return {
      startDate: resolved.start,
      endDate: resolved.end,
      isValidStart: !isNaN(resolved.start.getTime()),
      isOvernight: resolved.isOvernight,
    };
  }

  const jobDateStr = String(req?.job_date || "").trim();
  const jobTime = req?.job_time;
  const timeMatch = String(jobTime || "09:00 - 11:00").match(
    /(\d{1,2}):(\d{2})(?:\s*-\s*(\d{1,2}):(\d{2}))?/,
  );
  const startH = timeMatch ? Number(timeMatch[1]) : 9;
  const startM = timeMatch ? Number(timeMatch[2]) : 0;
  const hasEnd = Boolean(timeMatch && timeMatch[3] && timeMatch[4]);
  const endH = hasEnd && timeMatch ? Number(timeMatch[3]) : 0;
  const endM = hasEnd && timeMatch ? Number(timeMatch[4]) : 0;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const startDate = new Date(
    `${jobDateStr}T${pad2(startH)}:${pad2(startM)}:00`,
  );
  const isValidStart = !isNaN(startDate.getTime());

  let endDate: Date | null = null;
  let isOvernight = isOvernightTimeRange(jobTime);

  if (isValidStart && hasEnd) {
    const parsedEnd = new Date(`${jobDateStr}T${pad2(endH)}:${pad2(endM)}:00`);
    if (!isNaN(parsedEnd.getTime())) {
      if (endH * 60 + endM <= startH * 60 + startM) {
        parsedEnd.setDate(parsedEnd.getDate() + 1);
        isOvernight = true;
      }
      endDate = parsedEnd;
    }
  }

  if (isValidStart && !endDate) {
    endDate = new Date(startDate.getTime() + 2 * 60 * 60 * 1000);
  }

  return { startDate, endDate, isValidStart, isOvernight };
};

const evaluateEscrowState = (req: any) => {
  const now = new Date();
  const { startDate, endDate, isValidStart } = parseJobWindow(req);

  if (!isValidStart) {
    return {
      priority: 3,
      label: "Agendado",
      color: COLORS.statusSuccess,
      bg: COLORS.brandSageSoft,
      borderColor: COLORS.brandSage,
      sortTime: Number.MAX_SAFE_INTEGER,
    };
  }

  const diffHoursToStart =
    (startDate.getTime() - now.getTime()) / (1000 * 60 * 60);
  const hasEnded = endDate
    ? now.getTime() > endDate.getTime()
    : diffHoursToStart < -2;

  if (hasEnded) {
    return {
      priority: 1,
      label: "Por cerrar",
      color: COLORS.brandIndigo,
      bg: COLORS.brandIndigoSoft,
      borderColor: COLORS.brandIndigo,
      sortTime: startDate.getTime(),
    };
  }

  if (diffHoursToStart < 2) {
    return {
      priority: 2,
      label: "En curso / Inminente",
      color: COLORS.statusWarn,
      bg: COLORS.statusWarnSoft,
      borderColor: COLORS.statusWarn,
      sortTime: startDate.getTime(),
    };
  }

  return {
    priority: 3,
    label: "Agendado",
    color: COLORS.statusSuccess,
    bg: COLORS.brandSageSoft,
    borderColor: COLORS.brandSage,
    sortTime: startDate.getTime(),
  };
};

const getConciergeTemplates = (req: any) => {
  const parentName = req?.parent?.parent_name || "Familia";
  const sitterName = req?.babysitter?.first_name || "la niñera";
  const jobDate = req?.job_date || "la fecha agendada";
  const jobTime = req?.job_time || "el horario acordado";

  return [
    {
      id: "checkin",
      label: "Check-in",
      text: `Hola, les escribimos desde Soporte MiBabysitter. Confirmamos que su turno del ${jobDate} (${jobTime}) sigue en pie. ¿Todo coordinado por ambos lados?`,
    },
    {
      id: "nudge",
      label: "Destrabar",
      text: `Hola ${sitterName}, desde Soporte MiBabysitter vemos que la familia de ${parentName} espera respuesta para el ${jobDate} (${jobTime}). ¿Podrás tomar este turno?`,
    },
    {
      id: "payment",
      label: "Pago",
      text: `Hola ${parentName}, te escribimos desde Soporte MiBabysitter. Tu turno del ${jobDate} con ${sitterName} ya está aceptado; recuerda confirmar el Pago Protegido para liberar los datos de contacto.`,
    },
    {
      id: "close",
      label: "Cierre",
      text: `Hola, desde Soporte MiBabysitter vemos que el horario del turno (${jobTime}) ya finalizó. Recuerden marcar el servicio como completado para liberar el Pago Protegido.`,
    },
  ];
};

// -----------------------------------------------------------------------------
// MOTOR DETERMINISTA DE ALERTAS (#31 + #29 + #17 FASE 2A)
// -----------------------------------------------------------------------------
const evaluateJobAlert = (req: any) => {
  const now = new Date();
  const { startDate, endDate, isValidStart } = parseJobWindow(req);
  const diffHours = isValidStart
    ? (startDate.getTime() - now.getTime()) / (1000 * 60 * 60)
    : 999;
  const hasEnded = isValidStart
    ? endDate
      ? now.getTime() > endDate.getTime()
      : diffHours < -2
    : false;
  const isPilotFree =
    normalizePaymentMode(req.payment_mode) === "pilot_free" ||
    req.payment_status === "not_required";
  const isCleared = req.payment_status === "held" || isPilotFree;

  if (req.status === "pending" && diffHours < -1) {
    return null;
  }

  // Prioridad máxima: familia avisó "Ya transferí" en modo Tenpo
  if (
    req.status === "accepted" &&
    req.payment_status === "unpaid" &&
    !isPilotFree &&
    Boolean(req.parent_marked_paid_at)
  ) {
    const expected = Number(req.payable_amount_clp || req.total_amount || 0);
    return {
      type: "critical",
      accent: COLORS.brandIndigo,
      badgeBg: COLORS.brandIndigoSoft,
      badgeBorder: COLORS.brandIndigoBorder,
      badgeText: COLORS.brandIndigo,
      badge: "ABONO REPORTADO",
      message: `La familia avisó que transfirió ${formatCLP(expected)}. Verifica el abono en Tenpo y confirma en 1 clic.`,
      actionType: "confirm_manual_transfer",
    };
  }

  if (
    req.status === "accepted" &&
    req.payment_status === "unpaid" &&
    !isPilotFree &&
    diffHours < 48
  ) {
    return {
      type: "critical",
      accent: COLORS.statusDanger,
      badgeBg: COLORS.statusDangerSoft,
      badgeBorder: COLORS.statusDangerBorder,
      badgeText: COLORS.statusDanger,
      badge: "PAGO PENDIENTE",
      message:
        "Servicio pronto a iniciar sin Pago Protegido acreditado. Contactar a la familia o validar abono.",
      actionType: "nudge_parent_pay",
    };
  }

  if (req.status === "accepted" && isCleared && !hasEnded && diffHours < 2) {
    const inProgress = diffHours <= 0;
    return {
      type: "critical",
      accent: COLORS.statusWarn,
      badgeBg: COLORS.statusWarnSoft,
      badgeBorder: COLORS.statusWarnBorder,
      badgeText: COLORS.statusWarn,
      badge: inProgress ? "EN CURSO" : "INMINENTE",
      message: inProgress
        ? "Turno actualmente en curso. Verificar check-in o novedades."
        : "Servicio inicia pronto. Verificar check-in con ambas partes.",
      actionType: "check_in",
    };
  }

  if (req.status === "pending") {
    return {
      type: "warning",
      accent: COLORS.brandPeach,
      badgeBg: COLORS.brandPeachSoft,
      badgeBorder: COLORS.brandPeachBorder,
      badgeText: COLORS.brandPeachDark,
      badge: "PENDIENTE",
      message: "Niñera aún no responde. Riesgo de fuga de la familia.",
      actionType: "nudge_babysitter_accept",
    };
  }

  if (req.status === "accepted" && isCleared && hasEnded) {
    return {
      type: "warning",
      accent: COLORS.brandIndigo,
      badgeBg: COLORS.brandIndigoSoft,
      badgeBorder: COLORS.brandIndigoBorder,
      badgeText: COLORS.brandIndigo,
      badge: "CIERRE ATRASADO",
      message: isPilotFree
        ? "El horario del turno Piloto Directo terminó. Requiere cierre administrativo."
        : "El horario del turno ya terminó. Requiere cierre administrativo.",
      actionType: "force_completion",
    };
  }

  if (req.status === "accepted" && isCleared && diffHours >= 2) {
    return {
      type: "ok",
      accent: COLORS.brandSage,
      badgeBg: COLORS.brandSageSoft,
      badgeBorder: COLORS.brandSageBorder,
      badgeText: COLORS.statusSuccess,
      badge: isPilotFree ? "PILOTO 0%" : "EN REGLA",
      message: isPilotFree
        ? "Turno confirmado en Piloto Directo (0% comisión, pago directo entre partes)."
        : "Todo listo. Pago Protegido acreditado y resguardado.",
      actionType: "none",
    };
  }

  return null;
};

// -----------------------------------------------------------------------------
// COMPONENTE PRINCIPAL TORRE DE CONTROL
// -----------------------------------------------------------------------------
export default function AdminDashboardScreen() {
  const router = useRouter();
  const chatScrollRef = useRef<ScrollView | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const adminUserIdRef = useRef<string | null>(null);
  const trackedRequestIdsRef = useRef<string[]>([]);
  const isChatOpenRef = useRef<boolean>(false);
  const activeChatReqIdRef = useRef<string | null>(null);
  const typingChannelRef = useRef<any>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // CONFIGURACIÓN DE COMISIÓN + MOTOR DE 3 MODOS DE PAGO (#40 + #17 FASE 2A)
  const [activeCommissionRate, setActiveCommissionRate] = useState<number>(
    DEFAULT_COMMISSION_RATE,
  );
  const [paymentMode, setPaymentMode] =
    useState<PaymentMode>(DEFAULT_PAYMENT_MODE);
  const [tenpoAutoConfirm, setTenpoAutoConfirm] = useState<boolean>(false);
  const [savingPaymentMode, setSavingPaymentMode] = useState<boolean>(false);
  const [showCommissionEditor, setShowCommissionEditor] =
    useState<boolean>(false);
  const [commissionRateInput, setCommissionRateInput] = useState<string>(
    formatRateInputValue(DEFAULT_COMMISSION_RATE),
  );
  const [savingCommissionRate, setSavingCommissionRate] =
    useState<boolean>(false);

  // CUENTA RECAUDADORA TENPO + MONITOR LEY 21.713 + EVENTOS BANCARIOS (#17 FASE 2A)
  const [collectionAccount, setCollectionAccount] =
    useState<PlatformCollectionAccount>(DEFAULT_COLLECTION_ACCOUNT);
  const [showCollectionEditor, setShowCollectionEditor] =
    useState<boolean>(false);
  const [savingCollectionAccount, setSavingCollectionAccount] =
    useState<boolean>(false);
  const [siiMonthlySummary, setSiiMonthlySummary] =
    useState<SiiMonthlySummary | null>(null);
  const [inboundBankEvents, setInboundBankEvents] = useState<any[]>([]);
  const [manualConfirmRefMap, setManualConfirmRefMap] = useState<{
    [reqId: string]: string;
  }>({});

  const [adminUserId, setAdminUserId] = useState<string>("");
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await unsubscribeCurrentDeviceFromWebPush();
      clearAllPendingRoutingState();
      await supabase.auth.signOut();
      router.replace("/");
    } catch (err: any) {
      showAlert(
        "Error al cerrar sesión",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSigningOut(false);
    }
  };

  const [activeTab, setActiveTab] = useState<
    "alerts" | "babysitters" | "finance"
  >("alerts");
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [babysittersDirectory, setBabysittersDirectory] = useState<any[]>([]);
  const [avatarSignedUrlsMap, setAvatarSignedUrlsMap] = useState<
    Record<string, string>
  >({});
  const [screeningRecordsMap, setScreeningRecordsMap] = useState<{
    [babysitterId: string]: ScreeningRecordData;
  }>({});
  const [screeningModalSitter, setScreeningModalSitter] =
    useState<ScreeningModalSitter | null>(null);

  const [msgCountsMap, setMsgCountsMap] = useState<{ [key: string]: number }>(
    {},
  );
  const [unreadCountsMap, setUnreadCountsMap] = useState<{
    [key: string]: number;
  }>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [emailStatusMap, setEmailStatusMap] = useState<{
    [key: string]: string;
  }>({});

  // CUENTAS BANCARIAS Y LIQUIDACIONES AUDITABLES (ÍTEM #17 FASE 1)
  const [payoutAccountsMap, setPayoutAccountsMap] = useState<{
    [babysitterId: string]: PayoutAccountData;
  }>({});
  const [payoutReferenceMap, setPayoutReferenceMap] = useState<{
    [reqId: string]: string;
  }>({});
  const [copiedPayoutId, setCopiedPayoutId] = useState<string | null>(null);
  const [showPaidOutHistory, setShowPaidOutHistory] = useState<boolean>(false);

  // FILTROS DEL MÓDULO DE OFERTA Y SCREENING (ÍTEM #30 FASES 1–2 + #34)
  const [sitterStatusFilter, setSitterStatusFilter] = useState<
    | "all"
    | "pending_review"
    | "approved"
    | "incomplete"
    | "needs_recheck"
    | "unread_support"
  >("all");
  const [sitterZoneFilter, setSitterZoneFilter] = useState<string>("Todas");
  const [sitterSearchQuery, setSitterSearchQuery] = useState<string>("");
  const [hideAdminTestAccounts, setHideAdminTestAccounts] =
    useState<boolean>(false);

  // CHAT DIRECTO DE SOPORTE CON NIÑERAS (ÍTEM #34 FASE 3)
  const [supportSummaryMap, setSupportSummaryMap] = useState<{
    [userId: string]: SupportThreadSummary;
  }>({});
  const [directSupportOpen, setDirectSupportOpen] = useState(false);
  const [directSupportTarget, setDirectSupportTarget] =
    useState<SupportChatTarget | null>(null);

  const [expandedBreakdownIds, setExpandedBreakdownIds] = useState<{
    [key: string]: boolean;
  }>({});

  // DETALLE INTERACTIVO DE PAGO PROTEGIDO ACTIVO (ÍTEM #27)
  const [showEscrowDetail, setShowEscrowDetail] = useState(false);

  // ESTADOS DEL CHAT OPERATIVO DE SOPORTE EN TURNOS (ÍTEM #26 + #24 FASE 2)
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [activeChatReq, setActiveChatReq] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [notifyTarget, setNotifyTarget] = useState<
    "both" | "parent" | "babysitter"
  >("both");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [participantReceipts, setParticipantReceipts] = useState<{
    parent: string | null;
    babysitter: string | null;
  }>({ parent: null, babysitter: null });
  const [typingIndicatorText, setTypingIndicatorText] = useState<string | null>(
    null,
  );

  const toggleBreakdown = (id: string) => {
    setExpandedBreakdownIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
    activeChatReqIdRef.current = activeChatReq?.id
      ? String(activeChatReq.id)
      : null;
  }, [isChatOpen, activeChatReq]);

  const executeSavePaymentMode = async (nextMode: PaymentMode) => {
    setSavingPaymentMode(true);
    try {
      let uid = adminUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
      }

      const { error } = await supabase.from("app_settings").upsert(
        {
          id: "default",
          payment_mode: nextMode,
          updated_at: new Date().toISOString(),
          updated_by: uid,
        },
        { onConflict: "id" },
      );

      if (error) throw error;

      invalidateAppSettingsCache();
      setPaymentMode(nextMode);
      const meta = getPaymentModeMeta(nextMode);
      showAlert(
        "Modo de pago actualizado",
        `Las nuevas reservas usarán "${meta.shortLabel}". Las reservas ya creadas conservan su modo original.`,
      );
    } catch (err: any) {
      showAlert(
        "Error al cambiar modo de pago",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSavingPaymentMode(false);
    }
  };

  const handleSelectPaymentMode = (nextMode: PaymentMode) => {
    if (nextMode === paymentMode || savingPaymentMode) return;
    const meta = getPaymentModeMeta(nextMode);

    if (
      nextMode === "manual_escrow_tenpo" &&
      !collectionAccount.is_configured
    ) {
      setShowCollectionEditor(true);
    }

    confirmAction(
      `Cambiar a "${meta.shortLabel}"`,
      `${meta.description}\n\nSolo aplicará a reservas creadas desde ahora; las reservas existentes mantienen su snapshot original.`,
      () => executeSavePaymentMode(nextMode),
      "Activar modo",
      false,
    );
  };

  const handleToggleTenpoAutoConfirm = async () => {
    if (savingPaymentMode) return;
    const nextVal = !tenpoAutoConfirm;
    setSavingPaymentMode(true);
    try {
      let uid = adminUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
      }

      const { error } = await supabase.from("app_settings").upsert(
        {
          id: "default",
          tenpo_auto_confirm: nextVal,
          updated_at: new Date().toISOString(),
          updated_by: uid,
        },
        { onConflict: "id" },
      );

      if (error) throw error;
      invalidateAppSettingsCache();
      setTenpoAutoConfirm(nextVal);
    } catch (err: any) {
      showAlert(
        "Error al actualizar conciliación",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSavingPaymentMode(false);
    }
  };

  const handleSaveCollectionAccount = async () => {
    const holder = collectionAccount.account_holder_name.trim();
    const rawRut = cleanRut(collectionAccount.rut);
    const bank = collectionAccount.bank_name.trim();
    const accType = collectionAccount.account_type.trim();
    const accNum = collectionAccount.account_number.trim();
    const email = collectionAccount.notification_email.trim();

    if (!holder || !bank || !accType || !accNum) {
      showAlert(
        "Campos incompletos",
        "Completa Titular, Banco, Tipo de cuenta y Número de cuenta.",
      );
      return;
    }

    if (!rawRut || !isValidChileanRut(rawRut)) {
      showAlert(
        "RUT inválido",
        "Ingresa un RUT chileno válido para la cuenta recaudadora.",
      );
      return;
    }

    setSavingCollectionAccount(true);
    try {
      let uid = adminUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
      }

      const payload = {
        id: "default",
        provider: "tenpo",
        account_holder_name: holder,
        rut: formatRut(rawRut),
        bank_name: bank,
        account_type: accType,
        account_number: accNum,
        notification_email: email || "pagos@mibabysitter.cl",
        is_configured: true,
        updated_at: new Date().toISOString(),
        updated_by: uid,
      };

      const { error } = await supabase
        .from("platform_collection_accounts")
        .upsert(payload, { onConflict: "id" });

      if (error) throw error;

      setCollectionAccount({
        provider: payload.provider,
        account_holder_name: payload.account_holder_name,
        rut: payload.rut,
        bank_name: payload.bank_name,
        account_type: payload.account_type,
        account_number: payload.account_number,
        notification_email: payload.notification_email,
        is_configured: true,
      });
      setShowCollectionEditor(false);
      showAlert(
        "Cuenta recaudadora guardada",
        "Las familias verán estos datos únicamente cuando una niñera acepte su solicitud en modo Transferencia Tenpo.",
      );
    } catch (err: any) {
      showAlert(
        "Error al guardar cuenta Tenpo",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSavingCollectionAccount(false);
    }
  };

  const executeConfirmManualPayment = async (
    req: any,
    reference: string,
    inboundEventId?: string | null,
  ) => {
    setUpdatingId(req.id);
    try {
      const { error } = await supabase.rpc("confirm_manual_payment_admin", {
        p_request_id: req.id,
        p_reference: reference.trim() || null,
        p_inbound_event_id: inboundEventId || null,
      });
      if (error) throw error;

      setManualConfirmRefMap((prev) => {
        const next = { ...prev };
        delete next[String(req.id)];
        return next;
      });

      await fetchAdminData();
      showAlert(
        "Pago Protegido acreditado",
        "Se confirmó el abono, se desbloquearon la foto verificada y dirección exacta, y se enviaron los avisos a ambas partes.",
      );
    } catch (err: any) {
      showAlert(
        "Error al confirmar abono",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmManualPayment = (req: any, matchedEvent?: any | null) => {
    const fin = getRequestFinancials(req, activeCommissionRate);
    const parentName = req.parent?.parent_name || "Familia";
    const sitterName = req.babysitter?.first_name || "Niñera";
    const refInput =
      String(manualConfirmRefMap[String(req.id)] || "").trim() ||
      (matchedEvent?.bank_reference
        ? `TENPO-${matchedEvent.bank_reference}`
        : "");

    confirmAction(
      "Confirmar abono recibido",
      `¿Confirmas que recibiste ${formatCLP(fin.payableAmount)} en Tenpo por el turno del ${req.job_date || ""} (${parentName} ↔ ${sitterName})? Esto activará el Pago Protegido y desbloqueará foto y dirección exacta.`,
      () =>
        executeConfirmManualPayment(
          req,
          refInput,
          matchedEvent?.id ? String(matchedEvent.id) : null,
        ),
      "Sí, confirmar abono",
      false,
    );
  };

  const handleIgnoreInboundEvent = async (eventId: string) => {
    try {
      const { error } = await supabase
        .from("inbound_bank_events")
        .update({
          match_confidence: "ignored",
          confirmed_by: adminUserIdRef.current,
          confirmed_at: new Date().toISOString(),
        })
        .eq("id", eventId);
      if (error) throw error;
      setInboundBankEvents((prev) =>
        prev.filter((ev) => String(ev.id) !== String(eventId)),
      );
    } catch (err: any) {
      showAlert("Error", err?.message || "No se pudo descartar el evento.");
    }
  };

  const executeSaveCommissionRate = async (nextRate: number) => {
    setSavingCommissionRate(true);
    try {
      let uid = adminUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
      }

      const { error } = await supabase.from("app_settings").upsert(
        {
          id: "default",
          active_commission_rate: nextRate,
          updated_at: new Date().toISOString(),
          updated_by: uid,
        },
        { onConflict: "id" },
      );

      if (error) throw error;

      invalidateAppSettingsCache();
      setActiveCommissionRate(nextRate);
      setCommissionRateInput(formatRateInputValue(nextRate));
      setShowCommissionEditor(false);

      const labels = getCommissionLabels(nextRate);
      showAlert(
        "Comisión actualizada",
        `Las nuevas reservas usarán ${labels.feeLabel}${nextRate > 0 ? " (IVA incluido)" : ""} para la plataforma y ${labels.payoutLabel} líquido para la niñera. El histórico no se modifica.`,
      );
    } catch (err: any) {
      showAlert(
        "Error al guardar comisión",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSavingCommissionRate(false);
    }
  };

  const handleSaveCommissionRate = () => {
    const normalized = commissionRateInput
      .trim()
      .replace(/%/g, "")
      .replace(/\s+/g, "")
      .replace(",", ".");
    const parsedPct = Number(normalized);

    if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 50) {
      showAlert(
        "Tasa inválida",
        "Ingresa un porcentaje válido entre 0% y 50% (ejemplo: 15,5).",
      );
      return;
    }

    const nextRate = Number((parsedPct / 100).toFixed(4));
    const nextLabels = getCommissionLabels(nextRate);

    confirmAction(
      "Actualizar comisión para nuevas reservas",
      `¿Confirmas fijar la comisión en ${nextLabels.feeLabel}${nextRate > 0 ? " (IVA incluido)" : ""} (niñera recibe ${nextLabels.payoutLabel})? Solo aplicará a reservas creadas desde ahora; las reservas existentes conservan su tasa original.`,
      () => executeSaveCommissionRate(nextRate),
      "Guardar tasa",
      false,
    );
  };

  const fetchSupportThreadsSummary = async () => {
    try {
      const { data, error } = await supabase.rpc("get_support_unread_counts", {
        p_viewer_role: "admin",
      });

      if (error) {
        console.error("Error cargando resumen de chats de soporte:", error);
        return;
      }

      const nextMap: { [userId: string]: SupportThreadSummary } = {};
      (data || []).forEach((row: any) => {
        if (!row?.user_id) return;
        nextMap[String(row.user_id)] = {
          thread_id: String(row.thread_id),
          user_id: String(row.user_id),
          unread_count: Number(row.unread_count) || 0,
          last_message_at: row.last_message_at || null,
          last_message_preview: row.last_message_preview || null,
          last_sender_role: row.last_sender_role || null,
        };
      });
      setSupportSummaryMap(nextMap);
    } catch (err) {
      console.error("Error inesperado en resumen de soporte:", err);
    }
  };

  const handleOpenDirectSupportChat = (sitter: any) => {
    const statusBadge = getVerificationStatusBadge(
      sitter.verificationStatus,
      sitter.isActive,
    );
    setDirectSupportTarget({
      userId: sitter.id,
      userName: sitter.displayName,
      userRole: "babysitter",
      statusLabel: statusBadge.label,
      communesLabel:
        sitter.zones.length > 0 ? sitter.zones.join(", ") : "Sin comunas",
      contactLabel: sitter.phone || `ID ${String(sitter.id).slice(0, 8)}`,
      missingFields: sitter.missingFields,
    });
    setDirectSupportOpen(true);
  };

  const handleOpenDirectSupportForBabysitterId = (
    babysitterId: string,
    fallbackName: string,
    fallbackPhone?: string,
  ) => {
    const found = babysittersDirectory.find(
      (s) => String(s.id) === String(babysitterId),
    );
    if (found) {
      handleOpenDirectSupportChat(found);
      return;
    }
    setDirectSupportTarget({
      userId: String(babysitterId),
      userName: fallbackName || "Niñera",
      userRole: "babysitter",
      contactLabel: fallbackPhone || `ID ${String(babysitterId).slice(0, 8)}`,
    });
    setDirectSupportOpen(true);
  };

  const handleCopyPayoutDetails = async (
    req: any,
    account: PayoutAccountData,
    payoutAmt: number,
  ) => {
    const sitterName = [req.babysitter?.first_name, req.babysitter?.last_name]
      .filter(Boolean)
      .join(" ");
    const fullText = buildPayoutClipboardText(account, {
      sitterName,
      amountCLP: payoutAmt,
      jobDate: req.job_date,
    });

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
      setCopiedPayoutId(String(req.id));
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedPayoutId(null);
      }, 2400);
    } else {
      showAlert("Datos para transferir", fullText);
    }
  };

  const markAdminChatAsRead = async (reqId: string) => {
    if (!reqId) return;
    setUnreadCountsMap((prev) => ({ ...prev, [String(reqId)]: 0 }));

    try {
      let uid = adminUserIdRef.current;
      if (!uid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        uid = user?.id || null;
        adminUserIdRef.current = uid;
        if (uid) setAdminUserId(uid);
      }
      if (!uid) return;

      const nowIso = new Date().toISOString();
      await supabase.from("chat_read_receipts").upsert(
        {
          request_id: reqId,
          user_id: uid,
          reader_role: "admin",
          last_read_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "request_id,user_id,reader_role" },
      );
    } catch (err) {
      console.error("Error marcando chat admin como leído:", err);
    }
  };

  const loadParticipantReceipts = async (reqId: string) => {
    try {
      const { data, error } = await supabase
        .from("chat_read_receipts")
        .select("reader_role, last_read_at")
        .eq("request_id", reqId)
        .in("reader_role", ["parent", "babysitter"]);

      if (!error && data) {
        let parentRead: string | null = null;
        let sitterRead: string | null = null;
        data.forEach((row: any) => {
          if (row.reader_role === "parent") {
            if (
              !parentRead ||
              new Date(row.last_read_at).getTime() >
                new Date(parentRead).getTime()
            ) {
              parentRead = row.last_read_at;
            }
          }
          if (row.reader_role === "babysitter") {
            if (
              !sitterRead ||
              new Date(row.last_read_at).getTime() >
                new Date(sitterRead).getTime()
            ) {
              sitterRead = row.last_read_at;
            }
          }
        });
        setParticipantReceipts({ parent: parentRead, babysitter: sitterRead });
      }
    } catch (err) {
      console.error("Error cargando recibos de lectura de participantes:", err);
    }
  };

  const emitAdminTypingEvent = (isTyping: boolean) => {
    const channel = typingChannelRef.current;
    if (!channel) return;
    try {
      channel.send({
        type: "broadcast",
        event: "typing",
        payload: {
          role: "admin",
          name: "Soporte MiBabysitter",
          isTyping,
        },
      });
    } catch {}
  };

  const handleAdminTextChange = (text: string) => {
    setNewMessage(text);
    if (!isChatOpen || !activeChatReq?.id) return;

    if (!text.trim()) {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      emitAdminTypingEvent(false);
      return;
    }

    const now = Date.now();
    if (now - lastTypingEmitRef.current > 1500) {
      lastTypingEmitRef.current = now;
      emitAdminTypingEvent(true);
    }

    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    typingStopTimerRef.current = setTimeout(() => {
      emitAdminTypingEvent(false);
    }, 2500);
  };

  useEffect(() => {
    let bgMsgSub: any = null;

    const initAdmin = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        adminUserIdRef.current = user.id;
        setAdminUserId(user.id);
      }

      await fetchAdminData();

      supabase.removeChannel(supabase.channel("admin_realtime_bg_msgs"));
      bgMsgSub = supabase
        .channel("admin_realtime_bg_msgs")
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
              fetchSupportThreadsSummary();
              return;
            }

            const rId = incoming?.request_id ? String(incoming.request_id) : "";
            if (!rId || !trackedRequestIdsRef.current.includes(rId)) return;

            const isSupport = Boolean(
              incoming?.content?.startsWith("[Soporte"),
            );

            if (isChatOpenRef.current && activeChatReqIdRef.current === rId) {
              markAdminChatAsRead(rId);
              return;
            }

            setMsgCountsMap((prev) => ({
              ...prev,
              [rId]: (prev[rId] || 0) + 1,
            }));

            if (!isSupport) {
              setUnreadCountsMap((prev) => ({
                ...prev,
                [rId]: (prev[rId] || 0) + 1,
              }));
            }
          },
        )
        .subscribe();
    };

    initAdmin();

    return () => {
      if (bgMsgSub) supabase.removeChannel(bgMsgSub);
    };
  }, []);

  // MOTOR CHAT REALTIME 2.0 + RECIBOS DE PARTICIPANTES + BROADCAST "ESCRIBIENDO..." + POLLING 4S
  useEffect(() => {
    let chatSub: any = null;
    let receiptSub: any = null;
    let typingSub: any = null;
    let pollInterval: any = null;

    if (isChatOpen && activeChatReq?.id) {
      const reqId = String(activeChatReq.id);
      loadMessages(reqId);
      loadParticipantReceipts(reqId);
      markAdminChatAsRead(reqId);

      const channelName = "admin_chat_" + reqId;
      const receiptChannelName = "admin_receipts_" + reqId;
      const typingChannelName = "chat_room_typing_" + reqId;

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
            filter: "request_id=eq." + reqId,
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
              const nextList = exists
                ? prev.map((m) =>
                    m._optimistic &&
                    m.sender_id === incoming.sender_id &&
                    m.content === incoming.content
                      ? incoming
                      : m,
                  )
                : [...prev, incoming];

              setMsgCountsMap((counts) => ({
                ...counts,
                [reqId]: nextList.length,
              }));
              return nextList;
            });
            markAdminChatAsRead(reqId);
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
            filter: "request_id=eq." + reqId,
          },
          (payload) => {
            const row: any = payload.new;
            if (row?.reader_role === "parent" && row?.last_read_at) {
              setParticipantReceipts((prev) => ({
                ...prev,
                parent: row.last_read_at,
              }));
            } else if (row?.reader_role === "babysitter" && row?.last_read_at) {
              setParticipantReceipts((prev) => ({
                ...prev,
                babysitter: row.last_read_at,
              }));
            }
          },
        )
        .subscribe();

      typingSub = supabase
        .channel(typingChannelName, {
          config: { broadcast: { self: false } },
        })
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (!payload || payload.role === "admin") return;

          if (typingClearTimerRef.current) {
            clearTimeout(typingClearTimerRef.current);
          }

          if (!payload.isTyping) {
            setTypingIndicatorText(null);
            return;
          }

          const label =
            payload.role === "babysitter"
              ? `${activeChatReq.babysitter?.first_name || payload.name || "La niñera"} está escribiendo...`
              : `${activeChatReq.parent?.parent_name || payload.name || "La familia"} está escribiendo...`;
          setTypingIndicatorText(label);

          typingClearTimerRef.current = setTimeout(() => {
            setTypingIndicatorText(null);
          }, 3200);
        })
        .subscribe();

      typingChannelRef.current = typingSub;

      pollInterval = setInterval(() => {
        loadMessages(reqId, true);
        loadParticipantReceipts(reqId);
      }, 4000);
    }

    return () => {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      if (typingClearTimerRef.current)
        clearTimeout(typingClearTimerRef.current);
      if (typingChannelRef.current) {
        emitAdminTypingEvent(false);
        typingChannelRef.current = null;
      }
      setTypingIndicatorText(null);
      if (chatSub) supabase.removeChannel(chatSub);
      if (receiptSub) supabase.removeChannel(receiptSub);
      if (typingSub) supabase.removeChannel(typingSub);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [isChatOpen, activeChatReq]);

  const loadMessages = async (reqId: string, silent = false) => {
    try {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("request_id", reqId)
        .order("created_at", { ascending: true });
      if (!error && data) {
        setMsgCountsMap((counts) => ({ ...counts, [reqId]: data.length }));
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
      console.error("Error al cargar mensajes admin:", err);
    }
  };

  const handleOpenAdminChat = (req: any) => {
    setActiveChatReq(req);
    setMessages([]);
    setNewMessage("");
    setNotifyTarget("both");
    setParticipantReceipts({ parent: null, babysitter: null });
    setTypingIndicatorText(null);
    setIsChatOpen(true);
    if (req?.id) markAdminChatAsRead(String(req.id));
  };

  const sendAdminMessage = async () => {
    const rawText = newMessage.trim();
    if (!rawText || !activeChatReq?.id || sendingMessage) return;

    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    emitAdminTypingEvent(false);

    const cleanBody = stripSupportPrefix(rawText);
    const formattedText = `[Soporte MiBabysitter]: ${cleanBody}`;

    const receiverId =
      notifyTarget === "parent"
        ? activeChatReq.parent_id || activeChatReq.babysitter_id
        : activeChatReq.babysitter_id || activeChatReq.parent_id;

    setSendingMessage(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const tempId = "temp_" + Date.now();
      const optimisticMsg = {
        id: tempId,
        request_id: activeChatReq.id,
        sender_id: user.id,
        receiver_id: receiverId,
        content: formattedText,
        created_at: new Date().toISOString(),
        _optimistic: true,
      };
      setMessages((prev) => [...prev, optimisticMsg]);
      setNewMessage("");

      const { data: insertedRows, error } = await supabase
        .from("messages")
        .insert([
          {
            request_id: activeChatReq.id,
            sender_id: user.id,
            receiver_id: receiverId,
            content: formattedText,
          },
        ])
        .select();

      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setNewMessage(rawText);
        throw error;
      }

      if (insertedRows && insertedRows[0]) {
        const realMsg = insertedRows[0];
        setMessages((prev) => {
          const alreadyAdded = prev.some((m) => m.id === realMsg.id);
          const nextList = alreadyAdded
            ? prev.filter((m) => m.id !== tempId)
            : prev.map((m) => (m.id === tempId ? realMsg : m));
          setMsgCountsMap((counts) => ({
            ...counts,
            [activeChatReq.id]: nextList.length,
          }));
          return nextList;
        });
      }

      markAdminChatAsRead(String(activeChatReq.id));

      const preview =
        cleanBody.length > 90 ? cleanBody.slice(0, 87) + "..." : cleanBody;
      const recipientIds: string[] = [];

      if (
        (notifyTarget === "both" || notifyTarget === "babysitter") &&
        activeChatReq.babysitter_id
      ) {
        recipientIds.push(activeChatReq.babysitter_id);
      }
      if (
        (notifyTarget === "both" || notifyTarget === "parent") &&
        activeChatReq.parent_id
      ) {
        recipientIds.push(activeChatReq.parent_id);
      }

      const uniqueRecipients = Array.from(new Set(recipientIds));
      if (uniqueRecipients.length > 0) {
        const notifRows = uniqueRecipients.map((uid) => ({
          user_id: uid,
          title: "🛡️ Mensaje de Soporte MiBabysitter",
          message: `Turno ${activeChatReq.job_date || ""}: ${preview}`,
        }));
        await supabase.from("notifications").insert(notifRows);
      }
    } catch (err: any) {
      showAlert("Error al enviar mensaje", err.message);
    } finally {
      setSendingMessage(false);
    }
  };

  const notifyParticipants = async (
    req: any,
    parentNotif: { title: string; message: string },
    sitterNotif: { title: string; message: string },
  ) => {
    try {
      const rows: { user_id: string; title: string; message: string }[] = [];
      if (req.parent_id) {
        rows.push({
          user_id: req.parent_id,
          title: parentNotif.title,
          message: parentNotif.message,
        });
      }
      if (req.babysitter_id && req.babysitter_id !== req.parent_id) {
        rows.push({
          user_id: req.babysitter_id,
          title: sitterNotif.title,
          message: sitterNotif.message,
        });
      }
      if (rows.length > 0) {
        await supabase.from("notifications").insert(rows);
      }
    } catch (err) {
      console.error("Error enviando notificaciones administrativas:", err);
    }
  };

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      const [
        reqsRes,
        allSittersRes,
        sitterMasterRes,
        payoutAccountsRes,
        screeningRes,
        paymentSettings,
        collectionAccRes,
        siiSummaryRes,
        inboundEventsRes,
      ] = await Promise.all([
        supabase
          .from("job_requests")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase.from("babysitter_profiles").select("*"),
        supabase.from("profiles").select("*").eq("role", "babysitter"),
        supabase.from("babysitter_payout_accounts").select("*"),
        supabase.from("babysitter_screening_records").select("*"),
        fetchAppPaymentSettings(true),
        supabase
          .from("platform_collection_accounts")
          .select("*")
          .eq("id", "default")
          .maybeSingle(),
        supabase.rpc("get_monthly_tenpo_inflows_summary"),
        supabase
          .from("inbound_bank_events")
          .select("*")
          .in("match_confidence", [
            "exact_unique",
            "candidate",
            "ambiguous",
            "unmatched",
          ])
          .order("created_at", { ascending: false })
          .limit(20),
        fetchSupportThreadsSummary(),
      ]);

      const latestRate = paymentSettings.activeCommissionRate;
      setActiveCommissionRate(latestRate);
      setPaymentMode(paymentSettings.paymentMode);
      setTenpoAutoConfirm(paymentSettings.tenpoAutoConfirm);
      setCommissionRateInput(formatRateInputValue(latestRate));

      if (!collectionAccRes.error && collectionAccRes.data) {
        setCollectionAccount({
          provider: collectionAccRes.data.provider || "tenpo",
          account_holder_name: collectionAccRes.data.account_holder_name || "",
          rut: collectionAccRes.data.rut || "",
          bank_name: collectionAccRes.data.bank_name || "Tenpo Prepago",
          account_type:
            collectionAccRes.data.account_type || "Cuenta Vista / Prepago",
          account_number: collectionAccRes.data.account_number || "",
          notification_email:
            collectionAccRes.data.notification_email || "pagos@mibabysitter.cl",
          is_configured: Boolean(collectionAccRes.data.is_configured),
        });
      }

      if (!siiSummaryRes.error && siiSummaryRes.data) {
        setSiiMonthlySummary(siiSummaryRes.data as SiiMonthlySummary);
      }

      if (!inboundEventsRes.error && Array.isArray(inboundEventsRes.data)) {
        setInboundBankEvents(inboundEventsRes.data);
      }

      if (reqsRes.error) throw reqsRes.error;
      const reqs = reqsRes.data || [];

      const nextPayoutAccounts: { [babysitterId: string]: PayoutAccountData } =
        {};
      if (!payoutAccountsRes.error && payoutAccountsRes.data) {
        payoutAccountsRes.data.forEach((acc: any) => {
          if (acc?.babysitter_id) {
            nextPayoutAccounts[String(acc.babysitter_id)] =
              acc as PayoutAccountData;
          }
        });
      }
      setPayoutAccountsMap(nextPayoutAccounts);

      const nextScreeningMap: { [babysitterId: string]: ScreeningRecordData } =
        {};
      if (!screeningRes.error && screeningRes.data) {
        screeningRes.data.forEach((sr: any) => {
          if (sr?.babysitter_id) {
            nextScreeningMap[String(sr.babysitter_id)] =
              sr as ScreeningRecordData;
          }
        });
      }
      setScreeningRecordsMap(nextScreeningMap);

      const allSittersList = allSittersRes.data || [];
      const sitterProfileMap: { [id: string]: any } = {};
      allSittersList.forEach((b: any) => {
        if (b?.id) sitterProfileMap[String(b.id)] = b;
      });

      // Firma batch en 1 sola llamada para todas las fotos del directorio (#36)
      const signedUrlsBatch = await getSignedAvatarUrlsBatch(
        allSittersList.map((b: any) => b?.avatar_path),
      );
      setAvatarSignedUrlsMap(signedUrlsBatch);

      const sitterMasterMap: { [id: string]: any } = {};
      (sitterMasterRes.data || []).forEach((mp: any) => {
        if (mp?.id) sitterMasterMap[String(mp.id)] = mp;
      });

      const missingMasterIds = Object.keys(sitterProfileMap).filter(
        (id) => !sitterMasterMap[id],
      );
      if (missingMasterIds.length > 0) {
        const { data: extraMasters } = await supabase
          .from("profiles")
          .select("*")
          .in("id", missingMasterIds);
        extraMasters?.forEach((mp: any) => {
          if (mp?.id) sitterMasterMap[String(mp.id)] = mp;
        });
      }

      const sitterStatsMap: {
        [id: string]: {
          active: number;
          accepted: number;
          completed: number;
          earnedNet: number;
        };
      } = {};
      reqs.forEach((r: any) => {
        const sid = String(r.babysitter_id || "");
        if (!sid) return;
        if (!sitterStatsMap[sid]) {
          sitterStatsMap[sid] = {
            active: 0,
            accepted: 0,
            completed: 0,
            earnedNet: 0,
          };
        }
        if (r.status === "pending" || r.status === "accepted") {
          sitterStatsMap[sid].active += 1;
          if (r.status === "accepted") sitterStatsMap[sid].accepted += 1;
        } else if (r.status === "completed") {
          sitterStatsMap[sid].completed += 1;
          sitterStatsMap[sid].earnedNet += getRequestFinancials(
            r,
            latestRate,
          ).payout;
        }
      });

      const allSitterIds = Array.from(
        new Set([
          ...Object.keys(sitterProfileMap),
          ...Object.keys(sitterMasterMap),
        ]),
      );

      const directory = allSitterIds
        .map((id) => {
          const evaluated = evaluateBabysitterReadiness(
            sitterProfileMap[id],
            sitterMasterMap[id],
          );
          const stats = sitterStatsMap[id] || {
            active: 0,
            accepted: 0,
            completed: 0,
            earnedNet: 0,
          };
          return {
            ...evaluated,
            avatarSignedUrl: evaluated.avatarPath
              ? signedUrlsBatch[evaluated.avatarPath] || null
              : null,
            activeJobsCount: stats.active,
            acceptedJobsCount: stats.accepted,
            completedJobsCount: stats.completed,
            earnedNet: stats.earnedNet,
          };
        })
        .sort((a, b) => {
          const rank = (s: any) => {
            if (s.verificationStatus === "pending_review") return 1;
            if (s.needsRecheck) return 2;
            if (s.verificationStatus === "changes_requested") return 3;
            if (s.verificationStatus === "approved" && s.isActive) return 4;
            if (s.verificationStatus === "approved" && !s.isActive) return 5;
            if (s.verificationStatus === "incomplete") return 6;
            return 7;
          };
          const diff = rank(a) - rank(b);
          if (diff !== 0) return diff;
          if (a.completedJobsCount !== b.completedJobsCount) {
            return b.completedJobsCount - a.completedJobsCount;
          }
          return a.displayName.localeCompare(b.displayName, "es");
        });

      setBabysittersDirectory(directory);

      if (reqs.length === 0) {
        trackedRequestIdsRef.current = [];
        setRequests([]);
        setMsgCountsMap({});
        setUnreadCountsMap({});
        return;
      }

      const reqIds = reqs.map((r: any) => String(r.id)).filter(Boolean);
      trackedRequestIdsRef.current = reqIds;

      const parentIds = Array.from(
        new Set(reqs.map((r: any) => r.parent_id).filter(Boolean)),
      );

      let parentsMap: { [key: string]: any } = {};
      let nameMap: { [key: string]: string } = {};
      const counts: { [key: string]: number } = {};
      const unreadCounts: { [key: string]: number } = {};

      if (reqIds.length > 0) {
        let adminUid = adminUserIdRef.current;
        if (!adminUid) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          adminUid = user?.id || null;
          adminUserIdRef.current = adminUid;
          if (adminUid) setAdminUserId(adminUid);
        }

        const [msgRes, receiptsRes] = await Promise.all([
          supabase
            .from("messages")
            .select("request_id, content, created_at")
            .not("request_id", "is", null)
            .in("request_id", reqIds),
          adminUid
            ? supabase
                .from("chat_read_receipts")
                .select("request_id, last_read_at")
                .in("request_id", reqIds)
                .eq("user_id", adminUid)
                .eq("reader_role", "admin")
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const adminReadMap: { [key: string]: number } = {};
        receiptsRes.data?.forEach((r: any) => {
          const ts = new Date(r.last_read_at).getTime();
          if (!isNaN(ts)) adminReadMap[String(r.request_id)] = ts;
        });

        msgRes.data?.forEach((m: any) => {
          if (!m.request_id) return;
          const rId = String(m.request_id);
          counts[rId] = (counts[rId] || 0) + 1;

          const isSupport = Boolean(m.content?.startsWith("[Soporte"));
          if (!isSupport) {
            const msgTs = new Date(m.created_at).getTime();
            const lastReadTs = adminReadMap[rId] || 0;
            if (msgTs > lastReadTs) {
              unreadCounts[rId] = (unreadCounts[rId] || 0) + 1;
            }
          }
        });
      }

      if (parentIds.length > 0) {
        const [parentsRes, masterParentsRes] = await Promise.all([
          supabase.from("parent_profiles").select("*").in("id", parentIds),
          supabase.from("profiles").select("id, full_name").in("id", parentIds),
        ]);
        parentsRes.data?.forEach((p: any) => (parentsMap[p.id] = p));
        masterParentsRes.data?.forEach((mp: any) => {
          if (mp.full_name) nameMap[mp.id] = mp.full_name;
        });
      }

      const combined = reqs.map((r: any) => ({
        ...r,
        parent: {
          ...(parentsMap[r.parent_id] || {}),
          parent_name: nameMap[r.parent_id] || "Familia",
        },
        babysitter: sitterProfileMap[String(r.babysitter_id)] || {},
      }));

      setMsgCountsMap(counts);
      setUnreadCountsMap(unreadCounts);
      setRequests(combined);
    } catch (error: any) {
      console.error("Error al cargar datos del admin:", error.message);
      showAlert("Error", "No se pudieron cargar los datos de operaciones.");
    } finally {
      setLoading(false);
    }
  };

  // LIQUIDACIÓN AUDITABLE CON COMPROBANTE OBLIGATORIO Y NOTIFICACIÓN (#17 FASE 1)
  const executeMarkPaidOut = async (req: any, cleanReference: string) => {
    setUpdatingId(req.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from("job_requests")
        .update({
          payment_status: "paid_out",
          payout_reference: cleanReference,
          paid_out_at: nowIso,
        })
        .eq("id", req.id);

      if (error) throw error;

      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                payment_status: "paid_out",
                payout_reference: cleanReference,
                paid_out_at: nowIso,
              }
            : item,
        ),
      );
      setPayoutReferenceMap((prev) => {
        const next = { ...prev };
        delete next[String(req.id)];
        return next;
      });

      const { payout } = getRequestFinancials(req, activeCommissionRate);
      if (req.babysitter_id) {
        await supabase.from("notifications").insert([
          {
            user_id: req.babysitter_id,
            title: "💰 ¡Transferencia realizada!",
            message: `Transferimos ${formatCLP(payout)} por tu turno del ${req.job_date || "servicio"}. Comprobante: ${cleanReference}.`,
          },
        ]);
      }

      showAlert(
        "Transferencia registrada",
        `Pago liquidado con comprobante "${cleanReference}" y notificado a la niñera.`,
      );
    } catch (error: any) {
      showAlert("Error al registrar liquidación", error.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleMarkPaidOut = (req: any) => {
    const cleanRef = String(payoutReferenceMap[String(req.id)] || "").trim();
    if (cleanRef.length < 3) {
      showAlert(
        "Comprobante obligatorio",
        "Ingresa el número de comprobante o referencia de la transferencia (mínimo 3 caracteres) antes de marcar como transferido.",
      );
      return;
    }

    const sitterName =
      [req.babysitter?.first_name, req.babysitter?.last_name]
        .filter(Boolean)
        .join(" ") || "la niñera";
    const { payout } = getRequestFinancials(req, activeCommissionRate);

    confirmAction(
      "Confirmar Liquidación Transferida",
      `¿Confirmas que ya transferiste ${formatCLP(payout)} a ${sitterName} con el comprobante "${cleanRef}"? Se notificará automáticamente en su panel.`,
      () => executeMarkPaidOut(req, cleanRef),
      "Sí, marcar transferido",
      false,
    );
  };

  const executeForceCompletion = async (req: any) => {
    setUpdatingId(req.id);
    try {
      const isPilot =
        normalizePaymentMode(req.payment_mode) === "pilot_free" ||
        req.payment_status === "not_required";
      const nextPaymentStatus = isPilot ? "not_required" : "ready_for_payout";

      const { data: updatedRow, error } = await supabase
        .from("job_requests")
        .update({
          status: "completed",
          payment_status: nextPaymentStatus,
          completed_by_role: "admin",
        })
        .eq("id", req.id)
        .select("completed_at, completed_by_role, payment_status")
        .maybeSingle();

      if (error) throw error;

      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: "completed",
                payment_status: updatedRow?.payment_status || nextPaymentStatus,
                completed_at:
                  updatedRow?.completed_at || new Date().toISOString(),
                completed_by_role: updatedRow?.completed_by_role || "admin",
              }
            : item,
        ),
      );

      const { payout } = getRequestFinancials(req, activeCommissionRate);
      await notifyParticipants(
        req,
        {
          title: "✅ Servicio Cerrado por Soporte",
          message: isPilot
            ? `Tu turno del ${req.job_date || ""} fue cerrado. ¡Ya puedes calificar en tu historial!`
            : `Tu turno del ${req.job_date || ""} fue cerrado y el pago pasó a liquidación. ¡Ya puedes calificar en tu historial!`,
        },
        {
          title: isPilot
            ? "✅ Turno Cerrado por Soporte"
            : "💰 Turno Cerrado — Pago en Proceso",
          message: isPilot
            ? `Soporte cerró el turno del ${req.job_date || ""} (Piloto Directo 0%).`
            : `Soporte cerró el turno del ${req.job_date || ""}. Tu pago líquido de ${formatCLP(payout)} pasó a Liquidaciones Pendientes.`,
        },
      );

      showAlert(
        "Servicio cerrado",
        isPilot
          ? "El turno Piloto Directo quedó marcado como completado."
          : "Se marcó como completado y el monto pasó a Liquidaciones Pendientes (Payouts).",
      );
    } catch (error: any) {
      showAlert("Error", error.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleForceCompletion = (req: any) => {
    const parentName = req.parent?.parent_name || "Familia";
    const sitterName = req.babysitter?.first_name || "Niñera";
    const isPilot =
      normalizePaymentMode(req.payment_mode) === "pilot_free" ||
      req.payment_status === "not_required";
    const { payout } = getRequestFinancials(req, activeCommissionRate);

    confirmAction(
      isPilot
        ? "Cerrar turno (Piloto Directo)"
        : "Cerrar turno y pasar a Payout",
      isPilot
        ? `¿Confirmas marcar como completado el turno Piloto Directo del ${req.job_date || ""} (${parentName} ↔ ${sitterName})?`
        : `¿Confirmas marcar como completado el turno del ${req.job_date || ""} (${parentName} ↔ ${sitterName}) y liberar ${formatCLP(payout)} a Liquidaciones Pendientes?`,
      () => executeForceCompletion(req),
      isPilot ? "Cerrar turno" : "Pasar a Payout",
      false,
    );
  };

  const executeRefundEscrow = async (req: any) => {
    setUpdatingId(req.id);
    try {
      const { error } = await supabase
        .from("job_requests")
        .update({ status: "rejected", payment_status: "refunded" })
        .eq("id", req.id);

      if (error) throw error;

      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: "rejected",
                payment_status: "refunded",
              }
            : item,
        ),
      );

      const { total } = getRequestFinancials(req, activeCommissionRate);
      await notifyParticipants(
        req,
        {
          title: "↩️ Reserva Cancelada y Reembolsada",
          message: `Soporte MiBabysitter canceló el turno del ${req.job_date || ""} y registró el reembolso de ${formatCLP(total)}.`,
        },
        {
          title: "↩️ Turno Cancelado por Soporte",
          message: `Soporte MiBabysitter canceló el turno del ${req.job_date || ""} y liberó el reembolso a la familia.`,
        },
      );

      showAlert(
        "Reembolso registrado",
        "La reserva fue cancelada y marcada como reembolsada.",
      );
    } catch (error: any) {
      showAlert("Error al reembolsar", error.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRefundEscrow = (req: any) => {
    const parentName = req.parent?.parent_name || "Familia";
    const sitterName = req.babysitter?.first_name || "Niñera";
    const { total } = getRequestFinancials(req, activeCommissionRate);

    confirmAction(
      "Cancelar y reembolsar Pago Protegido",
      `¿Seguro que deseas cancelar el turno del ${req.job_date || ""} (${parentName} ↔ ${sitterName}) y marcar ${formatCLP(total)} como reembolsado? Esta acción notificará a ambas partes.`,
      () => executeRefundEscrow(req),
      "Sí, reembolsar",
      true,
    );
  };

  const openWhatsApp = (phone: string, message: string) => {
    const cleanPhone = String(phone || "").replace(/[^0-9]/g, "");
    if (!cleanPhone) {
      showAlert("Sin teléfono", "Este usuario no tiene un número registrado.");
      return;
    }
    const msg = encodeURIComponent(message);
    Linking.openURL(
      "https://api.whatsapp.com/send?phone=" + cleanPhone + "&text=" + msg,
    );
  };

  const handleNudgeByEmail = async (req: any) => {
    setUpdatingId(req.id);
    try {
      const sitterId = req.babysitter_id;
      const { error } = await supabase.functions.invoke(
        "send-email-notification",
        {
          body: {
            recipientId: sitterId,
            type: "nudge_pending",
            requestId: req.id,
            jobDate: req.job_date,
            jobTime: req.job_time,
          },
        },
      );

      if (error) throw error;

      setEmailStatusMap((prev) => ({
        ...prev,
        [req.id]: "Recordatorio enviado",
      }));
      showAlert(
        "Correo enviado",
        "Se ha enviado un recordatorio por correo a la niñera.",
      );
    } catch (err: any) {
      console.error(err);
      setEmailStatusMap((prev) => ({
        ...prev,
        [req.id]: "Recordatorio registrado",
      }));
      showAlert("Aviso", "Notificación interna registrada para la niñera.");
    } finally {
      setUpdatingId(null);
    }
  };

  const findMatchingInboundEvent = (req: any) => {
    const fin = getRequestFinancials(req, activeCommissionRate);
    return (
      inboundBankEvents.find(
        (ev) =>
          String(ev.matched_request_id || "") === String(req.id) ||
          Number(ev.amount_clp) === fin.payableAmount,
      ) || null
    );
  };

  const renderActionButtons = (req: any, alertType: string) => {
    const hasSitterPhone = Boolean(
      req.babysitter?.phone &&
      String(req.babysitter.phone).replace(/\D/g, "").length >= 8,
    );
    const hasParentPhone = Boolean(
      req.parent?.phone &&
      String(req.parent.phone).replace(/\D/g, "").length >= 8,
    );
    const emailStatus = emailStatusMap[req.id];

    switch (alertType) {
      case "confirm_manual_transfer": {
        const matchedEvent = findMatchingInboundEvent(req);
        return (
          <View style={{ gap: 8 }}>
            <TouchableOpacity
              style={BUTTON_STYLES.primary}
              onPress={() => handleConfirmManualPayment(req, matchedEvent)}
              disabled={updatingId === req.id}
              activeOpacity={0.85}
            >
              {updatingId === req.id ? (
                <ActivityIndicator color={COLORS.textInverse} size="small" />
              ) : (
                <View style={styles.btnContentRow}>
                  <ShieldCheck
                    size={16}
                    color={COLORS.textInverse}
                    strokeWidth={2}
                  />
                  <Text style={BUTTON_STYLES.primaryText}>
                    Confirmar abono recibido
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={BUTTON_STYLES.secondary}
              onPress={() => setActiveTab("finance")}
              activeOpacity={0.8}
            >
              <Text style={BUTTON_STYLES.secondaryText}>
                Revisar en Tesorería
              </Text>
            </TouchableOpacity>
          </View>
        );
      }

      case "nudge_parent_pay": {
        const fin = getRequestFinancials(req, activeCommissionRate);
        return (
          <View style={{ gap: 8 }}>
            <TouchableOpacity
              style={BUTTON_STYLES.primary}
              onPress={() =>
                handleConfirmManualPayment(req, findMatchingInboundEvent(req))
              }
              disabled={updatingId === req.id}
              activeOpacity={0.85}
            >
              {updatingId === req.id ? (
                <ActivityIndicator color={COLORS.textInverse} size="small" />
              ) : (
                <View style={styles.btnContentRow}>
                  <ShieldCheck
                    size={15}
                    color={COLORS.textInverse}
                    strokeWidth={2}
                  />
                  <Text style={BUTTON_STYLES.primaryText}>
                    Confirmar abono ({formatCLPCompact(fin.payableAmount)})
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            {hasParentPhone ? (
              <TouchableOpacity
                style={BUTTON_STYLES.secondary}
                onPress={() =>
                  openWhatsApp(
                    req.parent.phone,
                    `¡Hola! Te escribimos de MiBabysitter.cl. Tu servicio agendado para el ${req.job_date} a las ${req.job_time} con ${req.babysitter.first_name} ha sido aceptado, pero vemos que tu Pago Protegido de ${formatCLP(fin.payableAmount)} aún está pendiente.`,
                  )
                }
                activeOpacity={0.85}
              >
                <View style={styles.btnContentRow}>
                  <Phone size={15} color={COLORS.brandIndigo} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.secondaryText}>
                    WhatsApp a la familia
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={styles.actionBtnDisabled}>
                <AlertTriangle
                  size={14}
                  color={COLORS.textMuted}
                  strokeWidth={2}
                />
                <Text style={styles.actionBtnTextDisabled}>
                  Sin teléfono de familia
                </Text>
              </View>
            )}
          </View>
        );
      }

      case "check_in":
        return (
          <View style={styles.twoColRow}>
            {hasSitterPhone ? (
              <TouchableOpacity
                style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                onPress={() =>
                  openWhatsApp(
                    req.babysitter.phone,
                    `¡Hola ${req.babysitter.first_name}! Desde MiBabysitter.cl vemos que tu servicio inicia pronto a las ${req.job_time}. ¿Vas en camino?`,
                  )
                }
                activeOpacity={0.8}
              >
                <View style={styles.btnContentRow}>
                  <Phone size={14} color={COLORS.brandSage} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.secondaryText}>
                    WhatsApp Niñera
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={[styles.actionBtnDisabled, { flex: 1 }]}>
                <Text style={styles.actionBtnTextDisabled}>Sin Niñera</Text>
              </View>
            )}

            {hasParentPhone ? (
              <TouchableOpacity
                style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                onPress={() =>
                  openWhatsApp(
                    req.parent.phone,
                    `¡Hola ${req.parent.parent_name}! ¿Llegó bien ${req.babysitter.first_name}? Cualquier novedad nos comentas.`,
                  )
                }
                activeOpacity={0.8}
              >
                <View style={styles.btnContentRow}>
                  <Phone size={14} color={COLORS.brandIndigo} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.secondaryText}>
                    WhatsApp Familia
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={[styles.actionBtnDisabled, { flex: 1 }]}>
                <Text style={styles.actionBtnTextDisabled}>Sin Familia</Text>
              </View>
            )}
          </View>
        );

      case "nudge_babysitter_accept":
        return (
          <View style={{ gap: 8 }}>
            {hasSitterPhone ? (
              <TouchableOpacity
                style={BUTTON_STYLES.primary}
                onPress={() =>
                  openWhatsApp(
                    req.babysitter.phone,
                    `¡Hola ${req.babysitter.first_name}! Tienes una solicitud de cuidado pendiente en MiBabysitter.cl para el ${req.job_date}. ¿Podrás tomarla?`,
                  )
                }
                activeOpacity={0.85}
              >
                <View style={styles.btnContentRow}>
                  <Phone size={15} color={COLORS.textInverse} strokeWidth={2} />
                  <Text style={BUTTON_STYLES.primaryText}>
                    WhatsApp a niñera
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={styles.actionBtnDisabled}>
                <AlertTriangle
                  size={14}
                  color={COLORS.textMuted}
                  strokeWidth={2}
                />
                <Text style={styles.actionBtnTextDisabled}>
                  Sin WhatsApp de niñera
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={BUTTON_STYLES.secondary}
              onPress={() => handleNudgeByEmail(req)}
              disabled={updatingId === req.id}
              activeOpacity={0.8}
            >
              {updatingId === req.id ? (
                <ActivityIndicator color={COLORS.brandIndigo} size="small" />
              ) : (
                <View style={styles.btnContentRow}>
                  <Mail
                    size={15}
                    color={
                      emailStatus ? COLORS.statusSuccess : COLORS.brandIndigo
                    }
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      BUTTON_STYLES.secondaryText,
                      emailStatus && { color: COLORS.statusSuccess },
                    ]}
                  >
                    {emailStatus || "Apurar por correo (Resend)"}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        );

      case "force_completion": {
        const isPilot =
          normalizePaymentMode(req.payment_mode) === "pilot_free" ||
          req.payment_status === "not_required";
        return (
          <TouchableOpacity
            style={BUTTON_STYLES.primary}
            onPress={() => handleForceCompletion(req)}
            disabled={updatingId === req.id}
            activeOpacity={0.85}
          >
            {updatingId === req.id ? (
              <ActivityIndicator color={COLORS.textInverse} />
            ) : (
              <View style={styles.btnContentRow}>
                <CheckCircle2
                  size={16}
                  color={COLORS.textInverse}
                  strokeWidth={2}
                />
                <Text style={BUTTON_STYLES.primaryText}>
                  {isPilot
                    ? "Forzar cierre (Piloto 0%)"
                    : "Forzar cierre y pasar a Payout"}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        );
      }

      default:
        return null;
    }
  };

  const activeRateLabels = getCommissionLabels(activeCommissionRate);
  const activePaymentModeMeta = getPaymentModeMeta(paymentMode);

  const activeRequests = requests.filter(
    (r) => r.status === "pending" || r.status === "accepted",
  );
  const alertCards = activeRequests
    .map((req) => {
      const alert = evaluateJobAlert(req);
      return alert ? { req, alert } : null;
    })
    .filter(Boolean) as { req: any; alert: any }[];

  const sortedAlertCards = alertCards.sort((a, b) => {
    const priority = { critical: 1, warning: 2, ok: 3 };
    return (
      (priority[a.alert.type as keyof typeof priority] || 99) -
      (priority[b.alert.type as keyof typeof priority] || 99)
    );
  });

  const completedRequests = requests.filter((r) => r.status === "completed");
  const pendingPayoutRequests = completedRequests.filter(
    (r) => r.payment_status === "ready_for_payout",
  );
  const paidOutRequests = completedRequests.filter(
    (r) => r.payment_status === "paid_out",
  );

  // MÉTRICAS DE OFERTA Y SCREENING (#30 FASES 1–2 + #34 SOPORTE)
  const scopedSitters = hideAdminTestAccounts
    ? babysittersDirectory.filter((s) => !s.isAdminAccount)
    : babysittersDirectory;

  const pendingReviewSitters = scopedSitters.filter(
    (s) => s.verificationStatus === "pending_review",
  );
  const approvedActiveSitters = scopedSitters.filter(
    (s) => s.verificationStatus === "approved" && s.isActive,
  );
  const approvedAllSitters = scopedSitters.filter(
    (s) => s.verificationStatus === "approved",
  );
  const incompleteOrChangesSitters = scopedSitters.filter(
    (s) =>
      s.verificationStatus === "incomplete" ||
      s.verificationStatus === "changes_requested",
  );
  const needsRecheckSitters = scopedSitters.filter((s) => s.needsRecheck);
  const sittersWithUnreadSupport = scopedSitters.filter(
    (s) => (supportSummaryMap[s.id]?.unread_count || 0) > 0,
  );
  const totalSupportUnreadMessages = sittersWithUnreadSupport.reduce(
    (sum, s) => sum + (supportSummaryMap[s.id]?.unread_count || 0),
    0,
  );
  const totalSittersActionBadge =
    pendingReviewSitters.length + totalSupportUnreadMessages;

  const adminTestAccountsCount = babysittersDirectory.filter(
    (s) => s.isAdminAccount,
  ).length;

  const zoneCoverage = COVERAGE_ZONES.map((zone) => {
    const count = approvedActiveSitters.filter((s) =>
      s.zones.some((z: string) =>
        normalizeText(z).includes(normalizeText(zone)),
      ),
    ).length;
    return { zone, count };
  });

  const shiftCoverage = COVERAGE_SHIFTS.map((shift) => {
    const count = approvedActiveSitters.filter((s) =>
      s.shifts.some((sh: string) => normalizeText(sh) === normalizeText(shift)),
    ).length;
    return { shift, count };
  });

  const weekendCoverage = ["Sábado", "Domingo"].map((day) => {
    const count = approvedActiveSitters.filter((s) =>
      s.days.some((d: string) => normalizeText(d) === normalizeText(day)),
    ).length;
    return { day: day.slice(0, 3), count };
  });

  const filteredSitters = scopedSitters
    .filter((s) => {
      if (
        sitterStatusFilter === "pending_review" &&
        s.verificationStatus !== "pending_review"
      ) {
        return false;
      }
      if (
        sitterStatusFilter === "approved" &&
        s.verificationStatus !== "approved"
      ) {
        return false;
      }
      if (
        sitterStatusFilter === "incomplete" &&
        s.verificationStatus !== "incomplete" &&
        s.verificationStatus !== "changes_requested"
      ) {
        return false;
      }
      if (sitterStatusFilter === "needs_recheck" && !s.needsRecheck) {
        return false;
      }
      if (
        sitterStatusFilter === "unread_support" &&
        (supportSummaryMap[s.id]?.unread_count || 0) === 0
      ) {
        return false;
      }
      if (sitterZoneFilter !== "Todas") {
        const matchesZone = s.zones.some((z: string) =>
          normalizeText(z).includes(normalizeText(sitterZoneFilter)),
        );
        if (!matchesZone) return false;
      }
      if (sitterSearchQuery.trim()) {
        const q = normalizeText(sitterSearchQuery.trim());
        const haystack = normalizeText(
          `${s.displayName} ${s.phone} ${s.zones.join(" ")} ${s.shifts.join(" ")}`,
        );
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aUnread = supportSummaryMap[a.id]?.unread_count || 0;
      const bUnread = supportSummaryMap[b.id]?.unread_count || 0;
      if (aUnread !== bUnread) return bUnread - aUnread;
      return 0;
    });

  // CONTABILIDAD LIMPIA (#27 + #40 + #17 FASE 2A — EXCLUYE pilot_free DE CAJA REAL)
  const unpaidAcceptedRequests = requests
    .filter(
      (r) =>
        r.status === "accepted" &&
        r.payment_status === "unpaid" &&
        normalizePaymentMode(r.payment_mode) !== "pilot_free",
    )
    .sort((a, b) => {
      const aMarked = a.parent_marked_paid_at ? 0 : 1;
      const bMarked = b.parent_marked_paid_at ? 0 : 1;
      if (aMarked !== bMarked) return aMarked - bMarked;
      return (
        new Date(b.created_at || 0).getTime() -
        new Date(a.created_at || 0).getTime()
      );
    });

  const reportedTransfersCount = unpaidAcceptedRequests.filter((r) =>
    Boolean(r.parent_marked_paid_at),
  ).length;

  const unpaidAcceptedTotal = unpaidAcceptedRequests.reduce(
    (sum, r) =>
      sum + getRequestFinancials(r, activeCommissionRate).payableAmount,
    0,
  );

  const escrowItems = requests
    .filter((r) => r.status === "accepted" && r.payment_status === "held")
    .map((req) => ({
      req,
      escrowState: evaluateEscrowState(req),
      financials: getRequestFinancials(req, activeCommissionRate),
    }))
    .sort((a, b) => {
      if (a.escrowState.priority !== b.escrowState.priority) {
        return a.escrowState.priority - b.escrowState.priority;
      }
      return a.escrowState.sortTime - b.escrowState.sortTime;
    });

  const escrowTotal = escrowItems.reduce(
    (sum, item) => sum + item.financials.total,
    0,
  );
  const escrowBabysitterTotal = escrowItems.reduce(
    (sum, item) => sum + item.financials.payout,
    0,
  );
  const escrowPlatformTotal = escrowItems.reduce(
    (sum, item) => sum + item.financials.fee,
    0,
  );
  const escrowNeedsCloseCount = escrowItems.filter(
    (item) => item.escrowState.priority === 1,
  ).length;

  const revenue = completedRequests.reduce(
    (sum, r) => sum + getRequestFinancials(r, activeCommissionRate).fee,
    0,
  );
  const pendingPayouts = pendingPayoutRequests.reduce(
    (sum, r) => sum + getRequestFinancials(r, activeCommissionRate).payout,
    0,
  );

  const financeBadgeCount =
    reportedTransfersCount + pendingPayoutRequests.length;

  const siiSendersCount = siiMonthlySummary?.distinct_senders || 0;
  const siiLimit = siiMonthlySummary?.sii_monthly_limit || 50;
  const siiPct = Math.min(100, Math.round((siiSendersCount / siiLimit) * 100));
  const siiToneColor =
    siiSendersCount >= 45
      ? COLORS.statusDanger
      : siiSendersCount >= 35
        ? COLORS.statusWarn
        : COLORS.statusSuccess;

  const conciergeTemplates = activeChatReq
    ? getConciergeTemplates(activeChatReq)
    : [];

  return (
    <View style={styles.mainWrapper}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.container}
        stickyHeaderIndices={[1]}
        keyboardShouldPersistTaps="handled"
      >
        {/* CABECERA EDITORIAL TORRE DE CONTROL */}
        <View style={styles.headerContainer}>
          <BrandLogo
            variant="horizontal"
            size={28}
            subtitle="Torre de Control"
          />

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.refreshBtn}
              onPress={fetchAdminData}
              disabled={loading}
              activeOpacity={0.8}
            >
              <RefreshCw size={15} color={COLORS.brandIndigo} strokeWidth={2} />
              <Text style={styles.refreshBtnText}>
                {loading ? "Cargando" : "Actualizar"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconActionButton}
              onPress={() => router.replace("/login" as any)}
              accessibilityLabel="Cambiar de panel"
              activeOpacity={0.8}
            >
              <ArrowLeft size={18} color={COLORS.brandIndigo} strokeWidth={2} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconActionButton}
              onPress={handleSignOut}
              disabled={signingOut}
              accessibilityLabel="Cerrar sesión"
              activeOpacity={0.8}
            >
              {signingOut ? (
                <ActivityIndicator size="small" color={COLORS.statusDanger} />
              ) : (
                <LogOut size={17} color={COLORS.statusDanger} strokeWidth={2} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* TABS PEGAJOSAS */}
        <View style={styles.stickyTabsWrapper}>
          <View style={styles.tabContainer}>
            <TouchableOpacity
              style={[styles.tab, activeTab === "alerts" && styles.activeTab]}
              onPress={() => setActiveTab("alerts")}
              activeOpacity={0.85}
            >
              <View style={styles.tabLabelRow}>
                <Flame
                  size={14}
                  color={
                    activeTab === "alerts"
                      ? COLORS.brandIndigo
                      : COLORS.textSecondary
                  }
                  strokeWidth={2}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabText,
                    activeTab === "alerts" && styles.activeTabText,
                  ]}
                >
                  Alertas ({sortedAlertCards.length})
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.tab,
                activeTab === "babysitters" && styles.activeTab,
              ]}
              onPress={() => setActiveTab("babysitters")}
              activeOpacity={0.85}
            >
              <View style={styles.tabLabelRow}>
                <Users
                  size={14}
                  color={
                    activeTab === "babysitters"
                      ? COLORS.brandIndigo
                      : COLORS.textSecondary
                  }
                  strokeWidth={2}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabText,
                    activeTab === "babysitters" && styles.activeTabText,
                  ]}
                >
                  Niñeras ({approvedActiveSitters.length}/{scopedSitters.length}
                  )
                </Text>
                {totalSittersActionBadge > 0 && (
                  <View style={styles.tabUnreadDot}>
                    <Text style={styles.tabUnreadDotText}>
                      {totalSittersActionBadge}
                    </Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tab, activeTab === "finance" && styles.activeTab]}
              onPress={() => setActiveTab("finance")}
              activeOpacity={0.85}
            >
              <View style={styles.tabLabelRow}>
                <Wallet
                  size={14}
                  color={
                    activeTab === "finance"
                      ? COLORS.brandIndigo
                      : COLORS.textSecondary
                  }
                  strokeWidth={2}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabText,
                    activeTab === "finance" && styles.activeTabText,
                  ]}
                >
                  Tesorería
                </Text>
                {financeBadgeCount > 0 && (
                  <View style={styles.tabUnreadDot}>
                    <Text style={styles.tabUnreadDotText}>
                      {financeBadgeCount}
                    </Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator
            size="large"
            color={COLORS.brandIndigo}
            style={{ marginVertical: 36, alignSelf: "center" }}
          />
        ) : (
          <View style={styles.contentArea}>
            {/* PESTAÑA 1: ALERTAS */}
            {activeTab === "alerts" && (
              <View style={styles.listContainer}>
                <WebPushSettingsCard
                  title="Alertas push · Torre de Control"
                  subtitle="Activa avisos instantáneos en este navegador para abonos Tenpo, postulaciones y alertas operativas (piloto interno Super Admin)."
                />

                {sortedAlertCards.length === 0 ? (
                  <View style={styles.emptyState}>
                    <CheckCircle2
                      size={28}
                      color={COLORS.brandSage}
                      strokeWidth={1.9}
                    />
                    <Text style={styles.emptyTitle}>
                      Bandeja operativa limpia
                    </Text>
                    <Text style={styles.emptySub}>
                      No hay turnos con alertas pendientes en este momento.
                    </Text>
                  </View>
                ) : null}

                {sortedAlertCards.map(({ req, alert }) => {
                  const parentName = req.parent?.parent_name || "Familia";
                  const sitterName = req.babysitter?.first_name || "Niñera";
                  const msgCount = msgCountsMap[String(req.id)] || 0;
                  const unreadCount = unreadCountsMap[String(req.id)] || 0;
                  const reqIsOvernight = isOvernightTimeRange(req.job_time);

                  return (
                    <View
                      key={req.id}
                      style={[
                        styles.alertCard,
                        { borderLeftColor: alert.accent },
                      ]}
                    >
                      <View style={styles.cardHeader}>
                        <View style={styles.alertBadgeGroup}>
                          <View
                            style={[
                              styles.statusPill,
                              {
                                backgroundColor: alert.badgeBg,
                                borderColor: alert.badgeBorder,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                { color: alert.badgeText },
                              ]}
                            >
                              {alert.badge}
                            </Text>
                          </View>
                          {reqIsOvernight && (
                            <View style={styles.overnightPill}>
                              <Moon
                                size={11}
                                color={COLORS.brandIndigo}
                                strokeWidth={2}
                              />
                              <Text style={styles.overnightPillText}>
                                Trasnoche (+1d)
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.alertShiftTime}>
                          {req.job_date} · {req.job_time}
                        </Text>
                      </View>

                      <Text style={styles.alertMessage}>{alert.message}</Text>

                      <View style={styles.participantsMiniBox}>
                        <Text style={styles.participantLine}>
                          <Text style={styles.boldText}>Niñera: </Text>
                          {sitterName}
                        </Text>
                        <Text style={styles.participantLine}>
                          <Text style={styles.boldText}>Familia: </Text>
                          {parentName} ({req.parent?.address || "Sin dirección"}
                          )
                        </Text>
                      </View>

                      <View style={{ marginTop: 6, gap: 8 }}>
                        {renderActionButtons(req, alert.actionType)}

                        <TouchableOpacity
                          style={BUTTON_STYLES.secondary}
                          onPress={() => handleOpenAdminChat(req)}
                          activeOpacity={0.8}
                        >
                          <View style={styles.chatBtnContentRow}>
                            <MessageCircle
                              size={15}
                              color={COLORS.brandIndigo}
                              strokeWidth={2}
                            />
                            <Text style={BUTTON_STYLES.secondaryText}>
                              Chat operativo ({msgCount}{" "}
                              {msgCount === 1 ? "msg" : "msgs"})
                            </Text>
                            {unreadCount > 0 && (
                              <View style={styles.adminUnreadPill}>
                                <Text style={styles.adminUnreadPillText}>
                                  {unreadCount}{" "}
                                  {unreadCount === 1 ? "nuevo" : "nuevos"}
                                </Text>
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
            {/* PESTAÑA 2: OFERTA, SCREENING MANUAL Y DIRECTORIO DE NIÑERAS (#30 FASES 1–2 + #34 + #36) */}
            {activeTab === "babysitters" && (
              <View style={styles.listContainer}>
                {/* KPIs DE SCREENING Y OFERTA */}
                <View style={styles.supplyKpiRow}>
                  <TouchableOpacity
                    style={[
                      styles.supplyKpiCard,
                      styles.supplyKpiPendingReview,
                      sitterStatusFilter === "pending_review" &&
                        styles.supplyKpiSelected,
                    ]}
                    onPress={() =>
                      setSitterStatusFilter((prev) =>
                        prev === "pending_review" ? "all" : "pending_review",
                      )
                    }
                    activeOpacity={0.82}
                  >
                    <Text style={styles.supplyKpiLabel}>Por aprobar</Text>
                    <Text
                      style={[
                        styles.supplyKpiValue,
                        { color: COLORS.brandIndigo },
                      ]}
                    >
                      {pendingReviewSitters.length}
                    </Text>
                    <Text style={styles.supplyKpiMicro}>Cola screening</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.supplyKpiCard,
                      styles.supplyKpiOperational,
                      sitterStatusFilter === "approved" &&
                        styles.supplyKpiSelected,
                    ]}
                    onPress={() =>
                      setSitterStatusFilter((prev) =>
                        prev === "approved" ? "all" : "approved",
                      )
                    }
                    activeOpacity={0.82}
                  >
                    <Text style={styles.supplyKpiLabel}>Verificadas</Text>
                    <Text
                      style={[
                        styles.supplyKpiValue,
                        { color: COLORS.statusSuccess },
                      ]}
                    >
                      {approvedActiveSitters.length}
                    </Text>
                    <Text style={styles.supplyKpiMicro}>
                      Activas ({approvedAllSitters.length} tot.)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.supplyKpiCard,
                      styles.supplyKpiIncomplete,
                      sitterStatusFilter === "incomplete" &&
                        styles.supplyKpiSelected,
                    ]}
                    onPress={() =>
                      setSitterStatusFilter((prev) =>
                        prev === "incomplete" ? "all" : "incomplete",
                      )
                    }
                    activeOpacity={0.82}
                  >
                    <Text style={styles.supplyKpiLabel}>Incompletas</Text>
                    <Text
                      style={[
                        styles.supplyKpiValue,
                        { color: COLORS.brandPeachDark },
                      ]}
                    >
                      {incompleteOrChangesSitters.length}
                    </Text>
                    <Text style={styles.supplyKpiMicro}>Faltan ajustes</Text>
                  </TouchableOpacity>
                </View>

                {/* TOGGLE PARA EXCLUIR CUENTAS ADMIN / TEST */}
                {adminTestAccountsCount > 0 && (
                  <TouchableOpacity
                    style={[
                      styles.testFilterBar,
                      hideAdminTestAccounts && styles.testFilterBarActive,
                    ]}
                    onPress={() => setHideAdminTestAccounts((prev) => !prev)}
                    activeOpacity={0.82}
                  >
                    <Text
                      style={[
                        styles.testFilterText,
                        hideAdminTestAccounts && styles.testFilterTextActive,
                      ]}
                    >
                      {hideAdminTestAccounts
                        ? `Ocultando ${adminTestAccountsCount} cuentas Admin/Test (solo oferta real)`
                        : `Incluyendo ${adminTestAccountsCount} cuentas Admin/Test · Toca para ver solo oferta real`}
                    </Text>
                  </TouchableOpacity>
                )}

                {/* MAPA DE COBERTURA POR COMUNA Y HORARIO (SOLO VERIFICADAS ACTIVAS) */}
                <View style={styles.coverageCard}>
                  <View style={styles.inlineHeaderRow}>
                    <MapPin
                      size={14}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                    <Text style={styles.coverageTitle}>
                      Cobertura verificada activa por comuna
                    </Text>
                  </View>
                  <View style={styles.coverageChipsRow}>
                    <TouchableOpacity
                      style={[
                        styles.coverageChip,
                        sitterZoneFilter === "Todas" &&
                          styles.coverageChipActive,
                      ]}
                      onPress={() => setSitterZoneFilter("Todas")}
                    >
                      <Text
                        style={[
                          styles.coverageChipText,
                          sitterZoneFilter === "Todas" &&
                            styles.coverageChipTextActive,
                        ]}
                      >
                        Todas ({approvedActiveSitters.length})
                      </Text>
                    </TouchableOpacity>

                    {zoneCoverage.map(({ zone, count }) => {
                      const isSelected = sitterZoneFilter === zone;
                      return (
                        <TouchableOpacity
                          key={zone}
                          style={[
                            styles.coverageChip,
                            count === 0 && styles.coverageChipEmpty,
                            isSelected && styles.coverageChipActive,
                          ]}
                          onPress={() =>
                            setSitterZoneFilter((prev) =>
                              prev === zone ? "Todas" : zone,
                            )
                          }
                        >
                          <Text
                            style={[
                              styles.coverageChipText,
                              count === 0 && styles.coverageChipTextEmpty,
                              isSelected && styles.coverageChipTextActive,
                            ]}
                          >
                            {zone} ({count})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={[styles.inlineHeaderRow, { marginTop: 12 }]}>
                    <Clock
                      size={14}
                      color={COLORS.brandIndigo}
                      strokeWidth={2}
                    />
                    <Text style={styles.coverageTitle}>
                      Bloques y fines de semana (verificadas activas)
                    </Text>
                  </View>
                  <View style={styles.coverageChipsRow}>
                    {shiftCoverage.map(({ shift, count }) => {
                      const isTrasnoche = shift === "Trasnoche";
                      return (
                        <View
                          key={shift}
                          style={[
                            styles.shiftPill,
                            isTrasnoche && count > 0 && styles.shiftPillNight,
                            count === 0 && styles.coverageChipEmpty,
                          ]}
                        >
                          <Text
                            style={[
                              styles.shiftPillText,
                              isTrasnoche &&
                                count > 0 &&
                                styles.shiftPillTextNight,
                              count === 0 && styles.coverageChipTextEmpty,
                            ]}
                          >
                            {shift}: {count}
                          </Text>
                        </View>
                      );
                    })}
                    {weekendCoverage.map(({ day, count }) => (
                      <View
                        key={day}
                        style={[
                          styles.shiftPill,
                          count === 0 && styles.coverageChipEmpty,
                        ]}
                      >
                        <Text
                          style={[
                            styles.shiftPillText,
                            count === 0 && styles.coverageChipTextEmpty,
                          ]}
                        >
                          {day}: {count}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* BUSCADOR Y FILTROS DE DIRECTORIO */}
                <View style={styles.directoryFiltersBox}>
                  <View style={styles.searchWrapper}>
                    <Search
                      size={16}
                      color={COLORS.textMuted}
                      strokeWidth={2}
                    />
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Buscar por nombre, teléfono, comuna o bloque..."
                      placeholderTextColor={COLORS.textMuted}
                      value={sitterSearchQuery}
                      onChangeText={setSitterSearchQuery}
                    />
                  </View>

                  <View style={styles.filterPillsRow}>
                    {(
                      [
                        {
                          key: "all",
                          label: `Todas (${scopedSitters.length})`,
                          highlight: false,
                        },
                        {
                          key: "pending_review",
                          label: `Por aprobar (${pendingReviewSitters.length})`,
                          highlight: pendingReviewSitters.length > 0,
                        },
                        {
                          key: "needs_recheck",
                          label: `Re-chequear (${needsRecheckSitters.length})`,
                          highlight: needsRecheckSitters.length > 0,
                        },
                        {
                          key: "approved",
                          label: `Verificadas (${approvedAllSitters.length})`,
                          highlight: false,
                        },
                        {
                          key: "incomplete",
                          label: `Incompletas (${incompleteOrChangesSitters.length})`,
                          highlight: false,
                        },
                        {
                          key: "unread_support",
                          label: `Sin leer (${sittersWithUnreadSupport.length})`,
                          highlight: sittersWithUnreadSupport.length > 0,
                        },
                      ] as const
                    ).map((opt) => {
                      const active = sitterStatusFilter === opt.key;
                      const highlightAlert = opt.highlight && !active;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          style={[
                            styles.filterPill,
                            highlightAlert && styles.filterPillAlert,
                            active && styles.filterPillActive,
                          ]}
                          onPress={() => setSitterStatusFilter(opt.key)}
                        >
                          <Text
                            style={[
                              styles.filterPillText,
                              highlightAlert && styles.filterPillTextAlert,
                              active && styles.filterPillTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* LISTADO DE NIÑERAS */}
                {filteredSitters.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyTitle}>
                      Sin coincidencias en el directorio
                    </Text>
                    <Text style={styles.emptySub}>
                      Prueba ajustando los filtros o limpiando la búsqueda.
                    </Text>
                  </View>
                ) : (
                  filteredSitters.map((sitter) => {
                    const rescueMessage = `¡Hola ${sitter.displayFirstName}! Te escribimos desde MiBabysitter.cl 😊 Vimos que ya creaste tu cuenta, pero aún te falta completar: ${sitter.missingFields.join(", ")} en tu perfil para pasar a revisión. ¿Te ayudamos a dejarlo listo?`;
                    const checkMessage = `¡Hola ${sitter.displayFirstName}! Te escribimos desde Soporte MiBabysitter.cl 😊 Queríamos saludarte y confirmar si tus comunas y horarios en la app siguen al día para recibir solicitudes.`;
                    const supportInfo = supportSummaryMap[sitter.id];
                    const supportUnread = supportInfo?.unread_count || 0;
                    const bankAcc = payoutAccountsMap[sitter.id];
                    const screeningRec = screeningRecordsMap[sitter.id] || null;
                    const statusBadge = getVerificationStatusBadge(
                      sitter.verificationStatus,
                      sitter.isActive,
                    );
                    const checksDone = screeningRec
                      ? [
                          screeningRec.identity_checked,
                          screeningRec.inhabilidades_checked,
                          screeningRec.interview_done,
                          screeningRec.profile_quality_ok,
                        ].filter(Boolean).length
                      : 0;
                    const inhabLabel = formatVerificationMonthYear(
                      screeningRec?.inhabilidades_checked_at,
                    );
                    const hasPhoto = Boolean(sitter.avatarPath);
                    const signedAvatarUrl = sitter.avatarPath
                      ? avatarSignedUrlsMap[sitter.avatarPath] ||
                        sitter.avatarSignedUrl ||
                        null
                      : null;

                    return (
                      <View
                        key={sitter.id}
                        style={[
                          styles.sitterCard,
                          { borderLeftColor: statusBadge.accent },
                        ]}
                      >
                        <View style={styles.sitterHeaderRow}>
                          <View style={styles.sitterAvatarCol}>
                            <SitterAvatar
                              avatarPath={sitter.avatarPath}
                              signedUrl={signedAvatarUrl}
                              unlocked={true}
                              firstName={
                                sitter.firstName || sitter.displayFirstName
                              }
                              lastName={sitter.lastName}
                              size={42}
                              showExpandable={hasPhoto}
                              isVerified={
                                sitter.verificationStatus === "approved"
                              }
                              viewerNote="Vista interna de Operaciones. Valida que aparezca solo la niñera, con buena luz y sin niños."
                            />
                          </View>

                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <View style={styles.sitterNameRow}>
                              <Text style={styles.sitterName}>
                                {sitter.displayName}
                              </Text>
                              {sitter.isAdminAccount && (
                                <View style={styles.adminTagPill}>
                                  <Text style={styles.adminTagText}>
                                    Test / Admin
                                  </Text>
                                </View>
                              )}
                              {sitter.needsRecheck && (
                                <View style={styles.recheckMiniPill}>
                                  <Text style={styles.recheckMiniText}>
                                    Re-chequear
                                  </Text>
                                </View>
                              )}
                              <View
                                style={[
                                  styles.photoMiniPill,
                                  hasPhoto
                                    ? styles.photoMiniPillOk
                                    : styles.photoMiniPillMissing,
                                ]}
                              >
                                <Camera
                                  size={10}
                                  color={
                                    hasPhoto
                                      ? COLORS.statusSuccess
                                      : COLORS.brandPeachDark
                                  }
                                  strokeWidth={2.2}
                                />
                                <Text
                                  style={[
                                    styles.photoMiniText,
                                    hasPhoto
                                      ? styles.photoMiniTextOk
                                      : styles.photoMiniTextMissing,
                                  ]}
                                >
                                  {hasPhoto ? "Foto OK" : "Falta foto"}
                                </Text>
                              </View>
                            </View>
                            <View style={styles.sitterMetaRow}>
                              <Text style={styles.sitterSubMeta}>
                                {sitter.hourlyRate >= 10000
                                  ? `${formatCLPCompact(sitter.hourlyRate)}/hr`
                                  : "Sin tarifa"}
                              </Text>
                              <Text style={styles.sitterMetaDot}>·</Text>
                              <Star
                                size={12}
                                color={COLORS.statusWarn}
                                fill={COLORS.statusWarn}
                                strokeWidth={2}
                              />
                              <Text style={styles.sitterSubMeta}>
                                {sitter.rating
                                  ? `${sitter.rating.toFixed(1)} (${sitter.reviewsCount})`
                                  : "Nuevo"}
                              </Text>
                              <Text style={styles.sitterMetaDot}>·</Text>
                              <Text style={styles.sitterSubMeta}>
                                {sitter.completedJobsCount}{" "}
                                {sitter.completedJobsCount === 1
                                  ? "turno"
                                  : "turnos"}
                                {sitter.activeJobsCount > 0
                                  ? ` (${sitter.activeJobsCount} act.)`
                                  : ""}
                              </Text>
                            </View>
                          </View>

                          <View
                            style={[
                              styles.statusPill,
                              {
                                backgroundColor: statusBadge.bg,
                                borderColor: statusBadge.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                { color: statusBadge.text },
                              ]}
                            >
                              {statusBadge.label}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.sitterDetailsBox}>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>Screening: </Text>
                            <Text
                              style={{
                                fontFamily: FONTS.semiBold,
                                color:
                                  checksDone === 4
                                    ? COLORS.statusSuccess
                                    : COLORS.brandIndigo,
                              }}
                            >
                              {checksDone}/4 controles
                              {inhabLabel ? ` · Inhab. ${inhabLabel}` : ""}
                            </Text>
                          </Text>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>Comunas: </Text>
                            {sitter.zones.length > 0
                              ? sitter.zones.join(", ")
                              : "No definidas"}
                          </Text>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>Días: </Text>
                            {sitter.days.length > 0
                              ? sitter.days
                                  .map((d: string) => d.slice(0, 3))
                                  .join(", ")
                              : "Sin días"}
                          </Text>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>Horarios: </Text>
                            {sitter.shifts.length > 0
                              ? sitter.shifts.join(" · ")
                              : "Sin bloques"}
                          </Text>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>WhatsApp: </Text>
                            {sitter.phone || "No registrado"}
                            {sitter.updatedAt
                              ? ` · Act.: ${formatShortDate(sitter.updatedAt)}`
                              : ""}
                          </Text>
                          <Text style={styles.sitterDetailLine}>
                            <Text style={styles.boldText}>Cuenta pagos: </Text>
                            <Text
                              style={{
                                fontFamily: FONTS.semiBold,
                                color: bankAcc
                                  ? COLORS.statusSuccess
                                  : COLORS.brandPeachDark,
                              }}
                            >
                              {bankAcc
                                ? `${bankAcc.bank_name} · ${bankAcc.account_type} (${maskAccountNumber(bankAcc.account_number)})`
                                : "Sin cuenta registrada (JIT)"}
                            </Text>
                          </Text>
                        </View>

                        {sitter.reviewFeedback &&
                          sitter.verificationStatus === "changes_requested" && (
                            <View style={styles.missingFieldsBox}>
                              <Text style={styles.missingFieldsTitle}>
                                Ajuste pendiente solicitado:
                              </Text>
                              <Text style={styles.feedbackQuoteText}>
                                “{sitter.reviewFeedback}”
                              </Text>
                            </View>
                          )}

                        {sitter.missingFields.length > 0 && (
                          <View style={styles.missingFieldsBox}>
                            <Text style={styles.missingFieldsTitle}>
                              Campos faltantes del perfil:
                            </Text>
                            <View style={styles.missingChipsRow}>
                              {sitter.missingFields.map((field: string) => (
                                <View key={field} style={styles.missingChip}>
                                  <Text style={styles.missingChipText}>
                                    {field}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        )}

                        {supportInfo?.last_message_preview ? (
                          <TouchableOpacity
                            style={[
                              styles.supportPreviewBox,
                              supportUnread > 0 &&
                                styles.supportPreviewBoxUnread,
                            ]}
                            onPress={() => handleOpenDirectSupportChat(sitter)}
                          >
                            <View style={styles.supportPreviewHeaderRow}>
                              <View style={styles.inlineHeaderRow}>
                                <ShieldCheck
                                  size={12}
                                  color={COLORS.brandPeachDark}
                                  strokeWidth={2}
                                />
                                <Text style={styles.supportPreviewSender}>
                                  {supportInfo.last_sender_role === "admin"
                                    ? "Último envío de Soporte"
                                    : "Última respuesta de la niñera"}
                                </Text>
                              </View>
                              {supportInfo.last_message_at ? (
                                <Text style={styles.supportPreviewTime}>
                                  {formatShortDate(supportInfo.last_message_at)}{" "}
                                  {formatMsgTime(supportInfo.last_message_at)}
                                </Text>
                              ) : null}
                            </View>
                            <Text
                              style={styles.supportPreviewText}
                              numberOfLines={2}
                            >
                              {supportInfo.last_message_preview}
                            </Text>
                          </TouchableOpacity>
                        ) : null}

                        <View style={styles.sitterActionsWrap}>
                          {/* 1 CTA PRIMARIO: SCREENING / APROBACIÓN */}
                          <TouchableOpacity
                            style={BUTTON_STYLES.primary}
                            onPress={() =>
                              setScreeningModalSitter({
                                ...sitter,
                                avatarSignedUrl: signedAvatarUrl,
                              })
                            }
                            activeOpacity={0.85}
                          >
                            <View style={styles.btnContentRow}>
                              <ClipboardCheck
                                size={15}
                                color={COLORS.textInverse}
                                strokeWidth={2}
                              />
                              <Text style={BUTTON_STYLES.primaryText}>
                                {sitter.verificationStatus === "pending_review"
                                  ? "Revisar y aprobar"
                                  : sitter.needsRecheck
                                    ? "Revisar cambios"
                                    : "Screening y estado"}
                              </Text>
                            </View>
                          </TouchableOpacity>

                          <View style={styles.twoColRow}>
                            <TouchableOpacity
                              style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                              onPress={() =>
                                handleOpenDirectSupportChat(sitter)
                              }
                              activeOpacity={0.8}
                            >
                              <View style={styles.chatBtnContentRow}>
                                <MessageCircle
                                  size={14}
                                  color={COLORS.brandIndigo}
                                  strokeWidth={2}
                                />
                                <Text style={BUTTON_STYLES.secondaryText}>
                                  Soporte
                                </Text>
                                {supportUnread > 0 && (
                                  <View style={styles.adminUnreadPill}>
                                    <Text style={styles.adminUnreadPillText}>
                                      {supportUnread}
                                    </Text>
                                  </View>
                                )}
                              </View>
                            </TouchableOpacity>

                            {sitter.hasValidPhone ? (
                              <TouchableOpacity
                                style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                                onPress={() =>
                                  openWhatsApp(
                                    sitter.phone,
                                    sitter.isProfileComplete
                                      ? checkMessage
                                      : rescueMessage,
                                  )
                                }
                                activeOpacity={0.8}
                              >
                                <View style={styles.btnContentRow}>
                                  <Phone
                                    size={14}
                                    color={COLORS.brandSage}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.secondaryText}>
                                    WhatsApp
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            ) : (
                              <View
                                style={[styles.actionBtnDisabled, { flex: 1 }]}
                              >
                                <Text style={styles.actionBtnTextDisabled}>
                                  Sin WhatsApp
                                </Text>
                              </View>
                            )}
                          </View>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* PESTAÑA 3: TESORERÍA (#17 FASE 1 + 2A + #40 + #41) */}
            {activeTab === "finance" && (
              <View style={styles.listContainer}>
                <View style={styles.financeGrid}>
                  <View style={styles.financeBox}>
                    <Text style={styles.financeLabel}>Por cobrar</Text>
                    <Text style={styles.financeValue}>
                      {formatCLPCompact(unpaidAcceptedTotal)}
                    </Text>
                    <Text style={styles.financeMicroNote}>
                      {unpaidAcceptedRequests.length}{" "}
                      {unpaidAcceptedRequests.length === 1
                        ? "reserva sin abono"
                        : "reservas sin abono"}
                      {reportedTransfersCount > 0
                        ? ` (${reportedTransfersCount} avisadas)`
                        : ""}
                    </Text>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => setShowEscrowDetail((prev) => !prev)}
                    style={[
                      styles.financeBox,
                      styles.escrowKpiBox,
                      showEscrowDetail && styles.escrowKpiBoxExpanded,
                    ]}
                  >
                    <View style={styles.escrowKpiHeaderRow}>
                      <Text style={styles.financeLabel}>Pago Protegido</Text>
                      <View style={styles.escrowToggleRow}>
                        <Text style={styles.escrowToggleHint}>
                          {showEscrowDetail ? "Ocultar" : "Detalle"}
                        </Text>
                        {showEscrowDetail ? (
                          <ChevronUp
                            size={13}
                            color={COLORS.brandPeachDark}
                            strokeWidth={2.2}
                          />
                        ) : (
                          <ChevronDown
                            size={13}
                            color={COLORS.brandPeachDark}
                            strokeWidth={2.2}
                          />
                        )}
                      </View>
                    </View>
                    <Text
                      style={[
                        styles.financeValue,
                        { color: COLORS.brandPeachDark },
                      ]}
                    >
                      {formatCLPCompact(escrowTotal)}
                    </Text>
                    <Text style={styles.escrowCountNote}>
                      {escrowItems.length}{" "}
                      {escrowItems.length === 1
                        ? "turno resguardado"
                        : "turnos resguardados"}
                      {escrowNeedsCloseCount > 0
                        ? ` (${escrowNeedsCloseCount} por cerrar)`
                        : ""}
                    </Text>
                    {escrowTotal > 0 && (
                      <Text style={styles.escrowSplitNote}>
                        Niñeras: {formatCLPCompact(escrowBabysitterTotal)} ·
                        App: {formatCLPCompact(escrowPlatformTotal)}
                      </Text>
                    )}
                  </TouchableOpacity>

                  <View
                    style={[
                      styles.financeBox,
                      {
                        backgroundColor: COLORS.brandIndigoSoft,
                        borderColor: COLORS.brandIndigoBorder,
                      },
                    ]}
                  >
                    <Text style={styles.financeLabel}>Por pagar (niñeras)</Text>
                    <Text
                      style={[
                        styles.financeValue,
                        { color: COLORS.brandIndigo },
                      ]}
                    >
                      {formatCLPCompact(pendingPayouts)}
                    </Text>
                    <Text style={styles.financeMicroNote}>
                      {pendingPayoutRequests.length}{" "}
                      {pendingPayoutRequests.length === 1
                        ? "liquidación pendiente"
                        : "liquidaciones pendientes"}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.financeBox,
                      {
                        backgroundColor: COLORS.brandSageSoft,
                        borderColor: COLORS.brandSageBorder,
                      },
                    ]}
                  >
                    <Text style={styles.financeLabel}>Ganancia histórica</Text>
                    <Text
                      style={[
                        styles.financeValue,
                        { color: COLORS.statusSuccess },
                      ]}
                    >
                      {formatCLPCompact(revenue)}
                    </Text>
                    <Text style={styles.financeMicroNote}>
                      Comisión bruta acumulada ({completedRequests.length}{" "}
                      {completedRequests.length === 1 ? "turno" : "turnos"})
                    </Text>
                  </View>
                </View>

                {/* MOTOR DE 3 MODOS DE PAGO (#17 FASE 2A) */}
                <View style={styles.paymentModeCard}>
                  <View style={styles.commissionConfigHeader}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.inlineHeaderRow}>
                        <ShieldCheck
                          size={15}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.commissionConfigTitle}>
                          Modo de pago: {activePaymentModeMeta.shortLabel}
                        </Text>
                      </View>
                      <Text style={styles.commissionConfigSub}>
                        {activePaymentModeMeta.description}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.paymentModesRow}>
                    {(
                      [
                        {
                          key: "manual_escrow_tenpo",
                          label: "Tenpo · Pago Protegido",
                        },
                        { key: "pilot_free", label: "Piloto Directo (0%)" },
                        { key: "flow_sandbox", label: "Flow Sandbox" },
                      ] as const
                    ).map((opt) => {
                      const isActive = paymentMode === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          style={[
                            styles.paymentModeChip,
                            isActive && styles.paymentModeChipActive,
                          ]}
                          onPress={() => handleSelectPaymentMode(opt.key)}
                          disabled={savingPaymentMode}
                          activeOpacity={0.82}
                        >
                          <Text
                            style={[
                              styles.paymentModeChipText,
                              isActive && styles.paymentModeChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {paymentMode === "manual_escrow_tenpo" && (
                    <View style={styles.tenpoSubOptionsBox}>
                      <TouchableOpacity
                        style={styles.autoConfirmToggleRow}
                        onPress={handleToggleTenpoAutoConfirm}
                        disabled={savingPaymentMode}
                        activeOpacity={0.82}
                      >
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.autoConfirmTitle}>
                            Conciliación de correos Tenpo:{" "}
                            <Text style={{ color: COLORS.brandIndigo }}>
                              {tenpoAutoConfirm
                                ? "Automática estricta"
                                : "Semi-automática (1-clic)"}
                            </Text>
                          </Text>
                          <Text style={styles.autoConfirmSub}>
                            {tenpoAutoConfirm
                              ? "Confirma sola si el correo Tenpo pasa validación y coincide 1-a-1 con un monto único."
                              : "Registra el abono recibido y espera tu confirmación 1-clic aquí abajo."}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.miniSwitchPill,
                            tenpoAutoConfirm && styles.miniSwitchPillOn,
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniSwitchText,
                              tenpoAutoConfirm && styles.miniSwitchTextOn,
                            ]}
                          >
                            {tenpoAutoConfirm ? "AUTO" : "1-CLIC"}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      {/* MONITOR LEY 21.713 SII */}
                      <View style={styles.siiMonitorBox}>
                        <View style={styles.siiMonitorTopRow}>
                          <Text style={styles.siiMonitorTitle}>
                            Monitor SII Ley 21.713 (este mes)
                          </Text>
                          <Text
                            style={[
                              styles.siiMonitorCount,
                              { color: siiToneColor },
                            ]}
                          >
                            {siiSendersCount} / {siiLimit} remitentes
                          </Text>
                        </View>
                        <View style={styles.siiProgressTrack}>
                          <View
                            style={[
                              styles.siiProgressFill,
                              {
                                width: `${siiPct}%` as any,
                                backgroundColor: siiToneColor,
                              },
                            ]}
                          />
                        </View>
                        <Text style={styles.siiMonitorSub}>
                          {siiMonthlySummary?.total_transfers || 0}{" "}
                          transferencias Tenpo confirmadas (
                          {formatCLPCompact(
                            siiMonthlySummary?.total_amount_clp || 0,
                          )}
                          ) · Límite cuenta personal: 50 distintos/mes antes de
                          migrar a SpA.
                        </Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* CUENTA RECAUDADORA TENPO (ADMIN-ONLY) */}
                <View style={styles.commissionConfigCard}>
                  <View style={styles.commissionConfigHeader}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={styles.inlineHeaderRow}>
                        <Landmark
                          size={14}
                          color={
                            collectionAccount.is_configured
                              ? COLORS.statusSuccess
                              : COLORS.brandPeachDark
                          }
                          strokeWidth={2}
                        />
                        <Text style={styles.commissionConfigTitle}>
                          Cuenta recaudadora (Tenpo)
                        </Text>
                        <View
                          style={[
                            styles.collectionStatusPill,
                            collectionAccount.is_configured
                              ? styles.collectionStatusOk
                              : styles.collectionStatusPending,
                          ]}
                        >
                          <Text
                            style={[
                              styles.collectionStatusText,
                              collectionAccount.is_configured
                                ? { color: COLORS.statusSuccess }
                                : { color: COLORS.brandPeachDark },
                            ]}
                          >
                            {collectionAccount.is_configured
                              ? "Configurada"
                              : "Falta configurar"}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.commissionConfigSub}>
                        {collectionAccount.is_configured
                          ? `${collectionAccount.account_holder_name} · ${collectionAccount.bank_name} (${maskAccountNumber(collectionAccount.account_number)})`
                          : "Ingresa tu cuenta Tenpo para que las familias puedan transferir su Pago Protegido."}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.commissionEditToggleBtn}
                      onPress={() => setShowCollectionEditor((prev) => !prev)}
                    >
                      <Text style={styles.commissionEditToggleText}>
                        {showCollectionEditor ? "Cerrar" : "Editar"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {showCollectionEditor && (
                    <View style={styles.commissionEditorBody}>
                      <Text style={styles.miniFieldLabel}>Titular *</Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="Ej: Álvaro Arriagada Canales"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.account_holder_name}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            account_holder_name: txt,
                          }))
                        }
                      />

                      <Text style={styles.miniFieldLabel}>RUT Titular *</Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="12.345.678-9"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.rut}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            rut: txt,
                          }))
                        }
                      />

                      <Text style={styles.miniFieldLabel}>
                        Banco / Entidad *
                      </Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="Tenpo Prepago"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.bank_name}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            bank_name: txt,
                          }))
                        }
                      />

                      <Text style={styles.miniFieldLabel}>
                        Tipo de cuenta *
                      </Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="Cuenta Vista / Prepago"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.account_type}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            account_type: txt,
                          }))
                        }
                      />

                      <Text style={styles.miniFieldLabel}>
                        Número de cuenta *
                      </Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="Ej: 111122223333"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.account_number}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            account_number: txt,
                          }))
                        }
                        keyboardType="number-pad"
                      />

                      <Text style={styles.miniFieldLabel}>
                        Correo para comprobante
                      </Text>
                      <TextInput
                        style={styles.collectionInput}
                        placeholder="pagos@mibabysitter.cl"
                        placeholderTextColor={COLORS.textMuted}
                        value={collectionAccount.notification_email}
                        onChangeText={(txt) =>
                          setCollectionAccount((prev) => ({
                            ...prev,
                            notification_email: txt,
                          }))
                        }
                        autoCapitalize="none"
                        keyboardType="email-address"
                      />

                      <TouchableOpacity
                        style={BUTTON_STYLES.primary}
                        onPress={handleSaveCollectionAccount}
                        disabled={savingCollectionAccount}
                        activeOpacity={0.85}
                      >
                        {savingCollectionAccount ? (
                          <ActivityIndicator
                            color={COLORS.textInverse}
                            size="small"
                          />
                        ) : (
                          <Text style={BUTTON_STYLES.primaryText}>
                            Guardar cuenta recaudadora
                          </Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* CONFIGURACIÓN DE COMISIÓN VIGENTE (#40 — app_settings) */}
                <View style={styles.commissionConfigCard}>
                  <View style={styles.commissionConfigHeader}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={styles.inlineHeaderRow}>
                        <SlidersHorizontal
                          size={14}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.commissionConfigTitle}>
                          Comisión base: {activeRateLabels.feeLabel}
                          {activeRateLabels.commissionRate > 0
                            ? " IVA incl."
                            : ""}
                        </Text>
                      </View>
                      <Text style={styles.commissionConfigSub}>
                        {paymentMode === "pilot_free"
                          ? "En pausa por modo Piloto Directo (0% aplicado a nuevas reservas)."
                          : `Reparto nuevas reservas: Niñera ${activeRateLabels.payoutLabel} · App ${activeRateLabels.feeLabel} (no altera histórico).`}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.commissionEditToggleBtn}
                      onPress={() => {
                        setCommissionRateInput(
                          formatRateInputValue(activeCommissionRate),
                        );
                        setShowCommissionEditor((prev) => !prev);
                      }}
                    >
                      <Text style={styles.commissionEditToggleText}>
                        {showCommissionEditor ? "Cerrar" : "Editar"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {showCommissionEditor && (
                    <View style={styles.commissionEditorBody}>
                      <View style={styles.commissionPresetsRow}>
                        {[
                          { label: "15,5% (Objetivo)", val: "15,5" },
                          { label: "0% (Piloto)", val: "0" },
                          { label: "30% (Anterior)", val: "30" },
                        ].map((preset) => (
                          <TouchableOpacity
                            key={preset.val}
                            style={[
                              styles.commissionPresetChip,
                              commissionRateInput.trim() === preset.val &&
                                styles.commissionPresetChipActive,
                            ]}
                            onPress={() => setCommissionRateInput(preset.val)}
                          >
                            <Text
                              style={[
                                styles.commissionPresetChipText,
                                commissionRateInput.trim() === preset.val &&
                                  styles.commissionPresetChipTextActive,
                              ]}
                            >
                              {preset.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>

                      <View style={styles.commissionInputRow}>
                        <TextInput
                          style={styles.commissionInput}
                          value={commissionRateInput}
                          onChangeText={setCommissionRateInput}
                          placeholder="15,5"
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="decimal-pad"
                        />
                        <Text style={styles.commissionPercentSuffix}>%</Text>
                        <TouchableOpacity
                          style={styles.commissionSaveBtn}
                          onPress={handleSaveCommissionRate}
                          disabled={savingCommissionRate}
                          activeOpacity={0.85}
                        >
                          {savingCommissionRate ? (
                            <ActivityIndicator
                              color={COLORS.textInverse}
                              size="small"
                            />
                          ) : (
                            <Text style={styles.commissionSaveBtnText}>
                              Guardar tasa
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>

                {/* BANDEJA: TRANSFERENCIAS POR CONFIRMAR (#17 FASE 2A) */}
                {unpaidAcceptedRequests.length > 0 && (
                  <View style={styles.pendingTransfersSection}>
                    <View style={styles.escrowSectionHeader}>
                      <View style={styles.inlineHeaderRow}>
                        <Landmark
                          size={15}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.pendingTransfersTitle}>
                          Transferencias por confirmar (
                          {unpaidAcceptedRequests.length})
                        </Text>
                      </View>
                    </View>

                    {unpaidAcceptedRequests.map((req) => {
                      const fin = getRequestFinancials(
                        req,
                        activeCommissionRate,
                      );
                      const parentName = req.parent?.parent_name || "Familia";
                      const sitterName =
                        [req.babysitter?.first_name, req.babysitter?.last_name]
                          .filter(Boolean)
                          .join(" ") || "Niñera";
                      const hasMarkedPaid = Boolean(req.parent_marked_paid_at);
                      const matchedEvent = findMatchingInboundEvent(req);
                      const isBusy = updatingId === req.id;

                      return (
                        <View
                          key={req.id}
                          style={[
                            styles.pendingTransferCard,
                            hasMarkedPaid && styles.pendingTransferCardMarked,
                          ]}
                        >
                          <View style={styles.escrowCardTopRow}>
                            <View style={styles.alertBadgeGroup}>
                              <View
                                style={[
                                  styles.escrowStatePill,
                                  {
                                    backgroundColor: hasMarkedPaid
                                      ? COLORS.brandIndigoSoft
                                      : COLORS.brandPeachSoft,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.escrowStatePillText,
                                    {
                                      color: hasMarkedPaid
                                        ? COLORS.brandIndigo
                                        : COLORS.brandPeachDark,
                                    },
                                  ]}
                                >
                                  {hasMarkedPaid
                                    ? "Familia avisó: Ya transferí"
                                    : "Esperando transferencia"}
                                </Text>
                              </View>
                              {matchedEvent && (
                                <View style={styles.bankMatchPill}>
                                  <CheckCircle2
                                    size={11}
                                    color={COLORS.statusSuccess}
                                    strokeWidth={2.2}
                                  />
                                  <Text style={styles.bankMatchPillText}>
                                    Abono Tenpo detectado
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.escrowShiftText}>
                              {req.job_date || "Sin fecha"} ·{" "}
                              {req.job_time || ""}
                            </Text>
                          </View>

                          <Text style={styles.escrowActorsText}>
                            <Text style={styles.boldText}>{parentName}</Text> ↔{" "}
                            <Text style={styles.boldText}>{sitterName}</Text>
                          </Text>

                          <View style={styles.expectedAmountRow}>
                            <Text style={styles.expectedAmountLabel}>
                              Monto único esperado:
                            </Text>
                            <Text style={styles.expectedAmountValue}>
                              {formatCLP(fin.payableAmount)}
                            </Text>
                          </View>

                          {fin.transferDiscountClp > 0 && (
                            <Text style={styles.transferMicroNote}>
                              Total turno {formatCLP(fin.total)} · ajuste único
                              -${fin.transferDiscountClp} CLP (absorbido por
                              plataforma; niñera recibe {formatCLP(fin.payout)}
                              ).
                            </Text>
                          )}

                          {req.payment_expires_at && (
                            <Text style={styles.transferMicroNote}>
                              Vence SLA:{" "}
                              {formatChileDateTime(req.payment_expires_at)} (CL)
                            </Text>
                          )}

                          {req.parent_marked_paid_at && (
                            <Text style={styles.transferMarkedNote}>
                              Reportado el{" "}
                              {formatChileDateTime(req.parent_marked_paid_at)}
                              {req.parent_payment_note
                                ? ` · Nota: “${req.parent_payment_note}”`
                                : ""}
                            </Text>
                          )}

                          {matchedEvent && (
                            <View style={styles.matchedEventBox}>
                              <Text style={styles.matchedEventText}>
                                Correo Tenpo:{" "}
                                {formatCLP(matchedEvent.amount_clp)} de{" "}
                                <Text style={styles.boldText}>
                                  {matchedEvent.sender_name || "Remitente"}
                                </Text>
                                {matchedEvent.sender_rut
                                  ? ` (${matchedEvent.sender_rut})`
                                  : ""}
                                {matchedEvent.bank_reference
                                  ? ` · Cód.: ${matchedEvent.bank_reference}`
                                  : ""}
                              </Text>
                            </View>
                          )}

                          <TextInput
                            style={styles.manualRefInput}
                            placeholder="Código Tenpo / referencia (opcional)"
                            placeholderTextColor={COLORS.textMuted}
                            value={
                              manualConfirmRefMap[String(req.id)] ??
                              (matchedEvent?.bank_reference
                                ? `TENPO-${matchedEvent.bank_reference}`
                                : "")
                            }
                            onChangeText={(txt) =>
                              setManualConfirmRefMap((prev) => ({
                                ...prev,
                                [String(req.id)]: txt,
                              }))
                            }
                          />

                          <View style={styles.escrowActionsWrap}>
                            <TouchableOpacity
                              style={BUTTON_STYLES.primary}
                              onPress={() =>
                                handleConfirmManualPayment(req, matchedEvent)
                              }
                              disabled={isBusy}
                              activeOpacity={0.85}
                            >
                              {isBusy ? (
                                <ActivityIndicator
                                  color={COLORS.textInverse}
                                  size="small"
                                />
                              ) : (
                                <View style={styles.btnContentRow}>
                                  <ShieldCheck
                                    size={15}
                                    color={COLORS.textInverse}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.primaryText}>
                                    Confirmar abono recibido
                                  </Text>
                                </View>
                              )}
                            </TouchableOpacity>

                            <View style={styles.twoColRow}>
                              <TouchableOpacity
                                style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                                onPress={() => handleOpenAdminChat(req)}
                                disabled={isBusy}
                              >
                                <View style={styles.btnContentRow}>
                                  <MessageCircle
                                    size={14}
                                    color={COLORS.brandIndigo}
                                    strokeWidth={2}
                                  />
                                  <Text style={BUTTON_STYLES.secondaryText}>
                                    Chat
                                  </Text>
                                </View>
                              </TouchableOpacity>
                              {Boolean(req.parent?.phone) && (
                                <TouchableOpacity
                                  style={[BUTTON_STYLES.secondary, { flex: 1 }]}
                                  onPress={() =>
                                    openWhatsApp(
                                      req.parent.phone,
                                      `¡Hola ${parentName}! Desde MiBabysitter.cl te recordamos completar tu transferencia de ${formatCLP(fin.payableAmount)} para activar el Pago Protegido de tu turno del ${req.job_date || ""}.`,
                                    )
                                  }
                                  disabled={isBusy}
                                >
                                  <View style={styles.btnContentRow}>
                                    <Phone
                                      size={14}
                                      color={COLORS.brandSage}
                                      strokeWidth={2}
                                    />
                                    <Text style={BUTTON_STYLES.secondaryText}>
                                      WhatsApp
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* EVENTOS BANCARIOS ENTRANTES SIN CONCILIAR (TENPO) */}
                {inboundBankEvents.length > 0 && (
                  <View style={styles.inboundEventsSection}>
                    <Text style={styles.inboundEventsTitle}>
                      Abonos Tenpo recibidos sin conciliar (
                      {inboundBankEvents.length})
                    </Text>
                    {inboundBankEvents.map((ev) => (
                      <View key={ev.id} style={styles.inboundEventCard}>
                        <View style={styles.payoutHeaderRow}>
                          <Text style={styles.inboundEventAmount}>
                            {formatCLP(Number(ev.amount_clp) || 0)}
                          </Text>
                          <TouchableOpacity
                            onPress={() => handleIgnoreInboundEvent(ev.id)}
                          >
                            <Text style={styles.ignoreEventLink}>
                              Descartar
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <Text style={styles.paidOutHistoryMeta}>
                          De: {ev.sender_name || "Desconocido"}
                          {ev.sender_rut ? ` (${ev.sender_rut})` : ""}
                          {ev.bank_reference
                            ? ` · Cód.: ${ev.bank_reference}`
                            : ""}
                        </Text>
                        <Text style={styles.paidOutHistoryMeta}>
                          Estado: {ev.match_confidence} ·{" "}
                          {formatChileDateTime(ev.event_at || ev.created_at)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {showEscrowDetail && (
                  <View style={styles.escrowSectionContainer}>
                    <View style={styles.escrowSectionHeader}>
                      <View style={styles.inlineHeaderRow}>
                        <ShieldCheck
                          size={15}
                          color={COLORS.brandPeachDark}
                          strokeWidth={2}
                        />
                        <Text style={styles.escrowSectionTitle}>
                          Pagos Protegidos activos ({escrowItems.length})
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setShowEscrowDetail(false)}
                      >
                        <Text style={styles.escrowCloseLink}>Ocultar</Text>
                      </TouchableOpacity>
                    </View>

                    {escrowItems.length > 0 && (
                      <View style={styles.escrowSummaryBar}>
                        <Text style={styles.escrowSummaryText}>
                          Pasivo niñeras:{" "}
                          <Text
                            style={{
                              fontFamily: FONTS.bold,
                              color: COLORS.brandIndigo,
                            }}
                          >
                            {formatCLP(escrowBabysitterTotal)}
                          </Text>
                        </Text>
                        <Text style={styles.escrowSummaryText}>
                          Comisión proyectada:{" "}
                          <Text
                            style={{
                              fontFamily: FONTS.bold,
                              color: COLORS.statusSuccess,
                            }}
                          >
                            {formatCLP(escrowPlatformTotal)}
                          </Text>
                        </Text>
                      </View>
                    )}

                    {escrowItems.length === 0 ? (
                      <Text style={styles.emptySub}>
                        No hay Pagos Protegidos activos actualmente.
                      </Text>
                    ) : (
                      escrowItems.map(({ req, escrowState, financials }) => {
                        const parentName = req.parent?.parent_name || "Familia";
                        const sitterFirst =
                          req.babysitter?.first_name || "Niñera";
                        const sitterLast = req.babysitter?.last_name || "";
                        const sitterName =
                          `${sitterFirst} ${sitterLast}`.trim();
                        const msgCount = msgCountsMap[String(req.id)] || 0;
                        const unreadCount =
                          unreadCountsMap[String(req.id)] || 0;
                        const isBusy = updatingId === req.id;
                        const reqIsOvernight = isOvernightTimeRange(
                          req.job_time,
                        );

                        return (
                          <View
                            key={req.id}
                            style={[
                              styles.escrowCard,
                              { borderLeftColor: escrowState.borderColor },
                            ]}
                          >
                            <View style={styles.escrowCardTopRow}>
                              <View style={styles.alertBadgeGroup}>
                                <View
                                  style={[
                                    styles.escrowStatePill,
                                    { backgroundColor: escrowState.bg },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.escrowStatePillText,
                                      { color: escrowState.color },
                                    ]}
                                  >
                                    {escrowState.label}
                                  </Text>
                                </View>
                                {reqIsOvernight && (
                                  <View style={styles.overnightPill}>
                                    <Moon
                                      size={11}
                                      color={COLORS.brandIndigo}
                                      strokeWidth={2}
                                    />
                                    <Text style={styles.overnightPillText}>
                                      Trasnoche (+1d)
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <Text style={styles.escrowShiftText}>
                                {req.job_date || "Sin fecha"} ·{" "}
                                {req.job_time || "Sin hora"}
                              </Text>
                            </View>

                            <Text style={styles.escrowActorsText}>
                              <Text style={styles.boldText}>{parentName}</Text>{" "}
                              ↔{" "}
                              <Text style={styles.boldText}>{sitterName}</Text>
                            </Text>
                            <Text
                              style={styles.escrowAddressText}
                              numberOfLines={1}
                            >
                              {req.parent?.address || "Dirección sin registro"}
                            </Text>

                            <View style={styles.escrowMoneyGrid}>
                              <View style={styles.escrowMoneyCell}>
                                <Text style={styles.escrowMoneyLabel}>
                                  Resguardado (100%)
                                </Text>
                                <Text
                                  style={[
                                    styles.escrowMoneyValue,
                                    { color: COLORS.brandPeachDark },
                                  ]}
                                >
                                  {formatCLPCompact(financials.total)}
                                </Text>
                              </View>
                              <View style={styles.escrowMoneyDivider} />
                              <View style={styles.escrowMoneyCell}>
                                <Text style={styles.escrowMoneyLabel}>
                                  Niñera ({financials.payoutLabel})
                                </Text>
                                <Text
                                  style={[
                                    styles.escrowMoneyValue,
                                    { color: COLORS.brandIndigo },
                                  ]}
                                >
                                  {formatCLPCompact(financials.payout)}
                                </Text>
                              </View>
                              <View style={styles.escrowMoneyDivider} />
                              <View style={styles.escrowMoneyCell}>
                                <Text style={styles.escrowMoneyLabel}>
                                  Comisión ({financials.feeLabel})
                                </Text>
                                <Text
                                  style={[
                                    styles.escrowMoneyValue,
                                    { color: COLORS.statusSuccess },
                                  ]}
                                >
                                  {formatCLPCompact(financials.fee)}
                                </Text>
                              </View>
                            </View>

                            <View style={styles.escrowActionsWrap}>
                              <TouchableOpacity
                                style={BUTTON_STYLES.primary}
                                onPress={() => handleForceCompletion(req)}
                                disabled={isBusy}
                                activeOpacity={0.85}
                              >
                                {isBusy ? (
                                  <ActivityIndicator
                                    color={COLORS.textInverse}
                                    size="small"
                                  />
                                ) : (
                                  <View style={styles.btnContentRow}>
                                    <CheckCircle2
                                      size={15}
                                      color={COLORS.textInverse}
                                      strokeWidth={2}
                                    />
                                    <Text style={BUTTON_STYLES.primaryText}>
                                      Pasar a Payout
                                    </Text>
                                  </View>
                                )}
                              </TouchableOpacity>

                              <View style={styles.escrowSecondaryActionsRow}>
                                <TouchableOpacity
                                  style={[
                                    BUTTON_STYLES.secondary,
                                    { flex: 1.3 },
                                  ]}
                                  onPress={() => handleOpenAdminChat(req)}
                                  disabled={isBusy}
                                  activeOpacity={0.8}
                                >
                                  <View style={styles.chatBtnContentRow}>
                                    <MessageCircle
                                      size={14}
                                      color={COLORS.brandIndigo}
                                      strokeWidth={2}
                                    />
                                    <Text style={BUTTON_STYLES.secondaryText}>
                                      Chat ({msgCount})
                                    </Text>
                                    {unreadCount > 0 && (
                                      <View style={styles.adminUnreadPill}>
                                        <Text
                                          style={styles.adminUnreadPillText}
                                        >
                                          {unreadCount}
                                        </Text>
                                      </View>
                                    )}
                                  </View>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  style={[styles.refundBtnOutline, { flex: 1 }]}
                                  onPress={() => handleRefundEscrow(req)}
                                  disabled={isBusy}
                                  activeOpacity={0.8}
                                >
                                  <RotateCcw
                                    size={14}
                                    color={COLORS.statusDanger}
                                    strokeWidth={2}
                                  />
                                  <Text style={styles.refundBtnOutlineText}>
                                    Reembolsar
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>
                )}

                <Text style={styles.sectionTitle}>
                  Liquidaciones pendientes (SLA 24–48h hábiles)
                </Text>

                {pendingPayoutRequests.length === 0 ? (
                  <View style={styles.emptyState}>
                    <CheckCircle2
                      size={26}
                      color={COLORS.brandSage}
                      strokeWidth={1.9}
                    />
                    <Text style={styles.emptyTitle}>
                      Sin pagos pendientes a niñeras
                    </Text>
                    <Text style={styles.emptySub}>
                      Todas las liquidaciones completadas están al día.
                    </Text>
                  </View>
                ) : (
                  pendingPayoutRequests.map((req) => {
                    const isHistExpanded = Boolean(
                      expandedBreakdownIds["admin_payout_" + req.id],
                    );
                    const payoutFin = getRequestFinancials(
                      req,
                      activeCommissionRate,
                    );
                    const totalAmt = payoutFin.total;
                    const feeAmt = payoutFin.fee;
                    const payoutAmt = payoutFin.payout;
                    const reqIsOvernight = isOvernightTimeRange(req.job_time);
                    const sitterId = String(req.babysitter_id || "");
                    const sitterFullName =
                      [req.babysitter?.first_name, req.babysitter?.last_name]
                        .filter(Boolean)
                        .join(" ") || "Niñera";
                    const bankAcc = payoutAccountsMap[sitterId] || null;
                    const isCopied = copiedPayoutId === String(req.id);
                    const currentRef = payoutReferenceMap[String(req.id)] || "";
                    const hasValidRef = currentRef.trim().length >= 3;
                    const hasSitterPhone = Boolean(
                      req.babysitter?.phone &&
                      String(req.babysitter.phone).replace(/\D/g, "").length >=
                        8,
                    );

                    return (
                      <View key={req.id} style={styles.payoutCard}>
                        <View style={styles.payoutHeaderRow}>
                          <Text style={styles.payoutSitterName}>
                            Pagar a {sitterFullName}
                          </Text>
                          {reqIsOvernight && (
                            <View style={styles.overnightPill}>
                              <Moon
                                size={11}
                                color={COLORS.brandIndigo}
                                strokeWidth={2}
                              />
                              <Text style={styles.overnightPillText}>
                                Trasnoche
                              </Text>
                            </View>
                          )}
                        </View>

                        <Text style={styles.payoutAmountHero}>
                          {formatCLP(payoutAmt)}
                        </Text>

                        <Text style={styles.payoutMetaLine}>
                          Turno: {req.job_date}
                          {req.job_time ? ` (${req.job_time})` : ""} · Reparto:{" "}
                          {payoutFin.splitLabel}
                        </Text>
                        <Text style={styles.payoutAuditText}>
                          Cerrado por:{" "}
                          <Text style={styles.boldText}>
                            {formatCompletedByRole(req.completed_by_role)}
                          </Text>
                          {req.completed_at
                            ? ` · ${formatChileDateTime(req.completed_at)} (CL)`
                            : ""}
                        </Text>

                        {bankAcc ? (
                          <View style={styles.bankBox}>
                            <View style={styles.bankTitleRow}>
                              <View style={styles.inlineHeaderRow}>
                                <Landmark
                                  size={14}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2}
                                />
                                <Text style={styles.bankBoxTitle}>
                                  Datos bancarios de transferencia
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={[
                                  styles.bankCopyBtn,
                                  isCopied && styles.bankCopyBtnCopied,
                                ]}
                                onPress={() =>
                                  handleCopyPayoutDetails(
                                    req,
                                    bankAcc,
                                    payoutAmt,
                                  )
                                }
                              >
                                {isCopied ? (
                                  <Check
                                    size={13}
                                    color={COLORS.textInverse}
                                    strokeWidth={2.4}
                                  />
                                ) : (
                                  <Copy
                                    size={13}
                                    color={COLORS.statusSuccess}
                                    strokeWidth={2}
                                  />
                                )}
                                <Text
                                  style={[
                                    styles.bankCopyBtnText,
                                    isCopied && styles.bankCopyBtnTextCopied,
                                  ]}
                                >
                                  {isCopied ? "Copiado" : "Copiar"}
                                </Text>
                              </TouchableOpacity>
                            </View>
                            <Text style={styles.bankDetailLine}>
                              Titular:{" "}
                              <Text style={styles.bankDetailBold}>
                                {bankAcc.account_holder_name}
                              </Text>
                              {bankAcc.is_third_party_holder
                                ? " (Titular tercero autorizado)"
                                : ""}
                            </Text>
                            <Text style={styles.bankDetailLine}>
                              RUT:{" "}
                              <Text style={styles.bankDetailBoldTabular}>
                                {formatRut(bankAcc.rut)}
                              </Text>
                            </Text>
                            <Text style={styles.bankDetailLine}>
                              Banco:{" "}
                              <Text style={styles.bankDetailBold}>
                                {bankAcc.bank_name} ({bankAcc.account_type})
                              </Text>
                            </Text>
                            <Text style={styles.bankDetailLine}>
                              N° Cuenta:{" "}
                              <Text style={styles.bankDetailBoldTabular}>
                                {bankAcc.account_number}
                              </Text>
                            </Text>
                            {bankAcc.payout_email ? (
                              <Text style={styles.bankDetailLine}>
                                Correo:{" "}
                                <Text style={styles.bankDetailBold}>
                                  {bankAcc.payout_email}
                                </Text>
                              </Text>
                            ) : null}
                          </View>
                        ) : (
                          <View style={styles.bankBoxMissing}>
                            <View style={styles.inlineHeaderRow}>
                              <AlertTriangle
                                size={14}
                                color={COLORS.statusDanger}
                                strokeWidth={2}
                              />
                              <Text style={styles.bankBoxMissingTitle}>
                                Falta cuenta bancaria de {sitterFullName}
                              </Text>
                            </View>
                            <Text style={styles.bankBoxMissingSub}>
                              La niñera aún no registra sus datos de
                              transferencia en su perfil. Solicítalos antes de
                              liquidar:
                            </Text>
                            <View style={styles.missingBankActionsRow}>
                              <TouchableOpacity
                                style={[
                                  BUTTON_STYLES.secondary,
                                  { flex: 1, paddingVertical: 9 },
                                ]}
                                onPress={() =>
                                  handleOpenDirectSupportForBabysitterId(
                                    sitterId,
                                    sitterFullName,
                                    req.babysitter?.phone,
                                  )
                                }
                              >
                                <View style={styles.btnContentRow}>
                                  <MessageCircle
                                    size={14}
                                    color={COLORS.brandIndigo}
                                    strokeWidth={2}
                                  />
                                  <Text
                                    style={[
                                      BUTTON_STYLES.secondaryText,
                                      { fontSize: 12.5 },
                                    ]}
                                  >
                                    Pedir por Soporte
                                  </Text>
                                </View>
                              </TouchableOpacity>
                              {hasSitterPhone && (
                                <TouchableOpacity
                                  style={[
                                    BUTTON_STYLES.secondary,
                                    { flex: 1, paddingVertical: 9 },
                                  ]}
                                  onPress={() =>
                                    openWhatsApp(
                                      req.babysitter.phone,
                                      `¡Hola ${req.babysitter?.first_name || ""}! Tenemos listo tu pago de ${formatCLP(payoutAmt)} por el turno del ${req.job_date || ""} en MiBabysitter.cl 💰. Por favor ingresa tus datos bancarios en la sección "Mi Perfil" de la app para transferirte hoy.`,
                                    )
                                  }
                                >
                                  <View style={styles.btnContentRow}>
                                    <Phone
                                      size={14}
                                      color={COLORS.brandSage}
                                      strokeWidth={2}
                                    />
                                    <Text
                                      style={[
                                        BUTTON_STYLES.secondaryText,
                                        { fontSize: 12.5 },
                                      ]}
                                    >
                                      WhatsApp
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        )}

                        <TouchableOpacity
                          style={styles.breakdownToggleBtn}
                          onPress={() =>
                            toggleBreakdown("admin_payout_" + req.id)
                          }
                        >
                          <View style={styles.inlineHeaderRow}>
                            <Receipt
                              size={14}
                              color={COLORS.brandIndigo}
                              strokeWidth={2}
                            />
                            <Text style={styles.breakdownToggleText}>
                              Matemática del servicio
                            </Text>
                          </View>
                          <View style={styles.inlineHeaderRow}>
                            <Text style={styles.breakdownToggleArrow}>
                              {isHistExpanded ? "Ocultar" : "Ver detalle"}
                            </Text>
                            {isHistExpanded ? (
                              <ChevronUp
                                size={14}
                                color={COLORS.textSecondary}
                                strokeWidth={2}
                              />
                            ) : (
                              <ChevronDown
                                size={14}
                                color={COLORS.textSecondary}
                                strokeWidth={2}
                              />
                            )}
                          </View>
                        </TouchableOpacity>

                        {isHistExpanded && (
                          <View style={styles.breakdownCard}>
                            <View style={styles.breakdownRow}>
                              <Text style={styles.breakdownLabel}>
                                Total cobrado a la familia
                              </Text>
                              <Text style={styles.breakdownValue}>
                                {formatCLP(totalAmt)}
                              </Text>
                            </View>
                            {payoutFin.transferDiscountClp > 0 && (
                              <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>
                                  Ajuste único Tenpo (absorbido App)
                                </Text>
                                <Text style={styles.breakdownValue}>
                                  -{formatCLP(payoutFin.transferDiscountClp)}
                                </Text>
                              </View>
                            )}
                            <View style={styles.breakdownRow}>
                              <Text style={styles.breakdownLabel}>
                                Comisión plataforma ({payoutFin.feeLabel}
                                {payoutFin.commissionRate > 0
                                  ? " IVA incl."
                                  : ""}
                                )
                              </Text>
                              <Text
                                style={[
                                  styles.breakdownValue,
                                  { color: COLORS.statusSuccess },
                                ]}
                              >
                                {formatCLP(feeAmt)}
                              </Text>
                            </View>
                            <View style={styles.breakdownRow}>
                              <Text style={styles.breakdownLabel}>
                                Transferencia neta niñera (
                                {payoutFin.payoutLabel})
                              </Text>
                              <Text
                                style={[
                                  styles.breakdownValue,
                                  { fontFamily: FONTS.bold },
                                ]}
                              >
                                {formatCLP(payoutAmt)}
                              </Text>
                            </View>
                          </View>
                        )}

                        <Text style={styles.payoutRefLabel}>
                          N° de comprobante / referencia bancaria *
                        </Text>
                        <TextInput
                          style={styles.payoutRefInput}
                          placeholder="Ej: TRF-984512 / BancoEstado #4421"
                          placeholderTextColor={COLORS.textMuted}
                          value={currentRef}
                          onChangeText={(txt) =>
                            setPayoutReferenceMap((prev) => ({
                              ...prev,
                              [String(req.id)]: txt,
                            }))
                          }
                        />

                        <TouchableOpacity
                          style={[
                            BUTTON_STYLES.primary,
                            !hasValidRef && styles.payoutButtonDisabled,
                          ]}
                          onPress={() => handleMarkPaidOut(req)}
                          disabled={updatingId === req.id}
                          activeOpacity={0.85}
                        >
                          {updatingId === req.id ? (
                            <ActivityIndicator color={COLORS.textInverse} />
                          ) : (
                            <View style={styles.btnContentRow}>
                              <CheckCircle2
                                size={16}
                                color={COLORS.textInverse}
                                strokeWidth={2}
                              />
                              <Text style={BUTTON_STYLES.primaryText}>
                                Marcar como transferido
                              </Text>
                            </View>
                          )}
                        </TouchableOpacity>
                      </View>
                    );
                  })
                )}

                {paidOutRequests.length > 0 && (
                  <View style={{ marginTop: 8 }}>
                    <TouchableOpacity
                      style={styles.paidOutHistoryToggle}
                      onPress={() => setShowPaidOutHistory((prev) => !prev)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.inlineHeaderRow}>
                        <Receipt
                          size={15}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.paidOutHistoryToggleText}>
                          Liquidaciones transferidas ({paidOutRequests.length})
                        </Text>
                      </View>
                      <View style={styles.inlineHeaderRow}>
                        <Text style={styles.breakdownToggleArrow}>
                          {showPaidOutHistory ? "Ocultar" : "Ver historial"}
                        </Text>
                        {showPaidOutHistory ? (
                          <ChevronUp
                            size={15}
                            color={COLORS.textSecondary}
                            strokeWidth={2}
                          />
                        ) : (
                          <ChevronDown
                            size={15}
                            color={COLORS.textSecondary}
                            strokeWidth={2}
                          />
                        )}
                      </View>
                    </TouchableOpacity>

                    {showPaidOutHistory &&
                      paidOutRequests.slice(0, 15).map((req) => {
                        const fin = getRequestFinancials(
                          req,
                          activeCommissionRate,
                        );
                        const sitterName =
                          [
                            req.babysitter?.first_name,
                            req.babysitter?.last_name,
                          ]
                            .filter(Boolean)
                            .join(" ") || "Niñera";
                        return (
                          <View key={req.id} style={styles.paidOutHistoryCard}>
                            <View style={styles.payoutHeaderRow}>
                              <View style={styles.inlineHeaderRow}>
                                <CheckCircle2
                                  size={14}
                                  color={COLORS.statusSuccess}
                                  strokeWidth={2.1}
                                />
                                <Text style={styles.paidOutHistoryName}>
                                  {sitterName}
                                </Text>
                              </View>
                              <Text style={styles.paidOutHistoryAmount}>
                                {formatCLP(fin.payout)}
                              </Text>
                            </View>
                            <Text style={styles.paidOutHistoryMeta}>
                              Turno: {req.job_date || "Sin fecha"} · Tasa:{" "}
                              {fin.feeLabel} · Comp.:{" "}
                              <Text
                                style={{
                                  fontFamily: FONTS.bold,
                                  color: COLORS.statusSuccess,
                                }}
                              >
                                {req.payout_reference || "Sin referencia"}
                              </Text>
                            </Text>
                            {req.paid_out_at ? (
                              <Text style={styles.paidOutHistoryMeta}>
                                Liquidado:{" "}
                                {formatChileDateTime(req.paid_out_at)} (CL)
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                  </View>
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* MODAL DE SCREENING MANUAL Y APROBACIÓN (ÍTEM #30 FASE 2 + #36) */}
      <BabysitterScreeningModal
        visible={Boolean(screeningModalSitter)}
        onClose={() => setScreeningModalSitter(null)}
        adminUserId={adminUserId}
        sitter={screeningModalSitter}
        initialRecord={
          screeningModalSitter
            ? screeningRecordsMap[screeningModalSitter.id] || null
            : null
        }
        onUpdated={fetchAdminData}
      />

      {/* MODAL DE CHAT DIRECTO DE SOPORTE CON NIÑERAS (ÍTEM #34 FASE 3) */}
      <DirectSupportChatModal
        visible={directSupportOpen}
        onClose={() => setDirectSupportOpen(false)}
        viewerRole="admin"
        currentUserId={adminUserId}
        target={directSupportTarget}
        onThreadUpdated={fetchSupportThreadsSummary}
      />

      {/* MODAL DE CHAT OPERATIVO DE SOPORTE EN TURNOS (ÍTEM #26 + #24 FASE 2) */}
      {isChatOpen && activeChatReq && (
        <Modal
          visible={isChatOpen}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setIsChatOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.chatModalContent}>
              <View style={styles.chatHeader}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.chatHeaderTitleRow}>
                    <ShieldCheck
                      size={16}
                      color={COLORS.brandPeachDark}
                      strokeWidth={2.1}
                    />
                    <Text style={styles.chatModalName}>Chat Operativo</Text>
                    <View
                      style={[
                        styles.chatStatusPill,
                        activeChatReq.payment_status === "held" ||
                        activeChatReq.payment_status === "not_required"
                          ? styles.chatStatusEscrow
                          : styles.chatStatusPending,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chatStatusPillText,
                          activeChatReq.payment_status === "held" ||
                          activeChatReq.payment_status === "not_required"
                            ? { color: COLORS.statusSuccess }
                            : { color: COLORS.brandPeachDark },
                        ]}
                      >
                        {activeChatReq.payment_status === "not_required"
                          ? "Piloto 0%"
                          : activeChatReq.payment_status === "held"
                            ? "Pago Protegido"
                            : activeChatReq.status === "accepted"
                              ? "Pago pendiente"
                              : "Pendiente"}
                      </Text>
                    </View>
                    {isOvernightTimeRange(activeChatReq.job_time) && (
                      <View style={styles.overnightPill}>
                        <Moon
                          size={10}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.overnightPillText}>Trasnoche</Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.chatContextActors}>
                    {activeChatReq.parent?.parent_name || "Familia"} ↔{" "}
                    {activeChatReq.babysitter?.first_name || "Niñera"}
                  </Text>
                  <Text style={styles.chatContextShift}>
                    {activeChatReq.job_date || "Sin fecha"} ·{" "}
                    {activeChatReq.job_time || "Sin hora"} ·{" "}
                    <Text
                      style={{
                        color: COLORS.statusSuccess,
                        fontFamily: FONTS.semiBold,
                      }}
                    >
                      En vivo
                    </Text>
                  </Text>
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
                  <View style={styles.chatEmptyBox}>
                    <Eye
                      size={22}
                      color={COLORS.brandIndigo}
                      strokeWidth={1.9}
                    />
                    <Text style={styles.chatEmptyTitle}>
                      Modo observación activo
                    </Text>
                    <Text style={styles.chatEmptySub}>
                      Aún no hay mensajes entre familia y niñera en este turno.
                      Puedes usar una plantilla rápida o escribir abajo para
                      intervenir como Soporte MiBabysitter.
                    </Text>
                  </View>
                ) : (
                  messages.map((msg, idx) => {
                    const isSupport = Boolean(
                      msg.content?.startsWith("[Soporte"),
                    );
                    const isBabysitter =
                      !isSupport &&
                      msg.sender_id === activeChatReq.babysitter_id;

                    const senderLabel = isSupport
                      ? "Soporte MiBabysitter"
                      : isBabysitter
                        ? `Niñera · ${activeChatReq.babysitter?.first_name || "Niñera"}`
                        : `Familia · ${activeChatReq.parent?.parent_name || "Familia"}`;

                    const displayContent = isSupport
                      ? stripSupportPrefix(msg.content)
                      : msg.content;
                    const timeStr = formatMsgTime(msg.created_at);

                    const msgTs = new Date(msg.created_at).getTime();
                    const readByParent =
                      Boolean(participantReceipts.parent) &&
                      new Date(
                        participantReceipts.parent as string,
                      ).getTime() >=
                        msgTs - 1000;
                    const readBySitter =
                      Boolean(participantReceipts.babysitter) &&
                      new Date(
                        participantReceipts.babysitter as string,
                      ).getTime() >=
                        msgTs - 1000;

                    return (
                      <View
                        key={msg.id || idx}
                        style={[
                          styles.messageBubble,
                          isSupport
                            ? styles.messageSupport
                            : isBabysitter
                              ? styles.messageSitter
                              : styles.messageParent,
                          msg._optimistic && { opacity: 0.72 },
                        ]}
                      >
                        <View style={styles.msgHeaderRow}>
                          <Text
                            style={[
                              styles.senderTag,
                              isSupport
                                ? { color: COLORS.brandPeachDark }
                                : isBabysitter
                                  ? { color: COLORS.statusSuccess }
                                  : { color: COLORS.brandIndigo },
                            ]}
                          >
                            {senderLabel}
                          </Text>
                          <View style={styles.msgTimeCheckRow}>
                            {Boolean(timeStr) && (
                              <Text style={styles.msgTimeText}>{timeStr}</Text>
                            )}
                            {isSupport && (
                              <Text
                                style={
                                  readByParent || readBySitter
                                    ? styles.adminCheckRead
                                    : styles.adminCheckSent
                                }
                              >
                                {msg._optimistic
                                  ? "..."
                                  : readByParent || readBySitter
                                    ? "✓✓"
                                    : "✓"}
                              </Text>
                            )}
                          </View>
                        </View>
                        <Text style={styles.messageText}>{displayContent}</Text>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              <View style={styles.readReceiptsStatusBar}>
                <Text
                  style={[
                    styles.readReceiptItem,
                    participantReceipts.parent && styles.readReceiptItemRead,
                  ]}
                >
                  Familia:{" "}
                  {participantReceipts.parent
                    ? `✓✓ ${formatMsgTime(participantReceipts.parent)}`
                    : "Sin leer"}
                </Text>
                <Text style={styles.readReceiptDivider}>·</Text>
                <Text
                  style={[
                    styles.readReceiptItem,
                    participantReceipts.babysitter &&
                      styles.readReceiptItemRead,
                  ]}
                >
                  Niñera:{" "}
                  {participantReceipts.babysitter
                    ? `✓✓ ${formatMsgTime(participantReceipts.babysitter)}`
                    : "Sin leer"}
                </Text>
              </View>

              {Boolean(typingIndicatorText) && (
                <View style={styles.typingIndicatorBar}>
                  <Text style={styles.typingIndicatorText}>
                    {typingIndicatorText}
                  </Text>
                </View>
              )}

              <View style={styles.conciergeBar}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.conciergeScroll}
                >
                  {conciergeTemplates.map((tpl) => (
                    <TouchableOpacity
                      key={tpl.id}
                      style={styles.conciergeChip}
                      onPress={() => handleAdminTextChange(tpl.text)}
                    >
                      <Text style={styles.conciergeChipText}>{tpl.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <View style={styles.notifyTargetRow}>
                  <Bell size={12} color={COLORS.textMuted} strokeWidth={2} />
                  <Text style={styles.notifyTargetLabel}>Notificar:</Text>
                  {(
                    [
                      { key: "both", label: "Ambos" },
                      { key: "parent", label: "Familia" },
                      { key: "babysitter", label: "Niñera" },
                    ] as const
                  ).map((opt) => {
                    const selected = notifyTarget === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.notifyPill,
                          selected && styles.notifyPillActive,
                        ]}
                        onPress={() => setNotifyTarget(opt.key)}
                      >
                        <Text
                          style={[
                            styles.notifyPillText,
                            selected && styles.notifyPillTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.chatInputRow}>
                <TextInput
                  style={styles.chatInput}
                  placeholder="Escribir como Soporte MiBabysitter..."
                  placeholderTextColor={COLORS.textMuted}
                  value={newMessage}
                  onChangeText={handleAdminTextChange}
                  onSubmitEditing={sendAdminMessage}
                  returnKeyType="send"
                  multiline
                />
                <TouchableOpacity
                  style={styles.chatSendButton}
                  onPress={sendAdminMessage}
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
  inlineHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  twoColRow: {
    flexDirection: "row",
    gap: 8,
  },

  // CABECERA
  headerContainer: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    gap: 8,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    ...SHADOWS.subtle,
  },
  refreshBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  iconActionButton: {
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

  // TABS PEGAJOSAS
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
    maxWidth: 620,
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
  tabLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    flexWrap: "wrap",
  },
  tabUnreadDot: {
    backgroundColor: COLORS.statusDanger,
    borderRadius: 10,
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tabUnreadDotText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 10,
  },
  tabText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  activeTabText: {
    fontFamily: FONTS.bold,
    color: COLORS.brandIndigo,
  },
  contentArea: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    alignItems: "center",
  },
  listContainer: {
    width: "100%",
    marginBottom: 24,
  },

  // EMPTY STATE
  emptyState: {
    width: "100%",
    alignItems: "center",
    padding: 24,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    gap: 6,
    marginBottom: 14,
    ...SHADOWS.subtle,
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15.5,
    color: COLORS.textPrimary,
    textAlign: "center",
  },
  emptySub: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },

  // ALERTAS
  alertCard: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    padding: 18,
    borderRadius: RADII.lg,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderLeftWidth: 4,
    ...SHADOWS.card,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  alertBadgeGroup: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  statusPill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  overnightPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
  },
  overnightPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandIndigo,
  },
  alertShiftTime: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  alertMessage: {
    fontFamily: FONTS.medium,
    fontSize: 14.5,
    color: COLORS.textPrimary,
    lineHeight: 20,
    marginBottom: 12,
  },
  participantsMiniBox: {
    backgroundColor: COLORS.bgCanvas,
    padding: 11,
    borderRadius: RADII.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    gap: 3,
  },
  participantLine: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  chatBtnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  adminUnreadPill: {
    backgroundColor: COLORS.statusDanger,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  adminUnreadPillText: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
    fontSize: 10.5,
  },
  actionBtnDisabled: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 11,
    borderRadius: RADII.md,
  },
  actionBtnTextDisabled: {
    fontFamily: FONTS.semiBold,
    color: COLORS.textMuted,
    fontSize: 13,
  },

  // DIRECTORIO DE NIÑERAS Y SCREENING (#30 + #34 + #36)
  supplyKpiRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  supplyKpiCard: {
    flex: 1,
    borderRadius: RADII.md,
    padding: 13,
    borderWidth: 1.25,
    alignItems: "center",
    ...SHADOWS.subtle,
  },
  supplyKpiPendingReview: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  supplyKpiOperational: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  supplyKpiIncomplete: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  supplyKpiSelected: {
    borderColor: COLORS.brandIndigo,
    borderWidth: 2,
  },
  supplyKpiLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  supplyKpiValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 22,
  },
  supplyKpiMicro: {
    fontFamily: FONTS.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    marginTop: 2,
    textAlign: "center",
  },
  testFilterBar: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  testFilterBarActive: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  testFilterText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  testFilterTextActive: {
    color: COLORS.brandIndigo,
  },
  coverageCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.lg,
    padding: 15,
    marginBottom: 14,
    ...SHADOWS.subtle,
  },
  coverageTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  coverageChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  coverageChip: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  coverageChipEmpty: {
    backgroundColor: COLORS.statusDangerSoft,
    borderColor: COLORS.statusDangerBorder,
  },
  coverageChipActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  coverageChipText: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  coverageChipTextEmpty: {
    color: COLORS.statusDanger,
  },
  coverageChipTextActive: {
    color: COLORS.textInverse,
  },
  shiftPill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  shiftPillNight: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  shiftPillText: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 11.5,
    color: COLORS.textSecondary,
  },
  shiftPillTextNight: {
    color: COLORS.brandIndigo,
    fontFamily: FONTS.bold,
  },
  directoryFiltersBox: {
    marginBottom: 14,
    gap: 9,
  },
  searchWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 13,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  filterPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  filterPillAlert: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeach,
  },
  filterPillActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  filterPillText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  filterPillTextAlert: {
    color: COLORS.brandPeachDark,
    fontFamily: FONTS.bold,
  },
  filterPillTextActive: {
    color: COLORS.textInverse,
  },
  sitterCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderLeftWidth: 4,
    ...SHADOWS.card,
  },
  sitterHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 10,
  },
  sitterAvatarCol: {
    paddingTop: 2,
  },
  sitterNameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 3,
  },
  sitterName: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  adminTagPill: {
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: RADII.pill,
  },
  adminTagText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: COLORS.textSecondary,
  },
  recheckMiniPill: {
    backgroundColor: COLORS.statusWarnSoft,
    borderWidth: 1,
    borderColor: COLORS.statusWarnBorder,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: RADII.pill,
  },
  recheckMiniText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: COLORS.statusWarn,
  },
  photoMiniPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  photoMiniPillOk: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  photoMiniPillMissing: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  photoMiniText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
  },
  photoMiniTextOk: {
    color: COLORS.statusSuccess,
  },
  photoMiniTextMissing: {
    color: COLORS.brandPeachDark,
  },
  sitterMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 5,
  },
  sitterSubMeta: {
    fontFamily: FONTS.medium,
    fontVariant: ["tabular-nums"],
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  sitterMetaDot: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  sitterDetailsBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 10,
    gap: 3,
  },
  sitterDetailLine: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  missingFieldsBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 10,
    marginBottom: 10,
  },
  missingFieldsTitle: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
    marginBottom: 5,
  },
  feedbackQuoteText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    lineHeight: 18,
  },
  missingChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  missingChip: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
  },
  missingChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 11.5,
    color: COLORS.brandPeachDark,
  },
  supportPreviewBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 10,
    marginBottom: 10,
  },
  supportPreviewBoxUnread: {
    borderColor: COLORS.statusDanger,
    backgroundColor: COLORS.statusDangerSoft,
  },
  supportPreviewHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 3,
    gap: 8,
  },
  supportPreviewSender: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandPeachDark,
  },
  supportPreviewTime: {
    fontFamily: FONTS.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
  },
  supportPreviewText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    lineHeight: 17,
  },
  sitterActionsWrap: {
    gap: 8,
  },

  // TESORERÍA, MOTOR DE PAGOS, TENPO Y SII (#17 FASE 2A)
  financeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  financeBox: {
    width: "48.5%",
    backgroundColor: COLORS.bgSurface,
    padding: 14,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 12,
    ...SHADOWS.subtle,
  },
  financeLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  financeValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 19,
    color: COLORS.textPrimary,
  },
  financeMicroNote: {
    fontFamily: FONTS.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 5,
  },
  paymentModeCard: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.lg,
    padding: 14,
    marginBottom: 12,
    ...SHADOWS.subtle,
  },
  paymentModesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 12,
  },
  paymentModeChip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  paymentModeChipActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  paymentModeChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  paymentModeChipTextActive: {
    color: COLORS.textInverse,
    fontFamily: FONTS.bold,
  },
  tenpoSubOptionsBox: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    gap: 10,
  },
  autoConfirmToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
  },
  autoConfirmTitle: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  autoConfirmSub: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  miniSwitchPill: {
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  miniSwitchPillOn: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  miniSwitchText: {
    fontFamily: FONTS.bold,
    fontSize: 10.5,
    color: COLORS.textSecondary,
  },
  miniSwitchTextOn: {
    color: COLORS.statusSuccess,
  },
  siiMonitorBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
  },
  siiMonitorTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
    gap: 8,
  },
  siiMonitorTitle: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  siiMonitorCount: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
  },
  siiProgressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.bgSubtle,
    overflow: "hidden",
    marginBottom: 6,
  },
  siiProgressFill: {
    height: "100%",
    borderRadius: 4,
  },
  siiMonitorSub: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  collectionStatusPill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  collectionStatusOk: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  collectionStatusPending: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  collectionStatusText: {
    fontFamily: FONTS.bold,
    fontSize: 10.5,
  },
  miniFieldLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
    marginBottom: -4,
  },
  collectionInput: {
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  pendingTransfersSection: {
    width: "100%",
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.lg,
    padding: 14,
    marginBottom: 18,
  },
  pendingTransfersTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.brandIndigo,
  },
  pendingTransferCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.md,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.brandPeach,
  },
  pendingTransferCardMarked: {
    borderLeftColor: COLORS.brandIndigo,
  },
  bankMatchPill: {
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
  bankMatchPillText: {
    fontFamily: FONTS.bold,
    fontSize: 10.5,
    color: COLORS.statusSuccess,
  },
  expectedAmountRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.sm,
    paddingVertical: 8,
    paddingHorizontal: 11,
    marginTop: 8,
    marginBottom: 6,
  },
  expectedAmountLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  expectedAmountValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 17,
    color: COLORS.brandIndigo,
  },
  transferMicroNote: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 16,
    marginBottom: 3,
  },
  transferMarkedNote: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.brandIndigo,
    marginTop: 3,
    marginBottom: 6,
  },
  matchedEventBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.sm,
    padding: 9,
    marginVertical: 6,
  },
  matchedEventText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.statusSuccess,
    lineHeight: 17,
  },
  manualRefInput: {
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginTop: 6,
    marginBottom: 10,
  },
  inboundEventsSection: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.lg,
    padding: 14,
    marginBottom: 18,
  },
  inboundEventsTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  inboundEventCard: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 8,
  },
  inboundEventAmount: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 15,
    color: COLORS.statusSuccess,
  },
  ignoreEventLink: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusDanger,
    textDecorationLine: "underline",
  },
  commissionConfigCard: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.lg,
    padding: 14,
    marginBottom: 14,
    ...SHADOWS.subtle,
  },
  commissionConfigHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  commissionConfigTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  commissionConfigSub: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 3,
    lineHeight: 17,
  },
  commissionEditToggleBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
  },
  commissionEditToggleText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
  },
  commissionEditorBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.bgSubtle,
    gap: 10,
  },
  commissionPresetsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  commissionPresetChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  commissionPresetChipActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  commissionPresetChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  commissionPresetChipTextActive: {
    color: COLORS.textInverse,
  },
  commissionInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  commissionInput: {
    flex: 1,
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  commissionPercentSuffix: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textSecondary,
  },
  commissionSaveBtn: {
    backgroundColor: COLORS.brandIndigo,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: RADII.md,
  },
  commissionSaveBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.textInverse,
  },
  escrowKpiBox: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
    borderWidth: 1.25,
  },
  escrowKpiBoxExpanded: {
    borderColor: COLORS.brandPeach,
    borderWidth: 2,
  },
  escrowKpiHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 4,
  },
  escrowToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginBottom: 6,
  },
  escrowToggleHint: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandPeachDark,
  },
  escrowCountNote: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.brandPeachDark,
    marginTop: 5,
  },
  escrowSplitNote: {
    fontFamily: FONTS.regular,
    fontVariant: ["tabular-nums"],
    fontSize: 10.5,
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  escrowSectionContainer: {
    width: "100%",
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.lg,
    padding: 14,
    marginBottom: 20,
  },
  escrowSectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  escrowSectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.brandPeachDark,
  },
  escrowCloseLink: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
  },
  escrowSummaryBar: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 12,
    gap: 4,
  },
  escrowSummaryText: {
    fontFamily: FONTS.regular,
    fontVariant: ["tabular-nums"],
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  escrowCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.md,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderLeftWidth: 4,
  },
  escrowCardTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  escrowStatePill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
  },
  escrowStatePillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  escrowShiftText: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  escrowActorsText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  escrowAddressText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 10,
  },
  escrowMoneyGrid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  escrowMoneyCell: {
    flex: 1,
    alignItems: "center",
  },
  escrowMoneyDivider: {
    width: 1,
    height: 26,
    backgroundColor: COLORS.borderSubtle,
  },
  escrowMoneyLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 10.5,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  escrowMoneyValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 13.5,
  },
  escrowActionsWrap: {
    gap: 8,
  },
  escrowSecondaryActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  refundBtnOutline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    paddingVertical: 11,
    borderRadius: RADII.md,
  },
  refundBtnOutlineText: {
    fontFamily: FONTS.bold,
    color: COLORS.statusDanger,
    fontSize: 13,
  },

  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
    marginBottom: 12,
    marginTop: 4,
  },
  payoutCard: {
    backgroundColor: COLORS.bgSurface,
    padding: 18,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14,
    ...SHADOWS.card,
  },
  payoutHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  payoutSitterName: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  payoutAmountHero: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 21,
    color: COLORS.brandIndigo,
    marginVertical: 6,
  },
  payoutMetaLine: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginBottom: 3,
  },
  payoutAuditText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 12,
  },

  // FICHA BANCARIA Y COMPROBANTE
  bankBox: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 12,
  },
  bankTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  bankBoxTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.statusSuccess,
  },
  bankCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.sm,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  bankCopyBtnCopied: {
    backgroundColor: COLORS.brandSage,
    borderColor: COLORS.brandSage,
  },
  bankCopyBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  bankCopyBtnTextCopied: {
    color: COLORS.textInverse,
  },
  bankDetailLine: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  bankDetailBold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  bankDetailBoldTabular: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    color: COLORS.textPrimary,
  },
  bankBoxMissing: {
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 12,
  },
  bankBoxMissingTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.statusDanger,
  },
  bankBoxMissingSub: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginTop: 4,
    marginBottom: 10,
  },
  missingBankActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  breakdownToggleBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    marginBottom: 12,
  },
  breakdownToggleText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandIndigo,
  },
  breakdownToggleArrow: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  breakdownCard: {
    width: "100%",
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 12,
    marginBottom: 12,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: 3,
  },
  breakdownLabel: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  breakdownValue: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  payoutRefLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  payoutRefInput: {
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 12,
  },
  payoutButtonDisabled: {
    opacity: 0.5,
  },

  paidOutHistoryToggle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  paidOutHistoryToggleText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  paidOutHistoryCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.brandSage,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 10,
  },
  paidOutHistoryName: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  paidOutHistoryAmount: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 14,
    color: COLORS.statusSuccess,
  },
  paidOutHistoryMeta: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 3,
  },

  // CHAT OPERATIVO ADMIN
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 12,
  },
  modalClosePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  chatModalContent: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    width: "100%",
    maxWidth: 520,
    height: "88%",
    overflow: "hidden",
    ...SHADOWS.modal,
  },
  chatHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
  },
  chatHeaderTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  chatModalName: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: COLORS.textPrimary,
  },
  chatStatusPill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
  },
  chatStatusEscrow: {
    backgroundColor: COLORS.brandSageSoft,
  },
  chatStatusPending: {
    backgroundColor: COLORS.brandPeachSoft,
  },
  chatStatusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  chatContextActors: {
    fontFamily: FONTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    marginTop: 4,
  },
  chatContextShift: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  chatScroll: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
  },
  chatEmptyBox: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 18,
    marginTop: 12,
    alignItems: "center",
    gap: 6,
  },
  chatEmptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  chatEmptySub: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  messageBubble: {
    maxWidth: "85%",
    padding: 12,
    borderRadius: RADII.lg,
    marginBottom: 10,
    borderWidth: 1,
  },
  messageSupport: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeach,
    borderBottomRightRadius: 4,
  },
  messageParent: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
    borderBottomLeftRadius: 4,
  },
  messageSitter: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
    borderBottomLeftRadius: 4,
  },
  msgHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  msgTimeCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  senderTag: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  msgTimeText: {
    fontFamily: FONTS.regular,
    fontSize: 10,
    color: COLORS.textMuted,
  },
  adminCheckSent: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandPeachDark,
  },
  adminCheckRead: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.statusSuccess,
  },
  messageText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textPrimary,
  },

  readReceiptsStatusBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    backgroundColor: COLORS.bgSubtle,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  readReceiptItem: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.textMuted,
  },
  readReceiptItemRead: {
    color: COLORS.brandIndigo,
  },
  readReceiptDivider: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  typingIndicatorBar: {
    paddingHorizontal: 14,
    paddingVertical: 6,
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

  conciergeBar: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgCanvas,
    paddingTop: 9,
    paddingBottom: 7,
    paddingHorizontal: 12,
  },
  conciergeScroll: {
    gap: 7,
    paddingBottom: 8,
  },
  conciergeChip: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 11,
  },
  conciergeChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  notifyTargetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  notifyTargetLabel: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.textMuted,
  },
  notifyPill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  notifyPillActive: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeach,
  },
  notifyPillText: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  notifyPillTextActive: {
    color: COLORS.brandPeachDark,
    fontFamily: FONTS.bold,
  },

  chatInputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    padding: 11,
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
    borderRadius: RADII.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    maxHeight: 96,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.bgCanvas,
  },
  chatSendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.brandIndigo,
    justifyContent: "center",
    alignItems: "center",
  },
});
