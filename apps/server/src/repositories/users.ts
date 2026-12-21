import type { Queryable } from '../db/index.js';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
}

const toRecord = (row: UserRow): UserRecord => ({
  id: row.id,
  email: row.email,
  passwordHash: row.password_hash,
  displayName: row.display_name,
});

/** Data access for the `users` table. Contains SQL only; no business rules. */
export class UsersRepository {
  constructor(private readonly db: Queryable) {}

  async findById(id: string): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRow>(
      'SELECT * FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async create(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<UserRecord> {
    const rows = await this.db.query<UserRow>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3) RETURNING *`,
      [input.email, input.passwordHash, input.displayName],
    );
    return toRecord(rows[0]!);
  }
}
