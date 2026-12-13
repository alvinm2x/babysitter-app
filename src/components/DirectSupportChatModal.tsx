import { supabase } from "@/utils/supabase";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

export interface SupportChatTarget {
  userId: string;
  userName: string;
  userRole?: "babysitter" | "parent";
  statusLabel?: string;
  communesLabel?: string;
  contactLabel?: string;
  missingFields?: string[];
}

interface DirectSupportChatModalProps {
  visible: boolean;
  onClose: () => void;
  viewerRole: "admin" | "babysitter" | "parent";
  currentUserId: string;
  target: SupportChatTarget | null;
  onThreadUpdated?: () => void;
}

interface SupportMessageItem {
  id: string;
  support_thread_id: string;
  sender_id: string;
  receiver_id: string | null;
  sender_role: string | null;
  content: string;
  created_at: string;
  optimistic?: boolean;
}

const formatHourMinuteChile = (isoDate?: string | null): string => {
  if (!isoDate) return "";
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("es-CL", {
      timeZone: "America/Santiago",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "";
  }
};

const formatShortDateChile = (isoDate?: string | null): string => {
  if (!isoDate) return "";
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("es-CL", {
      timeZone: "America/Santiago",
      day: "2-digit",
      month: "2-digit",
    });
  } catch {
    return "";
  }
};

export default function DirectSupportChatModal({
  visible,
  onClose,
  viewerRole,
  currentUserId,
  target,
  onThreadUpdated,
}: DirectSupportChatModalProps) {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");

  const scrollViewRef = useRef<ScrollView | null>(null);
  const onThreadUpdatedRef = useRef(onThreadUpdated);
  onThreadUpdatedRef.current = onThreadUpdated;

  const isAdminViewer = viewerRole === "admin";
  const myReaderRole: "admin" | "user" = isAdminViewer ? "admin" : "user";
  const otherReaderRole: "admin" | "user" = isAdminViewer ? "user" : "admin";

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") {
      alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 80);
  }, []);

  const markAsRead = useCallback(
    async (activeThreadId: string) => {
      try {
        const nowIso = new Date().toISOString();
        await supabase.from("support_read_receipts").upsert(
          {
            thread_id: activeThreadId,
            reader_role: myReaderRole,
            last_read_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "thread_id,reader_role" },
        );
        onThreadUpdatedRef.current?.();
      } catch (err) {
        console.error("Error marcando lectura de soporte:", err);
      }
    },
    [myReaderRole],
  );

  const fetchThreadMessagesAndReceipts = useCallback(
    async (activeThreadId: string, silent = false) => {
      const [{ data: msgsData, error: msgsErr }, { data: receiptsData }] =
        await Promise.all([
          supabase
            .from("messages")
            .select(
              "id, support_thread_id, sender_id, receiver_id, sender_role, content, created_at",
            )
            .eq("support_thread_id", activeThreadId)
            .order("created_at", { ascending: true }),
          supabase
            .from("support_read_receipts")
            .select("reader_role, last_read_at")
            .eq("thread_id", activeThreadId),
        ]);

      if (msgsErr) throw msgsErr;

      const list = (msgsData as SupportMessageItem[]) || [];
      setMessages((prev) => {
        if (silent && prev.length === list.length) {
          const lastPrev = prev[prev.length - 1];
          const lastNew = list[list.length - 1];
          if (lastPrev?.id === lastNew?.id && !lastPrev?.optimistic) {
            return prev;
          }
        }
        return list;
      });

      const peerReceipt = (receiptsData || []).find(
        (r: any) => r.reader_role === otherReaderRole,
      );
      setOtherLastReadAt(peerReceipt?.last_read_at || null);
    },
    [otherReaderRole],
  );

  // Lazy Load: solo SELECT al abrir. No crea fila en support_threads hasta el primer envío.
  const loadExistingThread = useCallback(async () => {
    if (!visible || !target?.userId || !currentUserId) return;

    setLoading(true);
    try {
      const { data: existingThread, error: fetchThreadErr } = await supabase
        .from("support_threads")
        .select("id, user_id, user_role")
        .eq("user_id", target.userId)
        .maybeSingle();

      if (fetchThreadErr) throw fetchThreadErr;

      if (!existingThread) {
        setThreadId(null);
        setMessages([]);
        setOtherLastReadAt(null);
        return;
      }

      const activeThreadId = existingThread.id;
      setThreadId(activeThreadId);
      await fetchThreadMessagesAndReceipts(activeThreadId);
      await markAsRead(activeThreadId);
      scrollToBottom();
    } catch (err: any) {
      showAlert(
        "Error cargando chat de soporte",
        err?.message || "No se pudo abrir la conversación.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    visible,
    target?.userId,
    currentUserId,
    fetchThreadMessagesAndReceipts,
    markAsRead,
    scrollToBottom,
  ]);

  useEffect(() => {
    if (visible) {
      loadExistingThread();
    } else {
      setThreadId(null);
      setMessages([]);
      setOtherLastReadAt(null);
      setDraft("");
    }
  }, [visible, loadExistingThread]);

  // Si aún no existe hilo (lazy), escucha si la otra parte crea el primer mensaje en vivo
  useEffect(() => {
    if (!visible || threadId || !target?.userId) return;

    const watchThreadChannel = supabase
      .channel(`watch-support-thread-${target.userId}-${myReaderRole}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "support_threads",
          filter: `user_id=eq.${target.userId}`,
        },
        () => {
          loadExistingThread();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(watchThreadChannel);
    };
  }, [visible, threadId, target?.userId, myReaderRole, loadExistingThread]);

  // Realtime + polling de respaldo (4s) cuando ya existe hilo activo
  useEffect(() => {
    if (!visible || !threadId) return;

    const channel = supabase
      .channel(`support-thread-${threadId}-${myReaderRole}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `support_thread_id=eq.${threadId}`,
        },
        async (payload) => {
          const incoming = payload.new as SupportMessageItem;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            const withoutMatchingOptimistic = prev.filter(
              (m) =>
                !(
                  m.optimistic &&
                  m.sender_role === incoming.sender_role &&
                  m.content === incoming.content
                ),
            );
            return [...withoutMatchingOptimistic, incoming];
          });
          scrollToBottom();

          const incomingIsAdmin = incoming.sender_role === "admin";
          if (incomingIsAdmin !== isAdminViewer) {
            await markAsRead(threadId);
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "support_read_receipts",
          filter: `thread_id=eq.${threadId}`,
        },
        (payload) => {
          const updated = payload.new as any;
          if (updated?.reader_role === otherReaderRole) {
            setOtherLastReadAt(updated.last_read_at || null);
          }
        },
      )
      .subscribe();

    const pollInterval = setInterval(() => {
      fetchThreadMessagesAndReceipts(threadId, true).catch(() => {});
    }, 4000);

    return () => {
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [
    visible,
    threadId,
    myReaderRole,
    otherReaderRole,
    isAdminViewer,
    markAsRead,
    scrollToBottom,
    fetchThreadMessagesAndReceipts,
  ]);

  const ensureThreadForSend = async (): Promise<string> => {
    if (threadId) return threadId;
    if (!target?.userId) throw new Error("Destinatario no válido.");

    const { data: existing } = await supabase
      .from("support_threads")
      .select("id")
      .eq("user_id", target.userId)
      .maybeSingle();

    if (existing?.id) {
      setThreadId(existing.id);
      return existing.id;
    }

    const { data: created, error: createErr } = await supabase
      .from("support_threads")
      .insert({
        user_id: target.userId,
        user_role: target.userRole || "babysitter",
      })
      .select("id")
      .single();

    if (createErr) {
      // Fallback por si el otro actor creó el hilo en el mismo milisegundo
      const { data: raceRow, error: raceErr } = await supabase
        .from("support_threads")
        .select("id")
        .eq("user_id", target.userId)
        .single();
      if (raceErr || !raceRow?.id) throw createErr;
      setThreadId(raceRow.id);
      return raceRow.id;
    }

    setThreadId(created.id);
    return created.id;
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !target?.userId || !currentUserId || sending) return;

    const tempId = `opt-${Date.now()}`;
    const optimisticMsg: SupportMessageItem = {
      id: tempId,
      support_thread_id: threadId || "pending",
      sender_id: currentUserId,
      receiver_id: isAdminViewer ? target.userId : null,
      sender_role: viewerRole,
      content: trimmed,
      created_at: new Date().toISOString(),
      optimistic: true,
    };

    setDraft("");
    setMessages((prev) => [...prev, optimisticMsg]);
    scrollToBottom();
    setSending(true);

    try {
      const activeThreadId = await ensureThreadForSend();

      const { data: inserted, error } = await supabase
        .from("messages")
        .insert({
          support_thread_id: activeThreadId,
          sender_id: currentUserId,
          receiver_id: isAdminViewer ? target.userId : null,
          sender_role: viewerRole,
          content: trimmed,
        })
        .select(
          "id, support_thread_id, sender_id, receiver_id, sender_role, content, created_at",
        )
        .single();

      if (error) throw error;

      if (inserted) {
        setMessages((prev) => {
          const alreadyExists = prev.some((m) => m.id === inserted.id);
          if (alreadyExists) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) =>
            m.id === tempId ? (inserted as SupportMessageItem) : m,
          );
        });
      }

      await markAsRead(activeThreadId);

      // Si escribe Soporte, dispara aviso inmediato en la campanita del usuario
      if (isAdminViewer) {
        try {
          await supabase.from("notifications").insert({
            user_id: target.userId,
            title: "🛡️ Mensaje directo de Soporte MiBabysitter",
            message:
              trimmed.length > 110 ? `${trimmed.slice(0, 107)}...` : trimmed,
            is_read: false,
          });
        } catch {}
      }
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(trimmed);
      showAlert(
        "No se pudo enviar",
        err?.message || "Revisa tu conexión e intenta nuevamente.",
      );
    } finally {
      setSending(false);
    }
  };

  if (!target) return null;

  const firstName = target.userName.trim().split(/\s+/)[0] || "Hola";
  const missingList =
    target.missingFields && target.missingFields.length > 0
      ? target.missingFields.join(", ")
      : "algunos datos de tu perfil";

  const adminTemplates = [
    {
      label: "👋 Bienvenida",
      text: `¡Hola ${firstName}! 👋 Te escribimos del equipo de Soporte MiBabysitter.cl. Bienvenida a la plataforma; si tienes cualquier duda sobre cómo funcionan los turnos o pagos, puedes respondernos por este mismo chat.`,
    },
    {
      label: "📝 Completar perfil",
      text: `¡Hola ${firstName}! 👋 Revisamos tu cuenta en MiBabysitter.cl y notamos que aún te falta completar: ${missingList}. Apenas lo guardes en tu pestaña Perfil quedarás visible para las familias de tu comuna.`,
    },
    {
      label: "📅 Disponibilidad",
      text: `¡Hola ${firstName}! 👋 Tenemos familias buscando apoyo esta semana en tu zona. ¿Cómo estás de disponibilidad para recibir solicitudes?`,
    },
  ];

  const isMessageReadByPeer = (msgCreatedAt: string): boolean => {
    if (!otherLastReadAt) return false;
    return (
      new Date(otherLastReadAt).getTime() >=
      new Date(msgCreatedAt).getTime() - 1000
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.sheet}>
          {/* Header institucional */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <View style={styles.headerBadgeRow}>
                <Text style={styles.headerShieldBadge}>
                  🛡️ Soporte MiBabysitter
                </Text>
                {target.statusLabel ? (
                  <Text style={styles.headerStatusPill}>
                    {target.statusLabel}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {isAdminViewer
                  ? `Chat directo con ${target.userName}`
                  : "Canal directo con el equipo"}
              </Text>
              {isAdminViewer ? (
                <Text style={styles.headerSubtitle} numberOfLines={2}>
                  {target.contactLabel ? `📞 ${target.contactLabel}` : ""}
                  {target.contactLabel && target.communesLabel ? "  •  " : ""}
                  {target.communesLabel ? `📍 ${target.communesLabel}` : ""}
                </Text>
              ) : (
                <Text style={styles.headerSubtitle}>
                  Canal directo con el equipo de MiBabysitter.cl
                </Text>
              )}
            </View>

            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Plantillas rápidas editables (solo Admin) */}
          {isAdminViewer && (
            <View style={styles.templatesBar}>
              <Text style={styles.templatesLabel}>Plantillas rápidas:</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {adminTemplates.map((tpl) => (
                  <TouchableOpacity
                    key={tpl.label}
                    style={styles.templateChip}
                    onPress={() => setDraft(tpl.text)}
                  >
                    <Text style={styles.templateChipText}>{tpl.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Lista de mensajes */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.messagesArea}
            contentContainerStyle={styles.messagesContent}
            onContentSizeChange={scrollToBottom}
          >
            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color="#3182CE" />
                <Text style={styles.emptySub}>Cargando conversación...</Text>
              </View>
            ) : messages.length === 0 ? (
              <View style={styles.centerBox}>
                <Text style={{ fontSize: 34, marginBottom: 8 }}>💬</Text>
                <Text style={styles.emptyTitle}>
                  {isAdminViewer
                    ? `Aún no hay mensajes con ${firstName}`
                    : "Canal abierto con Soporte MiBabysitter"}
                </Text>
                <Text style={styles.emptySub}>
                  {isAdminViewer
                    ? "Usa una plantilla rápida arriba o escribe un mensaje personalizado para iniciar el contacto."
                    : "Escríbenos aquí si necesitas ayuda con tu perfil, horarios o reservas."}
                </Text>
              </View>
            ) : (
              messages.map((msg, idx) => {
                // Regla estricta por sender_role (compatible con pruebas Super Admin)
                const isSupportMsg = msg.sender_role === "admin";
                const isMine = isAdminViewer ? isSupportMsg : !isSupportMsg;
                const readByPeer =
                  isMine && isMessageReadByPeer(msg.created_at);
                const prevMsg = idx > 0 ? messages[idx - 1] : null;
                const currentDay = formatShortDateChile(msg.created_at);
                const prevDay = prevMsg
                  ? formatShortDateChile(prevMsg.created_at)
                  : "";
                const showDateChip = currentDay && currentDay !== prevDay;

                return (
                  <React.Fragment key={msg.id}>
                    {showDateChip && (
                      <View style={styles.dateSeparator}>
                        <Text style={styles.dateSeparatorText}>
                          {currentDay}
                        </Text>
                      </View>
                    )}

                    <View
                      style={[
                        styles.bubbleRow,
                        isMine ? styles.bubbleRowRight : styles.bubbleRowLeft,
                      ]}
                    >
                      <View
                        style={[
                          styles.bubble,
                          isSupportMsg
                            ? styles.supportBubble
                            : isMine
                              ? styles.userMineBubble
                              : styles.userPeerBubble,
                          msg.optimistic && { opacity: 0.7 },
                        ]}
                      >
                        {isSupportMsg && (
                          <Text style={styles.supportSenderTag}>
                            🛡️ Soporte MiBabysitter
                          </Text>
                        )}

                        <Text
                          style={[
                            styles.bubbleText,
                            !isSupportMsg &&
                              isMine &&
                              styles.userMineBubbleText,
                          ]}
                        >
                          {msg.content}
                        </Text>

                        <View style={styles.bubbleMetaRow}>
                          <Text
                            style={[
                              styles.bubbleTime,
                              !isSupportMsg &&
                                isMine &&
                                styles.userMineBubbleTime,
                            ]}
                          >
                            {formatHourMinuteChile(msg.created_at)}
                          </Text>
                          {isMine && (
                            <Text
                              style={[
                                styles.readTick,
                                !isSupportMsg && styles.userMineReadTick,
                                readByPeer && styles.readTickSeen,
                              ]}
                            >
                              {msg.optimistic ? "⏳" : readByPeer ? "✓✓" : "✓"}
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>
                  </React.Fragment>
                );
              })
            )}
          </ScrollView>

          {/* Barra de escritura */}
          <View style={styles.composerRow}>
            <TextInput
              style={styles.input}
              placeholder={
                isAdminViewer
                  ? `Escribir mensaje oficial a ${firstName}...`
                  : "Escribe tu mensaje para Soporte..."
              }
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={1000}
            />
            <TouchableOpacity
              style={[
                styles.sendBtn,
                (!draft.trim() || sending || !currentUserId) &&
                  styles.sendBtnDisabled,
              ]}
              onPress={handleSend}
              disabled={!draft.trim() || sending || !currentUserId}
            >
              {sending ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.sendBtnText}>Enviar</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#F7FAF6",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: "84%",
    maxWidth: 640,
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    gap: 12,
  },
  headerBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
    flexWrap: "wrap",
  },
  headerShieldBadge: {
    backgroundColor: "#FFFAF0",
    borderWidth: 1,
    borderColor: "#D69E2E",
    color: "#975A16",
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  headerStatusPill: {
    backgroundColor: "#EBF8FF",
    color: "#2B6CB0",
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "bold",
    color: "#1A202C",
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#718096",
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#EDF2F7",
    justifyContent: "center",
    alignItems: "center",
  },
  closeBtnText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#4A5568",
  },
  templatesBar: {
    backgroundColor: "#FFFAF0",
    borderBottomWidth: 1,
    borderBottomColor: "#FBD38D",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  templatesLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#975A16",
    marginBottom: 6,
  },
  templateChip: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D69E2E",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  templateChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#744210",
  },
  messagesArea: {
    flex: 1,
  },
  messagesContent: {
    padding: 16,
    flexGrow: 1,
  },
  centerBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#2D3748",
    textAlign: "center",
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13,
    color: "#718096",
    textAlign: "center",
    lineHeight: 19,
  },
  dateSeparator: {
    alignSelf: "center",
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginVertical: 8,
  },
  dateSeparatorText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#4A5568",
  },
  bubbleRow: {
    flexDirection: "row",
    marginBottom: 10,
  },
  bubbleRowRight: {
    justifyContent: "flex-end",
  },
  bubbleRowLeft: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  supportBubble: {
    backgroundColor: "#FFFAF0",
    borderWidth: 1.5,
    borderColor: "#D69E2E",
  },
  userMineBubble: {
    backgroundColor: "#3182CE",
  },
  userPeerBubble: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  supportSenderTag: {
    fontSize: 11,
    fontWeight: "700",
    color: "#975A16",
    marginBottom: 4,
  },
  bubbleText: {
    fontSize: 14,
    color: "#1A202C",
    lineHeight: 20,
  },
  userMineBubbleText: {
    color: "#FFFFFF",
  },
  bubbleMetaRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  bubbleTime: {
    fontSize: 11,
    color: "#718096",
  },
  userMineBubbleTime: {
    color: "#EBF8FF",
  },
  readTick: {
    fontSize: 11,
    fontWeight: "700",
    color: "#718096",
  },
  userMineReadTick: {
    color: "#BEE3F8",
  },
  readTickSeen: {
    color: "#2B6CB0",
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    padding: 12,
    gap: 10,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    backgroundColor: "#F7FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E0",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: "#1A202C",
  },
  sendBtn: {
    backgroundColor: "#3182CE",
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
  sendBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
});
