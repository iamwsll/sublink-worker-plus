import { decodeBase64, parseBool } from '../../utils.js';

function getFirstParam(searchParams, keys) {
    for (const key of keys) {
        if (searchParams.has(key)) {
            return searchParams.get(key);
        }
    }
    return undefined;
}

function decodeComponent(value) {
    try {
        return decodeURIComponent(value);
    } catch (_) {
        return value;
    }
}

// Shadowrocket and v2rayN sometimes encode "username:password" as a single
// Base64 userinfo token (socks://BASE64@host:port). Only decode when there is
// no raw ":" in the authority userinfo and the decoded string is printable.
function parseCredentials(rawUrl, parsedUrl) {
    let username = decodeComponent(parsedUrl.username || '');
    let password = decodeComponent(parsedUrl.password || '');

    if (username && !password) {
        const afterScheme = rawUrl.slice(rawUrl.indexOf('://') + 3);
        const authority = afterScheme.split(/[/?#]/)[0];
        const atIndex = authority.lastIndexOf('@');
        const rawUserinfo = atIndex > -1 ? authority.slice(0, atIndex) : '';
        if (rawUserinfo && !rawUserinfo.includes(':')) {
            const normalized = rawUserinfo.replace(/-/g, '+').replace(/_/g, '/');
            if (/^[A-Za-z0-9+/]+=*$/.test(normalized)) {
                try {
                    const decoded = decodeBase64(normalized);
                    const colonIndex = decoded.indexOf(':');
                    if (colonIndex > 0 && /^[^\x00-\x1f\x7f]+$/.test(decoded)) {
                        username = decoded.slice(0, colonIndex);
                        password = decoded.slice(colonIndex + 1);
                    }
                } catch (_) {
                    // Keep literal username when userinfo is not valid Base64.
                }
            }
        }
    }

    return { username, password };
}

const SOCKS_SCHEMES = new Set(['socks:', 'socks5:', 'socks5h:']);

export function parseSocks(url) {
    const parsedUrl = new URL(url);
    if (!SOCKS_SCHEMES.has(parsedUrl.protocol.toLowerCase())) {
        return undefined;
    }

    const server = parsedUrl.hostname.startsWith('[') && parsedUrl.hostname.endsWith(']')
        ? parsedUrl.hostname.slice(1, -1)
        : parsedUrl.hostname;
    if (!server) {
        return undefined;
    }

    const port = parsedUrl.port ? Number(parsedUrl.port) : 1080;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return undefined;
    }

    const { username, password } = parseCredentials(url, parsedUrl);
    const fragment = decodeComponent(parsedUrl.hash.slice(1));
    const defaultTagServer = server.includes(':') ? `[${server}]` : server;
    const params = parsedUrl.searchParams;

    const udp = parseBool(getFirstParam(params, ['udp']));
    const tlsEnabled = parseBool(getFirstParam(params, ['tls'])) === true
        || getFirstParam(params, ['security'])?.toLowerCase() === 'tls';

    let tls;
    if (tlsEnabled) {
        tls = {
            enabled: true,
            insecure: parseBool(
                getFirstParam(params, ['insecure', 'skip-cert-verify', 'allowInsecure', 'allow_insecure']),
                false
            )
        };
        const serverName = getFirstParam(params, ['sni', 'servername', 'host']);
        if (serverName) {
            tls.server_name = serverName;
        }
        const fingerprint = getFirstParam(params, ['fp', 'fingerprint', 'client-fingerprint']);
        if (fingerprint) {
            tls.utls = { enabled: true, fingerprint };
        }
    }

    return {
        tag: fragment || `SOCKS5 ${defaultTagServer}:${port}`,
        type: 'socks',
        server,
        server_port: port,
        version: '5',
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(udp !== undefined ? { udp } : {}),
        ...(tls ? { tls } : {})
    };
}
