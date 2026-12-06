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
                  activeOpacity={0.75}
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
          activeOpacity={0.75}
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
          <Text style={styles.chevron}>⌄</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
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
          <Text style={styles.chevron}>⌄</Text>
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
                <Text style={styles.closeBtnText}>×</Text>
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
                      <Text style={styles.sectionHeading}>
                        🌅 Mañana (07:00 – 11:30)
                      </Text>
                      {renderGrid(morningStartOptions, startTime)}
                    </View>
                  )}
                  {afternoonStartOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      <Text style={styles.sectionHeading}>
                        ☀️ Tarde (12:00 – 18:30)
                      </Text>
                      {renderGrid(afternoonStartOptions, startTime)}
                    </View>
                  )}
                  {eveningStartOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      <Text style={styles.sectionHeading}>
                        🌙 Noche (19:00 – 23:30)
                      </Text>
                      {renderGrid(eveningStartOptions, startTime, true)}
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.sectionsWrapper}>
                  {sameDayEndOptions.length > 0 && (
                    <View style={styles.sectionBlock}>
                      {nextDayEndOptions.length > 0 && (
                        <Text style={styles.sectionHeading}>
                          ☀️ Mismo día{sameDayLabel ? ` (${sameDayLabel})` : ""}
                        </Text>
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
                        <Text style={styles.nightSectionHeading}>
                          🌙 Madrugada
                          {nextDayLabel ? ` (${nextDayLabel})` : ""}
                        </Text>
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
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#CBD5E0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selectorBoxNight: {
    backgroundColor: "#F7FAFC",
    borderColor: "#90CDF4",
  },
  selectorBoxActive: {
    borderColor: "#3182CE",
    backgroundColor: "#F7FAFC",
  },
  selectorContent: {
    flex: 1,
  },
  selectorLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#718096",
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  selectorValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  selectorValue: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1A202C",
  },
  nextDayPill: {
    backgroundColor: "#EBF8FF",
    borderWidth: 1,
    borderColor: "#90CDF4",
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  nextDayPillText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#2B6CB0",
  },
  chevron: {
    fontSize: 18,
    color: "#718096",
    marginLeft: 4,
    marginTop: -4,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "78%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 18,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#EDF2F7",
    gap: 8,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "bold",
    color: "#1A202C",
  },
  modalSubtitle: {
    fontSize: 12,
    color: "#718096",
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#EDF2F7",
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtnText: {
    fontSize: 20,
    color: "#4A5568",
    lineHeight: 22,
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
    borderTopColor: "#E2E8F0",
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: "700",
    color: "#4A5568",
    paddingHorizontal: 2,
  },
  nightHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  nightSectionHeading: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2B6CB0",
  },
  nightHeadingBadge: {
    backgroundColor: "#EBF8FF",
    borderWidth: 1,
    borderColor: "#90CDF4",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  nightHeadingBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#2B6CB0",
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
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  timeCellNight: {
    backgroundColor: "#F0F5FF",
    borderColor: "#BEE3F8",
  },
  timeCellSelected: {
    backgroundColor: "#3182CE",
    borderColor: "#3182CE",
  },
  timeCellText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2D3748",
  },
  timeCellTextNight: {
    color: "#2B6CB0",
  },
  timeCellTextSelected: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  timeCellSpacer: {
    flex: 1,
  },
});
