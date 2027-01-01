import { supabase } from "@/utils/supabase";
import { Platform } from "react-native";

export type WebPushStatus =
  | "unsupported"
  | "ios_install_required"
  | "denied"
  | "inactive"
  | "active";

export interface WebPushState {
  status: WebPushStatus;
  deviceLabel: string;
  endpoint: string | null;
}

function isBrowser(): boolean {
  return Platform.OS === "web" && typeof window !== "undefined";
}

function isIosDevice(): boolean {
  if (!isBrowser()) return false;
  const ua = window.navigator.userAgent || "";
  const isClassicIos = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs =
    window.navigator.platform === "MacIntel" &&
    window.navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

function isStandalonePwa(): boolean {
  if (!isBrowser()) return false;
  const nav = window.navigator as any;
  return Boolean(
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
      nav.standalone === true,
  );
}

export function detectDeviceMetadata(): {
  deviceLabel: string;
  platform: "web_ios_pwa" | "web_android" | "web_desktop";
} {
  if (!isBrowser()) {
    return { deviceLabel: "Dispositivo móvil", platform: "web_desktop" };
  }

  const ua = window.navigator.userAgent || "";
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Firefox/i.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/i.test(ua)
        ? "Chrome"
        : /Safari/i.test(ua)
          ? "Safari"
          : "Navegador";

  if (isIosDevice()) {
    return {
      deviceLabel: `${browser} PWA · iPhone/iPad`,
      platform: "web_ios_pwa",
    };
  }

  if (/Android/i.test(ua)) {
    return {
      deviceLabel: `${browser} · Android`,
      platform: "web_android",
    };
  }

  const os = /Mac/i.test(ua)
    ? "Mac"
    : /Windows/i.test(ua)
      ? "Windows"
      : "Escritorio";

  return {
    deviceLabel: `${browser} · ${os}`,
    platform: "web_desktop",
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function getOrRegisterServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await window.navigator.serviceWorker.getRegistration("/");
  if (existing) {
    await window.navigator.serviceWorker.ready;
    return existing;
  }
  const reg = await window.navigator.serviceWorker.register("/sw.js", {
    scope: "/",
  });
  await window.navigator.serviceWorker.ready;
  return reg;
}

export async function getWebPushState(): Promise<WebPushState> {
  const { deviceLabel } = detectDeviceMetadata();

  if (!isBrowser()) {
    return { status: "unsupported", deviceLabel, endpoint: null };
  }

  if (isIosDevice() && !isStandalonePwa()) {
    return { status: "ios_install_required", deviceLabel, endpoint: null };
  }

  const supported =
    "serviceWorker" in window.navigator &&
    "PushManager" in window &&
    "Notification" in window;

  if (!supported) {
    return { status: "unsupported", deviceLabel, endpoint: null };
  }

  if (window.Notification.permission === "denied") {
    return { status: "denied", deviceLabel, endpoint: null };
  }

  try {
    const reg = await window.navigator.serviceWorker.getRegistration("/");
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub && window.Notification.permission === "granted") {
      return { status: "active", deviceLabel, endpoint: sub.endpoint };
    }
  } catch {
    // Continuar como inactivo
  }

  return { status: "inactive", deviceLabel, endpoint: null };
}

export async function subscribeCurrentDeviceToWebPush(): Promise<WebPushState> {
  const { deviceLabel, platform } = detectDeviceMetadata();

  if (!isBrowser()) {
    throw new Error("Las notificaciones web solo están disponibles en navegador.");
  }

  if (isIosDevice() && !isStandalonePwa()) {
    throw new Error(
      "En iPhone/iPad primero agrega MiBabysitter a tu pantalla de inicio (Compartir → Agregar a pantalla de inicio).",
    );
  }

  const vapidPublicKey = (
    process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || ""
  ).trim();
  if (!vapidPublicKey) {
    throw new Error(
      "Falta configurar EXPO_PUBLIC_VAPID_PUBLIC_KEY en las variables de entorno.",
    );
  }

  const permission = await window.Notification.requestPermission();
  if (permission !== "granted") {
    return {
      status: permission === "denied" ? "denied" : "inactive",
      deviceLabel,
      endpoint: null,
    };
  }

  const registration = await getOrRegisterServiceWorker();
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(
        vapidPublicKey,
      ) as BufferSource,
    });
  }

  const subJson = subscription.toJSON();
  const p256dh =
    subJson.keys?.p256dh ||
    arrayBufferToBase64Url(subscription.getKey("p256dh"));
  const auth =
    subJson.keys?.auth || arrayBufferToBase64Url(subscription.getKey("auth"));

  const { error } = await supabase.rpc("upsert_my_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_device_label: deviceLabel,
    p_platform: platform,
  });

  if (error) {
    throw new Error(error.message || "No se pudo guardar la suscripción push.");
  }

  return {
    status: "active",
    deviceLabel,
    endpoint: subscription.endpoint,
  };
}

/**
 * Desvincula el navegador actual de Supabase y del PushManager.
 * Segura para llamar justo antes de supabase.auth.signOut() sin bloquear el cierre de sesión.
 */
export async function unsubscribeCurrentDeviceFromWebPush(): Promise<void> {
  if (!isBrowser() || !("serviceWorker" in window.navigator)) return;

  try {
    const reg = await window.navigator.serviceWorker.getRegistration("/");
    if (!reg) return;

    const subscription = await reg.pushManager.getSubscription();
    if (!subscription) return;

    const endpoint = subscription.endpoint;
    try {
      await supabase.rpc("delete_my_push_subscription", {
        p_endpoint: endpoint,
      });
    } catch {
      // No bloquear la desuscripción local ni el signOut
    }

    try {
      await subscription.unsubscribe();
    } catch {
      // noop
    }
  } catch {
    // noop
  }
}

export async function sendTestWebPush(): Promise<{
  sent: number;
  failed: number;
  cleaned: number;
  total: number;
}> {
  const { data, error } = await supabase.functions.invoke("send-web-push", {
    body: { isTest: true },
  });

  if (error) {
    throw new Error(error.message || "No se pudo enviar la notificación de prueba.");
  }

  return {
    sent: Number(data?.sent || 0),
    failed: Number(data?.failed || 0),
    cleaned: Number(data?.cleaned || 0),
    total: Number(data?.total || 0),
  };
}