
require('dotenv').config();

const pool = require('./database');

async function testDB() {
    try {
        const connection = await pool.getConnection();

        console.log("MySQL Connected Successfully!");

        const [rows] = await connection.query(
            "SELECT DATABASE() AS db"
        );

        console.log("Database:", rows[0].db);

        connection.release();
        await pool.end();

    } catch (error) {
        console.log("Connection Error:", error.message);
    }
}

testDB();
