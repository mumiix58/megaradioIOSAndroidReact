const API_BASE = 'https://api.themegaradio.com';
const isTizen = () => typeof navigator !== 'undefined' && /tizen/i.test(navigator.userAgent);

// The Samsung LAN UUID and ProductInfo DUID are distinct. The loopback
// system service is the authority for the LAN UUID.
type SamsungReceiverIdentity = { receiver: string; application: string };
var _receiverIdentity: SamsungReceiverIdentity | null = null;
var _receiverProbeAt = 0;
var _receiverProbe: Promise<SamsungReceiverIdentity | null> | null = null;
function prepareReceiverIdentity(retryMs = 60_000): Promise<SamsungReceiverIdentity | null> {
  if (_receiverIdentity) return Promise.resolve(_receiverIdentity);
  if (_receiverProbe) return _receiverProbe;
  if (Date.now() - _receiverProbeAt < retryMs || !isTizen()) return Promise.resolve(null);
  let application: string;
  try { application = (window as any).tizen.application.getCurrentApplication().appInfo.id; }
  catch { return Promise.resolve(null); }
  if (!['MgRadioDev.MegaRadioTVAPP', 'lJoKY533ah.MegaRadioTVAPP', 'MRtvTxhOUS.MegaRadioTVAPP'].includes(application)) return Promise.resolve(null);
  _receiverProbeAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  _receiverProbe = fetch('http://127.0.0.1:8001/api/v2/', { credentials: 'omit', signal: controller.signal })
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      const receiver = data?.device?.id;
      if (typeof receiver === 'string' && /^uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receiver)) {
        _receiverIdentity = { receiver: receiver.toLowerCase(), application };
      }
      return _receiverIdentity;
    }).catch(() => null).finally(() => {
      clearTimeout(timer);
      _receiverProbe = null;
    });
  return _receiverProbe;
}

function ipv4(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(value)) return;
  const parts = value.split('.').map(Number);
  if (parts.some(part => part > 255) || parts.join('.') !== value) return;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function privateIpv4(value: number) {
  return value >>> 24 === 10 || value >>> 16 === 0xc0a8 || value >>> 20 === 0xac1 || value >>> 16 === 0xa9fe;
}

export function guestRadioEndpoint(offer: { id?: unknown; address?: unknown; port?: unknown },
                                   localAddress: unknown, localMask: unknown) {
  const sender = ipv4(offer.address);
  const self = ipv4(localAddress);
  const mask = ipv4(localMask);
  const host = mask === undefined ? 0 : ~mask >>> 0;
  if (sender === undefined || self === undefined || !privateIpv4(sender) || !privateIpv4(self) ||
      sender === self || !mask || host < 3 || (host & (host + 1)) !== 0 ||
      (sender & mask) !== (self & mask) || (sender & host) === 0 || (sender & host) >>> 0 === host ||
      typeof offer.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offer.id) ||
      typeof offer.port !== 'number' || !Number.isInteger(offer.port) || offer.port < 32768 || offer.port > 65535) return null;
  return 'http://' + offer.address + ':' + offer.port + '/megaradio/guest/' + offer.id.toLowerCase();
}

export type GuestRadioRequest = { id: string; stationId: string; endpoint: string };

export async function readSamsungGuestRadio(signal: AbortSignal, seen: Set<string>): Promise<GuestRadioRequest | null> {
  const tv = await prepareReceiverIdentity(3_000);
  if (!tv || signal.aborted) return null;
  let local: string, mask: string;
  try {
    const network = (window as any).webapis.network;
    local = network.getIp();
    mask = network.getSubnetMask();
  } catch { return null; }
  const address = ipv4(local);
  if (address === undefined || !privateIpv4(address)) return null;
  const response = await fetch(API_BASE + '/api/cast/guest-lan', {
    method: 'POST', credentials: 'omit', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...tv, receiverAddress: local }),
  });
  if (response.status !== 200 || signal.aborted) return null;
  const offer = await response.json();
  if (!offer || seen.has(offer.id)) return null;
  const endpoint = guestRadioEndpoint(offer, local, mask);
  if (!endpoint) return null;
  const source = await fetch(endpoint, { credentials: 'omit', redirect: 'error', signal, cache: 'no-store' });
  if (!source.ok) return null;
  const size = Number(source.headers.get('content-length'));
  if (size < 1 || size > 150) return null;
  const stationId = await source.text();
  return /^[a-zA-Z0-9_-]{1,150}$/.test(stationId) && !signal.aborted
    ? { id: offer.id, stationId, endpoint } : null;
}

export async function confirmSamsungGuestRadio(offer: GuestRadioRequest, signal: AbortSignal) {
  const response = await fetch(offer.endpoint + '/playing', {
    method: 'POST', credentials: 'omit', redirect: 'error', signal, cache: 'no-store',
  });
  return response.status === 204;
}

export function isSamsungCastReceiver() {
  return isTizen() && Boolean((window as any).tizen?.application && (window as any).webapis?.network);
}
