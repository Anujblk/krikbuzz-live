
import bcrypt from 'bcrypt';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const rl = readline.createInterface({
  input: stdin,
  output: stdout,
});

try {
  const email = 'anuj.test@example.com';

  const password = await rl.question('Enter your new password: ');

  if (password.length < 8) {
    throw new Error('Password must contain at least 8 characters.');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await pool.query(
    `UPDATE users
     SET password_hash = $1
     WHERE email = $2
     RETURNING email, role`,
    [passwordHash, email]
  );

  if (result.rowCount === 0) {
    console.log('User not found.');
  } else {
    console.log('Password reset successfully.');
    console.log('Account:', result.rows[0].email);
    console.log('Role:', result.rows[0].role);
  }
} catch (error) {
  console.error('Password reset failed:', error.message);
} finally {
  rl.close();
  await pool.end();
}
