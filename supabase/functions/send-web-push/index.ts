import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface PushRequestBody {
  isTest?: boolean;
  userId?: string;
  userIds?: string[];
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  renotify?: boolean;
  suppressIfFocused?: boolean;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
    const vapidSubject =
      Deno.env.get("VAPID_SUBJECT") || "mailto:soporte@mibabysitter.cl";

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Faltan variables de entorno de Supabase.");
    }
    if (!vapidPublicKey || !vapidPrivateKey) {
      throw new Error("Faltan llaves VAPID en los secretos de Supabase.");
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const authHeader = req.headers.get("Authorization") || "";
    const bearerToken = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!bearerToken) {
      return new Response(
        JSON.stringify({ error: "Autorización requerida." }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const payload: PushRequestBody = await req.json().catch(() => ({}));
    const isServiceRoleCall = bearerToken === serviceRoleKey;

    let targetUserIds: string[] = [];
    let notifTitle = payload.title || "MiBabysitter.cl";
    let notifBody = payload.body || "Tienes una nueva actualización en la app.";
    let notifUrl = payload.url || "/";
    let notifTag = payload.tag || "mibabysitter-general";
    let renotify = Boolean(payload.renotify);
    let suppressIfFocused = Boolean(payload.suppressIfFocused);

    if (isServiceRoleCall) {
      const list = Array.isArray(payload.userIds)
        ? payload.userIds
        : payload.userId
          ? [payload.userId]
          : [];
      targetUserIds = Array.from(
        new Set(list.map((id) => String(id || "").trim()).filter(Boolean)),
      );
    } else {
      const {
        data: { user },
        error: userErr,
      } = await supabaseAdmin.auth.getUser(bearerToken);

      if (userErr || !user) {
        return new Response(JSON.stringify({ error: "Sesión inválida." }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!payload.isTest) {
        return new Response(
          JSON.stringify({
            error: "El envío a terceros solo está permitido desde el servidor.",
          }),
          {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("role, is_admin")
        .eq("id", user.id)
        .maybeSingle();

      targetUserIds = [user.id];
      notifTitle = "MiBabysitter.cl · Alertas activas";
      notifBody =
        "Las notificaciones en este navegador están funcionando correctamente.";
      notifUrl = profile?.is_admin
        ? "/admin"
        : profile?.role === "babysitter"
          ? "/babysitter"
          : "/parent";
      notifTag = "mibabysitter-test";
      renotify = true;
      suppressIfFocused = false;
    }

    if (targetUserIds.length === 0) {
      return new Response(
        JSON.stringify({ sent: 0, failed: 0, cleaned: 0, total: 0 }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { data: subscriptions, error: subErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", targetUserIds)
      .eq("is_active", true);

    if (subErr) throw subErr;

    if (!subscriptions || subscriptions.length === 0) {
      return new Response(
        JSON.stringify({
          sent: 0,
          failed: 0,
          cleaned: 0,
          total: 0,
          message: "No hay dispositivos suscritos para este usuario.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const pushBodyString = JSON.stringify({
      title: notifTitle,
      body: notifBody,
      url: notifUrl,
      tag: notifTag,
      renotify,
      suppressIfFocused,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
    });

    let sent = 0;
    let failed = 0;
    const expiredIds: string[] = [];
    const succeededIds: string[] = [];

    await Promise.all(
      subscriptions.map(async (sub: any) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            pushBodyString,
            { TTL: 60 * 60 * 12 },
          );
          sent += 1;
          succeededIds.push(sub.id);
        } catch (err: any) {
          failed += 1;
          const statusCode = Number(err?.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) {
            expiredIds.push(sub.id);
          } else {
            console.error(
              "Error enviando Web Push:",
              statusCode,
              err?.message || err,
            );
          }
        }
      }),
    );

    if (expiredIds.length > 0) {
      await supabaseAdmin
        .from("push_subscriptions")
        .delete()
        .in("id", expiredIds);
    }

    if (succeededIds.length > 0) {
      await supabaseAdmin
        .from("push_subscriptions")
        .update({ last_used_at: new Date().toISOString() })
        .in("id", succeededIds);
    }

    return new Response(
      JSON.stringify({
        sent,
        failed,
        cleaned: expiredIds.length,
        total: subscriptions.length,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err: any) {
    console.error("Error fatal en send-web-push:", err);
    return new Response(
      JSON.stringify({ error: err?.message || "Error interno en Web Push." }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});