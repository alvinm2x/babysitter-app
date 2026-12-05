import { useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface TimeRangePickerProps {
  startTime: string;
  endTime: string;
  startOptions: string[];
  endOptions: string[];
  onChangeStart: (time: string) => void;
  onChangeEnd: (time: string) => void;
  minDurationHours?: number;
}

const chunkIntoRows = (items: string[], cols: number): (string | null)[][] => {
  const rows: (string | null)[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    const slice: (string | null)[] = items.slice(i, i + cols);
    while (slice.length < cols) slice.push(null);
    rows.push(slice);
  }
  return rows;
};

export default function TimeRangePicker({
  startTime,
  endTime,
  startOptions,
  endOptions,
  onChangeStart,
  onChangeEnd,
  minDurationHours = 2,
}: TimeRangePickerProps) {
  const [activeField, setActiveField] = useState<"start" | "end" | null>(null);

  const options = activeField === "start" ? startOptions : endOptions;
  const selectedValue = activeField === "start" ? startTime : endTime;
  const rows = chunkIntoRows(options, 4);

  const handleSelectTime = (time: string) => {
    if (activeField === "start") {
      onChangeStart(time);
    } else if (activeField === "end") {
      onChangeEnd(time);
    }
    setActiveField(null);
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
          <View style={styles.selectorTextGroup}>
            <Text style={styles.selectorPrefix}>Inicio: </Text>
            <Text style={styles.selectorValue}>{startTime}</Text>
          </View>
          <Text style={styles.chevron}>⌄</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          style={[
            styles.selectorBox,
            activeField === "end" && styles.selectorBoxActive,
          ]}
          onPress={() => setActiveField("end")}
          accessibilityLabel="Seleccionar hora de término"
        >
          <View style={styles.selectorTextGroup}>
            <Text style={styles.selectorPrefix}>Término: </Text>
            <Text style={styles.selectorValue}>{endTime}</Text>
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
                    : `Mínimo ${minDurationHours} hrs (desde las ${startTime})`}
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
              <View style={styles.gridContainer}>
                {rows.map((rowItems, rIdx) => (
                  <View key={rIdx} style={styles.gridRow}>
                    {rowItems.map((time, cIdx) => {
                      if (!time) {
                        return (
                          <View
                            key={`spacer_${cIdx}`}
                            style={styles.timeCellSpacer}
                          />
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
                            isSelected && styles.timeCellSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.timeCellText,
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
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#CBD5E0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectorBoxActive: {
    borderColor: "#3182CE",
    backgroundColor: "#F7FAFC",
  },
  selectorTextGroup: {
    flexDirection: "row",
    alignItems: "baseline",
    flexShrink: 1,
  },
  selectorPrefix: {
    fontSize: 13,
    fontWeight: "600",
    color: "#718096",
  },
  selectorValue: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#1A202C",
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
    maxHeight: "75%",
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
    maxHeight: 320,
  },
  gridContainer: {
    gap: 8,
    paddingBottom: 4,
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
  timeCellSelected: {
    backgroundColor: "#3182CE",
    borderColor: "#3182CE",
  },
  timeCellText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2D3748",
  },
  timeCellTextSelected: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  timeCellSpacer: {
    flex: 1,
  },
});
