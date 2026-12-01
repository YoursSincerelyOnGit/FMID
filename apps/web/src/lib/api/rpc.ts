import { supabase } from '../supabase';
import { friendlyDbError } from '../dbErrors';

/** Every RPC call goes through here so raw SQL errors never reach the UI. */
export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(friendlyDbError(error));
  return data as T;
}
/** Await any supabase query builder and unwrap `data`, turning errors into friendly Errors. */
export async function query<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(friendlyDbError(error));
  return data as T;
}
export async function write(p: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await p;
  if (error) throw new Error(friendlyDbError(error));
}

/** Upload a file to a private bucket under <folderId>/..., return its storage path. */
export async function uploadFile(bucket: 'evidence' | 'leave-documents', folderId: string, file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('File is too large (max 5 MB).');
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) throw new Error('Only PDF, JPG or PNG files are allowed.');
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${folderId}/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type });
  if (error) throw new Error('Could not upload the file. Please try again.');
  return path;
}
export async function openPrivateFile(bucket: 'evidence' | 'leave-documents', path: string) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 120);
  if (error || !data) throw new Error('Could not open the file.');
  window.open(data.signedUrl, '_blank', 'noopener');
}

export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This device does not support location.'));
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Could not get your location. Turn on GPS and allow location access.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

/** Admin-only: upload a course hero photo to the public 'course-covers' bucket and return its storage path. */
export async function uploadCover(cohortId: string, file: File): Promise<string> {
  if (file.size > 3 * 1024 * 1024) throw new Error('The photo is too large (max 3 MB).');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${cohortId}/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from('course-covers').upload(path, file, { contentType: file.type });
  if (error) throw new Error('Could not upload the photo. Please try again.');
  return path;
}
export const coverUrl = (path: string | null | undefined) => (path ? supabase.storage.from('course-covers').getPublicUrl(path).data.publicUrl : null);
