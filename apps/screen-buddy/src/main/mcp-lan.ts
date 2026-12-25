import { execFile } from 'node:child_process'
import { createPrivateKey, generateKeyPair, randomBytes, X509Certificate } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { BlockList } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { warn } from '../shared/warn'

const privateV4 = new BlockList()
privateV4.addSubnet('10.0.0.0', 8)
privateV4.addSubnet('172.16.0.0', 12)
privateV4.addSubnet('192.168.0.0', 16)

export function lanAddresses() {
  return Object.values(networkInterfaces()).flatMap(entries => entries ?? [])
    .filter(entry => !entry.internal && entry.family === 'IPv4' && privateV4.check(entry.address) && entry.cidr)
}

export function subnetFor(address: string) {
  const entry = lanAddresses().find(item => item.address === address)
  if (!entry?.cidr) return undefined
  const subnet = new BlockList()
  subnet.addSubnet(address, Number(entry.cidr.split('/')[1]))
  return (peer: string) => privateV4.check(peer) && subnet.check(peer)
}

/** A certificate for one session of MCP, with its own key. */
export const sessionCertificate = (address: string) => certificateFor(address, 7)

/** A self-signed certificate for `address`, from `key` (PEM) or a new one. */
// macOS ships LibreSSL. It reads the key from a file, so the file has the key encrypted with a passphrase that is only in
// memory: a crash can leave the file behind, but never a key someone could use.
export async function certificateFor(address: string, days: number, key?: string) {
  const privateKey = key === undefined ? (await promisify(generateKeyPair)('rsa', { modulusLength: 2048 })).privateKey : createPrivateKey(key)
  const passphrase = randomBytes(32).toString('hex')
  const dir = await mkdtemp(join(tmpdir(), 'screen-buddy-'))
  const keyFile = join(dir, 'key.pem')
  const config = join(dir, 'request.cnf')
  try {
    await writeFile(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), { mode: 0o600 })
    await writeFile(config, `[req]
prompt = no
distinguished_name = subject
x509_extensions = server
[subject]
CN = Screen Buddy
[server]
subjectAltName = IP:${address}
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
`)
    const { stdout: cert } = await promisify(execFile)('/usr/bin/openssl', [
      'req', '-x509', '-sha256', '-days', String(days), '-config', config, '-new', '-key', keyFile, '-passin', 'env:KEY_PASSPHRASE',
    ], { timeout: 15000, env: { ...process.env, KEY_PASSPHRASE: passphrase } })
    const fingerprint = new X509Certificate(cert).fingerprint256
    return { cert, key: key ?? privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), fingerprint }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch((error: unknown) => warn('mcp-cleanup', error))
  }
}
