import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface UnreadChatBatch {
  thread_type: "job_request" | "support";
  thread_id: string;
  recipient_id: string;
  recipient_role: "parent" | "babysitter";
  recipient_email: string;
  recipient_name: string;
  sender_name: string;
  has_support_message: boolean;
  unread_count: number;
  latest_message_at: string;
  latest_message_preview: string;
  message_ids: string[];
  job_date: string | null;
  job_time: string | null;
  is_urgent_shift: boolean;
}

const APP_BASE_URL = (
  Deno.env.get("APP_BASE_URL") || "https://www.mibabysitter.cl"
).replace(/\/+$/, "");

const RESEND_FROM =
  Deno.env.get("RESEND_FROM_EMAIL") ||
  "MiBabysitter.cl <notificaciones@mibabysitter.cl>";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const escapeHtml = (raw: unknown): string => {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

function buildUnreadChatEmail(batch: UnreadChatBatch): {
  subject: string;
  html: string;
} {
  const isSupportThread =
    batch.thread_type === "support" || batch.has_support_message;
  const firstName =
    escapeHtml(batch.recipient_name.trim().split(/\s+/)[0]) || "Hola";
  const senderLabel = escapeHtml(batch.sender_name || "Tu contraparte");
  const previewText = escapeHtml(
    batch.latest_message_preview || "Tienes mensajes nuevos sin leer.",
  );
  const count = Number(batch.unread_count) || 1;
  const countLabel =
    count === 1 ? "1 mensaje nuevo" : `${count} mensajes nuevos`;

  const rolePath = batch.recipient_role === "parent" ? "parent" : "babysitter";
  const deepLinkUrl =
    batch.thread_type === "support"
      ? `${APP_BASE_URL}/${rolePath}?supportChat=1`
      : `${APP_BASE_URL}/${rolePath}?openChat=${encodeURIComponent(batch.thread_id)}`;

  const accentColor = isSupportThread ? "#D69E2E" : "#3182CE";
  const badgeBg = isSupportThread ? "#FFFAF0" : "#EBF8FF";
  const badgeBorder = isSupportThread ? "#F6E05E" : "#BEE3F8";
  const badgeTextColor = isSupportThread ? "#975A16" : "#2B6CB0";
  const badgeTitle = isSupportThread
    ? "🛡️ Mensaje de Soporte MiBabysitter"
    : batch.is_urgent_shift
      ? "⚡ Mensaje urgente de tu próximo turno"
      : "💬 Nuevo mensaje en el chat de tu turno";

  const subject = isSupportThread
    ? `🛡️ Soporte MiBabysitter te envió ${count === 1 ? "un mensaje" : `${count} mensajes`}`
    : `💬 ${batch.sender_name} te envió ${count === 1 ? "un mensaje" : `${count} mensajes`} en MiBabysitter.cl`;

  const shiftContextHtml =
    batch.thread_type === "job_request" && (batch.job_date || batch.job_time)
      ? `
        <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:10px 14px;margin:14px 0;font-size:13px;color:#4A5568;">
          <strong>Turno asociado:</strong> ${escapeHtml(batch.job_date || "")}${
            batch.job_time ? ` · ${escapeHtml(batch.job_time)}` : ""
          }
        </div>
      `
      : "";

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F7FAF6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A202C;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7FAF6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#FFFFFF;border-radius:14px;border:1px solid #E2E8F0;overflow:hidden;">
          <tr>
            <td style="background-color:#1A365D;padding:18px 24px;text-align:left;">
              <span style="color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:0.2px;">MiBabysitter.cl</span>
              <span style="color:#CBD5E0;font-size:12px;margin-left:8px;">Cuidado infantil de confianza</span>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <div style="display:inline-block;background-color:${badgeBg};border:1px solid ${badgeBorder};color:${badgeTextColor};font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;margin-bottom:14px;">
                ${badgeTitle}
              </div>

              <h1 style="margin:0 0 10px 0;font-size:20px;line-height:28px;color:#1A202C;">
                Hola ${firstName}, tienes ${countLabel} sin leer
              </h1>

              <p style="margin:0 0 14px 0;font-size:14px;line-height:21px;color:#4A5568;">
                <strong>${senderLabel}</strong> te escribió a través del chat interno de MiBabysitter.cl:
              </p>

              <div style="background-color:#F7FAFC;border-left:4px solid ${accentColor};border-radius:6px;padding:14px 16px;margin:14px 0;">
                <p style="margin:0;font-size:14px;line-height:21px;color:#2D3748;font-style:italic;">
                  “${previewText}”
                </p>
              </div>

              ${shiftContextHtml}

              <div style="margin:24px 0 12px 0;text-align:center;">
                <a href="${deepLinkUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:${accentColor};color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;">
                  Responder en el Chat →
                </a>
              </div>

              <p style="margin:18px 0 0 0;font-size:12px;line-height:18px;color:#718096;text-align:center;">
                Por tu seguridad y respaldo, mantén siempre tus coordinaciones dentro del chat de MiBabysitter.cl.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FAFC;border-top:1px solid #E2E8F0;padding:14px 24px;text-align:center;font-size:11px;color:#718096;">
              Enviado automáticamente por MiBabysitter.cl · Santiago, Chile.<br/>
              Si ya revisaste este mensaje en la app, puedes ignorar este aviso.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendApiKey = Deno.env.get("RESEND_API_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Faltan variables SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
    }
    if (!resendApiKey) {
      throw new Error("Falta variable RESEND_API_KEY en Supabase Secrets");
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const graceMinutes =
      typeof body.graceMinutes === "number" && body.graceMinutes >= 0
        ? Math.floor(body.graceMinutes)
        : 5;
    const dryRun = Boolean(body.dryRun);

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Limpieza previa de mensajes que ya fueron leídos o de turnos cerrados
    const { data: cleanedCount, error: cleanErr } = await supabaseAdmin.rpc(
      "cleanup_read_or_closed_chat_emails",
    );
    if (cleanErr) {
      console.error("Error en cleanup_read_or_closed_chat_emails:", cleanErr);
    }

    // 2. Obtener lotes elegibles agrupados por (conversación, destinatario)
    const { data: batches, error: batchErr } = await supabaseAdmin.rpc(
      "get_eligible_unread_chat_batches",
      { p_grace_minutes: graceMinutes },
    );

    if (batchErr) throw batchErr;

    const eligibleBatches: UnreadChatBatch[] = Array.isArray(batches)
      ? batches
      : [];

    if (eligibleBatches.length === 0) {
      return new Response(
        JSON.stringify({
          ok: true,
          cleaned: cleanedCount ?? 0,
          eligibleCount: 0,
          sentCount: 0,
          deliveries: [],
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const deliveries: Array<{
      recipient_email: string;
      recipient_role: string;
      thread_type: string;
      thread_id: string;
      unread_count: number;
      status: "sent" | "dry_run" | "failed";
      resendId?: string;
      error?: string;
    }> = [];

    let sentCount = 0;

    for (let i = 0; i < eligibleBatches.length; i++) {
      const batch = eligibleBatches[i];

      if (dryRun) {
        deliveries.push({
          recipient_email: batch.recipient_email,
          recipient_role: batch.recipient_role,
          thread_type: batch.thread_type,
          thread_id: batch.thread_id,
          unread_count: batch.unread_count,
          status: "dry_run",
        });
        continue;
      }

      try {
        const { subject, html } = buildUnreadChatEmail(batch);

        const resendRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: RESEND_FROM,
            to: [batch.recipient_email],
            subject,
            html,
          }),
        });

        const resendJson = await resendRes.json().catch(() => ({}));

        if (!resendRes.ok) {
          deliveries.push({
            recipient_email: batch.recipient_email,
            recipient_role: batch.recipient_role,
            thread_type: batch.thread_type,
            thread_id: batch.thread_id,
            unread_count: batch.unread_count,
            status: "failed",
            error:
              resendJson?.message ||
              resendJson?.name ||
              `HTTP ${resendRes.status}`,
          });
        } else {
          // Marcar como notificado + actualizar cooldown solo tras HTTP 200 de Resend
          const { error: markErr } = await supabaseAdmin.rpc(
            "mark_unread_chat_batch_notified",
            {
              p_message_ids: batch.message_ids,
              p_thread_type: batch.thread_type,
              p_thread_id: batch.thread_id,
              p_recipient_id: batch.recipient_id,
              p_last_message_at: batch.latest_message_at,
            },
          );

          if (markErr) {
            console.error("Error marcando lote notificado:", markErr);
          }

          sentCount += 1;
          deliveries.push({
            recipient_email: batch.recipient_email,
            recipient_role: batch.recipient_role,
            thread_type: batch.thread_type,
            thread_id: batch.thread_id,
            unread_count: batch.unread_count,
            status: "sent",
            resendId: resendJson?.id,
          });
        }
      } catch (sendErr: any) {
        deliveries.push({
          recipient_email: batch.recipient_email,
          recipient_role: batch.recipient_role,
          thread_type: batch.thread_type,
          thread_id: batch.thread_id,
          unread_count: batch.unread_count,
          status: "failed",
          error: sendErr?.message || "Error inesperado al enviar",
        });
      }

      // Pausa anti-rate-limit de Resend (2 req/seg) entre destinatarios
      if (i < eligibleBatches.length - 1) {
        await sleep(550);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        cleaned: cleanedCount ?? 0,
        eligibleCount: eligibleBatches.length,
        sentCount,
        deliveries,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err: any) {
    console.error("Error general en notify-unread-chats:", err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: err?.message || "Internal Server Error",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});