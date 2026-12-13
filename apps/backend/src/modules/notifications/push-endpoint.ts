import { lookup } from 'node:dns';
import { Agent } from 'node:https';
import { BlockList, isIP } from 'node:net';

const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
];

export function parsePushEndpoint(value: string, additionalHosts: string[]): URL | null {
  const url = URL.parse(value);
  if (
    !url || url.protocol !== 'https:' || url.port || url.username || url.password
    || url.hash || isIP(url.hostname) || url.hostname.startsWith('[')
  ) {
    return null;
  }

  return PUSH_HOSTS.includes(url.hostname) || additionalHosts.includes(url.hostname)
    ? url
    : null;
}

const nonPublicAddresses = new BlockList();
const nonPublicIpv4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
  ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
];
for (const [address, prefix] of nonPublicIpv4) {
  nonPublicAddresses.addSubnet(address, prefix, 'ipv4');
}

const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');
const specialIpv6: [string, number][] = [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
];
for (const [address, prefix] of specialIpv6) {
  nonPublicAddresses.addSubnet(address, prefix, 'ipv6');
}

// Validate the actual addresses supplied to the connection, without a second DNS lookup.
export const pushAgent = new Agent({
  lookup(hostname, options, callback) {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, '');
        return;
      }

      const publicAddresses = addresses.filter(({ address, family }) => {
        if (family === 4) return !nonPublicAddresses.check(address, 'ipv4');
        return family === 6
          && globalIpv6.check(address, 'ipv6')
          && !nonPublicAddresses.check(address, 'ipv6');
      });
      const first = publicAddresses[0];
      if (!first) {
        callback(new Error('Push endpoint did not resolve to a public IP address'), '');
        return;
      }

      if (options.all) callback(null, publicAddresses);
      else callback(null, first.address, first.family);
    });
  },
});
