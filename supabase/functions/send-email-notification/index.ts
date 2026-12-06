import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const FALLBACK_EMAIL = 'alvin_m2x@hotmail.com';
const APP_BASE_URL = 'https://www.mibabysitter.cl';

interface EmailJob {
  role: 'parent' | 'babysitter';
  to: string;
  usedFallback: boolean;
  subject: string;
  html: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const escapeHtml = (value: string) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getFirstName = (fullName?: string | null) => {
  const clean = String(fullName ?? '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0];
};

const getShortDateLabel = (jobDate?: string | null) => {
  const raw = String(jobDate ?? '').trim();
  if (!raw) return '';
  const match = raw.match(/^([A-Za-zÁÉÍÓÚáéíóúÑñ]+)\s+(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return raw;
  const dayShort = match[1].slice(0, 3);
  return `${dayShort} ${match[2]}/${match[3]}`;
};

const buildGoogleCalendarUrl = (
  title: string,
  jobDate?: string | null,
  jobTime?: string | null,
  details?: string,
  location?: string,
): string | null => {
  if (!jobDate || !jobTime) return null;

  const dateMatch = String(jobDate).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const timeMatch = String(jobTime).match(
    /(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/,
  );
  if (!dateMatch || !timeMatch) return null;

  const dd = Number(dateMatch[1]);
  const mm = Number(dateMatch[2]);
  const yyyy = Number(dateMatch[3]);
  const startH = Number(timeMatch[1]);
  const startM = Number(timeMatch[2]);
  const endH = Number(timeMatch[3]);
  const endM = Number(timeMatch[4]);

  const startMins = startH * 60 + startM;
  const endMins = endH * 60 + endM;

  const startDateObj = new Date(Date.UTC(yyyy, mm - 1, dd));
  const endDateObj = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (endMins <= startMins) {
    endDateObj.setUTCDate(endDateObj.getUTCDate() + 1);
  }

  const fmtYmd = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const pad2 = (n: number) => String(n).padStart(2, '0');

  const datesParam = `${fmtYmd(startDateObj)}T${pad2(startH)}${pad2(startM)}00/${fmtYmd(endDateObj)}T${pad2(endH)}${pad2(endM)}00`;

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: datesParam,
    ctz: 'America/Santiago',
    details:
      details ||
      `Turno MiBabysitter.cl\nFecha: ${jobDate}\nHorario: ${jobTime}`,
  });

  if (location && location.trim()) {
    params.set('location', location.trim());
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const buildEmailTemplate = (
  badgeText: string,
  title: string,
  intro: string,
  detailsHtml: string,
  ctaText: string,
  ctaUrl: string,
  secondaryActionHtml?: string,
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

      <div style="background-color: #FFFFFF; border-left: 4px solid #D69E2E; border-radius: 12px; padding: 18px; margin-bottom: 24px; box-shadow: 0 2px 4px rgba(0,0,0,0.04);">
        ${detailsHtml}
      </div>

      <div style="text-align: center; margin: 24px 0 12px 0;">
        <a href="${ctaUrl}" style="background-color: #D69E2E; color: #FFFFFF; padding: 14px 32px; text-decoration: none; border-radius: 9999px; font-weight: bold; font-size: 15px; display: inline-block;">
          ${ctaText}
        </a>
      </div>

      ${secondaryActionHtml ? `<div style="text-align: center; margin: 12px 0 20px 0;">${secondaryActionHtml}</div>` : ''}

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

    const getUserEmail = async (
      userId: string | undefined,
    ): Promise<{ email: string; usedFallback: boolean }> => {
      if (!supabase) {
        lookupErrors.push('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
        return { email: FALLBACK_EMAIL, usedFallback: true };
      }
      if (!userId) {
        lookupErrors.push('Missing userId in job_requests record');
        return { email: FALLBACK_EMAIL, usedFallback: true };
      }

      try {
        const { data, error } = await supabase.auth.admin.getUserById(userId);
        if (!error && data?.user?.email) {
          return {
            email: data.user.email.trim().toLowerCase(),
            usedFallback: false,
          };
        }
        lookupErrors.push(
          error?.message || `No email found in auth.users for ${userId}`,
        );
      } catch (e) {
        lookupErrors.push((e as Error)?.message || 'Unknown auth lookup error');
      }

      return { email: FALLBACK_EMAIL, usedFallback: true };
    };

    const loadContextInfo = async () => {
      let parentFullName = '';
      let nannyFullName = '';
      let commune = '';

      if (!supabase) {
        return { parentFullName, nannyFullName, commune };
      }

      try {
        const [parentProfileRes, parentMasterRes, nannyProfileRes, nannyMasterRes] =
          await Promise.all([
            record.parent_id
              ? supabase
                  .from('parent_profiles')
                  .select('commune')
                  .eq('id', record.parent_id)
                  .maybeSingle()
              : Promise.resolve({ data: null }),
            record.parent_id
              ? supabase
                  .from('profiles')
                  .select('full_name')
                  .eq('id', record.parent_id)
                  .maybeSingle()
              : Promise.resolve({ data: null }),
            record.babysitter_id
              ? supabase
                  .from('babysitter_profiles')
                  .select('first_name, last_name')
                  .eq('id', record.babysitter_id)
                  .maybeSingle()
              : Promise.resolve({ data: null }),
            record.babysitter_id
              ? supabase
                  .from('profiles')
                  .select('full_name')
                  .eq('id', record.babysitter_id)
                  .maybeSingle()
              : Promise.resolve({ data: null }),
          ]);

        commune = String(parentProfileRes?.data?.commune ?? '').trim();
        parentFullName = String(parentMasterRes?.data?.full_name ?? '').trim();

        const nannyFirst = String(nannyProfileRes?.data?.first_name ?? '').trim();
        const nannyLast = String(nannyProfileRes?.data?.last_name ?? '').trim();
        nannyFullName =
          [nannyFirst, nannyLast].filter(Boolean).join(' ') ||
          String(nannyMasterRes?.data?.full_name ?? '').trim();
      } catch (e) {
        lookupErrors.push(
          `Context lookup warning: ${(e as Error)?.message || 'unknown error'}`,
        );
      }

      return { parentFullName, nannyFullName, commune };
    };

    const status = String(record.status ?? '').trim().toLowerCase();
    const oldStatus = String(old_record?.status ?? '').trim().toLowerCase();
    const paymentStatus = String(record.payment_status ?? '').trim().toLowerCase();
    const oldPaymentStatus = String(old_record?.payment_status ?? '').trim().toLowerCase();

    const isInsert =
      String(type ?? '').toUpperCase() === 'INSERT' ||
      !old_record ||
      (typeof old_record === 'object' && Object.keys(old_record).length === 0);

    const fecha = String(record.job_date || 'Por confirmar');
    const horario = String(record.job_time || 'Ver en la aplicación');
    const shortDate = getShortDateLabel(record.job_date);

    const montoTotal = record.total_amount
      ? `$${Number(record.total_amount).toLocaleString('es-CL')} CLP`
      : 'Ver en la app';
    const gananciaNanny = record.babysitter_payout
      ? `$${Number(record.babysitter_payout).toLocaleString('es-CL')} CLP`
      : record.total_amount
        ? `$${Math.round(Number(record.total_amount) * 0.7).toLocaleString('es-CL')} CLP`
        : 'Ver en la app';

    let matchedCase: string | null = null;
    const emailsToSend: EmailJob[] = [];

    // =========================================================================
    // Caso 1: Nueva Solicitud (INSERT o reactivación desde dismissed/otro estado -> pending)
    // =========================================================================
    if (status === 'pending' && (isInsert || oldStatus !== 'pending')) {
      matchedCase = 'case_1_new_request';
      const [nannyLookup, ctx] = await Promise.all([
        getUserEmail(record.babysitter_id),
        loadContextInfo(),
      ]);

      const nannyFirst = getFirstName(ctx.nannyFullName);
      const familyDisplay = ctx.parentFullName
        ? `Familia de ${escapeHtml(ctx.parentFullName)}`
        : 'Una familia';
      const sector = ctx.commune
        ? `${escapeHtml(ctx.commune)} (dirección exacta protegida hasta confirmar)`
        : 'Ver sector aproximado en la aplicación';

      const ctaUrl = `${APP_BASE_URL}/babysitter?requestId=${record.id}`;

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>👨‍👩‍👧 Familia:</strong> ${familyDisplay}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>📍 Comuna / Sector:</strong> ${sector}</p>
        <p style="margin: 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>💰 Tu ganancia líquida (70%):</strong> <span style="color: #2F855A; font-weight: bold;">${escapeHtml(gananciaNanny)}</span>
        </p>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: shortDate
          ? `🔔 Nueva Solicitud de Cuidado — ${shortDate}`
          : '🔔 Nueva Solicitud de Cuidado',
        html: buildEmailTemplate(
          'Nueva Solicitud',
          nannyFirst
            ? `¡Hola ${escapeHtml(nannyFirst)}, tienes una nueva solicitud!`
            : '¡Tienes una nueva solicitud de turno!',
          'Una familia ha solicitado tus servicios de cuidado. Revisa los detalles a continuación para confirmar tu disponibilidad:',
          detailsHtml,
          'Ver y Aceptar Solicitud',
          ctaUrl,
        ),
      });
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
      const [parentLookup, ctx] = await Promise.all([
        getUserEmail(record.parent_id),
        loadContextInfo(),
      ]);

      const parentFirst = getFirstName(ctx.parentFullName);
      const nannyDisplay = ctx.nannyFullName
        ? escapeHtml(ctx.nannyFullName)
        : 'La niñera';
      const ctaUrl = `${APP_BASE_URL}/parent?requestId=${record.id}`;

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>👩‍🍼 Niñera confirmada:</strong> ${nannyDisplay}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha confirmada:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>💳 Total a pagar para reservar:</strong> <span style="color: #3182CE; font-weight: bold;">${escapeHtml(montoTotal)}</span>
        </p>
      `;

      emailsToSend.push({
        role: 'parent',
        to: parentLookup.email,
        usedFallback: parentLookup.usedFallback,
        subject: shortDate
          ? `💳 ¡Tu solicitud fue aceptada! — ${shortDate}`
          : '💳 ¡Tu solicitud fue aceptada!',
        html: buildEmailTemplate(
          'Niñera Confirmada',
          parentFirst
            ? `¡${escapeHtml(parentFirst)}, tu solicitud fue aceptada!`
            : '¡Tu solicitud fue aceptada!',
          `${nannyDisplay} confirmó su disponibilidad para tu turno. Entra a la aplicación y realiza el pago en custodia para asegurar la reserva y desbloquear los datos de contacto:`,
          detailsHtml,
          'Ir a Pagar y Confirmar Reserva',
          ctaUrl,
        ),
      });
    }

    // =========================================================================
    // Caso 3: Reserva Confirmada con Pago Protegido (BIFURCADO: Familia + Niñera)
    // =========================================================================
    else if (paymentStatus === 'held' && oldPaymentStatus !== 'held') {
      matchedCase = 'case_3_payment_held';
      const [parentLookup, nannyLookup, ctx] = await Promise.all([
        getUserEmail(record.parent_id),
        getUserEmail(record.babysitter_id),
        loadContextInfo(),
      ]);

      const parentFirst = getFirstName(ctx.parentFullName);
      const nannyFirst = getFirstName(ctx.nannyFullName);
      const parentDisplay = ctx.parentFullName || 'la familia';
      const nannyDisplay = ctx.nannyFullName || 'tu niñera';
      const communeDisplay = ctx.commune || 'Ver en tu panel';

      const parentCtaUrl = `${APP_BASE_URL}/parent?requestId=${record.id}`;
      const nannyCtaUrl = `${APP_BASE_URL}/babysitter?requestId=${record.id}`;

      const parentCalendarUrl = buildGoogleCalendarUrl(
        `Niñera MiBabysitter: ${nannyDisplay}`,
        record.job_date,
        record.job_time,
        `Reserva confirmada en MiBabysitter.cl\nNiñera: ${nannyDisplay}\nMonto protegido en custodia: ${montoTotal}\nVer turno: ${parentCtaUrl}`,
        ctx.commune || undefined,
      );

      const nannyCalendarUrl = buildGoogleCalendarUrl(
        `Turno MiBabysitter: Familia de ${parentFirst || parentDisplay}`,
        record.job_date,
        record.job_time,
        `Turno confirmado en MiBabysitter.cl\nFamilia: ${parentDisplay}\nComuna: ${communeDisplay}\nGanancia líquida: ${gananciaNanny}\nVer dirección exacta y mapa: ${nannyCtaUrl}`,
        ctx.commune || undefined,
      );

      const renderCalendarLink = (url: string | null) =>
        url
          ? `<a href="${url}" style="color: #3182CE; font-size: 13px; font-weight: 600; text-decoration: none;">📅 Agregar a Google Calendar</a>`
          : undefined;

      // 3A. Correo para la Familia
      const parentDetailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>👩‍🍼 Niñera confirmada:</strong> ${escapeHtml(nannyDisplay)}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>🔒 Total protegido en custodia:</strong> <span style="color: #3182CE; font-weight: bold;">${escapeHtml(montoTotal)}</span>
        </p>
        <div style="background-color: #EBF8FF; border-radius: 8px; padding: 10px 12px; color: #2B6CB0; font-size: 12px; line-height: 1.45;">
          🛡️ Tu pago queda resguardado en custodia (Escrow) y solo se libera a la niñera cuando confirmas que el servicio finalizó con éxito.
        </div>
      `;

      emailsToSend.push({
        role: 'parent',
        to: parentLookup.email,
        usedFallback: parentLookup.usedFallback,
        subject: `✅ Reserva confirmada${nannyFirst ? ` con ${nannyFirst}` : ''}${shortDate ? ` — ${shortDate}` : ''}`,
        html: buildEmailTemplate(
          'Reserva Confirmada',
          parentFirst
            ? `¡${escapeHtml(parentFirst)}, tu turno está confirmado!`
            : '¡Tu reserva está confirmada!',
          `<strong>${escapeHtml(nannyDisplay)}</strong> confirmó el servicio y tu reserva ya cuenta con pago protegido en custodia. Ya puedes coordinar los últimos detalles por el chat o WhatsApp desde tu panel:`,
          parentDetailsHtml,
          'Ver mi Reserva y Chat',
          parentCtaUrl,
          renderCalendarLink(parentCalendarUrl),
        ),
      });

      // 3B. Correo para la Niñera (sin exponer dirección exacta en texto plano)
      const nannyDetailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>👨‍👩‍👧 Familia:</strong> ${escapeHtml(parentDisplay)}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #2D3748; font-size: 14px;"><strong>📍 Comuna:</strong> ${escapeHtml(communeDisplay)}</p>
        <p style="margin: 0 0 12px 0; color: #1A202C; font-size: 16px; border-top: 1px solid #EDF2F7; padding-top: 10px;">
          <strong>💰 Tu ganancia líquida (70%):</strong> <span style="color: #2F855A; font-weight: bold;">${escapeHtml(gananciaNanny)}</span>
        </p>
        <div style="background-color: #F0FFF4; border: 1px solid #C6F6D5; border-radius: 8px; padding: 10px 12px; color: #22543D; font-size: 12px; line-height: 1.45;">
          🔓 <strong>Datos desbloqueados en tu panel:</strong> ya puedes revisar la dirección exacta, abrir tu ruta en Google Maps / Waze y escribir por WhatsApp o chat directo a la familia.
        </div>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: `✅ Turno confirmado${parentFirst ? ` (${parentFirst})` : ''}${shortDate ? ` — ${shortDate}` : ''}`,
        html: buildEmailTemplate(
          'Turno Confirmado',
          nannyFirst
            ? `¡${escapeHtml(nannyFirst)}, todo listo para tu turno!`
            : '¡Todo listo para tu turno!',
          `Tu turno con <strong>${escapeHtml(parentDisplay)}</strong> quedó confirmado con pago protegido en custodia. Ingresa a tu panel para ver la dirección exacta y coordinar tu llegada:`,
          nannyDetailsHtml,
          'Ver Dirección, Mapa y Chat',
          nannyCtaUrl,
          renderCalendarLink(nannyCalendarUrl),
        ),
      });
    }

    // =========================================================================
    // Caso 4: Solicitud Cancelada, Rechazada o Reembolsada (envíos individuales)
    // =========================================================================
    else if (
      (status === 'rejected' && oldStatus !== 'rejected') ||
      (status === 'dismissed' && (oldStatus === 'pending' || oldStatus === 'accepted')) ||
      (paymentStatus === 'refunded' && oldPaymentStatus !== 'refunded')
    ) {
      matchedCase = 'case_4_cancelled_or_rejected';
      const isParentCancelPending = status === 'dismissed' && oldStatus === 'pending';

      const [parentLookup, nannyLookup, ctx] = await Promise.all([
        isParentCancelPending
          ? Promise.resolve(null)
          : getUserEmail(record.parent_id),
        getUserEmail(record.babysitter_id),
        loadContextInfo(),
      ]);

      const parentFirst = getFirstName(ctx.parentFullName);
      const nannyFirst = getFirstName(ctx.nannyFullName);

      const statusLabel =
        paymentStatus === 'refunded'
          ? 'Cancelado / Reembolsado'
          : isParentCancelPending
            ? 'Cancelada por la familia'
            : 'No confirmado / Cancelado';

      const detailsHtml = `
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>📅 Fecha del turno:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 10px 0; color: #2D3748; font-size: 14px;"><strong>⏰ Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0; color: #2D3748; font-size: 14px;"><strong>📌 Estado actual:</strong> ${statusLabel}</p>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: isParentCancelPending
          ? 'ℹ️ Una familia canceló su solicitud'
          : 'ℹ️ Actualización de tu solicitud de turno',
        html: buildEmailTemplate(
          'Actualización de Turno',
          isParentCancelPending
            ? `${nannyFirst ? `${escapeHtml(nannyFirst)}, la` : 'La'} solicitud pendiente fue cancelada`
            : 'Actualización de tu solicitud de turno',
          'El estado de esta solicitud cambió en la plataforma. Puedes revisar tus turnos activos o tu historial desde tu panel:',
          detailsHtml,
          'Ir a mi Panel de Niñera',
          `${APP_BASE_URL}/babysitter?requestId=${record.id}`,
        ),
      });

      if (parentLookup) {
        emailsToSend.push({
          role: 'parent',
          to: parentLookup.email,
          usedFallback: parentLookup.usedFallback,
          subject: 'ℹ️ Actualización de tu solicitud de niñera',
          html: buildEmailTemplate(
            'Actualización de Turno',
            `${parentFirst ? `${escapeHtml(parentFirst)}, tu` : 'Tu'} solicitud fue actualizada`,
            'El estado de esta solicitud cambió en la plataforma. Puedes revisar el detalle o buscar otra niñera disponible desde tu panel:',
            detailsHtml,
            'Ir a mi Panel de Padres',
            `${APP_BASE_URL}/parent?requestId=${record.id}`,
          ),
        });
      }
    }

    if (emailsToSend.length === 0) {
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

    const deliveries: Array<{
      role: 'parent' | 'babysitter';
      to: string;
      usedFallback: boolean;
      ok: boolean;
      status: number;
      resendId: string | null;
      error: string | null;
    }> = [];

    for (let i = 0; i < emailsToSend.length; i++) {
      if (i > 0) {
        await sleep(550);
      }

      const job = emailsToSend[i];
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: 'MiBabysitter.cl <notificaciones@mibabysitter.cl>',
            to: job.to,
            subject: job.subject,
            html: job.html,
          }),
        });

        const data = await res.json();
        deliveries.push({
          role: job.role,
          to: job.to,
          usedFallback: job.usedFallback,
          ok: res.ok,
          status: res.status,
          resendId: data?.id ?? null,
          error: res.ok ? null : data?.message || JSON.stringify(data),
        });
      } catch (sendErr) {
        deliveries.push({
          role: job.role,
          to: job.to,
          usedFallback: job.usedFallback,
          ok: false,
          status: 500,
          resendId: null,
          error: (sendErr as Error)?.message || 'Network error calling Resend',
        });
      }
    }

    const allOk = deliveries.every((d) => d.ok);

    return new Response(
      JSON.stringify({
        ok: allOk,
        matchedCase,
        sentCount: deliveries.filter((d) => d.ok).length,
        totalPlanned: deliveries.length,
        deliveries,
        lookupErrors,
      }),
      {
        status: allOk ? 200 : 500,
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