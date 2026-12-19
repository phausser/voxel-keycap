import { parseProject, serializeProject, type Project } from './project';

const KEY = 'voxel-keycap:sicherung';
const BROKEN_KEY = 'voxel-keycap:sicherung-defekt';

export interface Backup {
  project: Project;
  /** Enthält Änderungen, die noch in keiner Datei stehen. */
  dirty: boolean;
}

/** Liefert false, wenn der Browser nichts speichern kann oder will. */
export function storeBackup({ project, dirty }: Backup): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ dirty, project: serializeProject(project) }));
    return true;
  } catch {
    return false;
  }
}

/** Letzte Sicherung. Unlesbare Daten werden beiseitegelegt statt überschrieben. */
export function loadBackup(): Backup | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const data = JSON.parse(raw);
    return { project: parseProject(data.project), dirty: data.dirty === true };
  } catch (error) {
    console.warn('Automatische Sicherung nicht lesbar', error);
    try {
      if (raw !== null) localStorage.setItem(BROKEN_KEY, raw);
    } catch {
      // Ohne Speicherzugriff gibt es auch nichts zu retten.
    }
    return null;
  }
}
