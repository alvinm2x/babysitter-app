import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const FALLBACK_EMAIL = 'alvin_m2x@hotmail.com';

const buildEmailTemplate = (
  badgeText: string,
  title: string,
  intro: string,
  detailsHtml: string,
  ctaText: string,
  ctaUrl: string,
) => `
  <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; background-color: #F7FAF6; border: 1px solid #E2E8F0; border-radius: 16px; overflow: hidden;">
    <div style="background-color: #3182CE; padding: 22px 24px; text-align: center;">
      <h2 style="color: #FFFFFF; margin: 0; font-size: 20px;">MiBabysitter.cl</h2>
      <p style="color: #EBF8FF; margin: 6px 0 0 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px;">${badgeText}</p>
    </div>

    <div style="padding: 28px 24px;">
      <h3 style="color: #1A202C; margin-top: 0; font-size: 18px;">${title}</h3>
      <p style="color: #4A5568; font-size: 15px; line-height: 1.5; margin-bottom: 20px;">
        ${intro}
      </p>

      <div style="background-color: #FFFFFF; border-left: 4px solid #D69E2E; border-radius: 12px; padding: 18px; margin-bottom: 26px; box-shadow: 0 2px 4px rgba(0,0,0,0.04);">
        ${detailsHtml}
      </div>

      <div style="text-align: center; margin: 28px 0;">
        <a href="${ctaUrl}" style="background-color: #D69E2E; color: #FFFFFF; padding: 14px 32px; text-decoration: none; border-radius: 9999px; font-weight: bold; font-size: 15px; display: inline-block;">
          ${ctaText}
        </a>
      </div>

      <p style="font-size: 12px; color: #718096; text-align: center; margin-top: 24px; border-top: 1px solid #E2E8F0; padding-top: 16px;">
        Este es un correo automático de <strong>MiBabysitter.cl</strong>. Por favor no respondas a este mensaje; presiona el botón dorado para gestionar tu turno en la aplicación.
      </p>
    </div>
  </div>
`;

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });
  }

  try {
    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing RESEND_API_KEY secret' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const payload = await req.json();
    const { type, record, old_record } = payload;

    if (!record) {
      return new Response(
        JSON.stringify({ ok: true, message: 'No record found' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const supabase =
      SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
        ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
        : null;

    const lookupErrors: string[] = [];
    let usedFallback = false;

    const getUserEmail = async (userId: string | undefined): Promise<string> => {
      if (!supabase) {
        usedFallback = true;
        lookupErrors.push('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
        return FALLBACK_EMAIL;
      }
      if (!userId) {
        usedFallback = true;
        lookupErrors.push('Missing userId in job_requests record');
        return FALLBACK_EMAIL;
      }

      try {
        const { data, error } = await supabase.auth.admin.getUserById(userId);
        if (!error && data?.user?.email) {
          return data.user.email.trim().toLowerCase();
        }
        usedFallback = true;
        lookupErrors.push(
          error?.message || `No email found in auth.users for ${userId}`,
        );
      } catch (e) {
        usedFallback = true;
        lookupErrors.push((e as Error)?.message || 'Unknown auth lookup error');
      }

      return FALLBACK_EMAIL;
    };

    const status = String(record.status ?? '').trim().toLowerCase();
    const oldStatus = String(old_record?.status ?? '').trim().toLowerCase();
    const paymentStatus = String(record.payment_status ?? '').trim().toLowerCase();
    const oldPaymentStatus = String(old_record?.payment_status ?? '').trim().toLowerCase();

    const isInsert =
      String(type ?? '').toUpperCase() === 'INSERT' ||
      !old_record ||
      (typeof old_record === 'object' && Object.keys(old_record).length === 0);

    const fecha = record.job_date || 'Por confirmar';
    const horario = record.job_time || 'Ver en la aplicación';
    const montoTotal = record.total_amount
      ? `$${Number(record.total_amount).toLocaleString('es-CL')}`
      : 'Ver en la app';
    const gananciaNanny = record.babysitter_payout
      ? `$${Number(record.babysitter_payout).toLocaleString('es-CL')}`
      : record.total_amount
        ? `$${Math.round(Number(record.total_amount) * 0.7).toLocaleString('es-CL')}`
        : 'Ver en la app';

    let matchedCase: string | null = null;
    let emailData: { to: string | string[]; subject: string; html: string } | null = null;

    // =========================================================================
    // Caso 1: Nueva Solicitud (INSERT o reactivación desde dismissed/otro estado -> pending)
    // =========================================================================
    if (status === 'pending' && (isInsert || oldStatus !== 'pending')) {
      matchedCase = 'case_1_new_request';
      const nannyEmail = await getUserEmail(record.babysitter_id);

      let sector = 'Ver sector aproximado en la aplicación';
      if (supabase && record.parent_id) {
        try {
          const { data: parentData } = await supabase
            .from('parent_profiles')
            .select('commune')
            .eq('id', record.parent_id)
            .maybeSingle();
          if (parentData?.commune) {
            sector = `${parentData.commune} (dirección exacta protegida hasta confirmar pago)`;
          }
        } catch (_) {}
      }

      const ctaUrl = `https://www.mibabysitter.cl/babysitter?requestId=${record.id}`;

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha:</strong> ${fecha}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${horario}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>📍 Comuna / Sector:</strong> ${sector}</p>
        <p style="margin: 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>💰 Tu ganancia líquida:</strong> <span style="color: #3182CE; font-weight: bold;">${gananciaNanny}</span>
        </p>
      `;

      emailData = {
        to: nannyEmail,
        subject: '🔔 Nueva Solicitud de Cuidado',
        html: buildEmailTemplate(
          'Nueva Solicitud',
          '¡Tienes una nueva solicitud de turno!',
          'Una familia ha solicitado tus servicios de cuidado. Revisa los detalles a continuación para confirmar tu disponibilidad:',
          detailsHtml,
          'Ver y Aceptar Solicitud',
          ctaUrl,
        ),
      };
    }

    // =========================================================================
    // Caso 2: Solicitud Aceptada pendiente de pago (Niñera -> Padre)
    // =========================================================================
    else if (
      !isInsert &&
      status === 'accepted' &&
      oldStatus === 'pending' &&
      paymentStatus !== 'held'
    ) {
      matchedCase = 'case_2_accepted_unpaid';
      const parentEmail = await getUserEmail(record.parent_id);
      const ctaUrl = `https://www.mibabysitter.cl/parent?requestId=${record.id}`;

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha confirmada:</strong> ${fecha}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${horario}</p>
        <p style="margin: 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>💳 Total a pagar para reservar:</strong> <span style="color: #3182CE; font-weight: bold;">${montoTotal}</span>
        </p>
      `;

      emailData = {
        to: parentEmail,
        subject: '💳 ¡Tu solicitud fue aceptada!',
        html: buildEmailTemplate(
          'Niñera Confirmada',
          '¡Tu solicitud fue aceptada!',
          'La niñera ha confirmado su disponibilidad para tu turno. Entra a la aplicación y realiza el pago en custodia para asegurar la reserva y desbloquear los datos de contacto:',
          detailsHtml,
          'Ir a Pagar y Confirmar Reserva',
          ctaUrl,
        ),
      };
    }

    // =========================================================================
    // Caso 3: Servicio Pagado / Custodia Activa
    // =========================================================================
    else if (paymentStatus === 'held' && oldPaymentStatus !== 'held') {
      matchedCase = 'case_3_payment_held';
      const parentEmail = await getUserEmail(record.parent_id);
      const nannyEmail = await getUserEmail(record.babysitter_id);
      const recipients = Array.from(new Set([parentEmail, nannyEmail]));
      const ctaUrl = `https://www.mibabysitter.cl`;

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha del servicio:</strong> ${fecha}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${horario}</p>
        <p style="margin: 0; color: #2D3748; font-size: 14px;"><strong>🔒 Estado del pago:</strong> Pagado y protegido en custodia</p>
      `;

      emailData = {
        to: recipients,
        subject: '✅ Reserva Pagada y Confirmada',
        html: buildEmailTemplate(
          'Reserva Confirmada',
          '¡Todo listo para el turno!',
          'El pago se ha procesado con éxito. Los datos de contacto, dirección exacta y WhatsApp directo ya están desbloqueados en la plataforma.',
          detailsHtml,
          'Ver Detalles del Turno',
          ctaUrl,
        ),
      };
    }

    // =========================================================================
    // Caso 4: Solicitud Cancelada, Rechazada o Reembolsada
    // =========================================================================
    else if (
      (status === 'rejected' && oldStatus !== 'rejected') ||
      (status === 'dismissed' && (oldStatus === 'pending' || oldStatus === 'accepted')) ||
      (paymentStatus === 'refunded' && oldPaymentStatus !== 'refunded')
    ) {
      matchedCase = 'case_4_cancelled_or_rejected';
      const parentEmail = await getUserEmail(record.parent_id);
      const nannyEmail = await getUserEmail(record.babysitter_id);

      const isParentCancelPending = status === 'dismissed' && oldStatus === 'pending';
      const recipients = isParentCancelPending
        ? [nannyEmail]
        : Array.from(new Set([parentEmail, nannyEmail]));

      const ctaUrl = isParentCancelPending
        ? `https://www.mibabysitter.cl/babysitter`
        : `https://www.mibabysitter.cl`;

      const statusLabel =
        paymentStatus === 'refunded'
          ? 'Cancelado / Reembolsado'
          : isParentCancelPending
            ? 'Cancelada por la familia'
            : 'No confirmado';

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha del turno:</strong> ${fecha}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${horario}</p>
        <p style="margin: 0; color: #2D3748; font-size: 14px;"><strong>📌 Estado actual:</strong> ${statusLabel}</p>
      `;

      emailData = {
        to: recipients,
        subject: isParentCancelPending
          ? 'ℹ️ Una familia canceló su solicitud'
          : 'ℹ️ Actualización de tu solicitud de turno',
        html: buildEmailTemplate(
          'Actualización de Turno',
          isParentCancelPending
            ? 'La solicitud pendiente fue cancelada'
            : 'Tu solicitud fue cancelada o rechazada',
          'El estado de esta solicitud ha cambiado en la plataforma. Puedes revisar tus turnos disponibles desde tu panel:',
          detailsHtml,
          'Ir a MiBabysitter.cl',
          ctaUrl,
        ),
      };
    }

    if (!emailData) {
      return new Response(
        JSON.stringify({
          ok: true,
          message: 'No action required',
          debug: {
            type: type ?? null,
            isInsert,
            status,
            oldStatus,
            paymentStatus,
            oldPaymentStatus,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: 'MiBabysitter.cl <notificaciones@mibabysitter.cl>',
        to: emailData.to,
        subject: emailData.subject,
        html: emailData.html,
      }),
    });

    const data = await res.json();
    return new Response(
      JSON.stringify({
        ok: res.ok,
        matchedCase,
        to: emailData.to,
        usedFallback,
        lookupErrors,
        resend: data,
      }),
      {
        status: res.ok ? 200 : res.status,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    const err = error as Error;
    return new Response(
      JSON.stringify({ ok: false, error: err.message }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }
});