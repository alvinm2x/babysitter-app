export const MIN_DURATION_MINUTES = 120; // 2 hrs
export const MAX_DURATION_MINUTES = 720; // 12 hrs
export const DAY_MINUTES = 1440; // 24 hrs
export const START_TIME_MIN_MINUTES = 420; // 07:00
export const START_TIME_MAX_MINUTES = 1410; // 23:30
export const END_TIME_MAX_MINUTES = 1800; // 06:00 (+1 día)

export interface EndTimeOption {
  value: string;
  isNextDay: boolean;
  extendedMinutes: number;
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