import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type ReportKind = 'bug' | 'issue' | 'idea';

export type ReportInput = {
  kind: ReportKind;
  title: string;
  description: string;
  /** Local image picked from the library (optional). */
  screenshot?: { uri: string; mimeType?: string | null } | null;
};

const MAX_SCREENSHOT = 8 * 1024 * 1024;

/** App version, platform and device, attached to every report so it can be reproduced. */
function environment() {
  const cfg = Constants.expoConfig;
  const build = Platform.OS === 'ios' ? cfg?.ios?.buildNumber : Platform.OS === 'android' ? cfg?.android?.versionCode?.toString() : undefined;
  const version = cfg?.version ?? 'unknown';
  return {
    app_version: build ? `${version} (${build})` : version,
    platform: Platform.OS,
    os_version: `${Device.osName ?? Platform.OS} ${Device.osVersion ?? String(Platform.Version)}`,
    device: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || 'unknown',
  };
}

async function uploadScreenshot(userId: string, shot: { uri: string; mimeType?: string | null }): Promise<string> {
  let body: ArrayBuffer;
  try {
    body = await new File(shot.uri).arrayBuffer();
  } catch {
    body = await (await fetch(shot.uri)).arrayBuffer();
  }
  if (!body.byteLength) throw new Error('Could not read that screenshot. Try another one.');
  if (body.byteLength > MAX_SCREENSHOT) throw new Error('That screenshot is too large (max 8 MB).');
  const type = shot.mimeType && shot.mimeType.startsWith('image/') ? shot.mimeType : 'image/jpeg';
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/heic' ? 'heic' : 'jpg';
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('bug-reports').upload(path, body, { contentType: type, upsert: false });
  if (error) throw new Error(`Screenshot upload failed: ${error.message}`);
  return path;
}

/** Saves a report (and its screenshot) for the signed-in user. Throws a readable Error on failure. */
export async function submitReport(input: ReportInput): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) throw new Error('Sign in to send a report.');
  const title = input.title.trim();
  const description = input.description.trim();
  if (title.length < 3) throw new Error('Add a short title (at least 3 characters).');
  if (description.length < 5) throw new Error('Describe what happened (at least 5 characters).');
  const screenshot_path = input.screenshot ? await uploadScreenshot(userId, input.screenshot) : null;
  const { error } = await supabase.from('bug_reports').insert({
    user_id: userId,
    kind: input.kind,
    title: title.slice(0, 120),
    description: description.slice(0, 4000),
    screenshot_path,
    ...environment(),
  });
  if (error) throw new Error(error.message);
}
