import { db, initDB } from '../db';

interface BackupFile {
  format: 'fitness-pwa-backup';
  version: 1;
  exportedAt: string;
  tables: Record<string, unknown[]>;
}

export async function downloadBackup() {
  const tables: Record<string, unknown[]> = {};
  for (const table of db.tables) {
    tables[table.name] = await table.toArray();
  }
  const backup: BackupFile = {
    format: 'fitness-pwa-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    tables
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fitness-backup-${new Date().toLocaleDateString('en-CA')}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function restoreBackup(file: File) {
  let backup: BackupFile;
  try {
    backup = JSON.parse(await file.text()) as BackupFile;
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }

  if (
    backup.format !== 'fitness-pwa-backup' ||
    backup.version !== 1 ||
    !backup.tables ||
    typeof backup.tables !== 'object' ||
    Array.isArray(backup.tables)
  ) {
    throw new Error('备份文件格式不受支持');
  }

  const reviveRows = (table: string, rows: unknown[]) => rows.map(row => {
    const record = { ...(row as Record<string, unknown>) };
    if (table === 'workoutSessions') {
      record.startTime = new Date(String(record.startTime));
      if (record.endTime) record.endTime = new Date(String(record.endTime));
    }
    if (table === 'bodyMetrics') {
      return {
        ...(record.id !== undefined ? { id: Number(record.id) } : {}),
        date: new Date(String(record.date)),
        weight: Number(record.weight) || 70
      };
    }
    if (table === 'workoutSets') {
      if (record.setKind && record.setKind !== 'warmup' && record.setKind !== 'working') {
        record.setKind = 'working';
      }
    }
    return record;
  });

  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear();
    for (const table of db.tables) {
      const rows = backup.tables[table.name];
      if (Array.isArray(rows) && rows.length > 0) {
        await table.bulkAdd(reviveRows(table.name, rows));
      }
    }
  });
  await initDB(true);
}
