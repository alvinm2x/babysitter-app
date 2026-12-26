import { supabase } from "@/utils/supabase";

export const AVATAR_BUCKET = "babysitter-avatars";
export const AVATAR_SIGNED_URL_TTL_SECONDS = 1800; // 30 minutos
export const MIN_AVATAR_DIMENSION = 250;
export const OUTPUT_AVATAR_SIZE = 720; // <= 800x800 px
export const MAX_AVATAR_BYTES = 300 * 1024; // < 300 KB

const CACHE_SAFETY_MARGIN_MS = 2 * 60 * 1000;

interface CachedSignedUrl {
  url: string;
  expiresAtMs: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

export interface CropParams {
  zoom: number; // 1.0 a 2.5
  offsetX: number; // -1 a 1
  offsetY: number; // -1 a 1
}

export interface LoadedWebImage {
  image: HTMLImageElement;
  objectUrl: string;
  width: number;
  height: number;
}

/**
 * Misma regla de privacidad escalonada que dirección exacta y WhatsApp:
 * solo se desbloquea en turnos aceptados con pago protegido (o piloto directo),
 * y vuelve a iniciales al pasar a 'completed' o 'rejected'.
 */
export const isAvatarUnlockedForJob = (
  status?: string | null,
  paymentStatus?: string | null,
): boolean => {
  const s = String(status || "")
    .toLowerCase()
    .trim();
  const p = String(paymentStatus || "")
    .toLowerCase()
    .trim();
  const isPaidOrAllowed =
    p === "held" ||
    p === "ready_for_payout" ||
    p === "paid_out" ||
    p === "not_required";
  return s === "accepted" && isPaidOrAllowed;
};

export const invalidateAvatarUrlCache = (avatarPath?: string | null) => {
  if (!avatarPath) return;
  signedUrlCache.delete(avatarPath);
};

export const getCachedSignedAvatarUrl = (
  avatarPath?: string | null,
): string | null => {
  if (!avatarPath) return null;
  const hit = signedUrlCache.get(avatarPath);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAtMs) {
    signedUrlCache.delete(avatarPath);
    return null;
  }
  return hit.url;
};

export const getSignedAvatarUrl = async (
  avatarPath?: string | null,
  forceRefresh = false,
): Promise<string | null> => {
  const cleanPath = String(avatarPath || "").trim();
  if (!cleanPath) return null;

  if (!forceRefresh) {
    const cached = getCachedSignedAvatarUrl(cleanPath);
    if (cached) return cached;
  }

  try {
    const { data, error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .createSignedUrl(cleanPath, AVATAR_SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return null;
    }

    signedUrlCache.set(cleanPath, {
      url: data.signedUrl,
      expiresAtMs:
        Date.now() +
        AVATAR_SIGNED_URL_TTL_SECONDS * 1000 -
        CACHE_SAFETY_MARGIN_MS,
    });
    return data.signedUrl;
  } catch {
    return null;
  }
};

/**
 * Firma múltiples rutas en una sola llamada batch (ideal para /admin).
 */
export const getSignedAvatarUrlsBatch = async (
  avatarPaths: (string | null | undefined)[],
): Promise<Record<string, string>> => {
  const uniquePaths = Array.from(
    new Set(
      avatarPaths
        .map((p) => String(p || "").trim())
        .filter((p) => p.length > 0),
    ),
  );

  const result: Record<string, string> = {};
  const missingPaths: string[] = [];

  uniquePaths.forEach((p) => {
    const cached = getCachedSignedAvatarUrl(p);
    if (cached) {
      result[p] = cached;
    } else {
      missingPaths.push(p);
    }
  });

  if (missingPaths.length === 0) {
    return result;
  }

  try {
    const { data, error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .createSignedUrls(missingPaths, AVATAR_SIGNED_URL_TTL_SECONDS);

    if (!error && Array.isArray(data)) {
      const expiresAtMs =
        Date.now() +
        AVATAR_SIGNED_URL_TTL_SECONDS * 1000 -
        CACHE_SAFETY_MARGIN_MS;

      data.forEach((entry: any) => {
        if (entry?.path && entry?.signedUrl && !entry?.error) {
          result[entry.path] = entry.signedUrl;
          signedUrlCache.set(entry.path, {
            url: entry.signedUrl,
            expiresAtMs,
          });
        }
      });
    }
  } catch (err) {
    console.error("Error firmando lote de avatares:", err);
  }

  return result;
};

/**
 * Dibuja la imagen recortada 1:1 en cualquier canvas (preview y export usan
 * exactamente la misma matemática normalizada -> 100% WYSIWYG, sin bordes vacíos).
 */
export const drawCroppedAvatarOnCanvas = (
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  params: CropParams,
) => {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const size = canvas.width;
  const nw = image.naturalWidth || image.width;
  const nh = image.naturalHeight || image.height;
  if (!nw || !nh) return;

  const zoom = Math.min(2.5, Math.max(1, params.zoom || 1));
  const offsetX = Math.min(1, Math.max(-1, params.offsetX || 0));
  const offsetY = Math.min(1, Math.max(-1, params.offsetY || 0));

  const baseScale = Math.max(size / nw, size / nh);
  const scale = baseScale * zoom;
  const dw = nw * scale;
  const dh = nh * scale;

  const maxPanX = Math.max(0, (dw - size) / 2);
  const maxPanY = Math.max(0, (dh - size) / 2);

  const dx = (size - dw) / 2 + offsetX * maxPanX;
  const dy = (size - dh) / 2 + offsetY * maxPanY;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#FAF7F5";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, dx, dy, dw, dh);
};

export const loadWebImageFromFile = (file: File): Promise<LoadedWebImage> => {
  return new Promise((resolve, reject) => {
    const fileName = String(file.name || "").toLowerCase();
    const mime = String(file.type || "").toLowerCase();

    if (
      fileName.endsWith(".heic") ||
      fileName.endsWith(".heif") ||
      mime.includes("heic") ||
      mime.includes("heif")
    ) {
      reject(
        new Error(
          "El formato HEIC no es compatible en este navegador. Elige una foto en formato JPG o PNG.",
        ),
      );
      return;
    }

    const allowedMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (mime && !allowedMimes.includes(mime)) {
      reject(
        new Error("Formato no admitido. Sube una imagen en JPG, PNG o WebP."),
      );
      return;
    }

    if (file.size > 12 * 1024 * 1024) {
      reject(
        new Error(
          "La imagen pesa demasiado (máximo 12 MB antes de comprimir). Elige otra foto.",
        ),
      );
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();

    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;

      if (width < MIN_AVATAR_DIMENSION || height < MIN_AVATAR_DIMENSION) {
        URL.revokeObjectURL(objectUrl);
        reject(
          new Error(
            `La foto es muy pequeña (${width}×${height} px). Sube una imagen nítida de al menos ${MIN_AVATAR_DIMENSION}×${MIN_AVATAR_DIMENSION} px.`,
          ),
        );
        return;
      }

      resolve({ image: img, objectUrl, width, height });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          "No pudimos abrir esta imagen en tu navegador. Prueba con otra foto en formato JPG o PNG.",
        ),
      );
    };

    img.src = objectUrl;
  });
};

const canvasToJpegBlob = (
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("No se pudo procesar la imagen."));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
};

/**
 * Exporta recorte 1:1 en 720x720 JPEG (elimina 100% de EXIF/GPS)
 * comprimiendo iterativamente hasta quedar bajo 300 KB.
 */
export const exportCroppedAvatarBlob = async (
  image: HTMLImageElement,
  params: CropParams,
): Promise<Blob> => {
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_AVATAR_SIZE;
  canvas.height = OUTPUT_AVATAR_SIZE;
  drawCroppedAvatarOnCanvas(canvas, image, params);

  const qualities = [0.86, 0.78, 0.7, 0.62, 0.54];
  let lastBlob: Blob | null = null;

  for (const q of qualities) {
    const blob = await canvasToJpegBlob(canvas, q);
    lastBlob = blob;
    if (blob.size <= MAX_AVATAR_BYTES) {
      return blob;
    }
  }

  // Fallback si la imagen tiene muchísimo detalle: reducir a 560x560
  if (lastBlob && lastBlob.size > MAX_AVATAR_BYTES) {
    canvas.width = 560;
    canvas.height = 560;
    drawCroppedAvatarOnCanvas(canvas, image, params);
    lastBlob = await canvasToJpegBlob(canvas, 0.68);
  }

  if (!lastBlob) {
    throw new Error("No se pudo comprimir la foto de perfil.");
  }

  return lastBlob;
};

/**
 * Sube el avatar al bucket privado, actualiza babysitter_profiles y borra
 * físicamente la foto previa. Si el trigger SQL rechaza (ej. turno <24h),
 * revierte borrando el archivo recién subido para no dejar huérfanos.
 */
export const uploadBabysitterAvatar = async (
  babysitterId: string,
  blob: Blob,
  previousAvatarPath?: string | null,
): Promise<{
  avatarPath: string;
  signedUrl: string | null;
  needsRecheck: boolean;
}> => {
  const newPath = `${babysitterId}/avatar_${Date.now()}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(newPath, blob, {
      contentType: "image/jpeg",
      cacheControl: "3600",
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      uploadError.message || "No se pudo subir la imagen al servidor.",
    );
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRow, error: dbError } = await supabase
    .from("babysitter_profiles")
    .upsert({
      id: babysitterId,
      avatar_path: newPath,
      avatar_consent_at: nowIso,
      updated_at: nowIso,
    })
    .select("avatar_path, needs_recheck")
    .maybeSingle();

  if (dbError) {
    // Rollback físico del archivo recién subido
    await supabase.storage.from(AVATAR_BUCKET).remove([newPath]);
    throw new Error(dbError.message || "No se pudo guardar tu foto de perfil.");
  }

  // Borrar físicamente la foto anterior (Ley 21.719)
  const cleanPrev = String(previousAvatarPath || "").trim();
  if (cleanPrev && cleanPrev !== newPath) {
    invalidateAvatarUrlCache(cleanPrev);
    await supabase.storage.from(AVATAR_BUCKET).remove([cleanPrev]);
  }

  const signedUrl = await getSignedAvatarUrl(newPath, true);
  return {
    avatarPath: updatedRow?.avatar_path || newPath,
    signedUrl,
    needsRecheck: Boolean(updatedRow?.needs_recheck),
  };
};

export const deleteBabysitterAvatar = async (
  babysitterId: string,
  currentAvatarPath: string,
): Promise<void> => {
  const cleanPath = String(currentAvatarPath || "").trim();
  if (!cleanPath) return;

  // Primero actualizar DB (el trigger protege que perfiles aprobados no queden sin foto)
  const { error: dbError } = await supabase
    .from("babysitter_profiles")
    .update({
      avatar_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", babysitterId);

  if (dbError) {
    throw new Error(dbError.message || "No se pudo eliminar la foto.");
  }

  invalidateAvatarUrlCache(cleanPath);
  await supabase.storage.from(AVATAR_BUCKET).remove([cleanPath]);
};