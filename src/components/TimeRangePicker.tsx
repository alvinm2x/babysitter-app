import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { ChevronDown, Moon, Sun, Sunrise, X } from "lucide-react-native";
import { useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

export interface TimePickerOption {
  value: string;
  isNextDay?: boolean;
}

interface TimeRangePickerProps {
  startTime: string;
  endTime: string;
  startOptions: string[];
  endOptions: (string | TimePickerOption)[];
  onChangeStart: (time: string) => void;
  onChangeEnd: (time: string) => void;
  minDurationHours?: number;
  maxDurationHours?: number;
  sameDayLabel?: string;
  nextDayLabel?: string;
  isEndNextDay?: boolean;
}

const chunkIntoRows = <T,>(items: T[], cols: number): (T | null)[][] => {
  const rows: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    const slice: (T | null)[] = items.slice(i, i + cols);
    while (slice.length < cols) slice.push(null);
    rows.push(slice);
  }
  return rows;
};

const toMins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export default function TimeRangePicker({
  startTime,
  endTime,
  startOptions,
  endOptions,
  onChangeStart,
  onChangeEnd,
  minDurationHours = 2,
  maxDurationHours = 12,
  sameDayLabel,
  nextDayLabel,
  isEndNextDay = false,
}: TimeRangePickerProps) {
  const [activeField, setActiveField] = useState<"start" | "end" | null>(null);

  const normalizedEndOptions: TimePickerOption[] = endOptions.map((opt) =>
    typeof opt === "string" ? { value: opt, isNextDay: false } : opt,
  );

  const sameDayEndOptions = normalizedEndOptions.filter((o) => !o.isNextDay);
  const nextDayEndOptions = normalizedEndOptions.filter((o) => o.isNextDay);

  const morningStartOptions = startOptions.filter((t) => toMins(t) < 720);
  const afternoonStartOptions = startOptions.filter(
    (t) => toMins(t) >= 720 && toMins(t) < 1140,
  );
  const eveningStartOptions = startOptions.filter((t) => toMins(t) >= 1140);

  const handleSelectTime = (time: string) => {
    if (activeField === "start") {
      onChangeStart(time);
    } else if (activeField === "end") {
      onChangeEnd(time);
    }
    setActiveField(null);
  };

  const renderGrid = (
    items: string[],
    selectedValue: string,
    isNightTone = false,
  ) => {
    const rows = chunkIntoRows(items, 4);
    return (
      <View style={styles.gridContainer}>
        {rows.map((rowItems, rIdx) => (
          <View key={rIdx} style={styles.gridRow}>
            {rowItems.map((time, cIdx) => {
              if (!time) {
                return (
                  <View key={`spacer_${cIdx}`} style={styles.timeCellSpacer} />
                );
              }
              const isSelected = time === selectedValue;
              return (
                <TouchableOpacity
                  key={time}
                  activeOpacity={0.78}
                  onPress={() => handleSelectTime(time)}
                  style={[
                    styles.timeCell,
                    isNightTone && !isSelected && styles.timeCellNight,
                    isSelected && styles.timeCellSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.timeCellText,
                      isNightTone && !isSelected && styles.timeCellTextNight,
                      isSelected && styles.timeCellTextSelected,
                    ]}
                  >
                    {time}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <TouchableOpacity
          activeOpacity={0.78}
          style={[
            styles.selectorBox,
            activeField === "start" && styles.selectorBoxActive,
          ]}
          onPress={() => setActiveField("start")}
          accessibilityLabel="Seleccionar hora de inicio"
        >
          <View style={styles.selectorContent}>
            <Text style={styles.selectorLabel}>INICIO</Text>
            <View style={styles.selectorValueRow}>
              <Text style={styles.selectorValue}>{startTime}</Text>
            </View>
          </View>
          <ChevronDown
            size={18}
            color={COLORS.textSecondary}
            strokeWidth={1.9}
          />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.78}
          style={[
            styles.selectorBox,
            isEndNextDay && styles.selectorBoxNight,
            activeField === "end" && styles.selectorBoxActive,
          ]}
          onPress={() => setActiveField("end")}
          accessibilityLabel="Seleccionar hora de término"
        >
          <View style={styles.selectorContent}>
            <Text style={styles.selectorLabel}>TÉRMINO</Text>
            <View style={styles.selectorValueRow}>
              <Text style={styles.selectorValue}>{endTime}</Text>
              {isEndNextDay && (
                <View style={styles.nextDayPill}>
                  <Text style={styles.nextDayPillText}>+1d</Text>
                </View>
              )}
            </View>
          </View>
          <ChevronDown
            size={18}
            color={isEndNextDay ? COLORS.brandIndigo : COLORS.textSecondary}
            strokeWidth={1.9}
          />
        </TouchableOpacity>
      </View>

      <Modal
        visible={activeField !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveField(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalOverlay}
          onPress={() => setActiveField(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={styles.modalCard}
            onPress={() => {}}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {activeField === "start"
                    ? "Hora de inicio"
                    : "Hora de término"}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {activeField === "start"
                    ? "Elige a qué hora comienza el cuidado"
                    : `Mínimo ${minDurationHours} hrs · Máximo ${maxDurationHours} hrs (desde las ${startTime})`}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setActiveField(null)}
                style={styles.closeBtn}
                accessibilityLabel="Cerrar selector de hora"
              >
                <X size={16} color={COLORS.textSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.gridScroll}
            >
              {activeField === "start" ? (
                <View style={styles.sectionsWrapper}>
                  {morningStartOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeadingRow}>
                        <Sunrise
                          size={14}
                          color={COLORS.brandPeachDark}
                          strokeWidth={2}
                        />
                        <Text style={styles.sectionHeading}>
                          Mañana (07:00 – 11:30)
                        </Text>
                      </View>
                      {renderGrid(morningStartOptions, startTime)}
                    </View>
                  )}
                  {afternoonStartOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeadingRow}>
                        <Sun
                          size={14}
                          color={COLORS.statusWarn}
                          strokeWidth={2}
                        />
                        <Text style={styles.sectionHeading}>
                          Tarde (12:00 – 18:30)
                        </Text>
                      </View>
                      {renderGrid(afternoonStartOptions, startTime)}
                    </View>
                  )}
                  {eveningStartOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeadingRow}>
                        <Moon
                          size={14}
                          color={COLORS.brandIndigo}
                          strokeWidth={2}
                        />
                        <Text style={styles.nightSectionHeading}>
                          Noche (19:00 – 23:30)
                        </Text>
                      </View>
                      {renderGrid(eveningStartOptions, startTime, true)}
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.sectionsWrapper}>
                  {sameDayEndOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      {nextDayEndOptions.length > 0 && (
                        <View style={styles.sectionHeadingRow}>
                          <Sun
                            size={14}
                            color={COLORS.statusWarn}
                            strokeWidth={2}
                          />
                          <Text style={styles.sectionHeading}>
                            Mismo día
                            {sameDayLabel ? ` (${sameDayLabel})` : ""}
                          </Text>
                        </View>
                      )}
                      {renderGrid(
                        sameDayEndOptions.map((o) => o.value),
                        endTime,
                      )}
                    </View>
                  )}

                  {nextDayEndOptions.length > 0 && (
                    <View
                      style={[
                        styles.sectionBlock,
                        sameDayEndOptions.length > 0 &&
                          styles.sectionDividerTop,
                      ]}
                    >
                      <View style={styles.nightHeadingRow}>
                        <View style={styles.sectionHeadingRow}>
                          <Moon
                            size={14}
                            color={COLORS.brandIndigo}
                            strokeWidth={2}
                          />
                          <Text style={styles.nightSectionHeading}>
                            Madrugada
                            {nextDayLabel ? ` (${nextDayLabel})` : ""}
                          </Text>
                        </View>
                        <View style={styles.nightHeadingBadge}>
                          <Text style={styles.nightHeadingBadgeText}>
                            +1 día
                          </Text>
                        </View>
                      </View>
                      {renderGrid(
                        nextDayEndOptions.map((o) => o.value),
                        endTime,
                        true,
                      )}
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
  },
  row: {
    flexDirection: "row",
    width: "100%",
    gap: 10,
  },
  selectorBox: {
    flex: 1,
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.25,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  selectorBoxNight: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  selectorBoxActive: {
    borderColor: COLORS.brandIndigo,
    backgroundColor: COLORS.brandIndigoSoft,
  },
  selectorContent: {
    flex: 1,
  },
  selectorLabel: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: COLORS.textMuted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  selectorValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  selectorValue: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 15.5,
    color: COLORS.textPrimary,
  },
  nextDayPill: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  nextDayPillText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: COLORS.brandIndigo,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "78%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 18,
    ...SHADOWS.modal,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bgSubtle,
    gap: 8,
  },
  modalTitle: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  modalSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  gridScroll: {
    maxHeight: 380,
  },
  sectionsWrapper: {
    gap: 14,
    paddingBottom: 6,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionDividerTop: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  sectionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  sectionHeading: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  nightHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  nightSectionHeading: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  nightHeadingBadge: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  nightHeadingBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandIndigo,
  },
  gridContainer: {
    gap: 8,
  },
  gridRow: {
    flexDirection: "row",
    gap: 8,
  },
  timeCell: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.25,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  timeCellNight: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderColor: COLORS.brandIndigoBorder,
  },
  timeCellSelected: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  timeCellText: {
    fontFamily: FONTS.semiBold,
    fontVariant: ["tabular-nums"],
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  timeCellTextNight: {
    color: COLORS.brandIndigo,
  },
  timeCellTextSelected: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
  },
  timeCellSpacer: {
    flex: 1,
  },
});
