import { supabase } from "@/utils/supabase";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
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

const GOOGLE_MAPS_JS_API_KEY = (
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_JS_API_KEY || ""
).trim();

const staticMapCache: { [key: string]: string } = {};

// Cargador singleton de Google Maps JavaScript API para Web
let googleMapsLoaderPromise: Promise<any> | null = null;
let googleMapsAuthFailed = false;
const authFailureListeners = new Set<() => void>();

const loadGoogleMapsJsApi = (apiKey: string): Promise<any> => {
  const win = typeof window !== "undefined" ? (window as any) : null;
  const doc = typeof document !== "undefined" ? (document as any) : null;

  if (!win || !doc) {
    return Promise.reject(new Error("Entorno web no disponible."));
  }

  if (googleMapsAuthFailed) {
    return Promise.reject(new Error("Error de autenticación en Maps JS API."));
  }

  if (win.google?.maps?.Map) {
    return Promise.resolve(win.google.maps);
  }

  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  // Si falla la clave o el dominio permitido, activa automáticamente el mapa estático
  const prevAuthFailure = win.gm_authFailure;
  win.gm_authFailure = () => {
    googleMapsAuthFailed = true;
    authFailureListeners.forEach((cb) => cb());
    if (typeof prevAuthFailure === "function") prevAuthFailure();
  };

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const callbackName = "__initMiBabysitterGoogleMaps";
    win[callbackName] = () => {
      if (win.google?.maps?.Map) {
        resolve(win.google.maps);
      } else {
        googleMapsLoaderPromise = null;
        reject(new Error("Google Maps JS no inicializó correctamente."));
      }
      try {
        delete win[callbackName];
      } catch {}
    };

    const existingScript = doc.getElementById("mibabysitter-gmaps-js");
    if (existingScript) {
      existingScript.remove();
    }

    const script = doc.createElement("script");
    script.id = "mibabysitter-gmaps-js";
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey,
    )}&language=es&region=CL&v=weekly&callback=${callbackName}`;

    script.onerror = () => {
      googleMapsLoaderPromise = null;
      reject(new Error("No se pudo descargar Google Maps JavaScript API."));
    };

    doc.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
};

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
  const safeRadius = Math.min(1200, Math.max(300, Number(radiusMeters) || 600));
  const hasValidCoords =
    Number.isFinite(safeLat) &&
    Number.isFinite(safeLng) &&
    safeLat !== 0 &&
    safeLng !== 0;

  const canAttemptInteractive =
    Platform.OS === "web" &&
    Boolean(GOOGLE_MAPS_JS_API_KEY) &&
    !googleMapsAuthFailed;

  const [fallbackToStatic, setFallbackToStatic] = useState<boolean>(
    !canAttemptInteractive,
  );
  const [jsLoading, setJsLoading] = useState<boolean>(canAttemptInteractive);

  const mapContainerRef = useRef<any>(null);
  const mapInstanceRef = useRef<any>(null);

  const useInteractive = canAttemptInteractive && !fallbackToStatic;

  // Respaldo estático (nativo o fallback si falla JS API)
  const cacheKey = hasValidCoords
    ? isExact
      ? `exact_${safeLat.toFixed(6)}_${safeLng.toFixed(6)}`
      : `approx_${safeLat.toFixed(5)}_${safeLng.toFixed(5)}_${safeRadius}`
    : "";

  const [imageUri, setImageUri] = useState<string | null>(
    cacheKey ? staticMapCache[cacheKey] || null : null,
  );
  const [staticLoading, setStaticLoading] = useState<boolean>(
    Boolean(!useInteractive && cacheKey && !staticMapCache[cacheKey]),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState<number>(0);

  useEffect(() => {
    if (!useInteractive) return;
    const onAuthFailure = () => {
      setFallbackToStatic(true);
      setJsLoading(false);
    };
    authFailureListeners.add(onAuthFailure);
    return () => {
      authFailureListeners.delete(onAuthFailure);
    };
  }, [useInteractive]);

  // Efecto 1: Mapa Interactivo Google Maps JS (Web)
  useEffect(() => {
    if (!useInteractive || !hasValidCoords) {
      setJsLoading(false);
      return;
    }

    let cancelled = false;
    let overlayInstance: any = null;
    let mountedContainer: any = null;

    setJsLoading(true);

    loadGoogleMapsJsApi(GOOGLE_MAPS_JS_API_KEY)
      .then((gmaps) => {
        if (cancelled || googleMapsAuthFailed) return;

        const rawNode = mapContainerRef.current;
        const containerNode =
          rawNode && typeof rawNode.appendChild === "function"
            ? rawNode
            : rawNode?._node || null;

        if (!containerNode) {
          setFallbackToStatic(true);
          return;
        }

        mountedContainer = containerNode;
        containerNode.innerHTML = "";

        const center = { lat: safeLat, lng: safeLng };
        const map = new gmaps.Map(containerNode, {
          center,
          zoom: isExact ? 16 : 14,
          minZoom: 11,
          maxZoom: isExact ? 19 : 16,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          zoomControl: true,
          gestureHandling: "cooperative",
        });

        mapInstanceRef.current = map;

        if (isExact) {
          overlayInstance = new gmaps.Marker({
            position: center,
            map,
            title: addressLabel || commune || "Ubicación confirmada",
          });
        } else {
          overlayInstance = new gmaps.Circle({
            map,
            center,
            radius: safeRadius,
            strokeColor: "#3182CE",
            strokeOpacity: 0.85,
            strokeWeight: 2,
            fillColor: "#3182CE",
            fillOpacity: 0.22,
            clickable: false,
          });
        }

        setJsLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackToStatic(true);
          setJsLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (overlayInstance && typeof overlayInstance.setMap === "function") {
        overlayInstance.setMap(null);
      }
      if (mountedContainer) {
        mountedContainer.innerHTML = "";
      }
      mapInstanceRef.current = null;
    };
  }, [
    useInteractive,
    hasValidCoords,
    isExact,
    safeLat,
    safeLng,
    safeRadius,
    addressLabel,
    commune,
  ]);

  // Efecto 2: Mapa Estático de Respaldo (solo corre si no se usa el interactivo)
  useEffect(() => {
    if (useInteractive || !hasValidCoords || !cacheKey) {
      setStaticLoading(false);
      return;
    }

    if (staticMapCache[cacheKey]) {
      setImageUri(staticMapCache[cacheKey]);
      setStaticLoading(false);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;

    const loadStaticMap = async () => {
      setStaticLoading(true);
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
        if (!cancelled) setStaticLoading(false);
      }
    };

    loadStaticMap();

    return () => {
      cancelled = true;
    };
  }, [
    useInteractive,
    cacheKey,
    hasValidCoords,
    isExact,
    safeLat,
    safeLng,
    safeRadius,
    retryTick,
  ]);

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.panTo({ lat: safeLat, lng: safeLng });
    map.setZoom(isExact ? 16 : 14);
  };

  if (!hasValidCoords) return null;

  return (
    <View style={[styles.container, isExact && styles.containerExact]}>
      <View style={[styles.mapFrame, isExact && styles.mapFrameExact]}>
        {useInteractive ? (
          <>
            <View ref={mapContainerRef} style={styles.mapCanvas} />

            {jsLoading ? (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator
                  size="small"
                  color={isExact ? "#2f855a" : "#3182ce"}
                />
                <Text
                  style={[styles.stateText, isExact && styles.stateTextExact]}
                >
                  {isExact
                    ? "Cargando mapa interactivo..."
                    : "Cargando sector interactivo..."}
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.recenterBtn}
                onPress={handleRecenter}
                activeOpacity={0.85}
              >
                <Text style={styles.recenterBtnText}>🎯 Centrar</Text>
              </TouchableOpacity>
            )}
          </>
        ) : staticLoading ? (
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
        {useInteractive && !jsLoading && (
          <Text style={styles.interactiveHint}>
            Usa + / - o dos dedos para hacer zoom y mover el mapa
          </Text>
        )}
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
    height: 235,
    backgroundColor: "#ebf8ff",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  mapFrameExact: {
    backgroundColor: "#f0fff4",
  },
  mapCanvas: {
    width: "100%",
    height: "100%",
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(255,255,255,0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    gap: 8,
  },
  recenterBtn: {
    position: "absolute",
    top: 10,
    left: 10,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e0",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  recenterBtnText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#2d3748",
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
  interactiveHint: {
    fontSize: 10,
    color: "#718096",
    textAlign: "center",
    marginTop: 2,
  },
});
