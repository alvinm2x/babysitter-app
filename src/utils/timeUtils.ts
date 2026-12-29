export const MIN_DURATION_MINUTES = 120; // 2 hrs
export const MAX_DURATION_MINUTES = 720; // 12 hrs
export const DAY_MINUTES = 1440; // 24 hrs
export const START_TIME_MIN_MINUTES = 420; // 07:00
export const START_TIME_MAX_MINUTES = 1410; // 23:30
export const END_TIME_MAX_MINUTES = 1800; // 06:00 (+1 día)
export const BABYSITTER_CLOSE_LEAD_MINUTES = 30; // 30 min antes del término

export interface EndTimeOption {
  value: string;
  isNextDay: boolean;
  extendedMinutes: number;
}

export type JobLifecyclePhase =
  | "scheduled"
  | "in_progress"
  | "ready_to_complete"
  | "unknown";

export interface JobTimingInput {
  status?: string | null;
  payment_status?: string | null;
  payment_mode?: string | null;
  job_date?: string | null;
  job_time?: string | null;
  scheduled_start_at?: string | null;
  scheduled_end_at?: string | null;
}

export interface JobPhaseInfo {
  phase: JobLifecyclePhase;
  badgeLabel: string;
  badgeBg: string;
  badgeColor: string;
  badgeBorder: string;
  startDate: Date | null;
  endDate: Date | null;
  isOvernight: boolean;
  hasStarted: boolean;
  isEarlyCloseForParent: boolean;
  isPaymentLocked: boolean;
  canComplete: boolean;
  unlockAt: Date | null;
  unlockLabel: string;
  completeButtonLabel: string;
  blockReason: string | null;
}

const JS_DAYS_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export const minutesToHHMM = (totalMinutes: number): string => {
  const normalized =
    ((totalMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

export const timeToMinutes = (timeStr?: string | null): number => {
  if (!timeStr) return 0;
  const match = String(timeStr).match(/(\d{1,2}):(\d{2})/);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
};

export const buildStartTimeOptions = (): string[] => {
  const list: string[] = [];
  for (let m = START_TIME_MIN_MINUTES; m <= START_TIME_MAX_MINUTES; m += 30) {
    list.push(minutesToHHMM(m));
  }
  return list;
};

export const AVAILABLE_START_TIMES = buildStartTimeOptions();

export const getEndExtendedMinutes = (
  startTime: string,
  endTime: string,
): number => {
  const startMins = timeToMinutes(startTime);
  const rawEndMins = timeToMinutes(endTime);
  return rawEndMins <= startMins ? rawEndMins + DAY_MINUTES : rawEndMins;
};

export const getValidEndTimeOptions = (startTime: string): EndTimeOption[] => {
  const startMins = timeToMinutes(startTime);
  const minEnd = startMins + MIN_DURATION_MINUTES;
  const maxEnd = Math.min(
    startMins + MAX_DURATION_MINUTES,
    END_TIME_MAX_MINUTES,
  );

  const options: EndTimeOption[] = [];
  for (let m = minEnd; m <= maxEnd; m += 30) {
    options.push({
      value: minutesToHHMM(m),
      isNextDay: m >= DAY_MINUTES,
      extendedMinutes: m,
    });
  }
  return options;
};

export const resolveValidEndTime = (
  startTime: string,
  currentEndTime: string,
): string => {
  const options = getValidEndTimeOptions(startTime);
  if (options.length === 0) return currentEndTime;

  const existing = options.find((opt) => opt.value === currentEndTime);
  if (existing) return existing.value;

  const startMins = timeToMinutes(startTime);
  const currentExtended = getEndExtendedMinutes(startTime, currentEndTime);
  const duration = currentExtended - startMins;

  if (duration > MAX_DURATION_MINUTES) {
    return options[options.length - 1].value;
  }
  return options[0].value;
};

export const isEndTimeNextDay = (
  startTime: string,
  endTime: string,
): boolean => {
  return getEndExtendedMinutes(startTime, endTime) >= DAY_MINUTES;
};

export const isOvernightTimeRange = (jobTime?: string | null): boolean => {
  if (!jobTime) return false;
  if (/\+1\s*d/i.test(jobTime)) return true;
  const match = String(jobTime).match(
    /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/,
  );
  if (!match) return false;
  const startMins = Number(match[1]) * 60 + Number(match[2]);
  const endMins = Number(match[3]) * 60 + Number(match[4]);
  return endMins <= startMins;
};

export const getDurationHours = (
  startTime: string,
  endTime: string,
): number => {
  const startMins = timeToMinutes(startTime);
  const endExtended = getEndExtendedMinutes(startTime, endTime);
  const diffMins = endExtended - startMins;
  return diffMins > 0 ? diffMins / 60 : 2;
};

export const getHoursFromTimeRange = (jobTime?: string | null): number => {
  if (!jobTime) return 2;
  const match = String(jobTime).match(
    /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/,
  );
  if (!match) return 2;
  const startStr = `${match[1]}:${match[2]}`;
  const endStr = `${match[3]}:${match[4]}`;
  return getDurationHours(startStr, endStr);
};

export const formatDurationLabel = (hours: number): string => {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded)
    ? `${rounded} hrs`
    : `${String(rounded).replace(".", ",")} hrs`;
};

export const formatJobTimeRange = (
  startTime: string,
  endTime: string,
): string => {
  return isEndTimeNextDay(startTime, endTime)
    ? `${startTime} - ${endTime} (+1 día)`
    : `${startTime} - ${endTime}`;
};

/**
 * Matching multi-bloque:
 * - Mañana:    07:00 - 12:00 (420 - 720)
 * - Tarde:     12:00 - 19:00 (720 - 1140)
 * - Noche:     19:00 - 00:00 (1140 - 1440)
 * - Trasnoche: 00:00 - 06:00 +1 día (1440 - 1800)
 */
export const getRequiredShiftsForRange = (
  startTime: string,
  endTime: string,
): string[] => {
  const startMins = timeToMinutes(startTime);
  const endExtended = getEndExtendedMinutes(startTime, endTime);

  const shifts: string[] = [];
  if (startMins < 720 && endExtended > 420) shifts.push("Mañana");
  if (startMins < 1140 && endExtended > 720) shifts.push("Tarde");
  if (startMins < 1440 && endExtended > 1140) shifts.push("Noche");
  if (endExtended > 1440) shifts.push("Trasnoche");

  return shifts.length > 0 ? shifts : ["Mañana"];
};

export const parseDateFromJobDate = (jobDate?: string | null): Date | null => {
  if (!jobDate) return null;
  const match = String(jobDate).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  if (!dd || !mm || !yyyy) return null;
  return new Date(yyyy, mm - 1, dd);
};

export const getShortDateLabelFromJobDate = (
  jobDate?: string | null,
  addDaysOffset = 0,
): string => {
  const base = parseDateFromJobDate(jobDate);
  if (!base) return "";
  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + addDaysOffset,
  );
  const dayShort = JS_DAYS_SHORT[target.getDay()];
  const dd = String(target.getDate()).padStart(2, "0");
  const mm = String(target.getMonth() + 1).padStart(2, "0");
  return `${dayShort} ${dd}/${mm}`;
};

export const buildGoogleCalendarDates = (
  jobDate?: string | null,
  jobTime?: string | null,
): string => {
  if (!jobDate || !jobTime) return "";
  const dateMatch = String(jobDate).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const timeMatch = String(jobTime).match(
    /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/,
  );
  if (!dateMatch || !timeMatch) return "";

  const dd = Number(dateMatch[1]);
  const mm = Number(dateMatch[2]);
  const yyyy = Number(dateMatch[3]);
  const startH = Number(timeMatch[1]);
  const startM = Number(timeMatch[2]);
  const endH = Number(timeMatch[3]);
  const endM = Number(timeMatch[4]);

  const startMins = startH * 60 + startM;
  const endMins = endH * 60 + endM;

  const startUtc = new Date(Date.UTC(yyyy, mm - 1, dd));
  const endUtc = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (endMins <= startMins) {
    endUtc.setUTCDate(endUtc.getUTCDate() + 1);
  }

  const fmtYmd = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const pad2 = (n: number) => String(n).padStart(2, "0");

  return (
    "&dates=" +
    `${fmtYmd(startUtc)}T${pad2(startH)}${pad2(startM)}00/` +
    `${fmtYmd(endUtc)}T${pad2(endH)}${pad2(endM)}00`
  );
};

export const parseJobStartEndDates = (
  jobDate?: string | null,
  jobTime?: string | null,
): { start: Date; end: Date; isOvernight: boolean } | null => {
  const base = parseDateFromJobDate(jobDate);
  if (!base || !jobTime) return null;
  const timeMatch = String(jobTime).match(
    /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/,
  );
  if (!timeMatch) return null;

  const startH = Number(timeMatch[1]);
  const startM = Number(timeMatch[2]);
  const endH = Number(timeMatch[3]);
  const endM = Number(timeMatch[4]);

  const start = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    startH,
    startM,
    0,
    0,
  );
  const crossesDay = endH * 60 + endM <= startH * 60 + startM;
  const end = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + (crossesDay ? 1 : 0),
    endH,
    endM,
    0,
    0,
  );

  return { start, end, isOvernight: crossesDay };
};

// -----------------------------------------------------------------------------
// CONTROL TEMPORAL Y AUDITORÍA DE CIERRE (ÍTEM #29 FASE 1 + #17 FASE 2A)
// -----------------------------------------------------------------------------

const getChileDateParts = (date: Date) => {
  try {
    const parts = new Intl.DateTimeFormat("es-CL", {
      timeZone: "America/Santiago",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);

    const map: { [k: string]: string } = {};
    parts.forEach((p) => {
      if (p.type !== "literal") map[p.type] = p.value;
    });

    const rawWeekday = (map.weekday || "").replace(".", "").trim();
    const weekday = rawWeekday
      ? rawWeekday.charAt(0).toUpperCase() + rawWeekday.slice(1)
      : JS_DAYS_SHORT[date.getDay()];

    return {
      weekday,
      day: map.day || String(date.getDate()).padStart(2, "0"),
      month: map.month || String(date.getMonth() + 1).padStart(2, "0"),
      year: map.year || String(date.getFullYear()),
      hour: map.hour === "24" ? "00" : map.hour || "00",
      minute: map.minute || "00",
    };
  } catch {
    return {
      weekday: JS_DAYS_SHORT[date.getDay()],
      day: String(date.getDate()).padStart(2, "0"),
      month: String(date.getMonth() + 1).padStart(2, "0"),
      year: String(date.getFullYear()),
      hour: String(date.getHours()).padStart(2, "0"),
      minute: String(date.getMinutes()).padStart(2, "0"),
    };
  }
};

export const formatChileDateTime = (
  value?: string | Date | null,
): string => {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "";
  const p = getChileDateParts(d);
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
};

export const formatChileUnlockLabel = (
  unlockDate: Date,
  nowDate: Date,
): string => {
  const u = getChileDateParts(unlockDate);
  const n = getChileDateParts(nowDate);
  const isSameDay =
    u.year === n.year && u.month === n.month && u.day === n.day;

  if (isSameDay) {
    return `las ${u.hour}:${u.minute}`;
  }
  return `${u.weekday} ${u.day}/${u.month} · ${u.hour}:${u.minute}`;
};

export const formatCompletedByRole = (role?: string | null): string => {
  switch (String(role || "").toLowerCase()) {
    case "parent":
      return "👨‍👩‍👧 Familia";
    case "babysitter":
      return "👩‍🍼 Niñera";
    case "admin":
      return "🛡️ Soporte Admin";
    default:
      return "Registro histórico";
  }
};

export const resolveJobWindowDates = (
  job?: JobTimingInput | null,
): { start: Date; end: Date; isOvernight: boolean } | null => {
  if (!job) return null;

  if (job.scheduled_start_at && job.scheduled_end_at) {
    const start = new Date(job.scheduled_start_at);
    const end = new Date(job.scheduled_end_at);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
      const sParts = getChileDateParts(start);
      const eParts = getChileDateParts(end);
      const crossesDay =
        sParts.year !== eParts.year ||
        sParts.month !== eParts.month ||
        sParts.day !== eParts.day;
      return {
        start,
        end,
        isOvernight: crossesDay || isOvernightTimeRange(job.job_time),
      };
    }
  }

  return parseJobStartEndDates(job.job_date, job.job_time);
};

export const getJobPhaseInfo = (
  job: JobTimingInput | null | undefined,
  role: "parent" | "babysitter" | "admin",
  nowMs: number = Date.now(),
): JobPhaseInfo => {
  const nowDate = new Date(nowMs);
  const window = resolveJobWindowDates(job);
  const payStatus = String(job?.payment_status || "")
    .toLowerCase()
    .trim();
  const payMode = String(job?.payment_mode || "")
    .toLowerCase()
    .trim();
  const isPaymentCleared =
    payStatus === "held" ||
    payStatus === "ready_for_payout" ||
    payStatus === "paid_out" ||
    payStatus === "not_required" ||
    payMode === "pilot_free";
  const isPaymentLocked = role !== "admin" && !isPaymentCleared;

  if (!window) {
    return {
      phase: "unknown",
      badgeLabel: isPaymentLocked
        ? role === "parent"
          ? "⏳ Pago Protegido pendiente"
          : "⏳ Esperando pago de la familia"
        : "🗓️ Confirmado",
      badgeBg: isPaymentLocked ? "#FDF4F0" : "#EEF0F8",
      badgeColor: isPaymentLocked ? "#9E4F33" : "#333C6B",
      badgeBorder: isPaymentLocked ? "#F3D5C9" : "#D4DAE9",
      startDate: null,
      endDate: null,
      isOvernight: isOvernightTimeRange(job?.job_time),
      hasStarted: true,
      isEarlyCloseForParent: false,
      isPaymentLocked,
      canComplete: role === "admin" || isPaymentCleared,
      unlockAt: null,
      unlockLabel: "",
      completeButtonLabel: isPaymentLocked
        ? role === "parent"
          ? "🔒 Completa el Pago Protegido para activar"
          : "🔒 Esperando acreditación del pago"
        : role === "parent"
          ? "✅ Finalizar Servicio"
          : "✅ Finalizar Turno",
      blockReason: isPaymentLocked
        ? "El Pago Protegido aún no está acreditado."
        : null,
    };
  }

  const { start, end, isOvernight } = window;
  const startMs = start.getTime();
  const endMs = end.getTime();
  const sitterUnlockMs =
    endMs - BABYSITTER_CLOSE_LEAD_MINUTES * 60 * 1000;
  const sitterUnlockDate = new Date(sitterUnlockMs);

  const hasStarted = nowMs >= startMs;
  const inClosingWindow = nowMs >= sitterUnlockMs;

  let phase: JobLifecyclePhase = "scheduled";
  let badgeLabel = "🗓️ Agendado";
  let badgeBg = "#EEF0F8";
  let badgeColor = "#333C6B";
  let badgeBorder = "#D4DAE9";

  if (inClosingWindow) {
    phase = "ready_to_complete";
    badgeLabel = "🏁 Listo para finalizar";
    badgeBg = "#EEF6F4";
    badgeColor = "#2F6356";
    badgeBorder = "#C8E2DC";
  } else if (hasStarted) {
    phase = "in_progress";
    badgeLabel = "🟢 En curso";
    badgeBg = "#EEF6F4";
    badgeColor = "#2F6356";
    badgeBorder = "#C8E2DC";
  }

  if (role === "admin") {
    return {
      phase,
      badgeLabel,
      badgeBg,
      badgeColor,
      badgeBorder,
      startDate: start,
      endDate: end,
      isOvernight,
      hasStarted,
      isEarlyCloseForParent: false,
      isPaymentLocked: false,
      canComplete: true,
      unlockAt: null,
      unlockLabel: "",
      completeButtonLabel: "✅ Forzar Cierre y Payout",
      blockReason: null,
    };
  }

  if (isPaymentLocked) {
    return {
      phase,
      badgeLabel:
        role === "parent"
          ? "⏳ Pago Protegido pendiente"
          : "⏳ Esperando pago de la familia",
      badgeBg: "#FDF4F0",
      badgeColor: "#9E4F33",
      badgeBorder: "#F3D5C9",
      startDate: start,
      endDate: end,
      isOvernight,
      hasStarted,
      isEarlyCloseForParent: false,
      isPaymentLocked: true,
      canComplete: false,
      unlockAt: role === "parent" ? start : sitterUnlockDate,
      unlockLabel: "",
      completeButtonLabel:
        role === "parent"
          ? "🔒 Completa el Pago Protegido para activar"
          : "🔒 Esperando acreditación del pago",
      blockReason:
        "No se puede finalizar el turno hasta que el Pago Protegido esté acreditado.",
    };
  }

  if (role === "parent") {
    if (!hasStarted) {
      const unlockLabel = formatChileUnlockLabel(start, nowDate);
      return {
        phase,
        badgeLabel,
        badgeBg,
        badgeColor,
        badgeBorder,
        startDate: start,
        endDate: end,
        isOvernight,
        hasStarted: false,
        isEarlyCloseForParent: false,
        isPaymentLocked: false,
        canComplete: false,
        unlockAt: start,
        unlockLabel,
        completeButtonLabel: `🔒 Finalizar servicio (desde ${unlockLabel})`,
        blockReason: `Podrás finalizar el servicio una vez que comience el turno (${unlockLabel}, hora Chile).`,
      };
    }

    const isEarlyCloseForParent = !inClosingWindow;
    return {
      phase,
      badgeLabel,
      badgeBg,
      badgeColor,
      badgeBorder,
      startDate: start,
      endDate: end,
      isOvernight,
      hasStarted: true,
      isEarlyCloseForParent,
      isPaymentLocked: false,
      canComplete: true,
      unlockAt: start,
      unlockLabel: "",
      completeButtonLabel: isEarlyCloseForParent
        ? "✅ Finalizar servicio (regreso anticipado)"
        : "✅ Finalizar Servicio",
      blockReason: null,
    };
  }

  // role === "babysitter"
  if (!inClosingWindow) {
    const unlockLabel = formatChileUnlockLabel(sitterUnlockDate, nowDate);
    return {
      phase,
      badgeLabel,
      badgeBg,
      badgeColor,
      badgeBorder,
      startDate: start,
      endDate: end,
      isOvernight,
      hasStarted,
      isEarlyCloseForParent: false,
      isPaymentLocked: false,
      canComplete: false,
      unlockAt: sitterUnlockDate,
      unlockLabel,
      completeButtonLabel: `🔒 Finalizar turno (desde ${unlockLabel})`,
      blockReason: hasStarted
        ? `Podrás finalizar 30 min antes del término (${unlockLabel}). Si la familia regresó antes, pídele que marque el servicio como completado.`
        : `Podrás finalizar el turno desde 30 min antes del término (${unlockLabel}, hora Chile).`,
    };
  }

  return {
    phase,
    badgeLabel,
    badgeBg,
    badgeColor,
    badgeBorder,
    startDate: start,
    endDate: end,
    isOvernight,
    hasStarted: true,
    isEarlyCloseForParent: false,
    isPaymentLocked: false,
    canComplete: true,
    unlockAt: sitterUnlockDate,
    unlockLabel: "",
    completeButtonLabel: "✅ Finalizar Turno",
    blockReason: null,
  };
};