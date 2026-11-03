# NSL Borrowing System (LabTrack)

> **University Laboratory Borrowing & Inventory Management System**  
> Developed for the **Natural Sciences Laboratory (NSL)** at **Bukidnon State University (BukSU)**.

An offline-first desktop application built with **React**, **Electron**, **Express**, and **MongoDB**. Designed specifically for laboratory custodians and staff to streamline equipment borrowing, apparatus tracking, chemical consumption logging, and automated official Excel report generation.

---

## 📸 Application Showcase

### 1. Secure Authentication & First-Run Setup
Staff and administrators access the system through role-based authentication with local-first security.

![Login Screen](login.png)

---

### 2. Live Analytics Dashboard
Provides an instant overview of laboratory activity: active loans, overdue items, most borrowed equipment, and inventory status.

![Dashboard](dashboard.png)

---

### 3. Fast Borrowing with Barcode Scanning
Add equipment and apparatus to a cart via barcode scanner or instant search, assign to students/faculty, and complete checkout with transactional safety.

![Borrowing System](borrow.png)

---

### 4. Item-Level Returns & Inspection
Track condition on return (Good / Damaged / Missing), calculate overdue periods automatically, and settle items individually with full audit records.

![Returns Management](return.png)

---

### 5. Multi-Registry Inventory Management
Unified inventory view covering **Equipment**, **Apparatus**, and **Chemicals**, complete with unit-level barcode tracking, categories, and stock balances.

![Inventory Management](inventory.png)

---

### 6. Chemical Usage & Consumable Tracking
Dedicated ledger for consumable chemicals. Records precise quantities (mL / g), experiment/course purpose, and remaining stock.

![Chemical Usage](chemical.png)

---

### 7. Academic Semester Calendars
Defines semester terms (1st, 2nd, Summer) and academic years. All borrowing frequency, stock balances, and official reports align with official university semester dates.

![Semester Management](semester.png)

---

### 8. Monthly Frequency Reports & Excel Export
Categorized reports (Biology, Chemistry, Physics, General Laboratory) tracking weekly borrowing frequencies, opening stock, ending balances, and official Excel export with BukSU letterhead.

![Reports & Analytics](report.png)

---

## ✨ Key Features

- **Offline-First & Local-First:** Runs completely offline on local laboratory PCs without requiring internet connectivity. Uses a local, private MongoDB instance.
- **Transactional Consistency:** Atomic multi-document MongoDB transactions ensure no item can be double-borrowed or lost during concurrent operations.
- **Barcode Scanner Integration:** Compatible with any standard USB/Bluetooth barcode scanner running Code 128 barcodes (`EQ-####`, `BA-####`, `CA-####`, etc.).
- **Automatic Report Generation:** Exports university-standard `.xlsx` spreadsheets organized by category with signature lines, weekly breakdown, and semester balances.
- **Role-Based Access Control (RBAC):** Distinct permissions for `ADMIN` (system configuration, user management, audit logs) and `STAFF` (day-to-day borrowing, returns, inventory updates).
- **Consumable vs. Asset Separation:** Equipment and apparatus track physical custody and returns, while chemicals track consumption volumes without expecting a return.

---

## 🛠️ Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Shell** | [Electron](https://www.electronjs.org/) (Isolated IPC architecture, no direct DB access from UI) |
| **Frontend UI** | [React 18](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vitejs.dev/), [Tailwind CSS](https://tailwindcss.com/) |
| **State & Data Fetching** | [TanStack React Query v5](https://tanstack.com/query/latest), [Zustand](https://github.com/pmndrs/zustand) |
| **Backend API** | [Node.js](https://nodejs.org/), [Express](https://expressjs.com/), [TypeScript](https://www.typescriptlang.org/) |
| **Database** | [MongoDB Community Server](https://www.mongodb.com/) (Replica Set `rs0` for multi-document ACID transactions) |
| **Spreadsheet Engine** | [ExcelJS](https://github.com/exceljs/exceljs) |
| **Packaging & CI** | [electron-builder](https://www.electron.build/), GitHub Actions |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v20 or v22 LTS recommended)
- **npm** (v10+)
- **MongoDB** (v7.0+ or v8.0+ running with a single-node replica set `rs0` for transaction support)

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-username/NSL-Borrowing-System.git
   cd NSL-Borrowing-System
   ```

2. **Install Server Dependencies & Build:**
   ```bash
   cd server
   npm install
   npm run build
   ```

3. **Install Client Dependencies:**
   ```bash
   cd ../client
   npm install
   ```

4. **Environment Setup:**
   In `server/`:
   ```bash
   cp .env.example .env
   # Ensure JWT_SECRET is set to a secure 32+ character string.
   # Shared/LAN deployments must also set NODE_ENV=production; without a 32+
   # char JWT_SECRET in production the server refuses to boot.
   # Complete the first-run admin setup before exposing port 5000: until an
   # account exists, /api/auth/setup is open to the first caller.
   ```

---

## 💻 Running the Application

### Development Mode (with Hot Reload)

1. **Start the Express API server:**
   ```bash
   cd server
   npm run dev
   ```

2. **Start the Vite frontend dev server:**
   ```bash
   cd client
   npm run dev
   ```

3. **Launch the Electron desktop window (optional):**
   ```bash
   cd client
   npm run electron:dev
   ```

---

## 📦 Building Standalone Desktop Installers

### For Linux (`.AppImage`):
```bash
cd client
npm run electron:pack:linux
```
The output file will be saved in `client/release/NSL-Borrowing-System-1.1.0-linux-x86_64.AppImage`.

### For Windows 11 (`.exe` NSIS Installer):

- **On a Windows PC:**
  ```cmd
  cd client
  npm run electron:pack:win
  ```
- **Via GitHub Actions (Cloud Build):**
  Push your changes to the `main` branch or trigger the workflow manually from the **Actions** tab on GitHub. It automatically builds and provides the `NSL-Borrowing-System-1.1.0-win-x64.exe` installer for download.

---

## 🛡️ Security & Integrity

- **Password Hashing:** Passwords use `argon2id` with automatic fallback to `bcryptjs`.
- **Zero Raw Database Access:** The Electron renderer has context isolation enabled and cannot communicate with MongoDB or file systems directly; all queries pass through an authenticated REST API.
- **Append-Only Audit Trail:** All critical operations (inventory adjustments, borrow events, condition logs, user management) are logged permanently in the audit ledger.

---

## 📄 License

This software was developed for the **Natural Sciences Laboratory**, College of Arts and Sciences, **Bukidnon State University**. All rights reserved.

