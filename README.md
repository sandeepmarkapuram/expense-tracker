# Expense Tracker

A mobile-first PWA that stores expenses, deposits and withdrawals in a Google Sheet in the signed-in user's own Drive. There is no backend and no database.

## Google Cloud setup (once)

1. Create a project at <https://console.cloud.google.com/>.
2. Enable the **Google Drive API** and the **Google Sheets API**.
3. Configure the OAuth consent screen. While it is in "Testing", add every user under **Test users**.
4. Create an **OAuth client ID** of type *Web application*. Under **Authorized JavaScript origins** add `http://localhost:5173` and your deployed URL (for example `https://your-app.vercel.app`). No redirect URI is needed.

## Run

```bash
cp .env.example .env   # then paste your client ID into .env
npm install
npm run dev
```

## Deploy to Vercel

Import the repository, add the `VITE_GOOGLE_CLIENT_ID` environment variable, and deploy. The value is built into the app, so redeploy after changing it. A client ID is public by design.

## How data is stored

- Spreadsheet: `Expense Tracker - <Your Name>`
- `Settings` tab: Key, Value. `Members` (JSON or comma-separated), `Plan` (`free` or `pro`), `GeminiApiKey` (only if you choose to sync it). On first load, members are your first name plus any names already in `Spent By`.
- `Trips` tab: Trip ID, Trip Name, Members, Status (`Active` or `Settled`), Created Date
- `Trip Expenses` tab: Trip ID, Date, Description, Amount, Paid By, Split Type (`Equal` or `Exact`), Split Details (JSON of name to share; for `Equal` only the names matter)
- `Bank Accounts` tab: Bank Name, Last 4 Digits, Display Label, Opening Balance (starting balance before the first tracked month; empty means 0)
- `Monthly Balances` tab: Month, Account, Opening Balance, Closing Balance. Closing = Opening + Deposits - Expenses - Withdrawals, and withdrawals are added to `Cash`. It is updated after each entry and whenever History loads. An opening that matches the previous month's closing follows later changes; one you changed stays as it is. To correct a month that has already started, edit its Opening Balance here.
- One tab per month (`Dec'26`, `Jan'27`, …): Date, Particulars, Amount, Mode, Bank Account, Type (`Expense`, `Deposit` or `Withdraw`), Spent By (a member's name), Time (`HH:mm:ss`, when the entry was saved). Older tabs get the Type, Spent By and Time headers on their next save or when History loads; rows with an empty Type count as expenses, and rows with an empty Spent By show as `Unspecified`.

The app asks for the `drive.file` scope, so it can only see files it created itself.

## Smart entry, receipts and privacy

- Without an AI key, or with "Offline / Local Only", text is parsed and receipts are read (Tesseract, English) on the device. The OCR files are served by the app and cached after the first scan, so scanning then works offline.
- With a free-tier key (Pro), pick Google Gemini, Groq or OpenRouter in Settings. Typed text goes to that provider, then falls back to the on-device parser. Receipt photos go to Gemini, then OpenRouter (whichever have keys), then Tesseract. Keys stay in the browser; only the Gemini key can optionally be synced to the sheet. Model names are in `src/utils/aiProvider.ts`.
- In History, swipe a transaction left (or hover with a mouse) to edit or delete it. Changing the date to another month moves the row to that tab.
- Voice-to-text uses the browser's speech recognition, which may send audio to the browser maker.

The Privacy Policy is at `/privacy` (`src/components/PrivacyPolicy.tsx`). Update it when data handling changes.

## Free and Pro

The gates are in `src/lib/plan.ts`. Pro covers voice entry, receipt scanning, Smart Boost AI (saved keys are kept but unused on Free), more than one active trip and trip PDF export. `Plan` is a preview switch: the user can edit it, so real billing needs a verified entitlement.

## Known limits

- Access tokens last one hour. Refreshing uses a brief Google popup; if the browser blocks it, a **Reconnect** button appears.
- The token is kept in `localStorage` until you sign out, so sign out on shared devices.
- PDFs show `Rs.` instead of `₹`, and text in non-Latin scripts does not render in them.
- Some mobile browsers cannot preview a PDF inside the page; the preview has **Open** and **Download** buttons for that.
- Editing and deleting entries, trips and trip expenses is done directly in the Google Sheet.
