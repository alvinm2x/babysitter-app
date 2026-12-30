import { supabase } from "@/utils/supabase";
import { Platform } from "react-native";

export type UserRole = "parent" | "babysitter" | "admin";

export interface PendingDeepLink {
  requestId?: string;
  openChat?: boolean | string;
  supportChat?: boolean | string;
}

export type LandingMoment = "day" | "night" | "overnight";

export interface LandingSearchDraft {
  commune: string;
  moment: LandingMoment;
  hours: number;
  savedAt: number;
}

export const PENDING_REQUEST_STORAGE_KEY = "mb_pending_request_id_v1";
export const PENDING_OPEN_CHAT_STORAGE_KEY = "mb_pending_open_chat_v1";
export const PENDING_SUPPORT_CHAT_STORAGE_KEY = "mb_pending_support_chat_v1";

const DEEP_LINK_STORAGE_KEY = "mb_pending_deep_link_v1";
const LANDING_SEARCH_STORAGE_KEY = "mb_landing_search_draft_v1";
const LANDING_SEARCH_TTL_MS = 30 * 60 * 1000; // 30 minutos

function isWebBrowser(): boolean {
  return Platform.OS === "web" && typeof window !== "undefined";
}

export function saveSessionValue(key: string, value: string): void {
  if (!isWebBrowser()) return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignorar errores en modo incógnito restringido
  }
}

export function readSessionValue(key: string): string | null {
  if (!isWebBrowser()) return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function removeSessionValue(key: string): void {
  if (!isWebBrowser()) return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // noop
  }
}

export function consumeSessionValue(key: string): string | null {
  const value = readSessionValue(key);
  removeSessionValue(key);
  return value;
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
    // noop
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
// Deep links de correos / notificaciones (unificado entre claves legacy y v1)
// ---------------------------------------------------------------------------

function normalizeDeepLinkValue(
  val: boolean | string | null | undefined
): string | undefined {
  if (val === true) return "1";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed || trimmed === "0" || trimmed === "false") return undefined;
    return trimmed;
  }
  return undefined;
}

export function savePendingDeepLink(link: PendingDeepLink): void {
  const requestId = normalizeDeepLinkValue(link.requestId);
  const openChat = normalizeDeepLinkValue(link.openChat);
  const supportChat = normalizeDeepLinkValue(link.supportChat);

  if (!requestId && !openChat && !supportChat) return;

  if (requestId) saveSessionValue(PENDING_REQUEST_STORAGE_KEY, requestId);
  if (openChat) saveSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY, openChat);
  if (supportChat) {
    saveSessionValue(PENDING_SUPPORT_CHAT_STORAGE_KEY, supportChat);
  }

  safeSetStorage(
    "session",
    DEEP_LINK_STORAGE_KEY,
    JSON.stringify({
      ...(requestId ? { requestId } : {}),
      ...(openChat ? { openChat } : {}),
      ...(supportChat ? { supportChat } : {}),
    })
  );
}

export function readPendingDeepLink(): PendingDeepLink | null {
  const legacyReq = normalizeDeepLinkValue(
    readSessionValue(PENDING_REQUEST_STORAGE_KEY)
  );
  const legacyOpenChat = normalizeDeepLinkValue(
    readSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY)
  );
  const legacySupportChat = normalizeDeepLinkValue(
    readSessionValue(PENDING_SUPPORT_CHAT_STORAGE_KEY)
  );

  let structured: PendingDeepLink = {};
  const raw = safeGetStorage("session", DEEP_LINK_STORAGE_KEY);
  if (raw) {
    try {
      structured = (JSON.parse(raw) as PendingDeepLink) || {};
    } catch {
      structured = {};
    }
  }

  const requestId = normalizeDeepLinkValue(structured.requestId) || legacyReq;
  const openChat =
    normalizeDeepLinkValue(structured.openChat) || legacyOpenChat;
  const supportChat =
    normalizeDeepLinkValue(structured.supportChat) || legacySupportChat;

  if (!requestId && !openChat && !supportChat) return null;

  return {
    ...(requestId ? { requestId } : {}),
    ...(openChat ? { openChat } : {}),
    ...(supportChat ? { supportChat } : {}),
  };
}

export function clearPendingDeepLink(): void {
  safeRemoveStorage("session", DEEP_LINK_STORAGE_KEY);
  removeSessionValue(PENDING_REQUEST_STORAGE_KEY);
  removeSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY);
  removeSessionValue(PENDING_SUPPORT_CHAT_STORAGE_KEY);
}

export function consumePendingDeepLink(): PendingDeepLink | null {
  const link = readPendingDeepLink();
  clearPendingDeepLink();
  return link;
}

export function captureDeepLinkFromUrl(): PendingDeepLink | null {
  if (!isWebBrowser()) return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const requestId = normalizeDeepLinkValue(params.get("requestId"));
    const openChat = normalizeDeepLinkValue(params.get("openChat"));
    const supportChat = normalizeDeepLinkValue(params.get("supportChat"));

    if (!requestId && !openChat && !supportChat) {
      return readPendingDeepLink();
    }

    const link: PendingDeepLink = {
      ...(requestId ? { requestId } : {}),
      ...(openChat ? { openChat } : {}),
      ...(supportChat ? { supportChat } : {}),
    };
    savePendingDeepLink(link);
    return link;
  } catch {
    return readPendingDeepLink();
  }
}

export function hasDeepLinkInCurrentUrl(): boolean {
  if (!isWebBrowser()) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return Boolean(
      normalizeDeepLinkValue(params.get("requestId")) ||
        normalizeDeepLinkValue(params.get("openChat")) ||
        normalizeDeepLinkValue(params.get("supportChat"))
    );
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Handoff del cotizador del Hero (Landing 2.0 -> /register o /parent)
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

export function clearAllPendingRoutingState(): void {
  clearPendingDeepLink();
  clearLandingSearchDraft();
}

// ---------------------------------------------------------------------------
// Construcción segura de URL de destino (soporta "/admin" o "admin")
// ---------------------------------------------------------------------------

function resolveBasePath(
  roleOrPath: string | null | undefined,
  isAdmin = false
): "/parent" | "/babysitter" | "/admin" {
  const cleaned = String(roleOrPath || "")
    .trim()
    .toLowerCase();

  // Si se pasó una ruta explícita ("/admin", "/parent", "/babysitter"), respetarla siempre
  if (cleaned === "/admin") return "/admin";
  if (cleaned === "/babysitter") return "/babysitter";
  if (cleaned === "/parent") return "/parent";

  if (cleaned === "admin") return "/admin";
  if (cleaned === "babysitter") return "/babysitter";
  if (cleaned === "parent") return "/parent";

  return isAdmin ? "/admin" : "/parent";
}

export function buildPanelTargetUrl(
  roleOrPath: string | null | undefined,
  second?: PendingDeepLink | boolean | null,
  third?: PendingDeepLink | boolean | null
): string {
  let isAdmin = false;
  let explicitDeepLink: PendingDeepLink | null = null;

  if (typeof second === "boolean") {
    isAdmin = second;
    if (third && typeof third === "object") {
      explicitDeepLink = third;
    }
  } else {
    if (second && typeof second === "object") {
      explicitDeepLink = second;
    }
    if (typeof third === "boolean") {
      isAdmin = third;
    }
  }

  const base = resolveBasePath(roleOrPath, isAdmin);
  const storedLink = consumePendingDeepLink();

  const requestId =
    normalizeDeepLinkValue(explicitDeepLink?.requestId) ||
    normalizeDeepLinkValue(storedLink?.requestId);
  const openChat =
    normalizeDeepLinkValue(explicitDeepLink?.openChat) ||
    normalizeDeepLinkValue(storedLink?.openChat);
  const supportChat =
    normalizeDeepLinkValue(explicitDeepLink?.supportChat) ||
    normalizeDeepLinkValue(storedLink?.supportChat);

  const params = new URLSearchParams();
  if (requestId) params.set("requestId", requestId);
  if (openChat) params.set("openChat", openChat);
  if (supportChat) params.set("supportChat", supportChat);

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

// ---------------------------------------------------------------------------
// Creación segura de perfiles (acepta objeto `user` de Supabase o `userId: string`)
// ---------------------------------------------------------------------------

type UserOrId =
  | string
  | {
      id: string;
      email?: string | null;
      user_metadata?: {
        full_name?: string;
        name?: string;
      } | null;
    };

function extractUserIdentity(
  userOrId: UserOrId,
  fullName?: string,
  email?: string
): {
  userId: string;
  firstName: string;
  lastName: string;
  displayName: string;
} {
  const userId = typeof userOrId === "string" ? userOrId : userOrId.id;
  const resolvedEmail =
    email || (typeof userOrId === "object" ? userOrId.email || "" : "");
  const resolvedName =
    fullName ||
    (typeof userOrId === "object"
      ? userOrId.user_metadata?.full_name || userOrId.user_metadata?.name || ""
      : "");

  const cleaned = resolvedName.trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/);
    return {
      userId,
      firstName: parts[0] || "",
      lastName: parts.slice(1).join(" "),
      displayName: cleaned,
    };
  }

  const emailPrefix = resolvedEmail.split("@")[0]?.trim() || "Usuario";
  return {
    userId,
    firstName: emailPrefix,
    lastName: "",
    displayName: emailPrefix,
  };
}

export async function ensureSubProfileForRole(
  userOrId: UserOrId,
  role: "parent" | "babysitter",
  fullName?: string,
  email?: string
): Promise<void> {
  const { userId, firstName, lastName } = extractUserIdentity(
    userOrId,
    fullName,
    email
  );
  if (!userId) return;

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
    await supabase.from("babysitter_profiles").insert({
      id: userId,
      first_name: firstName,
      last_name: lastName,
      hourly_rate: 10000,
    });
  }
}

export async function createProfileForRole(
  userOrId: UserOrId,
  role: "parent" | "babysitter",
  fullName?: string,
  email?: string
): Promise<void> {
  const { userId, displayName } = extractUserIdentity(
    userOrId,
    fullName,
    email
  );
  if (!userId) return;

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
    // Nunca sobrescribir is_admin ni un rol ya asignado
    await supabase
      .from("profiles")
      .update({
        role,
        ...(existingProfile.full_name ? {} : { full_name: displayName }),
      })
      .eq("id", userId);
  }

  await ensureSubProfileForRole(userOrId, role, displayName, email);
}