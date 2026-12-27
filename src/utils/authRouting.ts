import { supabase } from "@/utils/supabase";
import { Platform } from "react-native";

export const PENDING_REQUEST_STORAGE_KEY = "mibabysitter_pending_request_id";
export const PENDING_OPEN_CHAT_STORAGE_KEY =
  "mibabysitter_pending_open_chat_id";
export const PENDING_SUPPORT_CHAT_STORAGE_KEY =
  "mibabysitter_pending_support_chat";

export const saveSessionValue = (key: string, value?: string) => {
  if (!value || Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
};

export const consumeSessionValue = (key: string): string | null => {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    const stored = window.sessionStorage.getItem(key);
    if (stored) {
      window.sessionStorage.removeItem(key);
      return stored;
    }
  } catch {}
  return null;
};

export const buildPanelTargetUrl = (
  basePath: "/parent" | "/babysitter" | "/admin",
  params?: {
    requestId?: string;
    openChat?: string;
    supportChat?: string;
  },
): string => {
  const storedReqId = consumeSessionValue(PENDING_REQUEST_STORAGE_KEY);
  const storedOpenChatId = consumeSessionValue(PENDING_OPEN_CHAT_STORAGE_KEY);
  const storedSupportFlag = consumeSessionValue(
    PENDING_SUPPORT_CHAT_STORAGE_KEY,
  );

  const pendingReqId =
    (params?.requestId ? String(params.requestId) : null) || storedReqId;
  const pendingOpenChatId =
    (params?.openChat ? String(params.openChat) : null) || storedOpenChatId;
  const pendingSupportFlag =
    (params?.supportChat ? String(params.supportChat) : null) ||
    storedSupportFlag;

  if (basePath === "/admin") {
    return basePath;
  }

  const queryParts: string[] = [];
  const normalizedSupport = String(pendingSupportFlag || "").toLowerCase();

  if (
    basePath === "/babysitter" &&
    (normalizedSupport === "1" || normalizedSupport === "true")
  ) {
    queryParts.push("supportChat=1");
  } else if (pendingOpenChatId) {
    queryParts.push(`openChat=${encodeURIComponent(pendingOpenChatId)}`);
  }

  if (pendingReqId) {
    queryParts.push(`requestId=${encodeURIComponent(pendingReqId)}`);
  }

  return queryParts.length > 0
    ? `${basePath}?${queryParts.join("&")}`
    : basePath;
};

export const ensureSubProfileForRole = async (
  user: any,
  chosenRole: "parent" | "babysitter",
) => {
  const fullName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    "Usuario";

  if (chosenRole === "parent") {
    await supabase
      .from("parent_profiles")
      .upsert({ id: user.id }, { onConflict: "id", ignoreDuplicates: true });
  } else {
    const nameParts = String(fullName).trim().split(/\s+/);
    const firstName = nameParts[0] || "Niñera";
    const lastName = nameParts.slice(1).join(" ") || "";

    await supabase.from("babysitter_profiles").upsert(
      {
        id: user.id,
        first_name: firstName,
        last_name: lastName,
      },
      { onConflict: "id", ignoreDuplicates: true },
    );
  }
};

export const createProfileForRole = async (
  user: any,
  chosenRole: "parent" | "babysitter",
) => {
  const fullName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    "Usuario";

  const { error: profileError } = await supabase.from("profiles").upsert(
    {
      id: user.id,
      full_name: fullName,
      role: chosenRole,
      is_admin: false,
    },
    { onConflict: "id" },
  );

  if (profileError) throw profileError;

  await ensureSubProfileForRole(user, chosenRole);
};