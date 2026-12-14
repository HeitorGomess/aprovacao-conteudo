import { createClient, type RealtimeChannel, type User } from '@supabase/supabase-js';
import { getContentImages, type Content, type ReviewDecision } from './types';
import { optimizeAvatarImage } from './optimizeAvatarImage';

export type EditorRole = 'programador' | 'revisor';
export type AccountRole = EditorRole | 'sem_acesso' | 'administrador';
export type WorkspaceRole = EditorRole | 'administrador';

export interface PanelAccount {
  userId: string;
  email: string;
  role: AccountRole;
  isAdmin: boolean;
  avatarUrl?: string;
}

export interface EditorAccess {
  role: WorkspaceRole | null;
  isAdmin: boolean;
  isOwner: boolean;
  workspaceId: string;
  workspaceName: string;
  avatarUrl: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  isOwner: boolean;
  isPersonal: boolean;
  archivedAt: string | null;
  avatarUrl?: string;
}

export interface WorkspaceAvatarUpdate {
  avatarUrl: string;
  warning?: string;
}

export interface WorkspaceMember {
  userId: string;
  email: string;
  role: WorkspaceRole;
  isOwner: boolean;
  avatarUrl?: string;
}

export const supabase = createClient(
  'https://rinsachmljzzzvcgqowi.supabase.co',
  'sb_publishable_uRKFyCDMc0n3WIkSrrkNxg_YR1wp5GA',
);

function getWorkspaceAvatarUrl(path: string | null | undefined): string {
  if (!path) return '';
  const { data } = supabase.storage.from('workspace-avatars').getPublicUrl(path);
  return data.publicUrl;
}

interface ContentMonthRow {
  id: string;
  data: Omit<Content, 'id'>;
}

function monthDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

export async function fetchContents(workspaceId: string, month: Date): Promise<Content[]> {
  const monthStart = monthDateKey(month);
  const nextMonthStart = monthDateKey(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  const { data, error } = await supabase
    .from('posts')
    .select('id,data')
    .eq('workspace_id', workspaceId)
    .gte('data->>date', monthStart)
    .lt('data->>date', nextMonthStart)
    .order('id');

  if (error) throw error;
  const contents = ((data ?? []) as ContentMonthRow[]).map((row) => ({
    ...row.data,
    id: row.id,
  }));
  // Sign every stored image of the month in one request, so the cards don't each ask for their own link.
  await resolveImageUrls(contents.flatMap((content) => getContentImages(content))).catch(() => undefined);
  return contents;
}

/** Every approved content from `fromDate` on (any month), in date order: the list of Agendar posts. */
export async function fetchApprovedContents(workspaceId: string, fromDate: string): Promise<Content[]> {
  const { data, error } = await supabase
    .from('posts')
    .select('id,data')
    .eq('workspace_id', workspaceId)
    .eq('data->>status', 'aprovado')
    .gte('data->>date', fromDate)
    .order('data->>date');

  if (error) throw error;
  const contents = ((data ?? []) as ContentMonthRow[]).map((row) => ({ ...row.data, id: row.id }));
  await resolveImageUrls(contents.flatMap((content) => getContentImages(content))).catch(() => undefined);
  return contents;
}

// ---------------------------------------------------------------------------
// Content images
//
// Images live in the private "post-images" bucket, under "<workspace id>/<random>.<ext>".
// The posts table only keeps those paths, so loading a month no longer downloads every
// image inside the JSON. Images are shown through short-lived signed links, and the
// bucket's policies only let members of the workspace read them.
// Older contents still carry inline "data:" images: they keep working and are moved
// to the bucket in the background by migrateLegacyImages.
// ---------------------------------------------------------------------------

const POST_IMAGES_BUCKET = 'post-images';
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const SIGNED_URL_RENEW_MARGIN_MS = 5 * 60 * 1000;
const STORED_IMAGE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9-]+\.(jpg|png|webp|gif)$/;
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
// Turns false when the bucket does not exist yet (SQL not run), so saving keeps the old inline behaviour.
let postImagesBucketAvailable = true;

export function isStoredImagePath(value: string): boolean {
  return STORED_IMAGE_PATH.test(value);
}

function isInlineImage(value: string): boolean {
  return value.startsWith('data:image/');
}

/** Returns a displayable URL right away when possible: inline images, or stored images already signed. */
export function peekImageUrl(source: string): string {
  if (isInlineImage(source)) return source;
  if (!isStoredImagePath(source)) return '';
  const cached = signedUrlCache.get(source);
  return cached && cached.expiresAt - Date.now() > SIGNED_URL_RENEW_MARGIN_MS ? cached.url : '';
}

/** Resolves image sources to displayable URLs, signing the stored ones that are not cached yet in one request. */
export async function resolveImageUrls(sources: string[]): Promise<string[]> {
  const missing = [...new Set(sources.filter((source) => isStoredImagePath(source) && !peekImageUrl(source)))];
  if (missing.length > 0) {
    const { data, error } = await supabase.storage
      .from(POST_IMAGES_BUCKET)
      .createSignedUrls(missing, SIGNED_URL_TTL_SECONDS);
    if (error) throw error;
    const expiresAt = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
    for (const item of data ?? []) {
      if (item.path && item.signedUrl && !item.error) {
        signedUrlCache.set(item.path, { url: item.signedUrl, expiresAt });
      }
    }
  }
  return sources.map(peekImageUrl);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(dataUrl);
  if (!match) throw new Error('Imagem inválida.');
  const [, type, isBase64, payload] = match;
  const binary = isBase64 ? atob(payload) : decodeURIComponent(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

const INSTAGRAM_MIN_RATIO = 4 / 5;
const INSTAGRAM_MAX_RATIO = 1.91;
const INSTAGRAM_MAX_WIDTH = 1440;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Não foi possível abrir uma das imagens do conteúdo.'));
    image.src = url;
  });
}

/** Draws the image as a JPEG inside the proportions Instagram accepts (4:5 to 1.91:1), cropping the center when needed. */
async function toInstagramJpeg(url: string): Promise<Blob> {
  const image = await loadImage(url);
  let sourceWidth = image.naturalWidth;
  let sourceHeight = image.naturalHeight;
  if (!sourceWidth || !sourceHeight) throw new Error('Uma das imagens do conteúdo está vazia.');
  const ratio = sourceWidth / sourceHeight;
  if (ratio < INSTAGRAM_MIN_RATIO) sourceHeight = Math.round(sourceWidth / INSTAGRAM_MIN_RATIO);
  if (ratio > INSTAGRAM_MAX_RATIO) sourceWidth = Math.round(sourceHeight * INSTAGRAM_MAX_RATIO);
  const scale = Math.min(1, INSTAGRAM_MAX_WIDTH / sourceWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sourceWidth * scale);
  canvas.height = Math.round(sourceHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('O navegador não conseguiu preparar a imagem.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const offsetX = (image.naturalWidth - sourceWidth) / 2;
  const offsetY = (image.naturalHeight - sourceHeight) / 2;
  context.drawImage(image, offsetX, offsetY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('O navegador não conseguiu preparar a imagem.'))), 'image/jpeg', 0.92);
  });
}

/**
 * Prepares a content's images for Instagram: JPEG copies (the only format it accepts) in the bucket,
 * which the server signs for Instagram to download and deletes after publishing.
 */
export async function prepareInstagramImages(workspaceId: string, content: Content): Promise<string[]> {
  const sources = getContentImages(content).slice(0, 10);
  if (!sources.length) throw new Error('Adicione uma imagem ao conteúdo antes de publicar.');
  const urls = await resolveImageUrls(sources);
  const paths: string[] = [];
  try {
    for (const [index, source] of sources.entries()) {
      const url = urls[index] || (/^https?:\/\//.test(source) ? source : '');
      if (!url) throw new Error('Não foi possível abrir uma das imagens do conteúdo.');
      const blob = await toInstagramJpeg(url);
      const path = `${workspaceId}/${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage.from(POST_IMAGES_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw new Error(`Não foi possível enviar as imagens: ${error.message}`);
      paths.push(path);
    }
  } catch (reason) {
    if (paths.length) await supabase.storage.from(POST_IMAGES_BUCKET).remove(paths).catch(() => undefined);
    throw reason;
  }
  return paths;
}

/** Bucket not created yet, or its policies not installed: keep saving images inline, as before. */
function isStorageUnavailableError(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? '');
  return /bucket not found|row-level security/i.test(message);
}

async function removeStoredImages(paths: string[]): Promise<void> {
  const stored = paths.filter(isStoredImagePath);
  if (stored.length === 0) return;
  await supabase.storage.from(POST_IMAGES_BUCKET).remove(stored);
  stored.forEach((path) => signedUrlCache.delete(path));
}

/** Uploads the inline images of a content to the bucket and returns the content pointing at the stored paths. */
async function uploadInlineImages(
  workspaceId: string,
  content: Content,
): Promise<{ content: Content; uploaded: string[] }> {
  const images = getContentImages(content);
  if (!postImagesBucketAvailable || !images.some(isInlineImage)) return { content, uploaded: [] };

  const uploaded: string[] = [];
  const persisted: string[] = [];
  try {
    for (const image of images) {
      if (!isInlineImage(image)) {
        persisted.push(image);
        continue;
      }
      const blob = dataUrlToBlob(image);
      const extension = IMAGE_EXTENSIONS[blob.type];
      if (!extension) {
        persisted.push(image);
        continue;
      }
      const path = `${workspaceId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from(POST_IMAGES_BUCKET).upload(path, blob, {
        cacheControl: '31536000',
        contentType: blob.type,
        upsert: false,
      });
      if (error) throw error;
      uploaded.push(path);
      persisted.push(path);
    }
  } catch (reason) {
    await removeStoredImages(uploaded).catch(() => undefined);
    if (isStorageUnavailableError(reason)) {
      console.warn('Imagens salvas no próprio conteúdo: o bucket post-images não está disponível.', reason);
      postImagesBucketAvailable = false;
      return { content, uploaded: [] };
    }
    throw new Error(`Não foi possível enviar as imagens: ${reason instanceof Error ? reason.message : 'erro desconhecido'}`);
  }

  return {
    content: { ...content, coverData: persisted[0] || '', additionalImages: persisted.slice(1) },
    uploaded,
  };
}

/**
 * Moves the inline images of already loaded contents to the bucket, one content at a time.
 * The update only applies if the content was not changed meanwhile (same updatedAt),
 * so it never overwrites someone else's edit.
 */
export async function migrateLegacyImages(
  workspaceId: string,
  contents: Content[],
  isActive: () => boolean,
): Promise<void> {
  for (const content of contents) {
    if (!isActive() || !postImagesBucketAvailable) return;
    if (!getContentImages(content).some(isInlineImage)) continue;

    let uploaded: string[] = [];
    try {
      const result = await uploadInlineImages(workspaceId, content);
      uploaded = result.uploaded;
      if (uploaded.length === 0) continue;
      const { id, ...data } = result.content;
      const { data: rows, error } = await supabase
        .from('posts')
        .update({ data })
        .eq('id', id)
        .eq('workspace_id', workspaceId)
        .eq('data->>updatedAt', content.updatedAt)
        .select('id');
      if (error || !rows || rows.length === 0) await removeStoredImages(uploaded);
    } catch {
      await removeStoredImages(uploaded).catch(() => undefined);
      return;
    }
  }
}

export async function listUserWorkspaces(): Promise<WorkspaceSummary[]> {
  const { data, error } = await supabase.rpc('list_user_workspaces');
  if (error) throw error;
  const workspaces: WorkspaceSummary[] = (data || []).map((item: {
    workspace_id: string;
    workspace_name: string;
    workspace_slug: string;
    role: WorkspaceRole;
    is_owner: boolean;
    is_personal: boolean;
    archived_at: string | null;
    avatar_path: string | null;
  }) => ({
    id: item.workspace_id,
    name: item.workspace_name,
    slug: item.workspace_slug,
    role: item.role,
    isOwner: item.is_owner,
    isPersonal: item.is_personal === true,
    archivedAt: item.archived_at,
    avatarUrl: getWorkspaceAvatarUrl(item.avatar_path),
  }));
  return workspaces.filter((workspace) => !workspace.isPersonal || workspace.isOwner);
}

export async function ensurePersonalWorkspace(): Promise<boolean> {
  const { error } = await supabase.rpc('ensure_my_personal_workspace');
  if (!error) return true;
  if (error.code === 'PGRST202' || error.message.includes('Could not find the function')) return false;
  throw error;
}

export async function deleteMyAccount(): Promise<void> {
  const { data, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!data.user) throw new Error('Sua sessão expirou. Entre novamente antes de excluir a conta.');

  const { error: deletionError } = await supabase.rpc('delete_my_account');
  if (deletionError) {
    if (deletionError.code === 'PGRST202' || deletionError.message.includes('Could not find the function')) {
      throw new Error('A exclusão de contas ainda não está configurada neste Supabase. Execute o arquivo completo SUPABASE_SETUP.sql no SQL Editor.');
    }
    throw deletionError;
  }

  const avatarUrl = data.user.user_metadata?.avatar_url;
  let avatarCleanupError = '';
  if (typeof avatarUrl === 'string' && avatarUrl.includes('/profile-avatars/')) {
    const { error: avatarError } = await supabase.storage
      .from('profile-avatars')
      .remove([`${data.user.id}/avatar`]);
    if (avatarError) avatarCleanupError = avatarError.message;
  }

  const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
  if (signOutError) throw new Error(`Sua conta foi excluída, mas não foi possível limpar esta sessão: ${signOutError.message}`);
  if (avatarCleanupError) {
    throw new Error(`Sua conta foi excluída e a sessão encerrada, mas não foi possível remover a foto de perfil: ${avatarCleanupError}`);
  }
}

export async function createWorkspace(name: string): Promise<WorkspaceSummary> {
  const { data, error } = await supabase.rpc('create_workspace', {
    p_name: name.trim(),
  });
  if (error) throw error;
  const workspace = Array.isArray(data) ? data[0] : data;
  if (!workspace?.workspace_id) throw new Error('O Supabase não retornou a empresa criada.');
  return {
    id: workspace.workspace_id,
    name: workspace.workspace_name,
    slug: workspace.workspace_slug,
    role: 'administrador',
    isOwner: true,
    isPersonal: false,
    archivedAt: null,
  };
}

export async function renameWorkspace(workspaceId: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('rename_workspace', {
    p_workspace_id: workspaceId,
    p_name: name.trim(),
  });
  if (error) throw error;
}

export async function saveWorkspaceAvatar(
  workspaceId: string,
  avatarFile: File | null,
): Promise<WorkspaceAvatarUpdate> {
  let avatarPath: string | null = null;
  if (avatarFile) {
    const optimizedFile = await optimizeAvatarImage(avatarFile);
    const extensionByType: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',
    };
    const extension = extensionByType[optimizedFile.type];
    if (!extension) throw new Error('Escolha uma imagem JPG, PNG, GIF ou WebP.');

    avatarPath = `${workspaceId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('workspace-avatars')
      .upload(avatarPath, optimizedFile, {
        cacheControl: '31536000',
        contentType: optimizedFile.type,
        upsert: false,
      });
    if (uploadError) {
      if (uploadError.message.includes('row-level security policy')) {
        throw new Error('O Supabase bloqueou o envio por uma regra de segurança desatualizada. Execute novamente o arquivo completo SUPABASE_SETUP.sql no SQL Editor.');
      }
      throw new Error(`Não foi possível enviar a foto da empresa: ${uploadError.message}`);
    }
  }

  const { data: previousAvatarPath, error: updateError } = await supabase.rpc('set_workspace_avatar', {
    p_workspace_id: workspaceId,
    p_avatar_path: avatarPath,
  });
  if (updateError) {
    if (avatarPath) {
      const { error: cleanupError } = await supabase.storage.from('workspace-avatars').remove([avatarPath]);
      if (cleanupError) {
        throw new Error(`Não foi possível salvar a foto da empresa: ${updateError.message}. Também não foi possível limpar o arquivo enviado: ${cleanupError.message}`);
      }
    }
    if (updateError.code === 'PGRST202' || updateError.message.includes('Could not find the function')) {
      throw new Error('A configuração das fotos de empresa ainda não está disponível. Execute novamente o arquivo completo SUPABASE_SETUP.sql no SQL Editor do Supabase.');
    }
    throw new Error(`Não foi possível salvar a foto da empresa: ${updateError.message}`);
  }

  let warning: string | undefined;
  if (typeof previousAvatarPath === 'string' && previousAvatarPath && previousAvatarPath !== avatarPath) {
    const { error: cleanupError } = await supabase.storage
      .from('workspace-avatars')
      .remove([previousAvatarPath]);
    if (cleanupError) {
      warning = `A foto foi atualizada, mas não foi possível limpar o arquivo anterior: ${cleanupError.message}`;
    }
  }

  return { avatarUrl: getWorkspaceAvatarUrl(avatarPath), warning };
}

export async function archiveWorkspace(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc('archive_workspace', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
}

export async function restoreWorkspace(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc('restore_workspace', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
}

export async function deleteArchivedWorkspace(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_archived_workspace', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
}

export async function saveUserProfile(
  name: string,
  avatarFile?: File,
  personalSpaceName?: string,
): Promise<User> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const user = sessionData.session?.user;
  if (!user) throw new Error('Sua sessão expirou. Entre novamente para atualizar o perfil.');

  let avatarUrl = typeof user.user_metadata?.avatar_url === 'string'
    ? user.user_metadata.avatar_url
    : '';
  if (avatarFile) {
    const optimizedFile = await optimizeAvatarImage(avatarFile);
    const { error: uploadError } = await supabase.storage
      .from('profile-avatars')
      .upload(`${user.id}/avatar`, optimizedFile, {
        cacheControl: '31536000',
        contentType: optimizedFile.type,
        upsert: true,
      });
    if (uploadError) throw new Error(`Não foi possível enviar a foto: ${uploadError.message}`);
    const { data: publicUrl } = supabase.storage
      .from('profile-avatars')
      .getPublicUrl(`${user.id}/avatar`);
    avatarUrl = `${publicUrl.publicUrl}?v=${Date.now()}`;
  }

  const { data, error } = await supabase.auth.updateUser({
    data: {
      full_name: name.trim(),
      avatar_url: avatarUrl,
      ...(personalSpaceName ? { personal_space_name: personalSpaceName.trim() } : {}),
    },
  });
  if (error) throw new Error(`Não foi possível atualizar o perfil: ${error.message}`);
  if (!data.user) throw new Error('O Supabase não retornou o usuário atualizado.');
  return data.user;
}

export async function verifyWorkspaceAccess(workspaceSlug: string): Promise<EditorAccess> {
  const { data, error } = await supabase.rpc('verify_workspace_access', {
    p_workspace_slug: workspaceSlug,
  });
  if (error) throw error;
  const access = Array.isArray(data) ? data[0] : data;
  if (!access?.workspace_id) throw new Error('Empresa não encontrada ou sem acesso para esta conta.');
  return {
    role: access.role as WorkspaceRole | null,
    isAdmin: access.is_admin,
    isOwner: access.is_owner,
    workspaceId: access.workspace_id,
    workspaceName: access.workspace_name,
    avatarUrl: getWorkspaceAvatarUrl(access.avatar_path),
  };
}

export async function verifyPanelAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('panel_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
  const { data, error } = await supabase.rpc('list_workspace_members', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
  return (data || []).map((member: {
    user_id: string;
    email: string;
    role: WorkspaceRole;
    is_owner: boolean;
    avatar_url?: string | null;
  }) => ({
    userId: member.user_id,
    email: member.email,
    role: member.role,
    isOwner: member.is_owner,
    avatarUrl: member.avatar_url || '',
  }));
}

export async function addWorkspaceMember(
  workspaceId: string,
  email: string,
  role: WorkspaceRole,
): Promise<void> {
  const { error } = await supabase.rpc('add_workspace_member', {
    p_workspace_id: workspaceId,
    p_email: email.trim().toLowerCase(),
    p_role: role,
  });
  if (error) throw error;
}

export async function setWorkspaceMemberRole(
  workspaceId: string,
  userId: string,
  role: WorkspaceRole | 'sem_acesso',
): Promise<void> {
  const { error } = await supabase.rpc('set_workspace_member_role', {
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}

export async function listPanelAccounts(): Promise<PanelAccount[]> {
  const { data, error } = await supabase.rpc('list_panel_accounts');
  if (error) throw error;
  return (data || []).map((account: {
    user_id: string;
    email: string;
    role: AccountRole;
    is_admin: boolean;
    avatar_url?: string | null;
  }) => ({
    userId: account.user_id,
    email: account.email,
    role: account.role,
    isAdmin: account.is_admin,
    avatarUrl: account.avatar_url || '',
  }));
}

export async function setPanelAccountRole(userId: string, role: EditorRole | 'sem_acesso'): Promise<void> {
  const { error } = await supabase.rpc('set_panel_account_role', {
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}

export async function saveContent(
  workspaceId: string,
  content: Content,
  previous?: Content,
): Promise<Content> {
  const { content: persisted, uploaded } = await uploadInlineImages(workspaceId, content);
  const { id, ...data } = persisted;
  const { error } = await supabase.from('posts').upsert({ id, workspace_id: workspaceId, data });
  if (error) {
    await removeStoredImages(uploaded).catch(() => undefined);
    throw error;
  }

  if (previous) {
    const kept = new Set(getContentImages(persisted));
    const removed = getContentImages(previous).filter((image) => !kept.has(image));
    await removeStoredImages(removed).catch(() => undefined);
  }
  return persisted;
}

export async function saveContents(workspaceId: string, contents: Content[]): Promise<void> {
  const rows = contents.map(({ id, ...data }) => ({ id, workspace_id: workspaceId, data }));
  const { error } = await supabase.from('posts').upsert(rows);
  if (error) throw error;
}

export async function submitReviewDecision(
  workspaceId: string,
  postId: string,
  status: ReviewDecision,
  comment: string,
): Promise<void> {
  const params = {
    p_workspace_id: workspaceId,
    p_post_id: postId,
    p_status: status,
    p_comment: comment,
  };
  const { error } = await supabase.rpc('submit_review_decision', params);
  if (error) throw error;
}

/** Returns a content with a review decision (approved, changes, rejected) to "Em revisão". */
export async function undoReviewDecision(workspaceId: string, postId: string): Promise<void> {
  const { error } = await supabase.rpc('undo_review_decision', {
    p_workspace_id: workspaceId,
    p_post_id: postId,
  });
  if (error) {
    if (error.code === 'PGRST202' || error.message.includes('Could not find the function')) {
      throw new Error('Desfazer decisões ainda não está configurado neste Supabase. Execute o arquivo SUPABASE_SETUP.sql atualizado.');
    }
    throw error;
  }
}

export async function resetReviewComments(workspaceId: string, postId: string): Promise<void> {
  const { error } = await supabase.rpc('reset_review_comments', {
    p_workspace_id: workspaceId,
    p_post_id: postId,
  });
  if (error) throw error;
}

export async function deleteContent(workspaceId: string, content: Content): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('workspace_id', workspaceId).eq('id', content.id);
  if (error) throw error;
  await removeStoredImages(getContentImages(content)).catch(() => undefined);
}

export function subscribeToContents(
  workspaceId: string,
  month: Date,
  onChange: (contents: Content[]) => void,
  onError: (error: Error) => void,
): () => void {
  let active = true;
  const channel: RealtimeChannel = supabase
    .channel(`workspace-content-${workspaceId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'posts',
      filter: `workspace_id=eq.${workspaceId}`,
    }, () => {
      fetchContents(workspaceId, month)
        .then((contents) => {
          if (active) onChange(contents);
        })
        .catch((error: unknown) => {
          if (active) onError(error instanceof Error ? error : new Error('Falha ao sincronizar conteúdos.'));
        });
    })
    .subscribe((status) => {
      if (active && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')) {
        onError(new Error('A sincronização ao vivo falhou. Recarregue o painel para buscar alterações.'));
      }
    });

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}
