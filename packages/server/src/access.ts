import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

/**
 * Decides whether a request may use the server. Returns `null` to allow it, or
 * the reason for refusing it.
 */
export type AccessCheck = (req: Pick<IncomingMessage, "headers">) => string | null;

/** Lower-cased host name of a `Host` header value, without port or brackets. */
function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  } catch {
    return null;
  }
}

/**
 * The server has no login, so it answers only its own web page and programs
 * that are not web pages:
 *
 * - The `Host` must be `localhost`, an IP address, or a name in `allowedHosts`.
 * - A browser's `Origin`, when sent, must be the address the request went to,
 *   or a name in `allowedHosts` (for a proxy that rewrites `Host`). Scripts,
 *   the CLI and engine plugins send no `Origin` and are unaffected.
 */
export function createAccessCheck(allowedHosts: readonly string[] = []): AccessCheck {
  const allowed = new Set(allowedHosts.map((name) => hostnameOf(name) ?? name.toLowerCase()));

  return ({ headers }) => {
    const hostname = hostnameOf(headers.host ?? "");
    if (hostname === null) return "missing or invalid Host header";
    const local = hostname === "localhost" || hostname.endsWith(".localhost") || isIP(hostname) !== 0;
    if (!local && !allowed.has(hostname)) {
      return `host "${hostname}" is not allowed; start mechflow with --allow-host ${hostname} to use this name`;
    }

    const { origin } = headers;
    if (origin === undefined) return null;
    let from: URL;
    try {
      from = new URL(origin);
    } catch {
      return "requests from other web pages are not allowed";
    }
    if (from.host === headers.host?.toLowerCase() || allowed.has(from.hostname)) return null;
    return "requests from other web pages are not allowed";
  };
}
