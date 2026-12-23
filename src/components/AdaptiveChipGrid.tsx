import { COLORS, FONTS, RADII } from "@/theme/tokens";
import { ChevronDown, ChevronUp } from "lucide-react-native";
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
              activeOpacity={0.78}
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
            activeOpacity={0.78}
            style={[
              styles.toggleChip,
              shape === "rounded" ? styles.chipRounded : styles.chipPill,
              compact && styles.chipCompact,
            ]}
            onPress={() => setExpanded((prev) => !prev)}
          >
            <View style={styles.toggleInner}>
              <Text
                style={[
                  styles.toggleChipText,
                  compact && styles.chipTextCompact,
                ]}
              >
                {expanded ? collapseLabel : `${expandLabel} (+${hiddenCount})`}
              </Text>
              {expanded ? (
                <ChevronUp
                  size={14}
                  color={COLORS.brandIndigo}
                  strokeWidth={2.2}
                />
              ) : (
                <ChevronDown
                  size={14}
                  color={COLORS.brandIndigo}
                  strokeWidth={2.2}
                />
              )}
            </View>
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
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.25,
    borderColor: COLORS.borderSubtle,
    justifyContent: "center",
  },
  chipPill: {
    borderRadius: RADII.pill,
  },
  chipRounded: {
    borderRadius: RADII.md,
  },
  chipCompact: {
    minHeight: 36,
    paddingVertical: 7,
    paddingHorizontal: 11,
  },
  chipActive: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  chipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    textAlign: "center",
  },
  chipTextCompact: {
    fontSize: 12.5,
  },
  chipTextActive: {
    fontFamily: FONTS.bold,
    color: COLORS.textInverse,
  },
  toggleChip: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1.25,
    borderStyle: "dashed",
    borderColor: COLORS.brandIndigoBorder,
    justifyContent: "center",
  },
  toggleInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  toggleChipText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandIndigo,
    textAlign: "center",
  },
});
