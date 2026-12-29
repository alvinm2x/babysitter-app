import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-tenpo-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OFFICIAL_TENPO_SENDER = "no-reply@tenpo.cl";

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

const extractEmailAddress = (raw: string): string => {
  const angleMatch = raw.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
};

const htmlToPlainText = (html: string): string => {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/?(tr|td|th|p|div|br|li|h[1-6])[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
};

const normalizeRut = (raw?: string | null): string | null => {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9kK]/g, "").toUpperCase();
  if (cleaned.length < 7 || cleaned.length > 9) return null;
  return `${cleaned.slice(0, -1)}-${cleaned.slice(-1)}`;
};

const maskAccountLast4 = (raw?: string | null): string => {
  const clean = String(raw || "").replace(/\s+/g, "");
  if (!clean) return "";
  if (clean.length <= 4) return clean;
  return `••••${clean.slice(-4)}`;
};

const parseChileDateTimeToIso = (
  dateStr: string | null,
  timeStr: string | null,
): string | null => {
  if (!dateStr) return null;
  const dMatch = dateStr.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!dMatch) return null;

  const dd = dMatch[1].padStart(2, "0");
  const mm = dMatch[2].padStart(2, "0");
  const yyyy = dMatch[3];

  const tMatch = (timeStr || "00:00:00")
    .trim()
    .match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  const hh = tMatch ? tMatch[1].padStart(2, "0") : "00";
  const min = tMatch ? tMatch[2].padStart(2, "0") : "00";
  const ss = tMatch && tMatch[3] ? tMatch[3].padStart(2, "0") : "00";

  const approxUtc = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}Z`);
  if (isNaN(approxUtc.getTime())) return null;

  try {
    const tzPart = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Santiago",
      timeZoneName: "shortOffset",
    })
      .formatToParts(approxUtc)
      .find((p) => p.type === "timeZoneName")?.value;

    const offMatch = tzPart?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (offMatch) {
      const sign = offMatch[1];
      const offH = offMatch[2].padStart(2, "0");
      const offM = (offMatch[3] || "00").padStart(2, "0");
      const resolved = new Date(
        `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}${sign}${offH}:${offM}`,
      );
      if (!isNaN(resolved.getTime())) return resolved.toISOString();
    }
  } catch {
    // Respaldo abajo si el entorno no expone shortOffset
  }

  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}-03:00`).toISOString();
};

const parseTenpoIncomingText = (rawText: string) => {
  const text = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

  // Solo aceptar comprobantes de transferencia RECIBIDA (ignorar envíos/pagos salientes)
  const isIncoming =
    /comprobante\s+de\s+recibo\s+transferencia/i.test(text) ||
    /a\s+tu\s+cuenta\s+tenpo\s+fue\s+exitosa/i.test(text);

  if (!isIncoming) {
    return { isIncoming: false as const };
  }

  // Monto transferencia: $5.000  (respaldo: "por 5.000 a tu cuenta Tenpo")
  const amountMatch =
    text.match(/monto\s+transferencia\s*:\s*\$?\s*([\d.]+)/i) ||
    text.match(/\bpor\s+\$?\s*([\d.]+)\s+a\s+tu\s+cuenta\s+tenpo/i);
  const amountClp = amountMatch
    ? parseInt(amountMatch[1].replace(/\./g, ""), 10)
    : 0;

  // Origen transferencia: NOMBRE
  const senderMatch =
    text.match(/origen\s+transferencia\s*:\s*([^\n]+)/i) ||
    text.match(/la\s+transferencia\s+de\s+(.+?)\s+por\s+/i);
  const senderName = senderMatch ? senderMatch[1].trim() : null;

  // Banco de origen
  const bankMatch = text.match(/banco\s+de\s+origen\s*:\s*([^\n]+)/i);
  const senderBank = bankMatch ? bankMatch[1].trim() : null;

  // Nº cuenta de origen (enmascarada en raw_snippet por minimización Ley 21.719)
  const accountMatch = text.match(
    /n[º°o\.]*\s*cuenta\s+de\s+origen\s*:\s*([^\n]+)/i,
  );
  const senderAccountMasked = accountMatch
    ? maskAccountLast4(accountMatch[1])
    : null;

  // RUT remitente
  const rutMatch = text.match(/\brut\s*:\s*([0-9.\-kK\s]{7,15})/i);
  const senderRut = rutMatch ? normalizeRut(rutMatch[1]) : null;

  // Fecha (DD-MM-YYYY) y Hora (HH:MM:SS)
  const dateMatch = text.match(/\bfecha\s*:\s*(\d{1,2}-\d{1,2}-\d{4})/i);
  const timeMatch = text.match(/\bhora\s*:\s*(\d{1,2}:\d{2}(?::\d{2})?)/i);
  const eventAtIso = parseChileDateTimeToIso(
    dateMatch ? dateMatch[1] : null,
    timeMatch ? timeMatch[1] : null,
  );

  // Código de transferencia (texto para preservar ceros a la izquierda)
  const refMatch = text.match(
    /c[oó]digo\s+de\s+transferencia\s*:\s*([0-9A-Za-z\-]+)/i,
  );
  const bankReference = refMatch ? refMatch[1].trim() : null;

  return {
    isIncoming: true as const,
    amountClp: Number.isFinite(amountClp) && amountClp > 0 ? amountClp : 0,
    senderName,
    senderBank,
    senderAccountMasked,
    senderRut,
    eventAtIso,
    bankReference,
  };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ ok: false, error: "Method not allowed" }),
      {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const webhookSecret = Deno.env.get("TENPO_WEBHOOK_SECRET");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
    }
    if (!webhookSecret) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Falta configurar TENPO_WEBHOOK_SECRET en Supabase Secrets",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const headerSecret = req.headers.get("x-tenpo-webhook-secret")?.trim() || "";
    const authHeader = req.headers.get("authorization") || "";
    const bearerSecret = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const providedSecret = headerSecret || bearerSecret;

    if (!providedSecret || !timingSafeEqual(providedSecret, webhookSecret)) {
      return new Response(
        JSON.stringify({ ok: false, error: "Unauthorized" }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawFrom = String(body.from || body.sender || "");
    const senderEmail = extractEmailAddress(rawFrom);
    const subject = String(body.subject || "").trim();
    const messageId =
      String(body.messageId || body.message_id || "").trim() || null;
    const spfDkimPassed = Boolean(body.spfDkimPassed ?? body.spf_dkim_passed);
    const receivedAt = body.receivedAt || body.received_at || null;
    const dryRun = Boolean(body.dryRun ?? body.dry_run);

    const rawBodyText = String(body.bodyText || body.text || "");
    const rawBodyHtml = String(body.bodyHtml || body.html || "");
    const plainText = rawBodyText.trim()
      ? rawBodyText
      : rawBodyHtml.trim()
        ? htmlToPlainText(rawBodyHtml)
        : "";

    if (senderEmail !== OFFICIAL_TENPO_SENDER) {
      return new Response(
        JSON.stringify({
          ok: true,
          skipped: true,
          reason: "sender_not_tenpo",
          senderEmail,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!plainText) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Cuerpo de correo vacío",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const parsed = parseTenpoIncomingText(plainText);

    if (!parsed.isIncoming) {
      return new Response(
        JSON.stringify({
          ok: true,
          skipped: true,
          reason: "not_incoming_transfer",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!parsed.amountClp) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "No se pudo extraer Monto transferencia desde el comprobante",
        }),
        {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const effectiveEventAt =
      parsed.eventAtIso ||
      (receivedAt && !isNaN(new Date(receivedAt).getTime())
        ? new Date(receivedAt).toISOString()
        : new Date().toISOString());

    const snippetParts = [
      parsed.senderBank ? `Banco: ${parsed.senderBank}` : null,
      parsed.senderAccountMasked ? `Cta: ${parsed.senderAccountMasked}` : null,
      parsed.bankReference ? `Cód.: ${parsed.bankReference}` : null,
    ].filter(Boolean);
    const rawSnippet = snippetParts.join(" · ") || subject.slice(0, 180);

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Deduplicación por message_id o código de transferencia
    if (!dryRun && (messageId || parsed.bankReference)) {
      if (messageId) {
        const { data: existingByMsg } = await supabaseAdmin
          .from("inbound_bank_events")
          .select("id, match_confidence, matched_request_id")
          .eq("message_id", messageId)
          .maybeSingle();

        if (existingByMsg) {
          return new Response(
            JSON.stringify({
              ok: true,
              duplicate: true,
              duplicateBy: "message_id",
              eventId: existingByMsg.id,
              matchConfidence: existingByMsg.match_confidence,
            }),
            {
              status: 200,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      if (parsed.bankReference) {
        const { data: existingByRef } = await supabaseAdmin
          .from("inbound_bank_events")
          .select("id, match_confidence, matched_request_id")
          .eq("provider", "tenpo")
          .eq("bank_reference", parsed.bankReference)
          .maybeSingle();

        if (existingByRef) {
          return new Response(
            JSON.stringify({
              ok: true,
              duplicate: true,
              duplicateBy: "bank_reference",
              eventId: existingByRef.id,
              matchConfidence: existingByRef.match_confidence,
            }),
            {
              status: 200,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }
    }

    // 2. Buscar reservas aceptadas pendientes de pago en modo Tenpo
    const nowIso = new Date().toISOString();
    const { data: pendingReqs, error: reqErr } = await supabaseAdmin
      .from("job_requests")
      .select(
        "id, parent_id, job_date, job_time, total_amount, payable_amount_clp, transfer_discount_clp, payment_expires_at",
      )
      .eq("status", "accepted")
      .eq("payment_status", "unpaid")
      .eq("payment_mode", "manual_escrow_tenpo")
      .or(`payment_expires_at.is.null,payment_expires_at.gt.${nowIso}`);

    if (reqErr) throw reqErr;

    const candidates = Array.isArray(pendingReqs) ? pendingReqs : [];
    const exactMatches = candidates.filter(
      (r) => Number(r.payable_amount_clp) === parsed.amountClp,
    );
    const roundedMatches = candidates.filter(
      (r) =>
        Number(r.total_amount) === parsed.amountClp &&
        Number(r.payable_amount_clp) !== parsed.amountClp,
    );

    let matchConfidence:
      | "exact_unique"
      | "candidate"
      | "ambiguous"
      | "unmatched" = "unmatched";
    let matchedRequestId: string | null = null;

    if (exactMatches.length === 1) {
      matchConfidence = "exact_unique";
      matchedRequestId = String(exactMatches[0].id);
    } else if (exactMatches.length > 1) {
      matchConfidence = "ambiguous";
    } else if (roundedMatches.length === 1) {
      matchConfidence = "candidate";
      matchedRequestId = String(roundedMatches[0].id);
    } else if (roundedMatches.length > 1) {
      matchConfidence = "ambiguous";
    }

    // 3. Consultar sub-switch tenpo_auto_confirm
    const { data: settings } = await supabaseAdmin
      .from("app_settings")
      .select("tenpo_auto_confirm")
      .eq("id", "default")
      .maybeSingle();

    const shouldAutoConfirm =
      Boolean(settings?.tenpo_auto_confirm) &&
      spfDkimPassed &&
      matchConfidence === "exact_unique" &&
      Boolean(matchedRequestId);

    if (dryRun) {
      return new Response(
        JSON.stringify({
          ok: true,
          dryRun: true,
          parsed: {
            amount_clp: parsed.amountClp,
            sender_name: parsed.senderName,
            sender_rut: parsed.senderRut,
            sender_bank: parsed.senderBank,
            sender_account_masked: parsed.senderAccountMasked,
            bank_reference: parsed.bankReference,
            event_at: effectiveEventAt,
          },
          spfDkimPassed,
          matchConfidence,
          matchedRequestId,
          wouldAutoConfirm: shouldAutoConfirm,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // 4. Registrar evento en inbound_bank_events
    const { data: insertedEvent, error: insertErr } = await supabaseAdmin
      .from("inbound_bank_events")
      .insert({
        provider: "tenpo",
        message_id: messageId,
        amount_clp: parsed.amountClp,
        sender_name: parsed.senderName,
        sender_rut: parsed.senderRut,
        bank_reference: parsed.bankReference,
        event_at: effectiveEventAt,
        raw_subject: subject || "Comprobante de transferencia - Tenpo",
        raw_snippet: rawSnippet,
        spf_dkim_passed: spfDkimPassed,
        matched_request_id: matchedRequestId,
        match_confidence: matchConfidence,
      })
      .select("id")
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return new Response(
          JSON.stringify({ ok: true, duplicate: true, reason: "unique_index" }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
      throw insertErr;
    }

    let autoConfirmed = false;
    let confirmError: string | null = null;

    // 5. Auto-confirmar estrictamente si cumple todas las reglas de seguridad
    if (shouldAutoConfirm && matchedRequestId) {
      const refLabel = parsed.bankReference
        ? `TENPO-${parsed.bankReference}`
        : `TENPO-AUTO-${Date.now()}`;

      const { error: rpcErr } = await supabaseAdmin.rpc(
        "confirm_manual_payment_admin",
        {
          p_request_id: matchedRequestId,
          p_reference: refLabel,
          p_inbound_event_id: insertedEvent.id,
        },
      );

      if (rpcErr) {
        confirmError = rpcErr.message;
        console.error("Error auto-confirmando abono Tenpo:", rpcErr);
      } else {
        autoConfirmed = true;
      }
    }

    // 6. Avisar a Super Admins cuando requiere revisión manual (1-clic en Tesorería)
    if (!autoConfirmed) {
      const formattedAmount = `$${parsed.amountClp.toLocaleString("es-CL")} CLP`;
      const notifTitle =
        matchConfidence === "exact_unique" || matchConfidence === "candidate"
          ? `💸 Abono Tenpo detectado (${formattedAmount})`
          : `⚠️ Abono Tenpo sin conciliar (${formattedAmount})`;

      const notifMsg =
        matchConfidence === "exact_unique"
          ? `Coincide con un monto único de reserva. Confírmalo en 1 clic desde Tesorería (Cód.: ${parsed.bankReference || "s/n"}).`
          : matchConfidence === "candidate"
            ? `Monto coincide con el total sin ajuste único (${parsed.senderName || "Remitente"}). Revisa y confirma en Tesorería.`
            : `Llegó una transferencia de ${parsed.senderName || "Remitente"} (${parsed.senderRut || "RUT s/n"}) sin reserva coincidente.`;

      const { data: admins } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("is_admin", true);

      if (Array.isArray(admins) && admins.length > 0) {
        await supabaseAdmin.from("notifications").insert(
          admins.map((a) => ({
            user_id: a.id,
            title: notifTitle,
            message: notifMsg,
          })),
        );
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        eventId: insertedEvent.id,
        amountClp: parsed.amountClp,
        senderRut: parsed.senderRut,
        bankReference: parsed.bankReference,
        matchConfidence,
        matchedRequestId,
        autoConfirmed,
        confirmError,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err: any) {
    console.error("Error general en parse-tenpo-email:", err);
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