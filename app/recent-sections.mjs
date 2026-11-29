import {canOpenPage} from './access-utils.mjs';
import {sections} from './section-directory.mjs';

const sectionIds = new Set(sections.flatMap(([, rows]) => rows.map(([id]) => id)));
const limit = 3;

function eligible(profile, id) {
  return !!profile?.id && id !== 'home' && sectionIds.has(id) && canOpenPage(profile, id);
}

function storageKey(profile) {
  return 'solar:recent-sections:' + profile.id;
}

export function recentSections(profile, storage) {
  if (!profile?.id || !profile.active) return [];
  try {
    const saved = JSON.parse((storage ?? window.localStorage).getItem(storageKey(profile)));
    if (!Array.isArray(saved)) return [];
    return [...new Set(saved)].filter(id => eligible(profile, id)).slice(0, limit);
  } catch {
    return [];
  }
}

export function rememberSection(profile, id, storage) {
  if (!eligible(profile, id)) return;
  try {
    const store = storage ?? window.localStorage;
    const previous = recentSections(profile, store);
    const next = [id, ...previous.filter(previousId => previousId !== id)].slice(0, limit);
    store.setItem(storageKey(profile), JSON.stringify(next));
  } catch {
    // Navigation also works when the browser disables persistent storage.
  }
}
