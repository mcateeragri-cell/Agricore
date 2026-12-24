import { createHash, verify } from 'node:crypto';
const publicKey = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExpEw/zpf4ckduzxf+UsFVQ59TI0g
WijTw6G4Nr0IbnaL621YB9d+ro5RZQcmfqC1nWSwHSY9rX4Ss3xFeTVovA==
-----END PUBLIC KEY-----`;
export function parseManifest(raw: string, key = publicKey) {
 const m = /^(\d{1,10})\n(\d{1,10})\n([a-f0-9]{64})\n([a-f0-9]{16,144})$/.exec(raw);
 if (!m || m[0] !== raw || m[4].length % 2) throw Error('Invalid manifest');
 const release=Number(m[1]), size=Number(m[2]);
 if (String(release)!==m[1] || String(size)!==m[2] || release<=6 || release>4294967295 || size<1 || size>0x330000) throw Error('Invalid release');
 if (!verify('sha256',Buffer.from(`${m[1]}\n${m[2]}\n${m[3]}\n`),key,Buffer.from(m[4],'hex'))) throw Error('Invalid signature');
 return {release,size,sha256:m[3]};
}
export function matchesImage(image: Uint8Array, manifest: ReturnType<typeof parseManifest>) {
 return image.length===manifest.size && image[0]===0xe9 && createHash('sha256').update(image).digest('hex')===manifest.sha256;
}
