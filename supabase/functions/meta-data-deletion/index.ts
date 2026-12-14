// Callbacks obrigatórios da Meta (Instagram e Facebook), no mesmo endereço:
//   ?tipo=desautorizar  → a pessoa removeu o app: apagamos as conexões dela.
//   ?tipo=exclusao      → pedido de exclusão de dados: apagamos e devolvemos { url, confirmation_code }.
// A Meta envia POST com signed_request (HMAC-SHA256 com o segredo do app). Verificamos com o segredo
// do Instagram e/ou do Facebook, conforme estiver configurado.
// Deployed with verify_jwt = false: the caller is Meta, authenticated by the signed_request.
import { adminClient, json } from '../_shared/instagram.ts';

const STATUS_PAGE = Deno.env.get('DATA_DELETION_STATUS_URL') || 'https://spacesocial.com.br/exclusao-de-dados/';

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function verify(signedRequest: string): Promise<{ payload: Record<string, unknown>; platform: string } | null> {
  const [signature, payloadPart] = signedRequest.split('.', 2);
  if (!signature || !payloadPart) return null;
  const candidates: Array<[string, string]> = [
    ['instagram', Deno.env.get('INSTAGRAM_APP_SECRET') || ''],
    ['facebook', Deno.env.get('FACEBOOK_APP_SECRET') || ''],
  ];
  const expected = base64UrlToBytes(signature);
  for (const [platform, secret] of candidates) {
    if (!secret) continue;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (await crypto.subtle.verify('HMAC', key, expected, new TextEncoder().encode(payloadPart))) {
      const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart)));
      return { payload, platform };
    }
  }
  return null;
}

/** Apaga as conexões ligadas a esta pessoa na Meta (o token vai junto, em cascata). */
async function removeConnections(admin: ReturnType<typeof adminClient>, userId: string): Promise<number> {
  const instagram = await admin.from('instagram_accounts').delete()
    .or(`ig_user_id.eq.${userId},ig_app_user_id.eq.${userId}`).select('workspace_id');
  const facebook = await admin.from('facebook_pages').delete().eq('fb_user_id', userId).select('workspace_id');
  await admin.from('facebook_page_choices').delete().eq('fb_user_id', userId);
  return (instagram.data?.length || 0) + (facebook.data?.length || 0);
}

Deno.serve(async (req) => {
  // A Meta confere o endereço com GET ao salvar as configurações do app: responde 200 com as instruções.
  if (req.method === 'GET' || req.method === 'HEAD') {
    return json({ ok: true, instrucoes: STATUS_PAGE });
  }
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const type = new URL(req.url).searchParams.get('tipo') || 'exclusao';
  const form = await req.formData().catch(() => null);
  const signedRequest = String(form?.get('signed_request') || '');
  const verified = signedRequest ? await verify(signedRequest) : null;
  if (!verified) return json({ error: 'signed_request inválido.' }, 400);

  const userId = String(verified.payload.user_id || '');
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(userId)) return json({ error: 'Usuário inválido.' }, 400);
  const admin = adminClient();
  const removed = await removeConnections(admin, userId);

  if (type === 'desautorizar') return json({ ok: true });

  const code = crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
  await admin.from('meta_data_deletions').insert({
    confirmation_code: code,
    platform: verified.platform,
    external_user_id: userId,
    removed_workspaces: removed,
  });
  return json({ url: `${STATUS_PAGE}?codigo=${code}`, confirmation_code: code });
});
