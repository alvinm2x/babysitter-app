import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import {
  getCachedSignedAvatarUrl,
  getSignedAvatarUrl,
} from "@/utils/avatarUtils";
import { Lock, Maximize2, ShieldCheck, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface SitterAvatarProps {
  avatarPath?: string | null;
  signedUrl?: string | null;
  unlocked?: boolean;
  firstName?: string | null;
  lastName?: string | null;
  size?: number;
  showExpandable?: boolean;
  isVerified?: boolean;
  viewerNote?: string;
}

const buildInitials = (first?: string | null, last?: string | null) => {
  const a = String(first || "").trim()[0] || "";
  const b = String(last || "").trim()[0] || "";
  return (a + b).toUpperCase() || "M";
};

export default function SitterAvatar({
  avatarPath,
  signedUrl: externalSignedUrl,
  unlocked = false,
  firstName,
  lastName,
  size = 46,
  showExpandable = false,
  isVerified = false,
  viewerNote,
}: SitterAvatarProps) {
  const cleanPath = String(avatarPath || "").trim();
  const canShowPhoto = Boolean(unlocked && (externalSignedUrl || cleanPath));

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!canShowPhoto) return null;
    if (externalSignedUrl) return externalSignedUrl;
    return getCachedSignedAvatarUrl(cleanPath);
  });
  const [imageFailed, setImageFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const retriedRef = useRef(false);

  useEffect(() => {
    retriedRef.current = false;
    setImageFailed(false);

    if (!canShowPhoto) {
      setResolvedUrl(null);
      return;
    }

    if (externalSignedUrl) {
      setResolvedUrl(externalSignedUrl);
      return;
    }

    const cached = getCachedSignedAvatarUrl(cleanPath);
    if (cached) {
      setResolvedUrl(cached);
      return;
    }

    let cancelled = false;
    getSignedAvatarUrl(cleanPath, false).then((url) => {
      if (!cancelled) {
        setResolvedUrl(url);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [canShowPhoto, cleanPath, externalSignedUrl]);

  const handleImageError = async () => {
    if (!retriedRef.current && cleanPath && unlocked) {
      retriedRef.current = true;
      const fresh = await getSignedAvatarUrl(cleanPath, true);
      if (fresh) {
        setResolvedUrl(fresh);
        return;
      }
    }
    setImageFailed(true);
  };

  const initials = buildInitials(firstName, lastName);
  const fullName = [firstName, lastName].filter(Boolean).join(" ") || "Niñera";
  const showImage = Boolean(canShowPhoto && resolvedUrl && !imageFailed);
  const radius = size / 2;
  const fontSize = Math.max(12, Math.round(size * 0.35));
  const isInteractive = Boolean(showExpandable && showImage);

  const avatarNode = (
    <View
      style={[
        styles.circleBase,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        showImage ? styles.circleUnlocked : styles.circleInitials,
      ]}
    >
      {showImage ? (
        <Image
          source={{ uri: resolvedUrl as string }}
          style={{
            width: size - 4,
            height: size - 4,
            borderRadius: (size - 4) / 2,
          }}
          resizeMode="cover"
          onError={handleImageError}
        />
      ) : (
        <Text style={[styles.initialsText, { fontSize }]}>{initials}</Text>
      )}

      {isInteractive && size >= 42 && (
        <View style={styles.expandMiniBadge}>
          <Maximize2 size={9} color={COLORS.textInverse} strokeWidth={2.4} />
        </View>
      )}
    </View>
  );

  return (
    <>
      {isInteractive ? (
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={() => setViewerOpen(true)}
          accessibilityLabel={`Ver foto ampliada de ${fullName}`}
        >
          {avatarNode}
        </TouchableOpacity>
      ) : (
        avatarNode
      )}

      {viewerOpen && showImage && (
        <Modal
          visible={viewerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setViewerOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.viewerCard}>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setViewerOpen(false)}
                accessibilityLabel="Cerrar visor de foto"
              >
                <X size={18} color={COLORS.textSecondary} strokeWidth={2.2} />
              </TouchableOpacity>

              <View style={styles.largePhotoRing}>
                <Image
                  source={{ uri: resolvedUrl as string }}
                  style={styles.largePhoto}
                  resizeMode="cover"
                  onError={handleImageError}
                />
              </View>

              <Text style={styles.viewerName}>{fullName}</Text>

              {isVerified && (
                <View style={styles.verifiedPill}>
                  <ShieldCheck
                    size={13}
                    color={COLORS.statusSuccess}
                    strokeWidth={2.2}
                  />
                  <Text style={styles.verifiedPillText}>
                    Perfil Verificado por MiBabysitter
                  </Text>
                </View>
              )}

              <View style={styles.privacyNoticeBox}>
                <Lock
                  size={13}
                  color={COLORS.brandPeachDark}
                  strokeWidth={2}
                  style={{ marginTop: 1 }}
                />
                <Text style={styles.privacyNoticeText}>
                  {viewerNote ||
                    `Usa esta foto para reconocer a ${firstName || fullName} al llegar a tu domicilio. Uso privado exclusivo del turno; prohibida su difusión a terceros.`}
                </Text>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  circleBase: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  circleInitials: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
  },
  circleUnlocked: {
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 2,
    borderColor: COLORS.brandSage,
  },
  initialsText: {
    fontFamily: FONTS.bold,
    color: COLORS.brandIndigo,
  },
  expandMiniBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.brandSage,
    borderWidth: 1.5,
    borderColor: COLORS.bgSurface,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  viewerCard: {
    position: "relative",
    width: "100%",
    maxWidth: 380,
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 24,
    alignItems: "center",
    ...SHADOWS.modal,
  },
  closeBtn: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  largePhotoRing: {
    width: 228,
    height: 228,
    borderRadius: 114,
    borderWidth: 3,
    borderColor: COLORS.brandSage,
    padding: 4,
    backgroundColor: COLORS.brandSageSoft,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
    marginBottom: 14,
  },
  largePhoto: {
    width: 214,
    height: 214,
    borderRadius: 107,
  },
  viewerName: {
    fontFamily: FONTS.bold,
    fontSize: 19,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    marginBottom: 14,
  },
  verifiedPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  privacyNoticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 11,
    width: "100%",
  },
  privacyNoticeText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
});
