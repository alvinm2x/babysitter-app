import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

export interface ChipOption {
  label: string;
  value: string;
}

interface AdaptiveChipGridProps {
  options: (string | ChipOption)[];
  mode?: "single" | "multi";
  selected?: string | string[];
  onSelect: (value: string) => void;
  shape?: "pill" | "rounded";
  compact?: boolean;
  equalWidth?: boolean;
  minItemWidth?: number;
  maxVisible?: number;
  expandLabel?: string;
  collapseLabel?: string;
}

export default function AdaptiveChipGrid({
  options,
  mode = "single",
  selected,
  onSelect,
  shape = "pill",
  compact = false,
  equalWidth = false,
  minItemWidth = 86,
  maxVisible,
  expandLabel = "Ver más",
  collapseLabel = "Ver menos",
}: AdaptiveChipGridProps) {
  const [expanded, setExpanded] = useState(false);

  const normalized: ChipOption[] = options.map((opt) =>
    typeof opt === "string" ? { label: opt, value: opt } : opt,
  );

  const selectedValues: string[] = Array.isArray(selected)
    ? selected
    : selected
      ? [selected]
      : [];

  const isSelected = (val: string) => selectedValues.includes(val);

  const shouldCollapse =
    typeof maxVisible === "number" &&
    maxVisible > 0 &&
    !expanded &&
    normalized.length > maxVisible;

  let visibleOptions = normalized;
  if (shouldCollapse) {
    const baseSlice = normalized.slice(0, maxVisible);
    const baseValues = new Set(baseSlice.map((o) => o.value));
    const extraSelected = normalized.filter(
      (o) => !baseValues.has(o.value) && selectedValues.includes(o.value),
    );
    visibleOptions = [...baseSlice, ...extraSelected];
  }

  const hiddenCount = normalized.length - visibleOptions.length;
  const canToggle =
    typeof maxVisible === "number" &&
    maxVisible > 0 &&
    normalized.length > maxVisible;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.grid, compact && styles.gridCompact]}>
        {visibleOptions.map((option) => {
          const active = isSelected(option.value);
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={0.75}
              accessibilityRole={mode === "multi" ? "checkbox" : "radio"}
              accessibilityState={
                mode === "multi" ? { checked: active } : { selected: active }
              }
              style={[
                styles.chip,
                shape === "rounded" ? styles.chipRounded : styles.chipPill,
                compact && styles.chipCompact,
                equalWidth && { minWidth: minItemWidth, alignItems: "center" },
                active && styles.chipActive,
              ]}
              onPress={() => onSelect(option.value)}
            >
              <Text
                style={[
                  styles.chipText,
                  compact && styles.chipTextCompact,
                  active && styles.chipTextActive,
                ]}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}

        {canToggle && (hiddenCount > 0 || expanded) && (
          <TouchableOpacity
            activeOpacity={0.75}
            style={[
              styles.toggleChip,
              shape === "rounded" ? styles.chipRounded : styles.chipPill,
              compact && styles.chipCompact,
            ]}
            onPress={() => setExpanded((prev) => !prev)}
          >
            <Text
              style={[styles.toggleChipText, compact && styles.chipTextCompact]}
            >
              {expanded
                ? `${collapseLabel} ▲`
                : `${expandLabel} (+${hiddenCount}) ▼`}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  gridCompact: {
    gap: 6,
  },
  chip: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    justifyContent: "center",
  },
  chipPill: {
    borderRadius: 999,
  },
  chipRounded: {
    borderRadius: 10,
  },
  chipCompact: {
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  chipActive: {
    backgroundColor: "#3182CE",
    borderColor: "#3182CE",
  },
  chipText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2D3748",
    textAlign: "center",
  },
  chipTextCompact: {
    fontSize: 13,
  },
  chipTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  toggleChip: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    backgroundColor: "#F7FAF6",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#3182CE",
    justifyContent: "center",
  },
  toggleChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#3182CE",
    textAlign: "center",
  },
});
