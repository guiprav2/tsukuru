// Tokens are JWTs signed with ES256. Only this project has the private key. The editor has the public one (helpers/license-config.js), so it can check them offline.
let ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', hash: 'SHA-256' };
let encode = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url'), decode = s => JSON.parse(Buffer.from(s, 'base64url').toString());
export let ISSUER = 'tsukuru', AUDIENCE = 'tsukuru-editor';

export async function newKeys() {
  let pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  let { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { secret: encode({ kty, crv, x, y, d }), publicKey: { kty, crv, x, y } };
}

// secret is LICENSE_SIGNING_KEY, as newKeys gives it
export async function tokensWith(secret) {
  if (!secret) throw new Error('LICENSE_SIGNING_KEY has to be set');
  let { kty, crv, x, y, d } = decode(secret);
  let priv = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, ALG, false, ['sign']), pub = await crypto.subtle.importKey('jwk', { kty, crv, x, y }, ALG, false, ['verify']);
  return {
    publicKey: { kty, crv, x, y },
    async sign({ device, license, issued, expires }) {
      let body = `${encode({ alg: 'ES256', typ: 'JWT' })}.${encode({ iss: ISSUER, aud: AUDIENCE, sub: device, lic: license, iat: issued, exp: expires, jti: crypto.randomUUID() })}`;
      return `${body}.${Buffer.from(await crypto.subtle.sign(SIGN, priv, Buffer.from(body))).toString('base64url')}`;
    },
    // What it says, or null if it isn't one of ours. Whether it has expired is for the caller to see
    async read(token) {
      try {
        let [head, claims, signature, ...more] = token.split('.');
        if (more.length || decode(head).alg !== 'ES256') return null;
        if (!(await crypto.subtle.verify(SIGN, pub, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${claims}`)))) return null;
        let c = decode(claims);
        return c.iss === ISSUER && c.aud === AUDIENCE ? c : null;
      } catch { return null; }
    },
  };
}
