import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const ASSETS_IMAGES = path.join(ROOT, "assets", "images");
const ASSETS_BRAND = path.join(ROOT, "assets", "brand");
const PUBLIC_DIR = path.join(ROOT, "public");

fs.mkdirSync(ASSETS_IMAGES, { recursive: true });
fs.mkdirSync(ASSETS_BRAND, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const INDIGO = "#333C6B";
const SAGE = "#4E8C7D";
const SAGE_LIGHT = "#7AC1AE";
const CANVAS = "#FAF7F5";
const INK = "#231F28";
const PEACH_SOFT = "#FDF2ED";
const PEACH_BORDER = "#F3D3C6";
const PEACH_DARK = "#B56649";
const SAGE_SOFT = "#EAF4F1";
const SAGE_BORDER = "#C5E0D8";
const SUCCESS = "#2E7D64";

const buildMarkPaths = (primary, accent) => `
  <path d="M 13 50 L 13 14 L 32 35 L 51 14" fill="none" stroke="${primary}" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M 51 32 L 51 50" fill="none" stroke="${accent}" stroke-width="8.5" stroke-linecap="round" />
`;

const svgAppIcon = ({
  size = 1024,
  bg = INDIGO,
  primary = "#FFFFFF",
  accent = SAGE_LIGHT,
  rounded = 0,
  pad = 10,
}) => {
  const vbStart = -pad;
  const vbSpan = 64 + pad * 2;
  const rx = rounded > 0 ? `rx="${rounded}" ry="${rounded}"` : "";
  const bgRect = bg
    ? `<rect x="${vbStart}" y="${vbStart}" width="${vbSpan}" height="${vbSpan}" ${rx} fill="${bg}" />`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vbStart} ${vbStart} ${vbSpan} ${vbSpan}">
  ${bgRect}
  ${buildMarkPaths(primary, accent)}
</svg>`;
};

const svgSolid = (size, color) => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect x="0" y="0" width="64" height="64" fill="${color}" />
</svg>`;

const svgOgImage = () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${CANVAS}" />
  <rect x="36" y="36" width="1128" height="558" rx="32" fill="#FFFFFF" stroke="#E6DFD7" stroke-width="2" />

  <!-- Isotipo en bloque índigo redondeado -->
  <g transform="translate(108, 128)">
    <rect x="0" y="0" width="108" height="108" rx="28" fill="${INDIGO}" />
    <g transform="translate(18, 18) scale(1.125)">
      ${buildMarkPaths("#FFFFFF", SAGE_LIGHT)}
    </g>
  </g>

  <!-- Wordmark -->
  <text x="244" y="198" fill="${INDIGO}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="64" font-weight="700" letter-spacing="-1.5">MiBabysitter</text>
  <text x="246" y="232" fill="#5E5A66" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="22" font-weight="500">mibabysitter.cl · Santiago, Chile</text>

  <!-- Titular principal -->
  <text x="108" y="330" fill="${INK}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="44" font-weight="700">Niñeras verificadas en tu hogar,</text>
  <text x="108" y="386" fill="${INK}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="44" font-weight="700">con calma y pago protegido.</text>

  <!-- Pills de confianza -->
  <g transform="translate(108, 444)">
    <rect x="0" y="0" width="268" height="54" rx="27" fill="${SAGE_SOFT}" stroke="${SAGE_BORDER}" stroke-width="2" />
    <text x="134" y="35" text-anchor="middle" fill="${SUCCESS}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="22" font-weight="700">✓ Perfiles Verificados</text>

    <rect x="288" y="0" width="286" height="54" rx="27" fill="${PEACH_SOFT}" stroke="${PEACH_BORDER}" stroke-width="2" />
    <text x="431" y="35" text-anchor="middle" fill="${PEACH_DARK}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="22" font-weight="700">Pago en Custodia</text>

    <rect x="594" y="0" width="276" height="54" rx="27" fill="#ECEEF6" stroke="#CFD5EB" stroke-width="2" />
    <text x="732" y="35" text-anchor="middle" fill="${INDIGO}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="22" font-weight="700">Día y Trasnoche</text>
  </g>
</svg>`;

async function run() {
  // 1. Guardar las 4 variaciones vectoriales SVG en assets/brand/
  fs.writeFileSync(
    path.join(ASSETS_BRAND, "logo-icon-brand.svg"),
    svgAppIcon({ size: 512, bg: null, primary: INDIGO, accent: SAGE, pad: 4 }),
  );
  fs.writeFileSync(
    path.join(ASSETS_BRAND, "logo-icon-on-indigo.svg"),
    svgAppIcon({
      size: 512,
      bg: INDIGO,
      primary: "#FFFFFF",
      accent: SAGE_LIGHT,
      rounded: 16,
      pad: 10,
    }),
  );
  fs.writeFileSync(
    path.join(ASSETS_BRAND, "logo-mono-dark.svg"),
    svgAppIcon({ size: 512, bg: null, primary: INK, accent: INK, pad: 4 }),
  );
  fs.writeFileSync(
    path.join(ASSETS_BRAND, "logo-mono-light.svg"),
    svgAppIcon({
      size: 512,
      bg: null,
      primary: "#FFFFFF",
      accent: "#FFFFFF",
      pad: 4,
    }),
  );

  // 2. Renderizar PNGs para Expo (iOS/Android/Web) y PWA
  const jobs = [
    {
      out: path.join(ASSETS_IMAGES, "icon.png"),
      svg: svgAppIcon({
        size: 1024,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        pad: 10,
      }),
      width: 1024,
      height: 1024,
    },
    {
      out: path.join(ASSETS_IMAGES, "favicon.png"),
      svg: svgAppIcon({
        size: 64,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        rounded: 16,
        pad: 6,
      }),
      width: 64,
      height: 64,
    },
    {
      out: path.join(ASSETS_IMAGES, "splash-icon.png"),
      svg: svgAppIcon({
        size: 512,
        bg: null,
        primary: INDIGO,
        accent: SAGE,
        pad: 4,
      }),
      width: 512,
      height: 512,
    },
    {
      out: path.join(ASSETS_IMAGES, "android-icon-foreground.png"),
      svg: svgAppIcon({
        size: 1024,
        bg: null,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        pad: 20,
      }),
      width: 1024,
      height: 1024,
    },
    {
      out: path.join(ASSETS_IMAGES, "android-icon-background.png"),
      svg: svgSolid(1024, INDIGO),
      width: 1024,
      height: 1024,
    },
    {
      out: path.join(ASSETS_IMAGES, "android-icon-monochrome.png"),
      svg: svgAppIcon({
        size: 1024,
        bg: null,
        primary: "#FFFFFF",
        accent: "#FFFFFF",
        pad: 20,
      }),
      width: 1024,
      height: 1024,
    },
    {
      out: path.join(PUBLIC_DIR, "favicon.png"),
      svg: svgAppIcon({
        size: 64,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        rounded: 16,
        pad: 6,
      }),
      width: 64,
      height: 64,
    },
    {
      out: path.join(PUBLIC_DIR, "icon-192.png"),
      svg: svgAppIcon({
        size: 192,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        pad: 10,
      }),
      width: 192,
      height: 192,
    },
    {
      out: path.join(PUBLIC_DIR, "icon-512.png"),
      svg: svgAppIcon({
        size: 512,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        pad: 10,
      }),
      width: 512,
      height: 512,
    },
    {
      out: path.join(PUBLIC_DIR, "apple-touch-icon.png"),
      svg: svgAppIcon({
        size: 180,
        bg: INDIGO,
        primary: "#FFFFFF",
        accent: SAGE_LIGHT,
        pad: 10,
      }),
      width: 180,
      height: 180,
    },
    {
      out: path.join(PUBLIC_DIR, "og-image.png"),
      svg: svgOgImage(),
      width: 1200,
      height: 630,
    },
  ];

  for (const job of jobs) {
    await sharp(Buffer.from(job.svg))
      .resize(job.width, job.height)
      .png()
      .toFile(job.out);
    console.log("✔ Generado:", path.relative(ROOT, job.out));
  }

  console.log("\n✅ Todos los activos de marca Ruta C fueron generados.");
}

run().catch((err) => {
  console.error("Error generando activos:", err);
  process.exit(1);
});
