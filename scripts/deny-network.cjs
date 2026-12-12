// Loaded by the installed-package smoke harness only. Log the API, never its arguments.
const { appendFileSync } = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const dns = require('node:dns');
const net = require('node:net');
const dgram = require('node:dgram');
function deny(api) {
  return () => {
    appendFileSync(process.env.NGL_NETWORK_LOG, api + '\n');
    throw new Error('Network access during installed smoke: ' + api);
  };
}
net.Socket.prototype.connect = deny('connect');
net.Server.prototype.listen = deny('listen');
for (const name of ['connect', 'send', 'bind']) dgram.Socket.prototype[name] = deny('udp.' + name);
for (const api of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
  for (const name of Object.getOwnPropertyNames(api))
    if (/^(lookup|resolve|reverse)/.test(name)) api[name] = deny('dns.' + name);
}
globalThis.fetch = deny('fetch');
syncBuiltinESMExports();
