import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { supabase } from "@/utils/supabase";
import {
  MapPin,
  MessageCircle,
  Phone,
  Send,
  ShieldCheck,
  X,
} from "lucide-react-native";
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
      label: "Bienvenida",
      text: `¡Hola ${firstName}! 👋 Te escribimos del equipo de Soporte MiBabysitter.cl. Bienvenida a la plataforma; si tienes cualquier duda sobre cómo funcionan los turnos o pagos, puedes respondernos por este mismo chat.`,
    },
    {
      label: "Completar perfil",
      text: `¡Hola ${firstName}! 👋 Revisamos tu cuenta en MiBabysitter.cl y notamos que aún te falta completar: ${missingList}. Apenas lo guardes en tu pestaña Perfil quedarás visible para las familias de tu comuna.`,
    },
    {
      label: "Disponibilidad",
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
          {/* Header institucional Ruta C */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <View style={styles.headerBadgeRow}>
                <View style={styles.headerShieldBadge}>
                  <ShieldCheck
                    size={12}
                    color={COLORS.brandPeachDark}
                    strokeWidth={2.1}
                  />
                  <Text style={styles.headerShieldBadgeText}>
                    Soporte MiBabysitter
                  </Text>
                </View>
                {target.statusLabel ? (
                  <View style={styles.headerStatusPill}>
                    <Text style={styles.headerStatusPillText}>
                      {target.statusLabel}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {isAdminViewer
                  ? `Chat directo con ${target.userName}`
                  : "Canal directo con el equipo"}
              </Text>
              {isAdminViewer ? (
                <View style={styles.headerMetaRow}>
                  {target.contactLabel ? (
                    <View style={styles.headerMetaItem}>
                      <Phone
                        size={11}
                        color={COLORS.textMuted}
                        strokeWidth={2}
                      />
                      <Text style={styles.headerSubtitle} numberOfLines={1}>
                        {target.contactLabel}
                      </Text>
                    </View>
                  ) : null}
                  {target.communesLabel ? (
                    <View style={styles.headerMetaItem}>
                      <MapPin
                        size={11}
                        color={COLORS.textMuted}
                        strokeWidth={2}
                      />
                      <Text style={styles.headerSubtitle} numberOfLines={1}>
                        {target.communesLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.headerSubtitle}>
                  Atención directa del equipo de MiBabysitter.cl
                </Text>
              )}
            </View>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityLabel="Cerrar chat de soporte"
            >
              <X size={17} color={COLORS.textSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          {/* Plantillas rápidas editables (solo Admin) */}
          {isAdminViewer && (
            <View style={styles.templatesBar}>
              <Text style={styles.templatesLabel}>Plantillas rápidas</Text>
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
                    activeOpacity={0.8}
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
                <ActivityIndicator size="large" color={COLORS.brandIndigo} />
                <Text style={[styles.emptySub, { marginTop: 10 }]}>
                  Cargando conversación...
                </Text>
              </View>
            ) : messages.length === 0 ? (
              <View style={styles.centerBox}>
                <View style={styles.emptyIconCircle}>
                  <MessageCircle
                    size={26}
                    color={COLORS.brandIndigo}
                    strokeWidth={1.8}
                  />
                </View>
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
                          msg.optimistic && { opacity: 0.72 },
                        ]}
                      >
                        {isSupportMsg && (
                          <View style={styles.supportSenderTagRow}>
                            <ShieldCheck
                              size={12}
                              color={COLORS.brandPeachDark}
                              strokeWidth={2.1}
                            />
                            <Text style={styles.supportSenderTag}>
                              Soporte MiBabysitter
                            </Text>
                          </View>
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
                              isSupportMsg && styles.supportBubbleTime,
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
                                readByPeer &&
                                  (isSupportMsg
                                    ? styles.readTickSeenOnLight
                                    : styles.readTickSeenOnDark),
                              ]}
                            >
                              {msg.optimistic ? "..." : readByPeer ? "✓✓" : "✓"}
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
              placeholderTextColor={COLORS.textMuted}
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
              activeOpacity={0.85}
              accessibilityLabel="Enviar mensaje"
            >
              {sending ? (
                <ActivityIndicator color={COLORS.textInverse} size="small" />
              ) : (
                <Send size={17} color={COLORS.textInverse} strokeWidth={2} />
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
    backgroundColor: COLORS.overlay,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.bgCanvas,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    height: "84%",
    maxWidth: 640,
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bgSurface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    gap: 12,
  },
  headerBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 5,
    flexWrap: "wrap",
  },
  headerShieldBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  headerShieldBadgeText: {
    fontFamily: FONTS.bold,
    color: COLORS.brandPeachDark,
    fontSize: 11,
  },
  headerStatusPill: {
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  headerStatusPillText: {
    fontFamily: FONTS.semiBold,
    color: COLORS.brandIndigo,
    fontSize: 11,
  },
  headerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  headerMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 3,
  },
  headerMetaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },
  headerSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.bgSubtle,
    justifyContent: "center",
    alignItems: "center",
  },

  templatesBar: {
    backgroundColor: COLORS.brandPeachSoft,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.brandPeachBorder,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  templatesLabel: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandPeachDark,
    marginBottom: 6,
  },
  templateChip: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  templateChipText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12,
    color: COLORS.brandPeachDark,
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
  emptyIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.brandIndigoSoft,
    borderWidth: 1,
    borderColor: COLORS.brandIndigoBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.textPrimary,
    textAlign: "center",
    marginBottom: 6,
  },
  emptySub: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  dateSeparator: {
    alignSelf: "center",
    backgroundColor: COLORS.bgSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 11,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    marginVertical: 8,
  },
  dateSeparatorText: {
    fontFamily: FONTS.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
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
    borderRadius: RADII.lg,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  supportBubble: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1.25,
    borderColor: COLORS.brandPeach,
  },
  userMineBubble: {
    backgroundColor: COLORS.brandIndigo,
    borderBottomRightRadius: 4,
  },
  userPeerBubble: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderBottomLeftRadius: 4,
  },
  supportSenderTagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 4,
  },
  supportSenderTag: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.brandPeachDark,
  },
  bubbleText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.textPrimary,
    lineHeight: 20,
  },
  userMineBubbleText: {
    color: COLORS.textInverse,
  },
  bubbleMetaRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  bubbleTime: {
    fontFamily: FONTS.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
  },
  supportBubbleTime: {
    color: COLORS.brandPeachDark,
  },
  userMineBubbleTime: {
    color: "#CFD5EB",
  },
  readTick: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: COLORS.brandPeachDark,
  },
  userMineReadTick: {
    color: "#CFD5EB",
  },
  readTickSeenOnLight: {
    color: COLORS.brandSageDark,
  },
  readTickSeenOnDark: {
    color: "#7AC1AE",
  },

  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: COLORS.bgSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    padding: 12,
    gap: 9,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    fontFamily: FONTS.regular,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.brandIndigo,
    justifyContent: "center",
    alignItems: "center",
  },
  sendBtnDisabled: {
    opacity: 0.48,
  },
});
