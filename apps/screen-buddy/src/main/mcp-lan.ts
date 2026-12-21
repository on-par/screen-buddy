import { execFile } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

// macOS ships LibreSSL. Use a private temporary directory and expose only the public certificate.
export async function sessionCertificate(address: string) {
  const dir = await mkdtemp(join(tmpdir(), 'screen-buddy-'))
  const keyFile = join(dir, 'key.pem')
  const config = join(dir, 'request.cnf')
  try {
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
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '7',
      '-config', config, '-keyout', keyFile,
    ], { timeout: 15000 })
    const fingerprint = new X509Certificate(cert).fingerprint256
    return { cert, key: await readFile(keyFile), fingerprint }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch((error: unknown) => warn('mcp-cleanup', error))
  }
}
