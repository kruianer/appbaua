// Erzeugt die Icons für Homebildschirm und Browser-Tab unter public/icons/.
// Von Hand starten, wenn sich das Zeichen ändert: node scripts/make-icons.mjs
// Das Zeichen: vier App-Kacheln, die letzte wird gerade eingesetzt. prod in
// Violett, dev in Bernstein mit DEV-Band — am Homebildschirm nicht zu verwechseln.
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const LOOK = {
  prod: { name: "appbaua", tile: "#9184d9", lift: "#d5cffb", from: "#2b2d45", to: "#12131f" },
  dev: { name: "appbaua dev", tile: "#e0962f", lift: "#ffe0a8", from: "#40321f", to: "#17120c" },
};

/** Die vier Kacheln in einem Feld von 100 × 100. */
const mark = (c) => `
  <rect x="22" y="22" width="26" height="26" rx="7" fill="${c.tile}"/>
  <rect x="22" y="52" width="26" height="26" rx="7" fill="${c.tile}"/>
  <rect x="52" y="52" width="26" height="26" rx="7" fill="${c.tile}"/>
  <rect x="55" y="16" width="26" height="26" rx="7" fill="${c.lift}" transform="rotate(14 68 29)"/>`;

/** rund: Ecken selbst runden (Browser-Tab). iOS und Android runden selbst. */
function svg(env, { rund = false, band = env === "dev", scale = 1 } = {}) {
  const c = LOOK[env];
  const s = scale * (band ? 0.82 : 1);
  const cy = band ? 40 : 50;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.from}"/><stop offset="1" stop-color="${c.to}"/></linearGradient></defs>
  <rect width="100" height="100" ${rund ? 'rx="22" ' : ""}fill="url(#g)"/>
  <g transform="translate(50 ${cy}) scale(${s}) translate(-51 -48)">${mark(c)}
  </g>${
    band
      ? `
  <rect y="79" width="100" height="21" fill="${c.tile}"/>
  <text x="51.5" y="94.6" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="14" letter-spacing="3" fill="#17120c">DEV</text>`
      : ""
  }
</svg>
`;
}

const png = (source, size, file) =>
  sharp(Buffer.from(source), { density: 600 }).resize(size, size).flatten({ background: "#12131f" }).png().toFile(file);

for (const env of ["prod", "dev"]) {
  const dir = `public/icons/${env}`;
  writeFileSync(`${dir}/favicon.svg`, svg(env, { rund: true, band: false, scale: 1.15 }));
  await png(svg(env), 180, `${dir}/apple-touch-icon.png`);
  await png(svg(env), 192, `${dir}/icon-192.png`);
  await png(svg(env), 512, `${dir}/icon-512.png`);
  // Android schneidet bis auf einen Kreis zu: Zeichen kleiner, kein Band.
  await png(svg(env, { band: false, scale: 0.85 }), 512, `${dir}/icon-maskable-512.png`);
  const icon = (file, size, purpose) => ({ src: `/icons/${env}/${file}`, sizes: `${size}x${size}`, type: "image/png", purpose });
  writeFileSync(
    `${dir}/manifest.webmanifest`,
    `${JSON.stringify(
      {
        name: LOOK[env].name,
        short_name: LOOK[env].name,
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#161826",
        theme_color: "#161826",
        icons: [icon("icon-192.png", 192, "any"), icon("icon-512.png", 512, "any"), icon("icon-maskable-512.png", 512, "maskable")],
      },
      null,
      2,
    )}\n`,
  );
}
