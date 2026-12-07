
const bcrypt = require('bcrypt');
const pool = require('../config/database');

async function updatePasswords() {
    try {
        const hash = await bcrypt.hash('Demo@123', 10);

        const [result] = await pool.execute(
            `UPDATE users
             SET password_hash = ?
             WHERE username IN (?, ?, ?, ?)`,
            [hash, 'admin', 'hr', 'student', 'counsellor']
        );

        console.log('Accounts updated:', result.affectedRows);

        const [rows] = await pool.execute(
            `SELECT username, password_hash
             FROM users
             WHERE username IN (?, ?, ?, ?)`,
            ['admin', 'hr', 'student', 'counsellor']
        );

        for (const user of rows) {
            const valid = await bcrypt.compare(
                'Demo@123',
                user.password_hash
            );
            console.log(user.username, valid);
        }

    } catch (error) {
        console.log('Error:', error.message);
    } finally {
        await pool.end();
    }
}

updatePasswords();

