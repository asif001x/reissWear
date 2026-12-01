const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Only absolute http(s) URLs go into links and images; anything else is dropped. */
export const safeUrl = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * Brand of every email: the store name (Settings → Store identity, else the EMAIL_FROM display
 * name), the logo (absolute URL) and the public support contacts. A plain string is a brand
 * with a name only.
 * @typedef {{ name: string, logoUrl?: string | null, supportEmail?: string,
 *   supportPhone?: string, address?: string }} Brand
 * @param {Brand | string} brand
 * @returns {Required<Brand>}
 */
export function normalizeBrand(brand) {
  const value = typeof brand === 'string' ? { name: brand } : (brand ?? {});
  return {
    name: value.name || 'Shop',
    logoUrl: value.logoUrl ? safeUrl(value.logoUrl) : null,
    supportEmail: value.supportEmail ?? '',
    supportPhone: value.supportPhone ?? '',
    address: value.address ?? '',
  };
}

const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = '#1c1917';
const MUTED = '#78716c';
const BODY = '#44403c';
const LINE = '#e7e5e4';
const ACCENT = '#2f5d4d';

function headerHtml(brand) {
  const name = escapeHtml(brand.name);
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${name}" height="40" style="display:block;height:40px;width:auto;max-width:200px;border:0;outline:none;margin:0 0 6px;">`
    : '';
  return `<tr><td class="px" style="padding:24px 32px;border-bottom:1px solid ${LINE};">
${logo}<div style="font-family:Georgia,'Times New Roman',serif;font-size:18px;letter-spacing:4px;text-transform:uppercase;color:${INK};">${name}</div>
</td></tr>`;
}

function itemsHtml(items) {
  if (!items?.length) return '';
  const rows = items
    .map(
      (item) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid ${LINE};font-size:14px;line-height:20px;color:${INK};">${escapeHtml(item.name)}${
        item.variant
          ? `<br><span style="font-size:12px;color:${MUTED};">${escapeHtml(item.variant)}</span>`
          : ''
      }<br><span style="font-size:12px;color:${MUTED};">${escapeHtml(item.quantity)} × ${escapeHtml(item.unitPrice)}</span></td>
<td align="right" style="padding:10px 0 10px 12px;border-bottom:1px solid ${LINE};font-size:14px;white-space:nowrap;color:${INK};vertical-align:top;">${escapeHtml(item.lineTotal)}</td>
</tr>`,
    )
    .join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;border-top:1px solid ${LINE};">
<tr><th align="left" style="padding:8px 0;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">Item</th><th align="right" style="padding:8px 0;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">Total</th></tr>
${rows}
</table>`;
}

function rowsHtml(rows) {
  if (!rows?.length) return '';
  const body = rows
    .map(
      (row) => `<tr>
<td style="padding:5px 0;font-size:14px;color:${row.strong ? INK : BODY};${row.strong ? 'font-weight:700;' : ''}">${escapeHtml(row.label)}</td>
<td align="right" style="padding:5px 0 5px 12px;font-size:14px;white-space:nowrap;color:${INK};${row.strong ? 'font-weight:700;' : ''}">${escapeHtml(row.value)}</td>
</tr>`,
    )
    .join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;">
${body}
</table>`;
}

function footerHtml(brand) {
  const contacts = [
    brand.supportEmail &&
      `<a href="mailto:${escapeHtml(brand.supportEmail)}" style="color:${MUTED};">${escapeHtml(brand.supportEmail)}</a>`,
    brand.supportPhone && escapeHtml(brand.supportPhone),
  ].filter(Boolean);
  return `<p style="margin:16px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:#a8a29e;">
${contacts.length ? `Questions? Contact us: ${contacts.join(' · ')}<br>` : ''}${
    brand.address ? `${escapeHtml(brand.address).replace(/\r?\n/g, ', ')}<br>` : ''
  }This is an automated message from ${escapeHtml(brand.name)}.</p>`;
}

/**
 * Responsive, table-based HTML email (Outlook, Gmail, Apple Mail) with inline styles only and
 * one media query for narrow screens. Every dynamic value is escaped here; URLs must be
 * absolute http(s) or they are left out.
 * @param {{ brand: Brand | string, preheader: string, heading: string, paragraphs: string[],
 *   items?: { name: string, variant?: string, quantity: number, unitPrice: string,
 *     lineTotal: string }[],
 *   rows?: { label: string, value: string, strong?: boolean }[],
 *   afterRows?: string[],
 *   button?: { label: string, url: string }, note?: string }} content
 */
export function renderLayout({
  brand: rawBrand,
  preheader,
  heading,
  paragraphs,
  items,
  rows,
  afterRows,
  button,
  note,
}) {
  const brand = normalizeBrand(rawBrand);
  const p = (text) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${BODY};">${escapeHtml(text)}</p>`;
  const url = button ? safeUrl(button.url) : null;
  const buttonHtml = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr>
<td style="background:${INK};border-radius:6px;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(button.label)}</a></td>
</tr></table>
<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${MUTED};">If the button does not work, copy this link into your browser:<br><a href="${escapeHtml(url)}" style="color:${ACCENT};word-break:break-all;">${escapeHtml(url)}</a></p>`
    : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(heading)}</title>
<style>@media only screen and (max-width:600px){.px{padding-left:20px!important;padding-right:20px!important}.outer{padding:16px 8px!important}h1{font-size:22px!important;line-height:28px!important}}</style></head>
<body style="margin:0;padding:0;background:#f7f5f1;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f5f1;"><tr><td class="outer" align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:8px;">
${headerHtml(brand)}
<tr><td class="px" style="padding:32px;font-family:${FONT};">
<h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:32px;font-weight:normal;color:${INK};">${escapeHtml(heading)}</h1>
${paragraphs.map(p).join('\n')}
${itemsHtml(items)}
${rowsHtml(rows)}
${(afterRows ?? []).map(p).join('\n')}
${buttonHtml}
${note ? `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:13px;line-height:20px;color:${MUTED};">${escapeHtml(note)}</p>` : ''}
</td></tr></table>
${footerHtml(brand)}
</td></tr></table></body></html>`;
}

/** Plain-text alternative with the same content. */
export function renderText({
  brand: rawBrand,
  heading,
  paragraphs,
  items,
  rows,
  afterRows,
  button,
  note,
}) {
  const brand = normalizeBrand(rawBrand);
  const url = button ? safeUrl(button.url) : null;
  const contacts = [brand.supportEmail, brand.supportPhone].filter(Boolean);
  return [
    heading,
    '',
    ...paragraphs.flatMap((t) => [t, '']),
    ...(items?.length
      ? [
          ...items.map(
            (i) =>
              `- ${i.name}${i.variant ? ` (${i.variant})` : ''}: ${i.quantity} × ${i.unitPrice} = ${i.lineTotal}`,
          ),
          '',
        ]
      : []),
    ...(rows?.length ? [...rows.map((r) => `${r.label}: ${r.value}`), ''] : []),
    ...(afterRows ?? []).flatMap((t) => [t, '']),
    ...(url ? [`${button.label}: ${url}`, ''] : []),
    ...(note ? [note, ''] : []),
    '--',
    ...(contacts.length ? [`Questions? Contact us: ${contacts.join(' · ')}`] : []),
    `This is an automated message from ${brand.name}.`,
  ].join('\n');
}
