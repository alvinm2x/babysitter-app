import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const APP_BASE_URL = "https://mibabysitter.cl";
const FROM_EMAIL = "MiBabysitter <notificaciones@mibabysitter.cl>";
const OPERATIONS_ALERT_EMAILS = [
  "alvaroarriagadacanales@gmail.com",
  "Javiera.vilches.f@gmail.com",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const escapeHtml = (str: string) =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const buildEmailShell = ({
  accentColor,
  badgeLabel,
  title,
  bodyHtml,
  ctaLabel,
  ctaUrl,
}: {
  accentColor: string;
  badgeLabel: string;
  title: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
}) => `
<!DOCTYPE html>
<html lang="es-CL">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background-color:#FAF7F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#231F28;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:16px;border:1px solid #E6DFD7;overflow:hidden;">
    <tr>
      <td style="padding:22px 26px;background:#333C6B;color:#FFFFFF;">
        <div style="font-size:20px;font-weight:700;letter-spacing:-0.3px;">MiBabysitter</div>
        <div style="font-size:12px;color:#CFD5EB;margin-top:3px;">Confianza y cuidado en casa · Santiago, Chile</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 26px;border-top:4px solid ${accentColor};">
        <span style="display:inline-block;padding:4px 11px;border-radius:999px;background:#FAF7F5;border:1px solid #E6DFD7;color:${accentColor};font-size:12px;font-weight:700;margin-bottom:12px;">
          ${escapeHtml(badgeLabel)}
        </span>
        <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;color:#231F28;">${escapeHtml(title)}</h1>
        <div style="font-size:14.5px;line-height:1.6;color:#5E5A66;">
          ${bodyHtml}
        </div>
        <div style="margin-top:22px;">
          <a href="${ctaUrl}" style="display:inline-block;background:#333C6B;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14.5px;padding:12px 22px;border-radius:10px;">
            ${escapeHtml(ctaLabel)}
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 26px;background:#FAF7F5;border-top:1px solid #E6DFD7;font-size:12px;color:#8A8594;">
        MiBabysitter.cl · Privacidad escalonada y verificación manual de perfiles.
      </td>
    </tr>
  </table>
</body>
</html>
`;

async function sendResendEmail(
  apiKey: string,
  to: string,
  subject: string,
  html: string,
) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: [to],
      subject,
      html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!resendApiKey || !supabaseUrl || !serviceRoleKey) {
      throw new Error("Faltan variables de entorno en la Edge Function.");
    }

    const body = await req.json();
    const type = String(body?.type || "").trim();
    const babysitterId = String(body?.babysitterId || "").trim();

    if (!babysitterId || !["pending_review", "approved", "changes_requested"].includes(type)) {
      return new Response(
        JSON.stringify({ error: "Parámetros inválidos (type, babysitterId)." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const [{ data: sitter, error: sitterErr }, { data: masterProfile }] =
      await Promise.all([
        supabaseAdmin
          .from("babysitter_profiles")
          .select(
            "id, first_name, last_name, phone, location_zone, hourly_rate, verification_status, review_feedback",
          )
          .eq("id", babysitterId)
          .maybeSingle(),
        supabaseAdmin
          .from("profiles")
          .select("full_name")
          .eq("id", babysitterId)
          .maybeSingle(),
      ]);

    if (sitterErr || !sitter) {
      return new Response(
        JSON.stringify({ error: "Perfil de niñera no encontrado." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Validar que el estado real en DB coincida con el evento solicitado (evita spam)
    if (sitter.verification_status !== type) {
      return new Response(
        JSON.stringify({
          skipped: true,
          reason: `Estado actual (${sitter.verification_status}) no coincide con ${type}.`,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const sitterFullName =
      [sitter.first_name, sitter.last_name].filter(Boolean).join(" ") ||
      masterProfile?.full_name ||
      "Niñera";
    const sitterFirstName = sitter.first_name || sitterFullName.split(" ")[0] || "Hola";

    const deliveries: any[] = [];

    if (type === "pending_review") {
      const rateFormatted = sitter.hourly_rate
        ? "$" + new Intl.NumberFormat("es-CL").format(Number(sitter.hourly_rate)) + " CLP/hr"
        : "No informada";
      const zonesText = Array.isArray(sitter.location_zone)
        ? sitter.location_zone.join(", ")
        : String(sitter.location_zone || "Sin comunas");

      const html = buildEmailShell({
        accentColor: "#333C6B",
        badgeLabel: "Screening Manual · Por Aprobar",
        title: `Nueva niñera lista para revisión: ${sitterFullName}`,
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Una niñera completó su perfil en MiBabysitter.cl y quedó en la cola <strong>Por aprobar</strong> de la Torre de Control.</p>
          <div style="background:#FAF7F5;border:1px solid #E6DFD7;border-radius:12px;padding:14px;margin:12px 0;color:#231F28;">
            <div><strong>Nombre:</strong> ${escapeHtml(sitterFullName)}</div>
            <div style="margin-top:4px;"><strong>Comunas:</strong> ${escapeHtml(zonesText)}</div>
            <div style="margin-top:4px;"><strong>Tarifa:</strong> ${escapeHtml(rateFormatted)}</div>
            <div style="margin-top:4px;"><strong>WhatsApp:</strong> ${escapeHtml(sitter.phone || "No registrado")}</div>
          </div>
          <p style="margin:0;">Revisa su identidad, Registro de Inhabilidades y entrevista desde el modal de Screening en <strong>Torre de Control → Niñeras</strong>.</p>
        `,
        ctaLabel: "Abrir Torre de Control",
        ctaUrl: `${APP_BASE_URL}/admin`,
      });

      const subject = `Nueva niñera por aprobar: ${sitterFullName} · MiBabysitter`;

      for (let i = 0; i < OPERATIONS_ALERT_EMAILS.length; i++) {
        const to = OPERATIONS_ALERT_EMAILS[i];
        if (i > 0) await sleep(550);
        const result = await sendResendEmail(resendApiKey, to, subject, html);
        deliveries.push({ to, ...result });
      }

      return new Response(JSON.stringify({ ok: true, type, deliveries }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Para approved o changes_requested, obtener correo real de la niñera desde Auth
    const { data: authUserRes, error: authErr } =
      await supabaseAdmin.auth.admin.getUserById(babysitterId);
    const sitterEmail = authUserRes?.user?.email || "";

    if (authErr || !sitterEmail) {
      return new Response(
        JSON.stringify({ error: "No se encontró el correo de la niñera en Auth." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (type === "approved") {
      const html = buildEmailShell({
        accentColor: "#4E8C7D",
        badgeLabel: "Perfil Verificado",
        title: `¡Bienvenida oficialmente, ${sitterFirstName}!`,
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Nuestro equipo revisó y aprobó tu perfil en <strong>MiBabysitter.cl</strong>.</p>
          <p style="margin:0 0 12px 0;">A partir de ahora apareces visible con el sello <strong>Perfil Verificado</strong> para las familias que busquen cuidado en tus comunas y horarios configurados.</p>
          <div style="background:#EAF4F1;border:1px solid #C5E0D8;border-radius:12px;padding:13px;color:#2E7D64;font-size:13.5px;">
            <strong>Consejo rápido:</strong> Mantén tus días y bloques horarios al día en <em>Mi Perfil</em>. Si sales de vacaciones o no puedes tomar turnos temporalmente, puedes pausar tu perfil sin perder tu verificación.
          </div>
        `,
        ctaLabel: "Ir a mi Panel de Niñera",
        ctaUrl: `${APP_BASE_URL}/babysitter`,
      });

      const result = await sendResendEmail(
        resendApiKey,
        sitterEmail,
        "¡Tu perfil en MiBabysitter fue verificado y publicado!",
        html,
      );
      deliveries.push({ to: sitterEmail, ...result });
    } else if (type === "changes_requested") {
      const feedback =
        String(sitter.review_feedback || "").trim() ||
        "Revisa los detalles que te enviamos por el chat de Soporte en tu panel.";

      const html = buildEmailShell({
        accentColor: "#C47B2B",
        badgeLabel: "Ajuste Solicitado",
        title: `Hola ${sitterFirstName}, necesitamos un pequeño ajuste en tu perfil`,
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Revisamos tu perfil en MiBabysitter.cl y estamos muy cerca de activarlo. Antes de publicarlo, por favor revisa este comentario de nuestro equipo:</p>
          <div style="background:#FDF2ED;border:1px solid #F3D3C6;border-radius:12px;padding:14px;color:#231F28;margin:12px 0;">
            ${escapeHtml(feedback)}
          </div>
          <p style="margin:0;">Apenas guardes los cambios en <strong>Mi Perfil</strong>, tu solicitud volverá automáticamente a revisión prioritaria.</p>
        `,
        ctaLabel: "Revisar mi perfil",
        ctaUrl: `${APP_BASE_URL}/babysitter`,
      });

      const result = await sendResendEmail(
        resendApiKey,
        sitterEmail,
        "Un pequeño ajuste para activar tu perfil en MiBabysitter",
        html,
      );
      deliveries.push({ to: sitterEmail, ...result });
    }

    return new Response(JSON.stringify({ ok: true, type, deliveries }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Error en notify-babysitter-verification:", err);
    return new Response(
      JSON.stringify({ error: err?.message || "Error interno" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});