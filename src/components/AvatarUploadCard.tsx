import SitterAvatar from "@/components/SitterAvatar";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import {
  CropParams,
  LoadedWebImage,
  deleteBabysitterAvatar,
  drawCroppedAvatarOnCanvas,
  exportCroppedAvatarBlob,
  loadWebImageFromFile,
  uploadBabysitterAvatar,
} from "@/utils/avatarUtils";
import { VerificationStatus } from "@/utils/verificationUtils";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  EyeOff,
  Lock,
  Move,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface AvatarUploadCardProps {
  babysitterId: string;
  firstName: string;
  lastName: string;
  avatarPath: string | null;
  verificationStatus: VerificationStatus;
  hasImminentConfirmedShift: boolean;
  onAvatarUpdated: (
    nextPath: string | null,
    nextNeedsRecheck?: boolean,
  ) => void;
}

const PREVIEW_CANVAS_SIZE = 220;

const showErrorAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function AvatarUploadCard({
  babysitterId,
  firstName,
  lastName,
  avatarPath,
  verificationStatus,
  hasImminentConfirmedShift,
  onAvatarUpdated,
}: AvatarUploadCardProps) {
  const [loadedImage, setLoadedImage] = useState<LoadedWebImage | null>(null);
  const [cropParams, setCropParams] = useState<CropParams>({
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signedPreviewUrl, setSignedPreviewUrl] = useState<string | null>(null);
  const [inlineFeedback, setInlineFeedback] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    baseOffsetX: number;
    baseOffsetY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    baseOffsetX: 0,
    baseOffsetY: 0,
  });
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isApproved = verificationStatus === "approved";
  const isReplaceLocked24h = Boolean(avatarPath && hasImminentConfirmedShift);
  const canDeletePhoto = Boolean(avatarPath && !isApproved);

  const getPanLimits = (img: LoadedWebImage | null, zoom: number) => {
    if (!img) return { maxPanX: 0, maxPanY: 0 };
    const baseScale = Math.max(
      PREVIEW_CANVAS_SIZE / img.width,
      PREVIEW_CANVAS_SIZE / img.height,
    );
    const scale = baseScale * zoom;
    return {
      maxPanX: Math.max(0, (img.width * scale - PREVIEW_CANVAS_SIZE) / 2),
      maxPanY: Math.max(0, (img.height * scale - PREVIEW_CANVAS_SIZE) / 2),
    };
  };

  const { maxPanX: currentMaxPanX, maxPanY: currentMaxPanY } = getPanLimits(
    loadedImage,
    cropParams.zoom,
  );
  const canPan = currentMaxPanX > 1 || currentMaxPanY > 1;

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      if (loadedImage?.objectUrl) {
        URL.revokeObjectURL(loadedImage.objectUrl);
      }
    };
  }, [loadedImage]);

  useEffect(() => {
    if (!loadedImage || !canvasRef.current) return;
    drawCroppedAvatarOnCanvas(canvasRef.current, loadedImage.image, cropParams);
  }, [loadedImage, cropParams]);

  const showTempFeedback = (msg: string) => {
    setInlineFeedback(msg);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setInlineFeedback(null);
    }, 4500);
  };

  const closeCropper = () => {
    if (loadedImage?.objectUrl) {
      URL.revokeObjectURL(loadedImage.objectUrl);
    }
    setIsDragging(false);
    setLoadedImage(null);
    setCropParams({ zoom: 1, offsetX: 0, offsetY: 0 });
  };

  const handlePickPhoto = () => {
    if (!babysitterId) return;

    if (isReplaceLocked24h) {
      showErrorAlert(
        "Cambio bloqueado temporalmente",
        "Tienes un turno confirmado dentro de las próximas 24 horas. Podrás actualizar tu foto cuando finalice el turno.",
      );
      return;
    }

    if (Platform.OS !== "web" || typeof document === "undefined") {
      showErrorAlert(
        "Disponible en la versión web",
        "Por ahora puedes subir o actualizar tu foto de perfil desde mibabysitter.cl en tu navegador.",
      );
      return;
    }

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;

      try {
        const loaded = await loadWebImageFromFile(file);
        setCropParams({ zoom: 1, offsetX: 0, offsetY: 0 });
        setLoadedImage(loaded);
      } catch (err: any) {
        showErrorAlert(
          "No pudimos usar esta foto",
          err?.message || "Prueba con otra imagen JPG o PNG.",
        );
      }
    };
    input.click();
  };

  const handleSaveCroppedPhoto = async () => {
    if (!loadedImage || !babysitterId || uploading) return;

    setUploading(true);
    try {
      const blob = await exportCroppedAvatarBlob(loadedImage.image, cropParams);
      const {
        avatarPath: savedPath,
        signedUrl,
        needsRecheck,
      } = await uploadBabysitterAvatar(babysitterId, blob, avatarPath);

      setSignedPreviewUrl(signedUrl);
      closeCropper();
      onAvatarUpdated(savedPath, needsRecheck);

      showTempFeedback(
        isApproved
          ? "Foto actualizada. Sigues activa mientras el equipo revisa el cambio."
          : "Foto guardada. Será revisada junto con tu perfil.",
      );
    } catch (err: any) {
      showErrorAlert(
        "No se pudo guardar la foto",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePhoto = () => {
    if (!avatarPath || !canDeletePhoto || deleting) return;

    const runDelete = async () => {
      setDeleting(true);
      try {
        await deleteBabysitterAvatar(babysitterId, avatarPath);
        setSignedPreviewUrl(null);
        onAvatarUpdated(null);
        showTempFeedback("Foto eliminada de tu perfil.");
      } catch (err: any) {
        showErrorAlert(
          "No se pudo eliminar",
          err?.message || "Intenta nuevamente.",
        );
      } finally {
        setDeleting(false);
      }
    };

    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(
          "¿Eliminar tu foto de perfil? Recuerda que necesitaremos una foto tuya para aprobar tu perfil en Screening.",
        )
      ) {
        runDelete();
      }
      return;
    }

    Alert.alert(
      "Eliminar foto de perfil",
      "Recuerda que necesitaremos una foto tuya para aprobar tu perfil en Screening.",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Eliminar", style: "destructive", onPress: runDelete },
      ],
    );
  };

  const handleZoomStep = (delta: number) => {
    setCropParams((prev) => {
      const nextZoom = Number(
        Math.min(2.5, Math.max(1, prev.zoom + delta)).toFixed(2),
      );
      return {
        ...prev,
        zoom: nextZoom,
        ...(nextZoom === 1 && loadedImage?.width === loadedImage?.height
          ? { offsetX: 0, offsetY: 0 }
          : {}),
      };
    });
  };

  const handleWheelZoom = (e: any) => {
    if (!loadedImage || uploading) return;
    e.preventDefault?.();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    handleZoomStep(delta);
  };

  const handlePointerDown = (e: any) => {
    if (!loadedImage || !canPan || uploading) return;
    e.preventDefault?.();
    e.currentTarget?.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseOffsetX: cropParams.offsetX,
      baseOffsetY: cropParams.offsetY,
    };
  };

  const handlePointerMove = (e: any) => {
    if (!dragStateRef.current.active || !loadedImage) return;
    e.preventDefault?.();

    const { maxPanX, maxPanY } = getPanLimits(loadedImage, cropParams.zoom);
    const deltaX = e.clientX - dragStateRef.current.startX;
    const deltaY = e.clientY - dragStateRef.current.startY;

    const nextOffsetX =
      maxPanX > 0
        ? Math.min(
            1,
            Math.max(-1, dragStateRef.current.baseOffsetX + deltaX / maxPanX),
          )
        : 0;
    const nextOffsetY =
      maxPanY > 0
        ? Math.min(
            1,
            Math.max(-1, dragStateRef.current.baseOffsetY + deltaY / maxPanY),
          )
        : 0;

    setCropParams((prev) => ({
      ...prev,
      offsetX: nextOffsetX,
      offsetY: nextOffsetY,
    }));
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
    setIsDragging(false);
  };

  const hasPhoto = Boolean(avatarPath);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Camera size={17} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.title}>Tu foto de perfil</Text>
        </View>
        <View
          style={[
            styles.statusPill,
            hasPhoto ? styles.statusPillOk : styles.statusPillMissing,
          ]}
        >
          <Text
            style={[
              styles.statusPillText,
              hasPhoto ? styles.statusPillTextOk : styles.statusPillTextMissing,
            ]}
          >
            {hasPhoto ? "Foto lista" : "Falta foto"}
          </Text>
        </View>
      </View>

      <Text style={styles.subtitle}>
        Tu foto <Text style={styles.bold}>nunca es pública</Text> ni aparece en
        buscadores. Solo la ve nuestro equipo al verificar tu cuenta y la
        familia cuando tenga un turno confirmado contigo.
      </Text>

      {/* PREVIEW COMPARATIVO DE PRIVACIDAD ESCALONADA */}
      <View style={styles.compareRow}>
        <View style={styles.compareBox}>
          <View style={styles.compareTagRow}>
            <EyeOff size={12} color={COLORS.textSecondary} strokeWidth={2} />
            <Text style={styles.compareTag}>En búsquedas</Text>
          </View>
          <SitterAvatar
            firstName={firstName}
            lastName={lastName}
            unlocked={false}
            size={56}
          />
          <Text style={styles.compareCaption}>Solo tus iniciales</Text>
        </View>

        <View style={[styles.compareBox, styles.compareBoxUnlocked]}>
          <View style={styles.compareTagRow}>
            <ShieldCheck
              size={12}
              color={COLORS.statusSuccess}
              strokeWidth={2.1}
            />
            <Text style={[styles.compareTag, { color: COLORS.statusSuccess }]}>
              Turno confirmado
            </Text>
          </View>
          {hasPhoto ? (
            <SitterAvatar
              avatarPath={avatarPath}
              signedUrl={signedPreviewUrl}
              unlocked={true}
              firstName={firstName}
              lastName={lastName}
              size={56}
              showExpandable={true}
              isVerified={isApproved}
              viewerNote="Así verán tu foto las familias cuando tengan un turno confirmado contigo."
            />
          ) : (
            <View style={styles.emptyAvatarCircle}>
              <Camera size={20} color={COLORS.brandSage} strokeWidth={1.9} />
            </View>
          )}
          <Text style={styles.compareCaption}>
            {hasPhoto ? "Toca para ampliar" : "Tu foto aparecerá aquí"}
          </Text>
        </View>
      </View>

      {/* 3 PAUTAS CLARAS */}
      <View style={styles.guidelinesBox}>
        <View style={styles.guidelineRow}>
          <User size={13} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.guidelineText}>
            <Text style={styles.bold}>Solo tú en la foto:</Text> sin niños ni
            terceras personas.
          </Text>
        </View>
        <View style={styles.guidelineRow}>
          <Sun size={13} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.guidelineText}>
            <Text style={styles.bold}>Buena luz y rostro despejado:</Text> sin
            lentes oscuros ni filtros fuertes.
          </Text>
        </View>
        <View style={styles.guidelineRow}>
          <Lock size={13} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.guidelineText}>
            <Text style={styles.bold}>Sin texto ni teléfonos:</Text> se eliminan
            datos de ubicación (GPS) automáticamente.
          </Text>
        </View>
      </View>

      {isReplaceLocked24h && (
        <View style={styles.lock24hBanner}>
          <AlertTriangle
            size={14}
            color={COLORS.statusWarn}
            strokeWidth={2}
            style={{ marginTop: 1 }}
          />
          <Text style={styles.lock24hText}>
            Tienes un turno confirmado en menos de 24 horas. Para no confundir a
            la familia, podrás cambiar tu foto cuando finalice el turno.
          </Text>
        </View>
      )}

      {Boolean(inlineFeedback) && (
        <View style={styles.inlineFeedbackPill}>
          <CheckCircle2
            size={14}
            color={COLORS.statusSuccess}
            strokeWidth={2.2}
          />
          <Text style={styles.inlineFeedbackText}>{inlineFeedback}</Text>
        </View>
      )}

      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[
            hasPhoto ? BUTTON_STYLES.secondary : BUTTON_STYLES.primary,
            { flex: 1 },
            isReplaceLocked24h && { opacity: 0.55 },
          ]}
          onPress={handlePickPhoto}
          disabled={uploading || deleting}
          activeOpacity={0.85}
        >
          <View style={styles.btnContentRow}>
            <Camera
              size={15}
              color={hasPhoto ? COLORS.brandIndigo : COLORS.textInverse}
              strokeWidth={2}
            />
            <Text
              style={
                hasPhoto
                  ? BUTTON_STYLES.secondaryText
                  : BUTTON_STYLES.primaryText
              }
            >
              {hasPhoto ? "Cambiar foto" : "Subir foto de perfil"}
            </Text>
          </View>
        </TouchableOpacity>

        {canDeletePhoto && (
          <TouchableOpacity
            style={styles.deleteIconBtn}
            onPress={handleDeletePhoto}
            disabled={deleting || uploading}
            accessibilityLabel="Eliminar foto de perfil"
          >
            {deleting ? (
              <ActivityIndicator size="small" color={COLORS.statusDanger} />
            ) : (
              <Trash2 size={16} color={COLORS.statusDanger} strokeWidth={2} />
            )}
          </TouchableOpacity>
        )}
      </View>

      {!hasPhoto && isApproved && (
        <Text style={styles.backfillHint}>
          Tu perfil ya está activo; subir tu foto aumenta la confianza de las
          familias al recibirte en casa.
        </Text>
      )}

      {/* MODAL RECORTADOR 1:1 INTERACTIVO (WEB) */}
      <Modal
        visible={Boolean(loadedImage)}
        transparent
        animationType="fade"
        onRequestClose={() => !uploading && closeCropper()}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.cropperCard}>
            <View style={styles.cropperHeader}>
              <Text style={styles.cropperTitle}>Encuadra tu foto</Text>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={closeCropper}
                disabled={uploading}
              >
                <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.cropperScroll}
              contentContainerStyle={styles.cropperScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.cropperHint}>
                Ajusta el zoom y arrastra la imagen para centrar tu rostro.
              </Text>

              <View style={styles.canvasFrame}>
                {Platform.OS === "web" &&
                  React.createElement("canvas", {
                    ref: canvasRef,
                    width: PREVIEW_CANVAS_SIZE,
                    height: PREVIEW_CANVAS_SIZE,
                    onPointerDown: handlePointerDown,
                    onPointerMove: handlePointerMove,
                    onPointerUp: handlePointerUp,
                    onPointerCancel: handlePointerUp,
                    onWheel: handleWheelZoom,
                    style: {
                      width: PREVIEW_CANVAS_SIZE,
                      height: PREVIEW_CANVAS_SIZE,
                      borderRadius: "50%",
                      cursor: !canPan
                        ? "default"
                        : isDragging
                          ? "grabbing"
                          : "grab",
                      touchAction: "none",
                      userSelect: "none",
                      display: "block",
                    },
                  })}
              </View>

              <View style={styles.dragHintRow}>
                {canPan ? (
                  <Move size={13} color={COLORS.brandIndigo} strokeWidth={2} />
                ) : (
                  <ZoomIn size={13} color={COLORS.textMuted} strokeWidth={2} />
                )}
                <Text
                  style={[
                    styles.dragHintText,
                    canPan && { color: COLORS.brandIndigo },
                  ]}
                >
                  {canPan
                    ? "Arrastra sobre el círculo para mover"
                    : "Foto encuadrada al 100%: acerca con (+) para moverla"}
                </Text>
              </View>

              <View style={styles.zoomControlsRow}>
                <TouchableOpacity
                  style={[
                    styles.zoomBtn,
                    cropParams.zoom <= 1 && { opacity: 0.45 },
                  ]}
                  onPress={() => handleZoomStep(-0.15)}
                  disabled={cropParams.zoom <= 1 || uploading}
                >
                  <ZoomOut
                    size={16}
                    color={COLORS.brandIndigo}
                    strokeWidth={2}
                  />
                </TouchableOpacity>

                <Text style={styles.zoomLabel}>
                  Zoom {Math.round(cropParams.zoom * 100)}%
                </Text>

                <TouchableOpacity
                  style={[
                    styles.zoomBtn,
                    cropParams.zoom >= 2.5 && { opacity: 0.45 },
                  ]}
                  onPress={() => handleZoomStep(0.15)}
                  disabled={cropParams.zoom >= 2.5 || uploading}
                >
                  <ZoomIn
                    size={16}
                    color={COLORS.brandIndigo}
                    strokeWidth={2}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.resetBtn}
                  onPress={() =>
                    setCropParams({ zoom: 1, offsetX: 0, offsetY: 0 })
                  }
                  disabled={uploading}
                >
                  <RotateCcw
                    size={13}
                    color={COLORS.textSecondary}
                    strokeWidth={2}
                  />
                  <Text style={styles.resetBtnText}>Centrar</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.consentText}>
                Al guardar, confirmas que apareces solo tú (sin niños) y
                autorizas su uso exclusivo para verificación y reconocimiento
                presencial en turnos confirmados (Ley 21.719).
              </Text>

              <TouchableOpacity
                style={[
                  BUTTON_STYLES.primary,
                  { width: "100%", marginBottom: 6 },
                ]}
                onPress={handleSaveCroppedPhoto}
                disabled={uploading}
                activeOpacity={0.85}
              >
                {uploading ? (
                  <View style={styles.btnContentRow}>
                    <ActivityIndicator
                      size="small"
                      color={COLORS.textInverse}
                    />
                    <Text style={BUTTON_STYLES.primaryText}>
                      Comprimiendo y guardando...
                    </Text>
                  </View>
                ) : (
                  <Text style={BUTTON_STYLES.primaryText}>Guardar foto</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelLinkBtn}
                onPress={closeCropper}
                disabled={uploading}
              >
                <Text style={styles.cancelLinkText}>Cancelar</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.card,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  statusPill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillOk: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  statusPillMissing: {
    backgroundColor: COLORS.brandPeachSoft,
    borderColor: COLORS.brandPeachBorder,
  },
  statusPillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
  },
  statusPillTextOk: {
    color: COLORS.statusSuccess,
  },
  statusPillTextMissing: {
    color: COLORS.brandPeachDark,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  bold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  compareRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
  },
  compareBox: {
    flex: 1,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: "center",
    gap: 8,
  },
  compareBoxUnlocked: {
    backgroundColor: COLORS.brandSageSoft,
    borderColor: COLORS.brandSageBorder,
  },
  compareTagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  compareTag: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.textSecondary,
  },
  compareCaption: {
    fontFamily: FONTS.medium,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  emptyAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.brandSage,
    alignItems: "center",
    justifyContent: "center",
  },
  guidelinesBox: {
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
    gap: 6,
    marginBottom: 12,
  },
  guidelineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  guidelineText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  lock24hBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: COLORS.statusWarnSoft,
    borderWidth: 1,
    borderColor: COLORS.statusWarnBorder,
    borderRadius: RADII.md,
    padding: 10,
    marginBottom: 12,
  },
  lock24hText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.statusWarn,
    lineHeight: 17,
  },
  inlineFeedbackPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  inlineFeedbackText: {
    flex: 1,
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.statusSuccess,
    lineHeight: 17,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  deleteIconBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    backgroundColor: COLORS.statusDangerSoft,
    borderWidth: 1,
    borderColor: COLORS.statusDangerBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  backfillHint: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 9,
    lineHeight: 17,
  },

  // Modal Recortador
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  cropperCard: {
    width: "100%",
    maxWidth: 400,
    maxHeight: "92%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    ...SHADOWS.modal,
  },
  cropperHeader: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  cropperScroll: {
    width: "100%",
  },
  cropperScrollContent: {
    alignItems: "center",
    paddingBottom: 4,
  },
  cropperTitle: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  cropperHint: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 12,
  },
  canvasFrame: {
    width: PREVIEW_CANVAS_SIZE + 8,
    height: PREVIEW_CANVAS_SIZE + 8,
    borderRadius: (PREVIEW_CANVAS_SIZE + 8) / 2,
    borderWidth: 3,
    borderColor: COLORS.brandSage,
    backgroundColor: COLORS.brandSageSoft,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  dragHintRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginTop: 8,
    marginBottom: 12,
  },
  dragHintText: {
    fontFamily: FONTS.medium,
    fontSize: 11.5,
    color: COLORS.textMuted,
    textAlign: "center",
  },
  zoomControlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginBottom: 14,
    flexWrap: "wrap",
  },
  zoomBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomLabel: {
    fontFamily: FONTS.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 13,
    color: COLORS.textPrimary,
    minWidth: 74,
    textAlign: "center",
  },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bgSubtle,
  },
  resetBtnText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  consentText: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 16.5,
    marginBottom: 14,
  },
  cancelLinkBtn: {
    paddingVertical: 8,
  },
  cancelLinkText: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textSecondary,
  },
});
