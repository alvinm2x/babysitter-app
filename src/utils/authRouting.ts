import { supabase } from "@/utils/supabase";
import { Platform } from "react-native";

export type UserRole = "parent" | "babysitter" | "admin";

export interface PendingDeepLink {
  requestId?: string;
  openChat?: boolean;
  supportChat?: boolean;
}

export type LandingMoment = "day" | "night" | "overnight";

export interface LandingSearchDraft {
  commune: string;
  moment: LandingMoment;
  hours: number;
  savedAt: number;
}

const DEEP_LINK_STORAGE_KEY = "mb_pending_deep_link_v1";
const LANDING_SEARCH_STORAGE_KEY = "mb_landing_search_draft_v1";
const LANDING_SEARCH_TTL_MS = 30 * 60 * 1000; // 30 minutos

function isWebBrowser(): boolean {
  return Platform.OS === "web" && typeof window !== "undefined";
}

function safeGetStorage(
  storage: "session" | "local",
  key: string
): string | null {
  if (!isWebBrowser()) return null;
  try {
    const store =
      storage === "session" ? window.sessionStorage : window.localStorage;
    return store.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(
  storage: "session" | "local",
  key: string,
  value: string
): void {
  if (!isWebBrowser()) return;
  try {
    const store =
      storage === "session" ? window.sessionStorage : window.localStorage;
    store.setItem(key, value);
  } catch {
    // Ignorar errores de almacenamiento en modo incógnito restringido
  }
}

function safeRemoveStorage(storage: "session" | "local", key: string): void {
  if (!isWebBrowser()) return;
  try {
    const store =
      storage === "session" ? window.sessionStorage : window.localStorage;
    store.removeItem(key);
  } catch {
    // noop
  }
}

// ---------------------------------------------------------------------------
// Deep links de correos / notificaciones
// ---------------------------------------------------------------------------

export function savePendingDeepLink(link: PendingDeepLink): void {
  if (!link.requestId && !link.openChat && !link.supportChat) return;
  safeSetStorage("session", DEEP_LINK_STORAGE_KEY, JSON.stringify(link));
}

export function readPendingDeepLink(): PendingDeepLink | null {
  const raw = safeGetStorage("session", DEEP_LINK_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingDeepLink;
    if (
      !parsed ||
      (!parsed.requestId && !parsed.openChat && !parsed.supportChat)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function consumePendingDeepLink(): PendingDeepLink | null {
  const link = readPendingDeepLink();
  safeRemoveStorage("session", DEEP_LINK_STORAGE_KEY);
  return link;
}

export function clearPendingDeepLink(): void {
  safeRemoveStorage("session", DEEP_LINK_STORAGE_KEY);
}

export function captureDeepLinkFromUrl(): PendingDeepLink | null {
  if (!isWebBrowser()) return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const requestId = params.get("requestId")?.trim() || undefined;
    const openChat =
      params.get("openChat") === "1" || params.get("openChat") === "true";
    const supportChat =
      params.get("supportChat") === "1" || params.get("supportChat") === "true";

    if (!requestId && !openChat && !supportChat) {
      return readPendingDeepLink();
    }

    const link: PendingDeepLink = {
      ...(requestId ? { requestId } : {}),
      ...(openChat ? { openChat: true } : {}),
      ...(supportChat ? { supportChat: true } : {}),
    };
    savePendingDeepLink(link);
    return link;
  } catch {
    return readPendingDeepLink();
  }
}

// ---------------------------------------------------------------------------
// Handoff del cotizador del Hero (Landing 2.0 -> /register -> /parent)
// ---------------------------------------------------------------------------

export function saveLandingSearchDraft(
  draft: Omit<LandingSearchDraft, "savedAt">
): void {
  const payload: LandingSearchDraft = {
    commune: draft.commune,
    moment: draft.moment,
    hours: Math.min(12, Math.max(2, Math.round(draft.hours || 4))),
    savedAt: Date.now(),
  };
  const serialized = JSON.stringify(payload);
  safeSetStorage("session", LANDING_SEARCH_STORAGE_KEY, serialized);
  safeSetStorage("local", LANDING_SEARCH_STORAGE_KEY, serialized);
}

export function readLandingSearchDraft(): LandingSearchDraft | null {
  const raw =
    safeGetStorage("session", LANDING_SEARCH_STORAGE_KEY) ??
    safeGetStorage("local", LANDING_SEARCH_STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as LandingSearchDraft;
    if (!parsed || typeof parsed.commune !== "string" || !parsed.savedAt) {
      clearLandingSearchDraft();
      return null;
    }
    if (Date.now() - parsed.savedAt > LANDING_SEARCH_TTL_MS) {
      clearLandingSearchDraft();
      return null;
    }
    return parsed;
  } catch {
    clearLandingSearchDraft();
    return null;
  }
}

export function consumeLandingSearchDraft(): LandingSearchDraft | null {
  const draft = readLandingSearchDraft();
  clearLandingSearchDraft();
  return draft;
}

export function clearLandingSearchDraft(): void {
  safeRemoveStorage("session", LANDING_SEARCH_STORAGE_KEY);
  safeRemoveStorage("local", LANDING_SEARCH_STORAGE_KEY);
}

// ---------------------------------------------------------------------------
// Construcción de rutas por rol y creación segura de perfiles
// ---------------------------------------------------------------------------

export function buildPanelTargetUrl(
  role: string | null | undefined,
  second?: PendingDeepLink | boolean | null,
  third?: PendingDeepLink | boolean | null
): string {
  let isAdmin = false;
  let deepLink: PendingDeepLink | null = null;

  if (typeof second === "boolean") {
    isAdmin = second;
    if (third && typeof third === "object") {
      deepLink = third;
    }
  } else {
    if (second && typeof second === "object") {
      deepLink = second;
    }
    if (typeof third === "boolean") {
      isAdmin = third;
    }
  }

  let base = "/parent";
  if (isAdmin || role === "admin") {
    base = "/admin";
  } else if (role === "babysitter") {
    base = "/babysitter";
  } else if (role === "parent") {
    base = "/parent";
  }

  const params = new URLSearchParams();
  if (deepLink?.requestId) params.set("requestId", deepLink.requestId);
  if (deepLink?.openChat) params.set("openChat", "1");
  if (deepLink?.supportChat) params.set("supportChat", "1");

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

function splitFullName(
  fullName?: string,
  email?: string
): {
  firstName: string;
  lastName: string;
  displayName: string;
} {
  const cleaned = (fullName || "").trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/);
    const firstName = parts[0] || "";
    const lastName = parts.slice(1).join(" ");
    return { firstName, lastName, displayName: cleaned };
  }

  const emailPrefix = (email || "").split("@")[0]?.trim() || "Usuario";
  return { firstName: emailPrefix, lastName: "", displayName: emailPrefix };
}

export async function ensureSubProfileForRole(
  userId: string,
  role: "parent" | "babysitter",
  fullName?: string,
  email?: string
): Promise<void> {
  if (role === "parent") {
    const { data: existing } = await supabase
      .from("parent_profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();

    if (!existing) {
      await supabase.from("parent_profiles").insert({ id: userId });
    }
    return;
  }

  const { data: existingSitter } = await supabase
    .from("babysitter_profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (!existingSitter) {
    const { firstName, lastName } = splitFullName(fullName, email);
    await supabase.from("babysitter_profiles").insert({
      id: userId,
      first_name: firstName,
      last_name: lastName,
      hourly_rate: 10000,
    });
  }
}

export async function createProfileForRole(
  userId: string,
  role: "parent" | "babysitter",
  fullName?: string,
  email?: string
): Promise<void> {
  const { displayName } = splitFullName(fullName, email);

  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("id, role, is_admin, full_name")
    .eq("id", userId)
    .maybeSingle();

  if (!existingProfile) {
    await supabase.from("profiles").insert({
      id: userId,
      full_name: displayName,
      role,
    });
  } else if (!existingProfile.role) {
    // Nunca sobrescribir is_admin ni el rol si ya estaba asignado
    await supabase
      .from("profiles")
      .update({
        role,
        ...(existingProfile.full_name ? {} : { full_name: displayName }),
      })
      .eq("id", userId);
  }

  await ensureSubProfileForRole(userId, role, displayName, email);
}