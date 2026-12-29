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
  const isPeachTone = isSupportThread || batch.is_urgent_shift;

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

  const accentColor = isPeachTone ? "#E29578" : "#333C6B";
  const badgeBg = isPeachTone ? "#FDF4F0" : "#EEF0F8";
  const badgeBorder = isPeachTone ? "#F3D5C9" : "#D4DAE9";
  const badgeTextColor = isPeachTone ? "#9E4F33" : "#333C6B";

  const badgeTitle = isSupportThread
    ? "Soporte MiBabysitter"
    : batch.is_urgent_shift
      ? "Mensaje urgente · Próximo turno"
      : "Nuevo mensaje en tu turno";

  const subject = isSupportThread
    ? `Soporte MiBabysitter te envió ${count === 1 ? "un mensaje" : `${count} mensajes`}`
    : `${batch.sender_name} te envió ${count === 1 ? "un mensaje" : `${count} mensajes`} en MiBabysitter.cl`;

  const shiftContextHtml =
    batch.thread_type === "job_request" && (batch.job_date || batch.job_time)
      ? `
        <div style="background-color:#FFFFFF;border:1px solid #EAE4DF;border-radius:10px;padding:11px 14px;margin:0 0 20px 0;font-size:13px;color:#575361;font-variant-numeric:tabular-nums;">
          <strong style="color:#231F28;">Turno asociado:</strong> ${escapeHtml(batch.job_date || "")}${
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
<body style="margin:0;padding:0;background-color:#FAF7F5;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#231F28;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#FAF7F5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border-radius:18px;border:1px solid #EAE4DF;overflow:hidden;">
          <!-- CABECERA RUTA C -->
          <tr>
            <td style="background-color:#333C6B;padding:22px 24px;text-align:center;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto;">
                <tr>
                  <td style="width:34px;height:34px;border-radius:10px;background-color:rgba(255,255,255,0.14);text-align:center;vertical-align:middle;font-size:17px;font-weight:800;color:#FFFFFF;letter-spacing:-0.5px;">
                    M
                  </td>
                  <td style="padding-left:10px;text-align:left;vertical-align:middle;">
                    <div style="color:#FFFFFF;font-size:19px;font-weight:700;letter-spacing:-0.3px;line-height:1.1;">
                      MiBabysitter<span style="color:#A9D6CA;">.cl</span>
                    </div>
                    <div style="color:#CFD5EB;font-size:11px;font-weight:500;margin-top:2px;">
                      Confianza y cuidado en casa
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CUERPO -->
          <tr>
            <td style="padding:28px 24px 24px 24px;">
              <div style="margin-bottom:14px;">
                <span style="display:inline-block;background-color:${badgeBg};border:1px solid ${badgeBorder};color:${badgeTextColor};font-size:11.5px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;padding:4px 11px;border-radius:999px;">
                  ${badgeTitle}
                </span>
              </div>

              <h1 style="margin:0 0 10px 0;font-size:20px;line-height:1.3;font-weight:700;letter-spacing:-0.3px;color:#231F28;">
                Hola ${firstName}, tienes ${countLabel} sin leer
              </h1>

              <p style="margin:0 0 16px 0;font-size:14.5px;line-height:1.6;color:#575361;">
                <strong style="color:#231F28;">${senderLabel}</strong> te escribió a través del chat interno de MiBabysitter.cl:
              </p>

              <div style="background-color:#FAF7F5;border:1px solid #EAE4DF;border-left:4px solid ${accentColor};border-radius:12px;padding:15px 18px;margin:0 0 16px 0;">
                <p style="margin:0;font-size:14.5px;line-height:1.55;color:#231F28;font-style:italic;">
                  “${previewText}”
                </p>
              </div>

              ${shiftContextHtml}

              <div style="margin:22px 0 12px 0;text-align:center;">
                <a href="${deepLinkUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#333C6B;color:#FFFFFF;text-decoration:none;font-size:14.5px;font-weight:700;padding:13px 28px;border-radius:12px;">
                  Responder en el Chat
                </a>
              </div>

              <p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:#8A8592;text-align:center;">
                Por tu seguridad y respaldo, mantén siempre tus coordinaciones dentro del chat de MiBabysitter.cl.
              </p>
            </td>
          </tr>

          <!-- PIE -->
          <tr>
            <td style="background-color:#FAF7F5;border-top:1px solid #EAE4DF;padding:16px 24px;text-align:center;font-size:12px;line-height:1.5;color:#8A8592;">
              Correo automático de <strong style="color:#575361;">MiBabysitter.cl</strong> · Privacidad escalonada y Pago Protegido.<br/>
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