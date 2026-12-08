import fs from 'node:fs';
import path from 'node:path';

function profileFile(root) {
  return path.join(root, 'work', 'user-profile.json');
}

export function readUserProfile(root) {
  try {
    const profile = JSON.parse(fs.readFileSync(profileFile(root), 'utf8'));
    return { displayName: String(profile.displayName || '').trim(), confirmed: profile.confirmed === true };
  } catch {
    return { displayName: '', confirmed: false };
  }
}

export function extractDisplayName(text) {
  const value = String(text || '').trim();
  if (!value || value.length > 40) return null;
  if (/^(?:随便|都可以|不用称呼|叫你方便的就好)[！!。.]?$/.test(value)) return '';
  const match = /^(?:我叫|我是|叫我|请叫我|以后叫我|你可以叫我|称呼我(?:为)?)\s*[「『“\"]?([^，。！？,!？\s」』”\"]{1,20})[」』”\"]?[！!。.]?$/.exec(value);
  return match ? match[1] : null;
}

export function rememberDisplayName(root, text) {
  const current = readUserProfile(root);
  const displayName = extractDisplayName(text);
  if (displayName === null) return current;
  // 已介绍过自己后，“随便 / 都可以”通常是在回答创作选项，不能当成改名。
  if (displayName === '' && current.confirmed && !/^不用称呼[！!。.]?$/.test(String(text || '').trim())) return current;
  const profile = { displayName, confirmed: true, updatedAt: new Date().toISOString() };
  fs.mkdirSync(path.join(root, 'work'), { recursive: true });
  fs.writeFileSync(profileFile(root), JSON.stringify(profile, null, 2) + '\n', 'utf8');
  return profile;
}
