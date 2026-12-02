import { supabase } from "@/utils/supabase";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface ApproxLocationMapProps {
  mode?: "approx" | "exact";
  approxLat?: number;
  approxLng?: number;
  lat?: number;
  lng?: number;
  commune?: string;
  addressLabel?: string;
  radiusMeters?: number;
}

const staticMapCache: { [key: string]: string } = {};

export default function ApproxLocationMap({
  mode = "approx",
  approxLat,
  approxLng,
  lat,
  lng,
  commune,
  addressLabel,
  radiusMeters = 600,
}: ApproxLocationMapProps) {
  const isExact = mode === "exact";
  const safeLat = Number(isExact ? lat : approxLat);
  const safeLng = Number(isExact ? lng : approxLng);
  const safeRadius = Number(radiusMeters) || 600;
  const hasValidCoords =
    Number.isFinite(safeLat) &&
    Number.isFinite(safeLng) &&
    safeLat !== 0 &&
    safeLng !== 0;

  const cacheKey = hasValidCoords
    ? isExact
      ? `exact_${safeLat.toFixed(6)}_${safeLng.toFixed(6)}`
      : `approx_${safeLat.toFixed(5)}_${safeLng.toFixed(5)}_${safeRadius}`
    : "";

  const [imageUri, setImageUri] = useState<string | null>(
    cacheKey ? staticMapCache[cacheKey] || null : null,
  );
  const [loading, setLoading] = useState<boolean>(
    Boolean(cacheKey && !staticMapCache[cacheKey]),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState<number>(0);

  useEffect(() => {
    if (!hasValidCoords || !cacheKey) {
      setLoading(false);
      return;
    }

    if (staticMapCache[cacheKey]) {
      setImageUri(staticMapCache[cacheKey]);
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;

    const loadStaticMap = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const body = isExact
          ? {
              action: "static_map",
              mode: "exact",
              lat: safeLat,
              lng: safeLng,
            }
          : {
              action: "static_map",
              mode: "approx",
              approxLat: safeLat,
              approxLng: safeLng,
              radiusMeters: safeRadius,
            };

        const { data, error } = await supabase.functions.invoke(
          "google-places-proxy",
          { body },
        );

        if (cancelled) return;

        const resolvedDataUrl = data?.imageDataUrl || data?.imageDataUri;
        if (error || !resolvedDataUrl) {
          setErrorMsg(
            data?.error ||
              "No pudimos cargar el mapa de referencia en este momento.",
          );
          return;
        }

        staticMapCache[cacheKey] = resolvedDataUrl;
        setImageUri(resolvedDataUrl);
      } catch {
        if (!cancelled) {
          setErrorMsg("Error de conexión al cargar el mapa.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadStaticMap();

    return () => {
      cancelled = true;
    };
  }, [
    cacheKey,
    hasValidCoords,
    isExact,
    safeLat,
    safeLng,
    safeRadius,
    retryTick,
  ]);

  if (!hasValidCoords) return null;

  return (
    <View style={[styles.container, isExact && styles.containerExact]}>
      <View style={[styles.mapFrame, isExact && styles.mapFrameExact]}>
        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator
              size="small"
              color={isExact ? "#2f855a" : "#3182ce"}
            />
            <Text style={[styles.stateText, isExact && styles.stateTextExact]}>
              {isExact
                ? "Cargando ubicación exacta en Google Maps..."
                : "Cargando sector en Google Maps..."}
            </Text>
          </View>
        ) : errorMsg || !imageUri ? (
          <View style={styles.stateBox}>
            <Text style={styles.errorText}>
              {errorMsg || "Mapa no disponible."}
            </Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => setRetryTick((t) => t + 1)}
            >
              <Text style={styles.retryBtnText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <Image
            source={{ uri: imageUri }}
            style={styles.mapImage}
            resizeMode="cover"
          />
        )}
      </View>

      <View style={[styles.captionBar, isExact && styles.captionBarExact]}>
        <Text style={[styles.captionText, isExact && styles.captionTextExact]}>
          {isExact
            ? `📍 Ubicación exacta confirmada${
                addressLabel
                  ? ` • ${addressLabel}`
                  : commune
                    ? ` • ${commune}`
                    : ""
              }`
            : `🔵 Zona aproximada (~${safeRadius} m)${
                commune ? ` • ${commune}` : ""
              } • Dirección exacta protegida`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    borderRadius: 10,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#bee3f8",
    backgroundColor: "#ebf8ff",
    marginTop: 8,
    marginBottom: 4,
  },
  containerExact: {
    borderColor: "#9ae6b4",
    backgroundColor: "#f0fff4",
  },
  mapFrame: {
    width: "100%",
    height: 195,
    backgroundColor: "#ebf8ff",
    justifyContent: "center",
    alignItems: "center",
  },
  mapFrameExact: {
    backgroundColor: "#f0fff4",
  },
  mapImage: {
    width: "100%",
    height: "100%",
  },
  stateBox: {
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    gap: 8,
  },
  stateText: {
    fontSize: 12,
    color: "#2b6cb0",
    fontWeight: "600",
  },
  stateTextExact: {
    color: "#2f855a",
  },
  errorText: {
    fontSize: 12,
    color: "#9c4221",
    textAlign: "center",
  },
  retryBtn: {
    backgroundColor: "#3182ce",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  retryBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "bold",
  },
  captionBar: {
    backgroundColor: "#ffffff",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopColor: "#bee3f8",
  },
  captionBarExact: {
    borderTopColor: "#c6f6d5",
  },
  captionText: {
    fontSize: 11,
    color: "#2c5282",
    fontWeight: "600",
    textAlign: "center",
  },
  captionTextExact: {
    color: "#22543d",
  },
});
