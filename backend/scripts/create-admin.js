require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcrypt');
const pool = require('../config/database');

function ask(rl, prompt) {
  return new Promise((resolve) => rl.question(prompt, resolve));
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const [existing] = await pool.query("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'");
    if (existing[0].count > 0) {
      throw new Error('An administrator already exists. Create additional accounts from User management after signing in.');
    }

    const fullName = (await ask(rl, 'Administrator full name: ')).trim();
    const username = (await ask(rl, 'Administrator username: ')).trim();
    const email = (await ask(rl, 'Administrator email: ')).trim();
    const password = await ask(rl, 'Password (at least 10 characters): ');

    if (!fullName || !username || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10) {
      throw new Error('Enter a full name, valid email, username and password with at least 10 characters.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
      'INSERT INTO users (username, email, password_hash, role, full_name) VALUES (?, ?, ?, ?, ?)',
      [username, email, passwordHash, 'admin', fullName]
    );
    console.log(`Administrator "${username}" created. No default login credentials were added.`);
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`Could not create administrator: ${error.message}`);
  process.exitCode = 1;
});
