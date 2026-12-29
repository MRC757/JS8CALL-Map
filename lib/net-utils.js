'use strict';

const net = require('net');
const os  = require('os');
const { StringDecoder } = require('string_decoder');

// Reply type JS8CALL sends for each query we make.
const RESPONSE_TYPES = {
  'STATION.GET_CALLSIGN': 'STATION.CALLSIGN',
  'STATION.GET_GRID':     'STATION.GRID',
  'RX.GET_CALL_ACTIVITY': 'RX.CALL_ACTIVITY',
  'RX.GET_BAND_ACTIVITY': 'RX.BAND_ACTIVITY',
  'RIG.GET_FREQ':         'RIG.FREQ',
  'MODE.GET_SPEED':       'MODE.SPEED',
};

/**
 * Is `msg` the reply to the query we sent with `id`? JS8CALL echoes the _ID
 * param, so check that when it's present, and the reply type when it isn't.
 * Live events (RX.ACTIVITY etc.) that arrive on the same socket are rejected.
 */
function isResponseTo(msg, queryType, id) {
  if (!msg || typeof msg !== 'object') return false;
  const expected = RESPONSE_TYPES[queryType];
  const echoed   = msg.params && msg.params._ID;
  if (echoed !== undefined && echoed !== null && echoed !== '') {
    return String(echoed) === String(id) && (!expected || msg.type === expected);
  }
  return !!expected && msg.type === expected;
}

// Endings that only exist inside private networks, so no website can own such a name.
const PRIVATE_NAME = /\.(?:localhost|local|localdomain|lan|home|home\.arpa|internal)$/;

/** The name in a Host header: "PC.local:8181" → "pc.local", "[::1]:8181" → "::1"; '' if malformed. */
function hostName(hostHeader) {
  const m = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9._-]+?)\.?)(?::\d{1,5})?$/i.exec(String(hostHeader || ''));
  return m ? (m[1] || m[2]).toLowerCase() : '';
}

/**
 * Is the map being opened under an address of its own? A hostile website can
 * point its own domain name at this PC ("DNS rebinding"); its pages then count
 * as ours, and could read the feed and transmit. So names are limited to IP
 * addresses, names that only work on a local network, this PC's own name, and
 * the ones in `allowed` (the allowHosts setting).
 */
function isAllowedHost(hostHeader, allowed = []) {
  const name = hostName(hostHeader);
  if (!name) return false;
  return net.isIP(name) !== 0 || !name.includes('.') || PRIVATE_NAME.test(name) ||
         name === os.hostname().toLowerCase() || allowed.includes(name);
}

/**
 * WebSocket origin check: only pages served by this server may connect, under
 * whatever address the user typed. Programs other than browsers send no Origin.
 */
function isAllowedOrigin(origin, hostHeader) {
  if (!origin) return true;
  let url;
  try { url = new URL(origin); } catch { return false; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return !!hostHeader && url.host.toLowerCase() === String(hostHeader).toLowerCase();
}

/** Is this IP address this machine? (IPv4, IPv6 and IPv4-mapped forms) */
function isLoopbackAddress(addr) {
  const a = String(addr || '').toLowerCase().replace(/^::ffff:/, '');
  return a === '::1' || (net.isIPv4(a) && a.startsWith('127.'));
}

/**
 * Did this request come from a browser on this PC? Requests passed on by a
 * proxy running here also arrive from a loopback address, but aren't.
 */
function isLocalRequest(req, allowedHosts = []) {
  const h = req.headers;
  return isLoopbackAddress(req.socket.remoteAddress) && !h['x-forwarded-for'] && !h.forwarded &&
         !allowedHosts.includes(hostName(h.host));
}

/**
 * Response headers for every page and file: only our own scripts run, no other
 * site can show the map in a frame (and trick someone into pressing Transmit).
 * Styles may be inline: marker sizes and dialog widths are set that way.
 * Older Safari needs the WebSocket address spelled out; 'self' covers the rest.
 */
function securityHeaders(hostHeader) {
  const ws = hostName(hostHeader) ? ` ws://${hostHeader} wss://${hostHeader}` : '';
  return {
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
      `connect-src 'self'${ws}`, "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join('; '),
    'X-Frame-Options':              'DENY',
    'X-Content-Type-Options':       'nosniff',
    'Referrer-Policy':              'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

/** Accumulates a TCP byte stream and yields complete, non-empty lines. */
class LineSplitter {
  constructor(maxBuffer = 1_000_000) {
    this.decoder = new StringDecoder('utf8');   // a chunk can end in the middle of a character
    this.buf = '';
    this.maxBuffer = maxBuffer;
    this.overflowed = false;
  }

  push(chunk) {
    this.buf += typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    if (this.buf.length > this.maxBuffer) {
      this.buf = '';
      this.overflowed = true;
      return [];
    }
    const lines = this.buf.split(/\r?\n/);
    this.buf = lines.pop();
    return lines.map(l => l.trim()).filter(Boolean);
  }
}

module.exports = {
  RESPONSE_TYPES, isResponseTo, hostName, isAllowedHost, isAllowedOrigin, isLoopbackAddress, isLocalRequest,
  securityHeaders, LineSplitter,
};
