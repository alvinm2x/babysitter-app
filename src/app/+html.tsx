import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="es-CL">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />

        <title>MiBabysitter · Niñeras verificadas en Chile</title>
        <meta
          name="description"
          content="Conecta de forma segura, transparente y ágil con niñeras verificadas en Santiago. Privacidad protegida y pago en custodia."
        />
        <meta name="theme-color" content="#333C6B" />
        <meta name="application-name" content="MiBabysitter" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="MiBabysitter" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />

        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" type="image/png" href="/favicon.png" />
        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="/apple-touch-icon.png"
        />

        {/* Vista previa enriquecida para WhatsApp / Open Graph */}
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="es_CL" />
        <meta property="og:site_name" content="MiBabysitter" />
        <meta property="og:url" content="https://mibabysitter.cl" />
        <meta
          property="og:title"
          content="MiBabysitter · Niñeras verificadas en Chile"
        />
        <meta
          property="og:description"
          content="Encuentra niñeras verificadas en Santiago con reserva clara, privacidad protegida y pago en custodia."
        />
        <meta
          property="og:image"
          content="https://mibabysitter.cl/og-image.png"
        />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta
          property="og:image:alt"
          content="MiBabysitter — Niñeras verificadas en Santiago · Pago protegido"
        />

        {/* Tarjeta para X / Twitter */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta
          name="twitter:title"
          content="MiBabysitter · Niñeras verificadas en Chile"
        />
        <meta
          name="twitter:description"
          content="Encuentra niñeras verificadas en Santiago con reserva clara, privacidad protegida y pago en custodia."
        />
        <meta
          name="twitter:image"
          content="https://mibabysitter.cl/og-image.png"
        />

        <ScrollViewStyleReset />

        <style
          dangerouslySetInnerHTML={{
            __html: `
              html, body, #root {
                background-color: #FAF7F5;
                color: #231F28;
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
