import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';

export class DbService {
  private db: Database.Database;

  constructor(dbPath = process.env.DATABASE_URL || path.join(process.cwd(), 'game.db')) {
    if (/^postgres(?:ql)?:/i.test(dbPath)) throw new Error('DATABASE_URL ha de ser un fitxer SQLite.');

    // Ensure directory exists if it's a file path
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    this.db = new Database(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1
      );
    `);
    const columns = this.db.prepare('PRAGMA table_info(games)').all() as { name: string }[];
    if (!columns.some(column => column.name === 'version')) {
      this.db.exec('ALTER TABLE games ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
    }
    console.log("[DB] SQLite initialized");
  }

  public getDatabase(): Database.Database {
    return this.db;
  }
}
