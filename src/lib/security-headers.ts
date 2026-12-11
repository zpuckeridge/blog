/**
 * HTML content security policy. Image responses keep their own sandbox policy.
 * Allows the Cloudflare Web Analytics beacon and challenge scripts, plus the
 * third parties this site already calls.
 *
 * Video.js v10 plays Mux HLS through hls.js. Manifests, segments, and posters
 * stay on `https://*.mux.com` (`connect-src` and `img-src`), MSE buffers need
 * `media-src blob:`, hls.js workers need `worker-src blob:`, and Mux Data
 * beacons need `https://*.litix.io`. Player UI styles are inline.
 */
export const HTML_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com https://platform.twitter.com https://cdn.syndication.twimg.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com https://challenges.cloudflare.com https://api.lanyard.rest wss://api.lanyard.rest https://*.mux.com https://*.litix.io https://cdn.discordapp.com https://i.scdn.co https://syndication.twitter.com https://react-tweet.vercel.app",
  "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://challenges.cloudflare.com https://platform.twitter.com https://syndication.twitter.com",
  "media-src 'self' blob: https://*.mux.com",
  "worker-src 'self' blob:",
].join("; ");

// Agentation syncs notes to its local server. Production never opens that port.
const DEV_AGENTATION_CONNECT_SRC =
  " http://localhost:4747 http://127.0.0.1:4747";

export const htmlContentSecurityPolicy = (development: boolean): string => {
  if (!development) {
    return HTML_CONTENT_SECURITY_POLICY;
  }

  return HTML_CONTENT_SECURITY_POLICY.replace(
    "connect-src 'self'",
    `connect-src 'self'${DEV_AGENTATION_CONNECT_SRC}`
  );
};
