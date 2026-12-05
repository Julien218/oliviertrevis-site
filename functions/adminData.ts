import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// API d'administration d'oliviertrevis.be.
// Avant ce correctif, n'importe qui pouvait lire, modifier ou supprimer toutes les
// données (candidatures, messages…) sans être connecté. Désormais :
//   - POST ?action=login {email, password} vérifie le compte CÔTÉ SERVEUR et renvoie
//     un jeton de session signé (8 h) ;
//   - toutes les autres requêtes exigent ce jeton (en-tête Authorization: Bearer …) ;
//   - les sections réservées au super admin sont vérifiées ici, pas dans le navigateur ;
//   - un admin ne peut modifier que les champs prévus (lu / repondu / statut).
//
// Variables d'environnement à définir dans Base44 (Secrets) :
//   ADMIN_ACCOUNTS        JSON : [{"email":"…","password_sha256":"<hex>","role":"superadmin","nom":"…"}, …]
//                         (hash : printf '%s' 'MotDePasse' | sha256sum)
//   ADMIN_SESSION_SECRET  longue chaîne aléatoire (ex. openssl rand -hex 32)
//   ADMIN_ALLOWED_ORIGIN  ex. https://oliviertrevis.be (facultatif)

const SESSION_MS = 8 * 60 * 60 * 1000;
const SUPERADMIN_ONLY = ['Actualite', 'Video', 'Asbl', 'Partenaire', 'Laureat', 'Evenement'];
const ADMIN_EDITABLE: Record<string, string[]> = {
  MessageContact: ['lu', 'repondu'],
  Candidature: ['statut'],
};

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
// Base64url sur des octets UTF-8 (btoa seul plante sur « œ » ou un emoji dans un nom).
const b64url = (s: string) => {
  let bin = '';
  for (const byte of enc.encode(s)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
};

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256(text: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

async function signSession(secret: string, session: Record<string, unknown>) {
  const payload = b64url(JSON.stringify(session));
  return `${payload}.${await hmac(secret, payload)}`;
}

async function readSession(secret: string, token: string | null) {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sig, await hmac(secret, payload))) return null;
  try {
    const session = JSON.parse(unb64url(payload));
    return typeof session.exp === 'number' && session.exp > Date.now() ? session : null;
  } catch {
    return null;
  }
}

// Limite simple contre les essais de mots de passe en rafale (par instance).
const attempts = new Map<string, { count: number; until: number }>();
function tooManyAttempts(key: string) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.until < now) { attempts.set(key, { count: 1, until: now + 15 * 60 * 1000 }); return false; }
  entry.count += 1;
  return entry.count > 5;
}

Deno.serve(async (req) => {
  const allowedOrigin = Deno.env.get('ADMIN_ALLOWED_ORIGIN') || 'https://oliviertrevis.be';
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  const secret = Deno.env.get('ADMIN_SESSION_SECRET');
  let accounts: Array<{ email: string; password_sha256: string; role: string; nom: string }> = [];
  try { accounts = JSON.parse(Deno.env.get('ADMIN_ACCOUNTS') || '[]'); } catch { accounts = []; }
  if (!secret || secret.length < 32 || !accounts.length) {
    return json({ error: 'Administration non configurée' }, 503);
  }

  const url = new URL(req.url);

  // ── Connexion ────────────────────────────────────────────────
  if (url.searchParams.get('action') === 'login' && req.method === 'POST') {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'inconnu';
    if (tooManyAttempts(ip)) return json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' }, 429);
    const { email = '', password = '' } = await req.json().catch(() => ({}));
    const hash = await sha256(String(password));
    const account = accounts.find(a =>
      a.email.toLowerCase() === String(email).trim().toLowerCase() && safeEqual(a.password_sha256.toLowerCase(), hash));
    if (!account) return json({ error: 'Email ou mot de passe incorrect.' }, 401);
    const session = { email: account.email, role: account.role, nom: account.nom, exp: Date.now() + SESSION_MS };
    return json({ token: await signSession(secret, session), user: session });
  }

  // ── Toutes les autres actions exigent une session valide ─────
  const auth = req.headers.get('Authorization') || '';
  const session = await readSession(secret, auth.startsWith('Bearer ') ? auth.slice(7) : null);
  if (!session) return json({ error: 'Non autorisé' }, 401);

  const entity = url.searchParams.get('entity');
  const id = url.searchParams.get('id');
  const base44 = createClientFromRequest(req);

  const entityMap: Record<string, any> = {
    MascotteReponse: base44.asServiceRole.entities.MascotteReponse,
    MessageContact:  base44.asServiceRole.entities.MessageContact,
    Candidature:     base44.asServiceRole.entities.Candidature,
    Actualite:       base44.asServiceRole.entities.Actualite,
    Video:           base44.asServiceRole.entities.Video,
    Asbl:            base44.asServiceRole.entities.Asbl,
    Partenaire:      base44.asServiceRole.entities.Partenaire,
    Laureat:         base44.asServiceRole.entities.Laureat,
    Evenement:       base44.asServiceRole.entities.Evenement,
  };

  if (!entity || !entityMap[entity]) return json({ error: 'Entity not found' }, 400);
  const isSuper = session.role === 'superadmin';
  if (SUPERADMIN_ONLY.includes(entity) && !isSuper) return json({ error: 'Accès réservé au super admin' }, 403);

  const db = entityMap[entity];

  try {
    if (req.method === 'DELETE' && id) {
      await db.delete(id);
      return json({ success: true });
    }

    if (req.method === 'POST' && id) {
      const body = await req.json().catch(() => ({}));
      let data = body;
      if (!isSuper) {
        const allowed = ADMIN_EDITABLE[entity] || [];
        data = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)));
        if (!Object.keys(data).length) return json({ error: 'Modification non autorisée' }, 403);
      }
      return json(await db.update(id, data));
    }

    if (req.method === 'GET') return json(await db.list());
    return json({ error: 'Méthode non autorisée' }, 405);
  } catch (e) {
    console.error('[adminData]', e);
    return json({ error: 'Erreur serveur' }, 500);
  }
});
