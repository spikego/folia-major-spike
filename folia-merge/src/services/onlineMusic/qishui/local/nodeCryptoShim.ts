// src/services/onlineMusic/qishui/local/nodeCryptoShim.ts
//
// `qishui-music-api` 是给 Node 写的，签名那一段 require('node:crypto')：P-256 生成一对密钥、
// 把公钥导成 SPKI、把私钥导成 PKCS#8，再对请求内容做 SHA-256/ECDSA 签名。
//
// WebView 里没有 node:crypto，但这两件事都能用纯 JS 同步做完（@noble/curves + @noble/hashes），
// 所以 Vite 把 `node:crypto` 指到这里，包的代码一行不改。要求同步是硬性的：包在构造 CSR 时
// 直接调 `generateKeyPairSync()` 和 `sign()`，异步的 WebCrypto 顶不上。
//
// 只实现包里真正用到的那几个入口，参数也按包里的写法收窄。

import { p256 } from '@noble/curves/nist.js';
import { Buffer } from 'buffer';
import CryptoES from '../../../../nativeBridge/vendor/crypto-es.mjs';

type DerValue = Buffer;

const derLength = (length: number): Buffer => (
    length < 128 ? Buffer.from([length])
        : length < 256 ? Buffer.from([0x81, length])
            : Buffer.from([0x82, length >> 8, length & 0xff])
);

const der = (tag: number, ...values: DerValue[]): Buffer => {
    const value = Buffer.concat(values);
    return Buffer.concat([Buffer.from([tag]), derLength(value.length), value]);
};

const OID_EC_PUBLIC_KEY = Buffer.from('2a8648ce3d0201', 'hex');
const OID_PRIME256V1 = Buffer.from('2a8648ce3d030107', 'hex');
const oid = (bytes: Buffer): Buffer => der(0x06, bytes);

/** DER 里的 INTEGER：去掉前导 0，最高位为 1 时补一个 0，避免被读成负数。 */
const derInteger = (value: Uint8Array): Buffer => {
    let start = 0;
    while (start < value.length - 1 && value[start] === 0) start += 1;
    let bytes = value.subarray(start);
    if (bytes[0] & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
    return der(0x02, bytes);
};

/** noble 给的是 r||s 紧凑格式，PKCS#10 / TLS 要的是 SEQUENCE { r, s }。 */
const compactToDerSignature = (signature: Uint8Array): Buffer => der(
    0x30,
    derInteger(signature.subarray(0, 32)),
    derInteger(signature.subarray(32, 64)),
);

type Reader = { tag: number; value: Buffer; end: number };

const readTlv = (data: Buffer, offset: number): Reader => {
    const tag = data[offset];
    let cursor = offset + 1;
    let length = data[cursor];
    cursor += 1;
    if (length & 0x80) {
        const count = length & 0x7f;
        length = 0;
        for (let index = 0; index < count; index += 1) length = (length << 8) | data[cursor + index];
        cursor += count;
    }
    return { tag, value: data.subarray(cursor, cursor + length), end: cursor + length };
};

const readChildren = (value: Buffer): Reader[] => {
    const children: Reader[] = [];
    for (let offset = 0; offset < value.length;) {
        const child = readTlv(value, offset);
        children.push(child);
        offset = child.end;
    }
    return children;
};

const spkiFor = (publicKey: Uint8Array): Buffer => der(
    0x30,
    der(0x30, oid(OID_EC_PUBLIC_KEY), oid(OID_PRIME256V1)),
    der(0x03, Buffer.from([0]), publicKey),
);

const pkcs8For = (secretKey: Uint8Array, publicKey: Uint8Array): Buffer => der(
    0x30,
    der(0x02, Buffer.from([0])),
    der(0x30, oid(OID_EC_PUBLIC_KEY), oid(OID_PRIME256V1)),
    der(0x04, der(
        0x30,
        der(0x02, Buffer.from([1])),
        der(0x04, secretKey),
        der(0xa0, oid(OID_PRIME256V1)),
        der(0xa1, der(0x03, Buffer.from([0]), publicKey)),
    )),
);

const pem = (label: string, body: Buffer): string => {
    const base64 = body.toString('base64').match(/.{1,64}/g)?.join('\n') ?? '';
    return `-----BEGIN ${label}-----\n${base64}\n-----END ${label}-----\n`;
};

const pemBody = (value: string): Buffer => Buffer.from(
    value.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s+/g, ''),
    'base64',
);

export class ShimPrivateKey {
    readonly asymmetricKeyType = 'ec';
    readonly asymmetricKeyDetails = { namedCurve: 'prime256v1' };

    constructor(private readonly secretKey: Uint8Array) {}

    export(options: { type: 'pkcs8'; format: 'pem' }): string {
        if (options.type !== 'pkcs8' || options.format !== 'pem') throw new Error('unsupported key export');
        const publicKey = p256.getPublicKey(this.secretKey, false);
        return pem('PRIVATE KEY', pkcs8For(this.secretKey, publicKey));
    }

    sign(data: Uint8Array): Buffer {
        // noble 的 sign() 自己会做 SHA-256（传摘要进去会变成「哈希的哈希」，
        // 和 Node 的 sign('sha256', …) 对不上），所以这里直接给它原文。
        return compactToDerSignature(p256.sign(data, this.secretKey));
    }
}

export class ShimPublicKey {
    constructor(private readonly publicKey: Uint8Array) {}

    export(options: { type: 'spki'; format: 'der' }): Buffer {
        if (options.type !== 'spki' || options.format !== 'der') throw new Error('unsupported key export');
        return spkiFor(this.publicKey);
    }
}

export function generateKeyPairSync(type: string, options: { namedCurve?: string }) {
    if (type !== 'ec' || options?.namedCurve !== 'prime256v1') throw new Error('unsupported key algorithm');
    const secretKey = p256.utils.randomSecretKey();
    return {
        privateKey: new ShimPrivateKey(secretKey),
        publicKey: new ShimPublicKey(p256.getPublicKey(secretKey, false)),
    };
}

export function createPrivateKey(value: string | Buffer): ShimPrivateKey {
    const derBytes = typeof value === 'string' ? pemBody(value) : value;
    // PKCS#8: SEQ { INTEGER 0, SEQUENCE(alg), OCTET STRING(ECPrivateKey) }
    const top = readTlv(derBytes, 0);
    if (top.tag !== 0x30) throw new Error('invalid guard key');
    const outer = readChildren(top.value);
    const ecPrivateKey = outer.find(child => child.tag === 0x04);
    if (!ecPrivateKey) throw new Error('invalid guard key');
    const inner = readChildren(readTlv(ecPrivateKey.value, 0).value);
    const secret = inner.find(child => child.tag === 0x04);
    if (!secret || secret.value.length !== 32) throw new Error('invalid guard key');
    return new ShimPrivateKey(new Uint8Array(secret.value));
}

export function sign(algorithm: string, data: Uint8Array, key: ShimPrivateKey): Buffer {
    if (algorithm !== 'sha256' || !(key instanceof ShimPrivateKey)) throw new Error('unsupported signature');
    return key.sign(data);
}

export function randomBytes(size: number): Buffer {
    const bytes = Buffer.alloc(size);
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
}

export function createHash(algorithm: string) {
    if (algorithm !== 'md5') throw new Error('unsupported hash');
    let pending = '';
    return {
        update(value: string | Buffer) {
            pending += typeof value === 'string' ? value : value.toString('utf8');
            return this;
        },
        digest(encoding: 'hex') {
            const hex = CryptoES.MD5(pending).toString();
            return encoding === 'hex' ? hex : Buffer.from(hex, 'hex');
        },
    };
}

export default { generateKeyPairSync, createPrivateKey, sign, randomBytes, createHash };
