# Career Connect

Career Connect is a responsive career guidance and job application system built with HTML, CSS, Bootstrap 5, JavaScript, Node.js, Express, and MySQL. The application stores accounts, job applications, session records and login history in MySQL. It does not include public registration or sample credentials.

## What is included

- Role-based sign-in for administrators, applicants, company HR, and counsellors.
- bcrypt password hashing and server-side sessions stored in MySQL.
- A permanent login-history record for successful and failed sign-in attempts. Passwords are never written to history. A successful user's logout time is recorded when they sign out.
- Admin tools for account management, applicant/company lists, jobs, applications, login history and summary reports.
- Applicant profile editing, private resume upload, job search/application tracking, internships and counselling requests.
- HR vacancy management, candidate/resume review, application status updates and interview scheduling.
- Counsellor applicant/session management, internship publishing, and career/interview preparation resources.
- Responsive layouts for mobile and desktop.

## Project layout

```text
career-connect/
├── backend/
│   ├── config/database.js
│   ├── config/mysqlSessionStore.js
│   ├── controllers/authController.js
│   ├── middleware/auth.js
│   ├── routes/auth.js
│   ├── routes/data.js
│   ├── scripts/create-admin.js
│   └── server.js
├── database/schema.sql
├── frontend/
│   ├── index.html
│   ├── admin.html
│   ├── applicant.html
│   ├── company.html
│   └── counsellor.html
├── public/
│   ├── css/styles.css
│   └── js/
├── uploads/                 # Created automatically for private resumes
├── .env.example
└── package.json
```

## Requirements

- Node.js 18 or later (LTS recommended)
- MySQL 8 or a compatible MySQL server
- VS Code (optional, for editing and running the commands in its terminal)

## Set up MySQL

1. Start MySQL and open MySQL Workbench, or open a Command Prompt with the MySQL command-line client installed.
2. Run the schema file. In Command Prompt from the project directory:

   ```cmd
   mysql -u root -p < database\schema.sql
   ```

   Or open `database/schema.sql` in MySQL Workbench and execute it. The script creates the `career_connect` database and its tables, including `users`, `login_history`, `applicants`, `companies`, `jobs`, `applications`, `internships`, `interviews`, and `counselling_sessions`. The schema also creates the `sessions` table used by the MySQL-backed Express session store.

3. Copy `.env.example` to `.env` and set your MySQL connection values. For PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   Edit `.env` and set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`. Replace `SESSION_SECRET` with a long, random secret (at least 32 characters in production). Do not share or commit `.env`.

## Install and start

Open the project folder in VS Code, choose **Terminal → New Terminal**, and run:

```powershell
npm.cmd install
npm.cmd run check
node backend/scripts/create-admin.js
npm.cmd start
```

The admin setup command prompts you for the first administrator account and stores only its bcrypt hash. It refuses to create a second initial administrator. After the server is running, open [http://localhost:3000](http://localhost:3000) in a browser and sign in using the role selector. The administrator can create Applicant, Company HR, Counsellor, or additional Administrator accounts from **User management**. Company HR account creation requires a company name.

For development auto-restart, use `npm.cmd run dev`. The `.cmd` form works in PowerShell environments where script execution is restricted. The server expects the database schema and `.env` to be ready first.

## How MySQL connectivity works

`backend/config/database.js` reads the `DB_*` values from `.env` and creates a `mysql2/promise` connection pool. Route handlers use parameterized statements such as `pool.execute('SELECT ... WHERE username = ?', [username])`; user input is never concatenated into SQL. The small store in `backend/config/mysqlSessionStore.js` implements the Express session-store interface using that same MySQL pool and persists session records in `sessions`.

## Security and operations notes

- There are no built-in accounts or default passwords. Create the first admin with the setup script.
- Account passwords are hashed with bcrypt; login history contains no password fields.
- Role checks are enforced in the Express API, not just hidden in the browser interface.
- Removing a vacancy archives it instead of deleting it, preserving the permanent application and interview history.
- Resume upload accepts PDF, DOC and DOCX files up to 5 MB. Files are served through an authenticated endpoint; applicants see their own resumes, counsellors/admins can review them, and HR can access only resumes belonging to applicants who applied to that HR user's company.
- Use HTTPS, a strong `SESSION_SECRET`, least-privilege MySQL credentials, backups and suitable file scanning/retention policies before production deployment. Bootstrap and Bootstrap Icons are loaded from jsDelivr.
