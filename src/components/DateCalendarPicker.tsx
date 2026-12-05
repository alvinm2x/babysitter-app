import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

export interface SelectedDateInfo {
  label: string;
  value: string;
  dayName: string;
}

interface DateCalendarPickerProps {
  selectedDate: SelectedDateInfo;
  onSelectDate: (dateInfo: SelectedDateInfo) => void;
  maxDaysAhead?: number;
  availableDateKeys?: Set<string>;
}

const JS_DAYS_MAP = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

const SHORT_DAYS_UPPER = ["DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"];

const MONTHS_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const WEEKDAY_HEADERS = ["L", "M", "M", "J", "V", "S", "D"];

const stripTime = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate());

const addDays = (d: Date, days: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

const diffInDays = (a: Date, b: Date) => {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 86400000);
};

export const toDateKey = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

export const buildDateInfo = (
  date: Date,
  todayRef: Date = new Date(),
): SelectedDateInfo => {
  const cleanDate = stripTime(date);
  const cleanToday = stripTime(todayRef);
  const dayName = JS_DAYS_MAP[cleanDate.getDay()];
  const dd = String(cleanDate.getDate()).padStart(2, "0");
  const mm = String(cleanDate.getMonth() + 1).padStart(2, "0");
  const yyyy = cleanDate.getFullYear();
  const offset = diffInDays(cleanDate, cleanToday);
  const shortDay = dayName.slice(0, 3);

  return {
    label:
      offset === 0
        ? "Hoy"
        : offset === 1
          ? "Mañana"
          : `${shortDay} ${dd}/${mm}`,
    value: `${dayName} ${dd}/${mm}/${yyyy}`,
    dayName,
  };
};

const parseSelectedDateValue = (value?: string): Date | null => {
  if (!value) return null;
  const match = value.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  if (!dd || !mm || !yyyy) return null;
  return new Date(yyyy, mm - 1, dd);
};

export default function DateCalendarPicker({
  selectedDate,
  onSelectDate,
  maxDaysAhead = 30,
  availableDateKeys,
}: DateCalendarPickerProps) {
  const today = useMemo(() => stripTime(new Date()), []);
  const maxDate = useMemo(
    () => addDays(today, Math.max(6, maxDaysAhead)),
    [today, maxDaysAhead],
  );

  const selectedDateObj = useMemo(() => {
    const parsed = parseSelectedDateValue(selectedDate?.value);
    return parsed ? stripTime(parsed) : today;
  }, [selectedDate?.value, today]);

  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selectedDateObj.getFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDateObj.getMonth());

  useEffect(() => {
    setViewYear(selectedDateObj.getFullYear());
    setViewMonth(selectedDateObj.getMonth());
  }, [selectedDateObj]);

  // Ventana de 7 días para la tira compacta:
  // Por defecto Hoy..Hoy+6; si elige una fecha lejana, centra la ventana sin dejar días inválidos
  const weekStripDays = useMemo(() => {
    const selectedOffset = diffInDays(selectedDateObj, today);
    let startOffset = 0;

    if (selectedOffset >= 7) {
      const mondayIndex = (selectedDateObj.getDay() + 6) % 7;
      const mondayOffset = selectedOffset - mondayIndex;
      const maxStartOffset = Math.max(0, maxDaysAhead - 6);
      startOffset = Math.max(0, Math.min(mondayOffset, maxStartOffset));
    }

    return Array.from({ length: 7 }, (_, i) => addDays(today, startOffset + i));
  }, [selectedDateObj, today, maxDaysAhead]);

  const isShiftedFromCurrentWeek = diffInDays(weekStripDays[0], today) > 0;

  const minMonthKey = today.getFullYear() * 12 + today.getMonth();
  const maxMonthKey = maxDate.getFullYear() * 12 + maxDate.getMonth();
  const currentMonthKey = viewYear * 12 + viewMonth;
  const canGoPrevMonth = currentMonthKey > minMonthKey;
  const canGoNextMonth = currentMonthKey < maxMonthKey;

  const handlePrevMonth = () => {
    if (!canGoPrevMonth) return;
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const monthWeeks = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Lunes = 0 ... Domingo = 6
    const leadingEmpty = (firstDayOfMonth.getDay() + 6) % 7;

    const cells: (Date | null)[] = [];
    for (let i = 0; i < leadingEmpty; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push(new Date(viewYear, viewMonth, day));
    }
    while (cells.length % 7 !== 0) cells.push(null);

    const weeks: (Date | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [viewYear, viewMonth]);

  const selectedKey = toDateKey(selectedDateObj);
  const todayKey = toDateKey(today);

  const stripMonthLabel = `${MONTHS_ES[selectedDateObj.getMonth()]} ${selectedDateObj.getFullYear()}`;
  const calendarMonthLabel = `${MONTHS_ES[viewMonth]} ${viewYear}`;

  const handleSelectDay = (date: Date) => {
    onSelectDate(buildDateInfo(date, today));
  };

  if (isCalendarOpen) {
    return (
      <View style={styles.calendarBox}>
        <View style={styles.calendarHeader}>
          <TouchableOpacity
            style={[
              styles.monthArrowBtn,
              !canGoPrevMonth && styles.monthArrowBtnDisabled,
            ]}
            onPress={handlePrevMonth}
            disabled={!canGoPrevMonth}
            accessibilityLabel="Mes anterior"
          >
            <Text
              style={[
                styles.monthArrowText,
                !canGoPrevMonth && styles.monthArrowTextDisabled,
              ]}
            >
              ‹
            </Text>
          </TouchableOpacity>

          <Text style={styles.calendarMonthTitle}>{calendarMonthLabel}</Text>

          <TouchableOpacity
            style={[
              styles.monthArrowBtn,
              !canGoNextMonth && styles.monthArrowBtnDisabled,
            ]}
            onPress={handleNextMonth}
            disabled={!canGoNextMonth}
            accessibilityLabel="Mes siguiente"
          >
            <Text
              style={[
                styles.monthArrowText,
                !canGoNextMonth && styles.monthArrowTextDisabled,
              ]}
            >
              ›
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.weekdayRow}>
          {WEEKDAY_HEADERS.map((letter, idx) => (
            <View key={idx} style={styles.weekdayCell}>
              <Text style={styles.weekdayText}>{letter}</Text>
            </View>
          ))}
        </View>

        <View style={styles.weeksContainer}>
          {monthWeeks.map((week, wIdx) => (
            <View key={wIdx} style={styles.weekRow}>
              {week.map((day, dIdx) => {
                if (!day) {
                  return <View key={`empty_${dIdx}`} style={styles.dayCell} />;
                }

                const key = toDateKey(day);
                const offset = diffInDays(day, today);
                const isDisabled = offset < 0 || offset > maxDaysAhead;
                const isSelected = key === selectedKey;
                const isToday = key === todayKey;
                const hasDot = Boolean(
                  !isDisabled &&
                  availableDateKeys &&
                  availableDateKeys.has(key),
                );

                return (
                  <View key={key} style={styles.dayCell}>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      disabled={isDisabled}
                      onPress={() => handleSelectDay(day)}
                      style={[
                        styles.dayCircle,
                        isToday && !isSelected && styles.dayCircleToday,
                        isSelected && styles.dayCircleSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayNumberText,
                          isDisabled && styles.dayNumberDisabled,
                          isToday && !isSelected && styles.dayNumberToday,
                          isSelected && styles.dayNumberSelected,
                        ]}
                      >
                        {day.getDate()}
                      </Text>
                      {hasDot && (
                        <View
                          style={[
                            styles.availabilityDot,
                            isSelected && styles.availabilityDotSelected,
                          ]}
                        />
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ))}
        </View>

        <View style={styles.calendarFooter}>
          <View style={styles.calendarFooterInfo}>
            <Text style={styles.calendarSelectedHint}>
              {selectedDate.value}
            </Text>
            <Text style={styles.calendarHorizonHint}>
              Reservas hasta {maxDaysAhead} días
            </Text>
          </View>
          <TouchableOpacity
            style={styles.doneButton}
            onPress={() => setIsCalendarOpen(false)}
          >
            <Text style={styles.doneButtonText}>Listo</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.stripWrapper}>
      <View style={styles.stripSubheader}>
        <Text style={styles.stripMonthText}>{stripMonthLabel}</Text>
        <View style={styles.stripActions}>
          {isShiftedFromCurrentWeek && (
            <TouchableOpacity
              onPress={() => handleSelectDay(today)}
              style={styles.jumpTodayBtn}
            >
              <Text style={styles.jumpTodayText}>Ir a hoy</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => setIsCalendarOpen(true)}>
            <Text style={styles.toggleCalendarLink}>Ver calendario</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.stripRow}>
        {weekStripDays.map((day) => {
          const key = toDateKey(day);
          const isSelected = key === selectedKey;
          const isToday = key === todayKey;
          const shortUpper = SHORT_DAYS_UPPER[day.getDay()];

          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.75}
              onPress={() => handleSelectDay(day)}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              style={[
                styles.stripTile,
                isToday && !isSelected && styles.stripTileToday,
                isSelected && styles.stripTileSelected,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.stripWeekdayText,
                  isSelected && styles.stripWeekdayTextSelected,
                ]}
              >
                {shortUpper}
              </Text>
              <Text
                style={[
                  styles.stripNumberText,
                  isSelected && styles.stripNumberTextSelected,
                ]}
              >
                {day.getDate()}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.stripSubTag,
                  isSelected && styles.stripSubTagSelected,
                  !isToday && styles.stripSubTagHidden,
                ]}
              >
                Hoy
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stripWrapper: {
    width: "100%",
  },
  stripSubheader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  stripMonthText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2D3748",
  },
  stripActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  jumpTodayBtn: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: "#EBF8FF",
  },
  jumpTodayText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2B6CB0",
  },
  toggleCalendarLink: {
    fontSize: 13,
    fontWeight: "700",
    color: "#3182CE",
  },
  stripRow: {
    flexDirection: "row",
    width: "100%",
    gap: 6,
  },
  stripTile: {
    flex: 1,
    minHeight: 68,
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  stripTileToday: {
    borderColor: "#90CDF4",
    backgroundColor: "#F7FAFC",
  },
  stripTileSelected: {
    backgroundColor: "#3182CE",
    borderColor: "#3182CE",
  },
  stripWeekdayText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#718096",
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  stripWeekdayTextSelected: {
    color: "#EBF8FF",
  },
  stripNumberText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1A202C",
    lineHeight: 22,
  },
  stripNumberTextSelected: {
    color: "#FFFFFF",
  },
  stripSubTag: {
    fontSize: 10,
    fontWeight: "700",
    color: "#3182CE",
    marginTop: 2,
  },
  stripSubTagSelected: {
    color: "#EBF8FF",
  },
  stripSubTagHidden: {
    opacity: 0,
  },

  calendarBox: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
  },
  calendarHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  calendarMonthTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1A202C",
  },
  monthArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#F7FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  monthArrowBtnDisabled: {
    opacity: 0.35,
  },
  monthArrowText: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#2D3748",
    lineHeight: 22,
  },
  monthArrowTextDisabled: {
    color: "#A0AEC0",
  },
  weekdayRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  weekdayCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 4,
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#718096",
  },
  weeksContainer: {
    gap: 4,
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  dayCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  dayCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircleToday: {
    backgroundColor: "#EBF8FF",
    borderWidth: 1.5,
    borderColor: "#90CDF4",
  },
  dayCircleSelected: {
    backgroundColor: "#3182CE",
  },
  dayNumberText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1A202C",
  },
  dayNumberDisabled: {
    color: "#CBD5E0",
    fontWeight: "400",
  },
  dayNumberToday: {
    color: "#2B6CB0",
    fontWeight: "700",
  },
  dayNumberSelected: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  availabilityDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#3182CE",
    marginTop: 1,
  },
  availabilityDotSelected: {
    backgroundColor: "#FFFFFF",
  },
  calendarFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#EDF2F7",
    gap: 10,
  },
  calendarFooterInfo: {
    flex: 1,
  },
  calendarSelectedHint: {
    fontSize: 13,
    fontWeight: "700",
    color: "#2D3748",
  },
  calendarHorizonHint: {
    fontSize: 11,
    color: "#718096",
    marginTop: 2,
  },
  doneButton: {
    backgroundColor: "#3182CE",
    paddingVertical: 9,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  doneButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "bold",
  },
});
