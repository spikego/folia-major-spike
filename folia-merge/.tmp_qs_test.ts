import { createPrivateKey, generateKeyPairSync, sign } from '/workspace/folia_extract/folia-src/src/services/onlineMusic/qishui/local/nodeCryptoShim.ts';
import nodeCrypto from 'node:crypto';
import { p256 } from '@noble/curves/nist.js';
import { sha256 } from '@noble/hashes/sha2.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const spki = publicKey.export({ type: 'spki', format: 'der' });
const data = Buffer.from('hello qishui');

const nodePrivate = nodeCrypto.createPrivateKey(pem);
const nodePublic = nodeCrypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
console.log('node pub matches pem pub?', nodePublic.export({ type: 'spki', format: 'der' }).equals(spki));

const nodeSig = nodeCrypto.sign('sha256', data, nodePrivate);
console.log('node sig verifies with our spki:', nodeCrypto.verify('sha256', data, nodePublic, nodeSig));

const ourSig = sign('sha256', data, createPrivateKey(pem));
console.log('our sig verifies in node:', nodeCrypto.verify('sha256', data, nodePublic, ourSig));
console.log('our DER:', ourSig.toString('hex'));
console.log('node DER first 10:', nodeSig.subarray(0, 10).toString('hex'));

// 用 noble 直接验我们的签名
const pubRaw = nodePublic.export({ type: 'spki', format: 'der' }).subarray(-65);
const compact = ourSig;
console.log('noble verifies DER?', p256.verify(ourSig, sha256(data), pubRaw));
