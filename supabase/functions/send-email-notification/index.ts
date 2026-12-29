import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const FALLBACK_EMAIL = 'alvin_m2x@hotmail.com';
const APP_BASE_URL = 'https://www.mibabysitter.cl';
const DEFAULT_COMMISSION_RATE = 0.155;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type EmailTone = 'indigo' | 'sage' | 'peach' | 'neutral';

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
  const match = raw.match(
    /^([A-Za-zÁÉÍÓÚáéíóúÑñ]+)\s+(\d{2})\/(\d{2})\/(\d{4})/,
  );
  if (!match) return raw;
  const dayShort = match[1].slice(0, 3);
  return `${dayShort} ${match[2]}/${match[3]}`;
};

const formatCLP = (amount: number) =>
  `$${Math.round(amount).toLocaleString('es-CL')} CLP`;

const formatPercentCL = (rate: number) => {
  const safeRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  const pct = Number((safeRate * 100).toFixed(2));
  return `${String(pct).replace('.', ',')}%`;
};

const resolveFinancialSummary = (record: any) => {
  const totalNum = Number(record?.total_amount);
  const hasTotal = Number.isFinite(totalNum) && totalNum > 0;

  const hasStoredRate =
    record?.commission_rate !== null &&
    record?.commission_rate !== undefined &&
    Number.isFinite(Number(record.commission_rate));

  const hasStoredFee =
    record?.platform_fee !== null &&
    record?.platform_fee !== undefined &&
    Number.isFinite(Number(record.platform_fee));

  const hasStoredPayout =
    record?.babysitter_payout !== null &&
    record?.babysitter_payout !== undefined &&
    Number.isFinite(Number(record.babysitter_payout));

  let commissionRate = DEFAULT_COMMISSION_RATE;
  if (hasStoredRate) {
    commissionRate = Math.min(0.5, Math.max(0, Number(record.commission_rate)));
  } else if (hasTotal && hasStoredFee) {
    commissionRate = Math.min(
      0.5,
      Math.max(0, Number(record.platform_fee) / totalNum),
    );
  }

  const payoutRate = Number(Math.max(0, 1 - commissionRate).toFixed(4));
  const payoutLabel = formatPercentCL(payoutRate);

  const montoTotal = hasTotal ? formatCLP(totalNum) : 'Ver en la app';

  let gananciaNanny = 'Ver en la app';
  if (hasStoredPayout) {
    gananciaNanny = formatCLP(Number(record.babysitter_payout));
  } else if (hasTotal) {
    const fee = Math.round(totalNum * commissionRate);
    gananciaNanny = formatCLP(Math.max(0, totalNum - fee));
  }

  return {
    montoTotal,
    gananciaNanny,
    payoutLabel,
    commissionRate,
  };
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

const TONE_STYLES: Record<
  EmailTone,
  { accent: string; pillBg: string; pillBorder: string; pillText: string }
> = {
  indigo: {
    accent: '#333C6B',
    pillBg: '#EEF0F8',
    pillBorder: '#D4DAE9',
    pillText: '#333C6B',
  },
  sage: {
    accent: '#4E8C7D',
    pillBg: '#EEF6F4',
    pillBorder: '#C8E2DC',
    pillText: '#2F6356',
  },
  peach: {
    accent: '#E29578',
    pillBg: '#FDF4F0',
    pillBorder: '#F3D5C9',
    pillText: '#9E4F33',
  },
  neutral: {
    accent: '#8A8592',
    pillBg: '#F4F1EE',
    pillBorder: '#E5DFD9',
    pillText: '#575361',
  },
};

const buildEmailTemplate = (
  badgeText: string,
  title: string,
  intro: string,
  detailsHtml: string,
  ctaText: string,
  ctaUrl: string,
  tone: EmailTone = 'indigo',
  secondaryActionHtml?: string,
) => {
  const palette = TONE_STYLES[tone];

  return `
  <div style="margin: 0; padding: 24px 12px; background-color: #FAF7F5; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 560px; margin: 0 auto; background-color: #FFFFFF; border: 1px solid #EAE4DF; border-radius: 18px; overflow: hidden;">
      <!-- CABECERA RUTA C -->
      <tr>
        <td style="background-color: #333C6B; padding: 22px 24px; text-align: center;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto;">
            <tr>
              <td style="width: 34px; height: 34px; border-radius: 10px; background-color: rgba(255,255,255,0.14); text-align: center; vertical-align: middle; font-size: 17px; font-weight: 800; color: #FFFFFF; letter-spacing: -0.5px;">
                M
              </td>
              <td style="padding-left: 10px; text-align: left; vertical-align: middle;">
                <div style="color: #FFFFFF; font-size: 19px; font-weight: 700; letter-spacing: -0.3px; line-height: 1.1;">
                  MiBabysitter<span style="color: #A9D6CA;">.cl</span>
                </div>
                <div style="color: #CFD5EB; font-size: 11px; font-weight: 500; margin-top: 2px;">
                  Confianza y cuidado en casa
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- CUERPO -->
      <tr>
        <td style="padding: 28px 24px 24px 24px;">
          <div style="margin-bottom: 14px;">
            <span style="display: inline-block; background-color: ${palette.pillBg}; border: 1px solid ${palette.pillBorder}; color: ${palette.pillText}; font-size: 11.5px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; padding: 4px 11px; border-radius: 999px;">
              ${badgeText}
            </span>
          </div>

          <h2 style="color: #231F28; margin: 0 0 10px 0; font-size: 20px; line-height: 1.3; font-weight: 700; letter-spacing: -0.3px;">
            ${title}
          </h2>

          <p style="color: #575361; font-size: 14.5px; line-height: 1.6; margin: 0 0 20px 0;">
            ${intro}
          </p>

          <!-- TARJETA DE DETALLES -->
          <div style="background-color: #FAF7F5; border: 1px solid #EAE4DF; border-left: 4px solid ${palette.accent}; border-radius: 12px; padding: 16px 18px; margin-bottom: 24px;">
            ${detailsHtml}
          </div>

          <!-- CTA PRINCIPAL -->
          <div style="text-align: center; margin: 22px 0 12px 0;">
            <a href="${ctaUrl}" style="background-color: #333C6B; color: #FFFFFF; padding: 13px 28px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14.5px; display: inline-block;">
              ${ctaText}
            </a>
          </div>

          ${
            secondaryActionHtml
              ? `<div style="text-align: center; margin: 12px 0 6px 0;">${secondaryActionHtml}</div>`
              : ''
          }
        </td>
      </tr>

      <!-- PIE -->
      <tr>
        <td style="background-color: #FAF7F5; border-top: 1px solid #EAE4DF; padding: 16px 24px; text-align: center;">
          <p style="font-size: 12px; color: #8A8592; line-height: 1.5; margin: 0;">
            Correo automático de <strong style="color: #575361;">MiBabysitter.cl</strong> · Privacidad escalonada y Pago Protegido.<br/>
            Por favor no respondas a este mensaje; gestiona tu turno directamente en la aplicación.
          </p>
        </td>
      </tr>
    </table>
  </div>
`;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing RESEND_API_KEY secret' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const payload = await req.json();
    const { type, record, old_record } = payload;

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
        lookupErrors.push('Missing userId in payload');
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

    // =========================================================================
    // Caso Especial Admin: Recordatorio manual "Apurar por correo" (nudge_pending)
    // =========================================================================
    if (String(type ?? '').toLowerCase() === 'nudge_pending' && !record) {
      const recipientId = payload.recipientId ? String(payload.recipientId) : undefined;
      const requestId = payload.requestId ? String(payload.requestId) : '';
      const jobDate = String(payload.jobDate || 'Por confirmar');
      const jobTime = String(payload.jobTime || 'Ver en la aplicación');
      const shortDate = getShortDateLabel(jobDate);

      const [nannyLookup, nannyProfileRes] = await Promise.all([
        getUserEmail(recipientId),
        supabase && recipientId
          ? supabase
              .from('babysitter_profiles')
              .select('first_name')
              .eq('id', recipientId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const nannyFirst = getFirstName(nannyProfileRes?.data?.first_name);
      const ctaUrl = requestId
        ? `${APP_BASE_URL}/babysitter?requestId=${encodeURIComponent(requestId)}`
        : `${APP_BASE_URL}/babysitter`;

      const detailsHtml = `
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha del turno:</strong> ${escapeHtml(jobDate)}</p>
        <p style="margin: 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(jobTime)}</p>
      `;

      const html = buildEmailTemplate(
        'Recordatorio de Solicitud',
        nannyFirst
          ? `¡Hola ${escapeHtml(nannyFirst)}, una familia espera tu respuesta!`
          : '¡Una familia espera tu respuesta!',
        'Tienes una solicitud de cuidado pendiente en MiBabysitter.cl. Entra a tu panel para aceptarla o rechazarla y así ayudar a la familia a coordinar a tiempo:',
        detailsHtml,
        'Responder Solicitud en mi Panel',
        ctaUrl,
        'peach',
      );

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: 'MiBabysitter.cl <notificaciones@mibabysitter.cl>',
          to: nannyLookup.email,
          subject: shortDate
            ? `Recordatorio: solicitud pendiente — ${shortDate}`
            : 'Recordatorio: tienes una solicitud pendiente en MiBabysitter.cl',
          html,
        }),
      });

      const data = await res.json();
      return new Response(
        JSON.stringify({
          ok: res.ok,
          matchedCase: 'admin_nudge_pending',
          to: nannyLookup.email,
          usedFallback: nannyLookup.usedFallback,
          resendId: data?.id ?? null,
          error: res.ok ? null : data?.message || JSON.stringify(data),
          lookupErrors,
        }),
        {
          status: res.ok ? 200 : 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    if (!record) {
      return new Response(
        JSON.stringify({ ok: true, message: 'No record found' }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const loadContextInfo = async () => {
      let parentFullName = '';
      let nannyFullName = '';
      let commune = '';

      if (!supabase) {
        return { parentFullName, nannyFullName, commune };
      }

      try {
        const [
          parentProfileRes,
          parentMasterRes,
          nannyProfileRes,
          nannyMasterRes,
        ] = await Promise.all([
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

        const nannyFirst = String(
          nannyProfileRes?.data?.first_name ?? '',
        ).trim();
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
    const paymentStatus = String(record.payment_status ?? '')
      .trim()
      .toLowerCase();
    const oldPaymentStatus = String(old_record?.payment_status ?? '')
      .trim()
      .toLowerCase();

    const isInsert =
      String(type ?? '').toUpperCase() === 'INSERT' ||
      !old_record ||
      (typeof old_record === 'object' && Object.keys(old_record).length === 0);

    const fecha = String(record.job_date || 'Por confirmar');
    const horario = String(record.job_time || 'Ver en la aplicación');
    const shortDate = getShortDateLabel(record.job_date);

    const { montoTotal, gananciaNanny, payoutLabel } =
      resolveFinancialSummary(record);

    let matchedCase: string | null = null;
    const emailsToSend: EmailJob[] = [];

    // =========================================================================
    // Caso 1: Nueva Solicitud (INSERT o reactivación desde dismissed/otro -> pending)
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
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Familia:</strong> ${familyDisplay}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 14px;"><strong>Comuna / Sector:</strong> ${sector}</p>
        <p style="margin: 0; color: #231F28; font-size: 15.5px; border-top: 1px solid #EAE4DF; padding-top: 10px; font-variant-numeric: tabular-nums;">
          <strong>Tu ganancia líquida (${escapeHtml(payoutLabel)}):</strong> <span style="color: #2F6356; font-weight: 700;">${escapeHtml(gananciaNanny)}</span>
        </p>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: shortDate
          ? `Nueva solicitud de cuidado — ${shortDate}`
          : 'Nueva solicitud de cuidado en MiBabysitter.cl',
        html: buildEmailTemplate(
          'Nueva Solicitud',
          nannyFirst
            ? `¡Hola ${escapeHtml(nannyFirst)}, tienes una nueva solicitud!`
            : '¡Tienes una nueva solicitud de turno!',
          'Una familia ha solicitado tus servicios de cuidado. Revisa los detalles a continuación para confirmar tu disponibilidad:',
          detailsHtml,
          'Ver y Aceptar Solicitud',
          ctaUrl,
          'peach',
        ),
      });
    }

    // =========================================================================
    // Caso 2: Solicitud Aceptada pendiente de pago (Niñera -> Familia)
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
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Niñera confirmada:</strong> ${nannyDisplay}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha confirmada:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0; color: #231F28; font-size: 15.5px; border-top: 1px solid #EAE4DF; padding-top: 10px; font-variant-numeric: tabular-nums;">
          <strong>Total con Pago Protegido:</strong> <span style="color: #333C6B; font-weight: 700;">${escapeHtml(montoTotal)}</span>
        </p>
      `;

      emailsToSend.push({
        role: 'parent',
        to: parentLookup.email,
        usedFallback: parentLookup.usedFallback,
        subject: shortDate
          ? `Tu solicitud fue aceptada — ${shortDate}`
          : 'Tu solicitud fue aceptada en MiBabysitter.cl',
        html: buildEmailTemplate(
          'Niñera Confirmada',
          parentFirst
            ? `¡${escapeHtml(parentFirst)}, tu solicitud fue aceptada!`
            : '¡Tu solicitud fue aceptada!',
          `${nannyDisplay} confirmó su disponibilidad para tu turno. Entra a la aplicación y completa tu Pago Protegido para asegurar la reserva y desbloquear la foto verificada y los datos de contacto:`,
          detailsHtml,
          'Completar Pago Protegido',
          ctaUrl,
          'indigo',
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
        `Reserva confirmada en MiBabysitter.cl\nNiñera: ${nannyDisplay}\nPago Protegido: ${montoTotal}\nVer turno: ${parentCtaUrl}`,
        ctx.commune || undefined,
      );

      const nannyCalendarUrl = buildGoogleCalendarUrl(
        `Turno MiBabysitter: Familia de ${parentFirst || parentDisplay}`,
        record.job_date,
        record.job_time,
        `Turno confirmado en MiBabysitter.cl\nFamilia: ${parentDisplay}\nComuna: ${communeDisplay}\nGanancia líquida (${payoutLabel}): ${gananciaNanny}\nVer dirección exacta y mapa: ${nannyCtaUrl}`,
        ctx.commune || undefined,
      );

      const renderCalendarLink = (url: string | null) =>
        url
          ? `<a href="${url}" style="color: #333C6B; font-size: 13px; font-weight: 700; text-decoration: underline;">Agregar a Google Calendar</a>`
          : undefined;

      // 3A. Correo para la Familia
      const parentDetailsHtml = `
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Niñera verificada:</strong> ${escapeHtml(nannyDisplay)}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 15.5px; border-top: 1px solid #EAE4DF; padding-top: 10px; font-variant-numeric: tabular-nums;">
          <strong>Pago Protegido:</strong> <span style="color: #333C6B; font-weight: 700;">${escapeHtml(montoTotal)}</span>
        </p>
        <div style="background-color: #EEF6F4; border: 1px solid #C8E2DC; border-radius: 10px; padding: 10px 12px; color: #2F6356; font-size: 12.5px; line-height: 1.5;">
          <strong>Pago Protegido activo:</strong> Tu pago queda resguardado por MiBabysitter hasta el término del turno y solo se libera a la niñera una vez finalizado el servicio. Ya puedes ver su foto verificada y coordinar por chat o WhatsApp.
        </div>
      `;

      emailsToSend.push({
        role: 'parent',
        to: parentLookup.email,
        usedFallback: parentLookup.usedFallback,
        subject: `Reserva confirmada${nannyFirst ? ` con ${nannyFirst}` : ''}${shortDate ? ` — ${shortDate}` : ''}`,
        html: buildEmailTemplate(
          'Reserva Confirmada · Pago Protegido',
          parentFirst
            ? `¡${escapeHtml(parentFirst)}, tu turno está confirmado!`
            : '¡Tu reserva está confirmada!',
          `<strong>${escapeHtml(nannyDisplay)}</strong> confirmó el servicio y tu reserva ya cuenta con <strong>Pago Protegido</strong>. Ya puedes coordinar los últimos detalles por el chat o WhatsApp desde tu panel:`,
          parentDetailsHtml,
          'Ver mi Reserva y Chat',
          parentCtaUrl,
          'sage',
          renderCalendarLink(parentCalendarUrl),
        ),
      });

      // 3B. Correo para la Niñera (sin exponer dirección exacta en texto plano)
      const nannyDetailsHtml = `
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Familia:</strong> ${escapeHtml(parentDisplay)}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 14px;"><strong>Comuna:</strong> ${escapeHtml(communeDisplay)}</p>
        <p style="margin: 0 0 12px 0; color: #231F28; font-size: 15.5px; border-top: 1px solid #EAE4DF; padding-top: 10px; font-variant-numeric: tabular-nums;">
          <strong>Tu ganancia líquida (${escapeHtml(payoutLabel)}):</strong> <span style="color: #2F6356; font-weight: 700;">${escapeHtml(gananciaNanny)}</span>
        </p>
        <div style="background-color: #EEF6F4; border: 1px solid #C8E2DC; border-radius: 10px; padding: 10px 12px; color: #2F6356; font-size: 12.5px; line-height: 1.5;">
          <strong>Pago Asegurado y datos desbloqueados:</strong> Tu ganancia se transferirá en 24–48h hábiles tras finalizar el turno. Ya puedes revisar la dirección exacta, abrir tu ruta en Google Maps / Waze y escribir por WhatsApp o chat a la familia.
        </div>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: `Turno confirmado${parentFirst ? ` (${parentFirst})` : ''}${shortDate ? ` — ${shortDate}` : ''}`,
        html: buildEmailTemplate(
          'Turno Confirmado · Pago Asegurado',
          nannyFirst
            ? `¡${escapeHtml(nannyFirst)}, todo listo para tu turno!`
            : '¡Todo listo para tu turno!',
          `Tu turno con <strong>${escapeHtml(parentDisplay)}</strong> quedó confirmado con <strong>Pago Asegurado</strong>. Ingresa a tu panel para ver la dirección exacta y coordinar tu llegada:`,
          nannyDetailsHtml,
          'Ver Dirección, Mapa y Chat',
          nannyCtaUrl,
          'sage',
          renderCalendarLink(nannyCalendarUrl),
        ),
      });
    }

    // =========================================================================
    // Caso 4: Solicitud Cancelada, Rechazada o Reembolsada (envíos individuales)
    // =========================================================================
    else if (
      (status === 'rejected' && oldStatus !== 'rejected') ||
      (status === 'dismissed' &&
        (oldStatus === 'pending' || oldStatus === 'accepted')) ||
      (paymentStatus === 'refunded' && oldPaymentStatus !== 'refunded')
    ) {
      matchedCase = 'case_4_cancelled_or_rejected';
      const isParentCancelPending =
        status === 'dismissed' && oldStatus === 'pending';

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
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Fecha del turno:</strong> ${escapeHtml(fecha)}</p>
        <p style="margin: 0 0 8px 0; color: #231F28; font-size: 14px;"><strong>Horario:</strong> ${escapeHtml(horario)}</p>
        <p style="margin: 0; color: #231F28; font-size: 14px;"><strong>Estado actual:</strong> ${statusLabel}</p>
      `;

      emailsToSend.push({
        role: 'babysitter',
        to: nannyLookup.email,
        usedFallback: nannyLookup.usedFallback,
        subject: isParentCancelPending
          ? 'Una familia canceló su solicitud'
          : 'Actualización de tu solicitud de turno',
        html: buildEmailTemplate(
          'Actualización de Turno',
          isParentCancelPending
            ? `${nannyFirst ? `${escapeHtml(nannyFirst)}, la` : 'La'} solicitud pendiente fue cancelada`
            : 'Actualización de tu solicitud de turno',
          'El estado de esta solicitud cambió en la plataforma. Puedes revisar tus turnos activos o tu historial desde tu panel:',
          detailsHtml,
          'Ir a mi Panel de Niñera',
          `${APP_BASE_URL}/babysitter?requestId=${record.id}`,
          'neutral',
        ),
      });

      if (parentLookup) {
        emailsToSend.push({
          role: 'parent',
          to: parentLookup.email,
          usedFallback: parentLookup.usedFallback,
          subject: 'Actualización de tu solicitud en MiBabysitter.cl',
          html: buildEmailTemplate(
            'Actualización de Turno',
            `${parentFirst ? `${escapeHtml(parentFirst)}, tu` : 'Tu'} solicitud fue actualizada`,
            'El estado de esta solicitud cambió en la plataforma. Puedes revisar el detalle o buscar otra niñera verificada disponible desde tu panel:',
            detailsHtml,
            'Ir a mi Panel de Familias',
            `${APP_BASE_URL}/parent?requestId=${record.id}`,
            'neutral',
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
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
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
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    const err = error as Error;
    return new Response(JSON.stringify({ ok: false, error: err.message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});