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
const children = require('node:child_process');
const original = children.spawn;
children.spawn = (cmd, args, options) => {
  if (cmd !== 'git' || options?.shell !== false || options.env?.GIT_ALLOW_PROTOCOL !== '')
    return deny('subprocess')();
  return original(cmd, args, options);
};
for (const name of ['exec', 'execFile', 'fork', 'spawnSync', 'execFileSync', 'execSync'])
  children[name] = deny(name);
const fsPromises = require('node:fs/promises');
const open = fsPromises.open;
fsPromises.open = (file, ...rest) => {
  if (typeof file === 'string' && /(?:^|[\\/])(?:\.env[^\\/]*|\.npmrc|\.aws|\.ssh)(?:$|[\\/])/i.test(file))
    return deny('sensitive-open')();
  return open(file, ...rest);
};
globalThis.fetch = deny('fetch');
syncBuiltinESMExports();
